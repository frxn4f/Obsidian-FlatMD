import {
  MarkdownView,
  Modal,
  Notice,
  Platform,
  Setting,
  TFile,
  TFolder,
  normalizePath,
  type App,
} from "obsidian";
import { convertMarkdown } from "../processors/markdownProcessor.ts";
import type { EncodedImage } from "../processors/resourceProcessor.ts";
import { createVaultResourceReader, vaultBasePath } from "../resolvers/vaultLookup.ts";
import type { ConversionIssue, ConversionSummary, PluginSettings, ZipFileNames, ZipLayout } from "../types.ts";
import { isSameVaultPath, normalizeVaultPath, parentDirectory } from "../vaultPath.ts";
import { askOverwrite, ensureVaultFolder } from "./exportManager.ts";
import { resolveFromBase, splitFilePath } from "./exportPaths.ts";
import { ProgressController } from "./progressController.ts";
import { buildMarkdownZip } from "./zipArchive.ts";
import { firstFreeZipName, planZipEntries, zipFileName, type ZipSourceNote } from "./zipEntries.ts";

export interface FolderExportHost {
  settings: PluginSettings;
  saveSettings(): Promise<void>;
}

interface FolderExportRequest {
  rootFolder: string;
  folderName: string;
  notes: ZipSourceNote[];
  layout: ZipLayout;
  names: ZipFileNames;
}

interface ConvertedNote {
  path: string;
  markdown: string | null;
  summary: ConversionSummary;
}

interface SaveDialogResult {
  canceled: boolean;
  filePath?: string;
}

interface ElectronDialog {
  showSaveDialog(options: {
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<SaveDialogResult>;
}

interface ElectronModule {
  dialog?: ElectronDialog;
  remote?: { dialog?: ElectronDialog };
}

interface DesktopFileSystem {
  promises: {
    access(filePath: string): Promise<void>;
    mkdir(filePath: string, options: { recursive: boolean }): Promise<void>;
    writeFile(filePath: string, data: Uint8Array): Promise<void>;
  };
}

declare function require(moduleName: string): unknown;

const VISIBLE_ISSUES = 12;

export async function runFolderExport(app: App, host: FolderExportHost, initialFolder: string): Promise<void> {
  const request = await askFolderExport(app, host, initialFolder);
  if (!request) return;

  const progress = new ProgressController(app);
  let converted: ConvertedNote[] | null = null;
  try {
    converted = await convertNotes(app, host.settings, request.notes, progress);
  } catch (error) {
    reportFailure(error, "No se pudo exportar la carpeta.");
    return;
  } finally {
    progress.close();
  }
  if (!converted) return;

  const issues = collectIssues(converted);
  if (issues.length > 0) {
    const proceed = await askExportAnyway(app, issues);
    if (!proceed) return;
  }

  const readable = converted.filter((note): note is ConvertedNote & { markdown: string } => note.markdown !== null);
  if (readable.length === 0) {
    new Notice("No se ha guardado el archivo.");
    return;
  }

  try {
    const readablePaths = new Set(readable.map((note) => note.path));
    const plans = planZipEntries(
      request.notes.filter((note) => readablePaths.has(note.path)),
      {
        rootFolder: request.rootFolder,
        layout: request.layout,
        names: request.names,
        pattern: host.settings.exportFileNamePattern,
        now: new Date(),
      },
    );
    const markdownByPath = new Map(readable.map((note) => [note.path, note.markdown]));
    const bytes = buildMarkdownZip(
      plans.map((plan) => ({
        name: plan.entryName,
        markdown: markdownByPath.get(plan.sourcePath) ?? "",
      })),
    );
    const written = await saveZip(app, host.settings, request.folderName, bytes, readable.map((note) => note.path));
    if (!written) {
      new Notice("No se ha guardado el archivo.");
      return;
    }
    showZipSummary(host.settings, written, converted);
  } catch (error) {
    reportFailure(error, "No se pudo guardar el archivo.");
  }
}

export function activeNoteFolder(app: App): string | null {
  const file = app.workspace.getActiveFile();
  if (!file || file.extension.toLowerCase() !== "md") return null;
  if (!file.parent || file.parent.path === "/") return "";
  return file.parent.path;
}

function askFolderExport(app: App, host: FolderExportHost, initialFolder: string): Promise<FolderExportRequest | null> {
  return new Promise((resolve) => {
    const modal = new FolderExportModal(app, host, initialFolder, resolve);
    modal.open();
  });
}

async function convertNotes(
  app: App,
  settings: PluginSettings,
  notes: readonly ZipSourceNote[],
  progress: ProgressController,
): Promise<ConvertedNote[] | null> {
  const reader = createVaultResourceReader(app);
  const encodedCache = new Map<string, EncodedImage>();
  const converted: ConvertedNote[] = [];

  for (let index = 0; index < notes.length; index += 1) {
    if (progress.signal.aborted) {
      new Notice("Operación cancelada. No se ha copiado ni guardado nada.");
      return null;
    }

    const note = notes[index];
    if (!note) continue;
    await progress.updateNotes(index, notes.length);
    if (progress.signal.aborted) {
      new Notice("Operación cancelada. No se ha copiado ni guardado nada.");
      return null;
    }

    let markdown: string;
    try {
      markdown = await readNote(app, note.path);
    } catch (error) {
      converted.push({
        path: note.path,
        markdown: null,
        summary: unreadSummary(error),
      });
      continue;
    }

    const result = await convertMarkdown({
      markdown,
      sourcePath: note.path,
      settings,
      reader,
      encodedCache,
      signal: progress.signal,
      onProgress: (update) => progress.update(update),
    });
    if (result.summary.cancelled || progress.signal.aborted) {
      new Notice("Operación cancelada. No se ha copiado ni guardado nada.");
      return null;
    }
    converted.push({ path: note.path, markdown: result.markdown, summary: result.summary });
  }

  await progress.updateNotes(notes.length, notes.length);
  return converted;
}

async function readNote(app: App, path: string): Promise<string> {
  const view = app.workspace.getActiveViewOfType(MarkdownView);
  if (view?.file?.path === path) return view.getViewData();

  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) throw new Error(`No se encontró «${path}».`);
  return app.vault.read(file);
}

function unreadSummary(error: unknown): ConversionSummary {
  const message = error instanceof Error && error.message ? error.message : "No se pudo leer la nota.";
  return {
    detected: 0,
    converted: 0,
    omitted: 0,
    externalPreserved: 0,
    externalDelinked: 0,
    errors: [{ reference: "", message }],
    outputBytes: 0,
    cancelled: false,
    conversionEnabled: true,
  };
}

function collectIssues(notes: readonly ConvertedNote[]): string[] {
  const lines: string[] = [];
  for (const note of notes) {
    for (const issue of note.summary.errors) {
      lines.push(formatIssue(note.path, issue));
    }
  }
  return lines;
}

function formatIssue(path: string, issue: ConversionIssue): string {
  const detail = issue.reference ? `${issue.reference}: ${issue.message}` : issue.message;
  const line = `${path} — ${detail}`;
  return line.length <= 180 ? line : `${line.slice(0, 179)}…`;
}

function askExportAnyway(app: App, issues: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = new IssueReviewModal(app, issues, resolve);
    modal.open();
  });
}

async function saveZip(
  app: App,
  settings: PluginSettings,
  folderName: string,
  bytes: Uint8Array,
  sourcePaths: readonly string[],
): Promise<string | null> {
  if (Platform.isDesktopApp) return saveZipOnDesktop(app, settings, folderName, bytes, sourcePaths);
  return saveZipInVault(app, settings, folderName, bytes, sourcePaths);
}

async function saveZipOnDesktop(
  app: App,
  settings: PluginSettings,
  folderName: string,
  bytes: Uint8Array,
  sourcePaths: readonly string[],
): Promise<string | null> {
  const dialog = electronDialog();
  const fsModule = desktopFileSystem();
  if (!dialog || !fsModule) {
    return saveZipInVault(app, settings, folderName, bytes, sourcePaths);
  }

  const result = await dialog.showSaveDialog({
    defaultPath: suggestedZipPath(app, settings.exportFolder, folderName),
    filters: [{ name: "Zip", extensions: ["zip"] }],
  });
  if (result.canceled || !result.filePath) return null;

  const absolutePath = ensureZipExtension(result.filePath);
  refuseSourceOverwrite(app, absolutePath, sourcePaths);

  const { directory, fileName } = splitFilePath(absolutePath);
  const chosenName = await chooseZipFileName(app, absolutePath, fileName, async (candidate) => {
    try {
      await fsModule.promises.access(joinPath(directory, candidate));
      return true;
    } catch {
      return false;
    }
  });
  if (!chosenName) return null;

  const finalPath = chosenName === fileName ? absolutePath : joinPath(directory, chosenName);
  const destination = splitFilePath(finalPath);
  if (destination.directory) await fsModule.promises.mkdir(destination.directory, { recursive: true });
  await fsModule.promises.writeFile(finalPath, bytes);
  return finalPath;
}

async function saveZipInVault(
  app: App,
  settings: PluginSettings,
  folderName: string,
  bytes: Uint8Array,
  sourcePaths: readonly string[],
): Promise<string | null> {
  const relative = vaultZipPath(settings.exportFolder, folderName);
  if (!relative) throw new Error("La carpeta tiene que estar dentro del vault.");
  if (sourcePaths.some((source) => isSameVaultPath(relative, source))) {
    throw new Error("El destino coincide con una nota exportada. Elige otro nombre o carpeta.");
  }

  const normalized = normalizePath(relative);
  const fileName = normalized.split("/").pop() ?? normalized;
  const directory = parentDirectory(normalized);
  await ensureVaultFolder(app, directory);

  const exists = async (candidate: string) => {
    const candidatePath = directory ? `${directory}/${candidate}` : candidate;
    return app.vault.getAbstractFileByPath(normalizePath(candidatePath)) !== null;
  };
  if (await exists(fileName)) {
    const alternative = await firstFreeZipName(fileName, exists);
    const choice = await askOverwrite(app, normalized, alternative);
    if (choice === "cancel") return null;
    const chosen = choice === "overwrite" ? normalized : directory ? `${directory}/${alternative}` : alternative;
    await writeVaultBytes(app, chosen, bytes);
    return chosen;
  }

  await writeVaultBytes(app, normalized, bytes);
  return normalized;
}

async function chooseZipFileName(
  app: App,
  displayPath: string,
  fileName: string,
  exists: (candidate: string) => Promise<boolean>,
): Promise<string | null> {
  if (!(await exists(fileName))) return fileName;

  let alternative = "";
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = suffixedDesktopZipName(fileName, suffix);
    if (!(await exists(candidate))) {
      alternative = candidate;
      break;
    }
  }
  if (!alternative) throw new Error("No se encontró un nombre libre para el archivo.");

  const choice = await askOverwrite(app, displayPath, alternative);
  if (choice === "cancel") return null;
  if (choice === "overwrite") return fileName;
  return alternative;
}

function suffixedDesktopZipName(fileName: string, suffix: number): string {
  const withoutExtension = fileName.toLowerCase().endsWith(".zip") ? fileName.slice(0, -4) : fileName;
  return `${withoutExtension}-${suffix}.zip`;
}

async function writeVaultBytes(app: App, relativePath: string, bytes: Uint8Array): Promise<void> {
  const normalized = normalizePath(relativePath);
  await ensureVaultFolder(app, parentDirectory(normalized));
  const existing = app.vault.getAbstractFileByPath(normalized);
  if (existing instanceof TFolder) throw new Error("El destino es una carpeta.");
  const data = toArrayBuffer(bytes);
  if (existing instanceof TFile) {
    await app.vault.modifyBinary(existing, data);
    return;
  }
  await app.vault.createBinary(normalized, data);
}

function refuseSourceOverwrite(app: App, absolutePath: string, sourcePaths: readonly string[]): void {
  const base = vaultBasePath(app);
  if (!base) return;
  for (const source of sourcePaths) {
    if (sameFile(resolveFromBase(base, source), absolutePath)) {
      throw new Error("El destino coincide con una nota exportada. Elige otro nombre o carpeta.");
    }
  }
}

function suggestedZipPath(app: App, exportFolder: string, folderName: string): string {
  const name = zipFileName(folderName);
  const base = vaultBasePath(app);
  if (!base) return name;
  const folder = exportFolder.trim() ? normalizeVaultPath(exportFolder) : "";
  if (folder === null) return name;
  const root = base.replace(/[\\/]+$/, "");
  return folder ? `${root}/${folder}/${name}` : `${root}/${name}`;
}

function vaultZipPath(folder: string, folderName: string): string | null {
  const name = zipFileName(folderName);
  const directory = folder.trim() ? normalizeVaultPath(folder) : "";
  if (directory === null) return null;
  return directory ? `${directory}/${name}` : name;
}

function ensureZipExtension(filePath: string): string {
  return filePath.toLowerCase().endsWith(".zip") ? filePath : `${filePath}.zip`;
}

function joinPath(directory: string, name: string): string {
  if (!directory) return name;
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  return `${directory.replace(/[\\/]+$/, "")}${separator}${name}`;
}

function sameFile(left: string, right: string): boolean {
  const normalize = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
  return normalize(left) === normalize(right);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function showZipSummary(settings: PluginSettings, path: string, notes: readonly ConvertedNote[]): void {
  if (!settings.showSummaryNotice) {
    new Notice(`Se ha guardado el archivo:\n${path}`);
    return;
  }
  const errors = notes.reduce((sum, note) => sum + note.summary.errors.length, 0);
  const timeout = errors > 0 ? 10_000 : 6_000;
  new Notice(`Se ha guardado el archivo:\n${path}\n\nNotas: ${notes.length}\nErrores: ${errors}`, timeout);
}

function reportFailure(error: unknown, fallback: string): void {
  console.error("[self-contained-markdown-exporter]", error);
  const message = error instanceof Error && error.message ? error.message : fallback;
  new Notice(message);
}

function listMarkdown(folder: TFolder): TFile[] {
  const files: TFile[] = [];
  const walk = (current: TFolder) => {
    for (const child of current.children) {
      if (child instanceof TFolder) walk(child);
      else if (child instanceof TFile && child.extension.toLowerCase() === "md") files.push(child);
    }
  };
  walk(folder);
  files.sort((left, right) => left.path.localeCompare(right.path, "en"));
  return files;
}

function resolveFolder(app: App, folderPath: string): TFolder | null {
  const normalized = normalizeVaultPath(folderPath);
  if (normalized === null) return null;
  if (!normalized) return app.vault.getRoot();
  const file = app.vault.getAbstractFileByPath(normalizePath(normalized));
  return file instanceof TFolder ? file : null;
}

function electronDialog(): ElectronDialog | null {
  if (Platform.isDesktop) {
    try {
      const electron = require("electron") as ElectronModule;
      return electron.dialog ?? electron.remote?.dialog ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

function desktopFileSystem(): DesktopFileSystem | null {
  if (Platform.isDesktop) {
    try {
      return require("fs") as DesktopFileSystem;
    } catch {
      return null;
    }
  }
  return null;
}

class FolderExportModal extends Modal {
  private folderPath: string;
  private layout: ZipLayout;
  private names: ZipFileNames;
  private notes: TFile[] = [];
  private readonly checked = new Set<string>();
  private listEl: HTMLElement | null = null;
  private renderedKey = "\u0000";
  private settled = false;

  constructor(
    app: App,
    private readonly host: FolderExportHost,
    initialFolder: string,
    private readonly onResult: (result: FolderExportRequest | null) => void,
  ) {
    super(app);
    this.folderPath = initialFolder;
    this.layout = host.settings.zipLayout;
    this.names = host.settings.zipFileNames;
  }

  override onOpen(): void {
    this.titleEl.setText("Exportar carpeta");
    const { contentEl } = this;
    contentEl.createEl("p", {
      text: "Se exportan las notas Markdown marcadas, con las imágenes locales incrustadas. Las notas del vault no se modifican.",
    });

    new Setting(contentEl)
      .setName("Carpeta")
      .setDesc("Ruta dentro del vault. Vacía para la raíz.")
      .addText((text) => {
        text.setPlaceholder("carpeta").setValue(this.folderPath).onChange((value) => {
          this.folderPath = value;
          this.renderNotes();
        });
      });

    new Setting(contentEl)
      .setName("Estructura del zip")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("tree", "Conservar subcarpetas")
          .addOption("flat", "Aplanar en la raíz")
          .setValue(this.layout)
          .onChange((value) => {
            this.layout = value === "flat" ? "flat" : "tree";
            this.host.settings.zipLayout = this.layout;
            void this.host.saveSettings();
          });
      });

    new Setting(contentEl)
      .setName("Nombres dentro del zip")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("original", "Nombre original")
          .addOption("pattern", "Patrón del nombre de archivo")
          .setValue(this.names)
          .onChange((value) => {
            this.names = value === "pattern" ? "pattern" : "original";
            this.host.settings.zipFileNames = this.names;
            void this.host.saveSettings();
          });
      });

    const toggles = new Setting(contentEl);
    toggles.addButton((button) => {
      button.setButtonText("Marcar todas").onClick(() => {
        this.setAll(true);
      });
    });
    toggles.addButton((button) => {
      button.setButtonText("Desmarcar todas").onClick(() => {
        this.setAll(false);
      });
    });

    this.listEl = contentEl.createDiv();
    this.renderNotes();

    new Setting(contentEl)
      .addButton((button) => {
        button.setButtonText("Exportar").setCta().onClick(() => {
          this.confirm();
        });
      })
      .addButton((button) => {
        button.setButtonText("Cancelar").onClick(() => {
          this.close();
        });
      });
  }

  override onClose(): void {
    this.contentEl.empty();
    if (this.settled) return;
    this.settled = true;
    this.onResult(null);
  }

  private renderNotes(): void {
    const list = this.listEl;
    if (!list) return;
    const key = normalizeVaultPath(this.folderPath) ?? "invalid";
    if (key === this.renderedKey) return;
    this.renderedKey = key;
    list.empty();
    this.notes = [];
    this.checked.clear();

    const folder = resolveFolder(this.app, this.folderPath);
    if (!folder) {
      list.createEl("p", { text: "Esa carpeta no está en el vault." });
      return;
    }

    this.notes = listMarkdown(folder);
    if (this.notes.length === 0) {
      list.createEl("p", { text: "Esta carpeta no tiene notas Markdown." });
      return;
    }

    const root = folder.path === "/" ? "" : folder.path;
    for (const file of this.notes) {
      this.checked.add(file.path);
      const row = list.createDiv();
      const label = row.createEl("label");
      const box = label.createEl("input");
      box.type = "checkbox";
      box.checked = true;
      box.addEventListener("change", () => {
        if (box.checked) this.checked.add(file.path);
        else this.checked.delete(file.path);
      });
      const relative = root && file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path;
      label.createSpan({ text: relative });
    }
  }

  private setAll(selected: boolean): void {
    if (selected) {
      for (const file of this.notes) this.checked.add(file.path);
    } else {
      this.checked.clear();
    }
    for (const input of Array.from(this.listEl?.querySelectorAll("input") ?? [])) {
      input.checked = selected;
    }
  }

  private confirm(): void {
    const folder = resolveFolder(this.app, this.folderPath);
    if (!folder) {
      new Notice("Esa carpeta no está en el vault.");
      return;
    }
    const selected = this.notes.filter((file) => this.checked.has(file.path));
    if (selected.length === 0) {
      new Notice("No hay notas Markdown seleccionadas.");
      return;
    }

    const rootFolder = folder.path === "/" ? "" : folder.path;
    this.finish({
      rootFolder,
      folderName: rootFolder ? folder.name : this.app.vault.getName(),
      notes: selected.map((file) => ({ path: file.path, basename: file.basename })),
      layout: this.layout,
      names: this.names,
    });
  }

  private finish(result: FolderExportRequest): void {
    if (this.settled) return;
    this.settled = true;
    this.onResult(result);
    this.close();
  }
}

class IssueReviewModal extends Modal {
  private settled = false;

  constructor(
    app: App,
    private readonly issues: readonly string[],
    private readonly onChoice: (proceed: boolean) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText("Algunas imágenes no se incrustan");
    const { contentEl } = this;
    contentEl.createEl("p", {
      text: "Esas notas se exportan igual y conservan la referencia original. Puedes cancelar, corregirlas y volver a exportar, o exportar igualmente. Una nota que no se ha podido leer no entra en el zip.",
    });

    const visible = this.issues.slice(0, VISIBLE_ISSUES);
    for (const issue of visible) contentEl.createEl("p", { text: issue });
    if (this.issues.length > visible.length) {
      contentEl.createEl("p", { text: `Otras incidencias: ${this.issues.length - visible.length}.` });
    }

    new Setting(contentEl)
      .addButton((button) => {
        button.setButtonText("Exportar igualmente").setCta().onClick(() => {
          this.finish(true);
        });
      })
      .addButton((button) => {
        button.setButtonText("Cancelar").onClick(() => {
          this.close();
        });
      });
  }

  override onClose(): void {
    this.contentEl.empty();
    if (this.settled) return;
    this.settled = true;
    this.onChoice(false);
  }

  private finish(proceed: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.onChoice(proceed);
    this.close();
  }
}
