import { buildExportFileName, sanitizeFileName, suffixedFileName } from "./exportPaths.ts";
import type { ZipFileNames, ZipLayout } from "../types.ts";
import { normalizeVaultPath } from "../vaultPath.ts";

export interface ZipSourceNote {
  path: string;
  basename: string;
}

export interface ZipEntryPlan {
  sourcePath: string;
  entryName: string;
}

export interface ZipEntryOptions {
  rootFolder: string;
  layout: ZipLayout;
  names: ZipFileNames;
  pattern: string;
  now: Date;
}

export function planZipEntries(notes: readonly ZipSourceNote[], options: ZipEntryOptions): ZipEntryPlan[] {
  const used = new Set<string>();
  return [...notes]
    .sort((left, right) => left.path.localeCompare(right.path, "en"))
    .map((note) => {
      const entryName = claimEntryName(desiredEntryName(note, options), used);
      return { sourcePath: note.path, entryName };
    });
}

export function zipFileName(folderName: string): string {
  const withoutExtension = folderName.trim().replace(/\.zip$/i, "");
  const base = sanitizeFileName(withoutExtension) || "notas";
  return `${base}.zip`;
}

export function suffixedZipName(fileName: string, suffix: number): string {
  const normalized = zipFileName(fileName);
  return `${normalized.slice(0, -4)}-${suffix}.zip`;
}

export async function firstFreeZipName(
  fileName: string,
  exists: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const normalized = zipFileName(fileName);
  if (!(await exists(normalized))) return normalized;

  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = suffixedZipName(normalized, suffix);
    if (!(await exists(candidate))) return candidate;
  }

  throw new Error("No se encontró un nombre libre para el archivo.");
}

function desiredEntryName(note: ZipSourceNote, options: ZipEntryOptions): string {
  const relative = relativeNotePath(note.path, options.rootFolder);
  const slash = relative.lastIndexOf("/");
  const directory = slash >= 0 ? relative.slice(0, slash) : "";
  const originalFile = slash >= 0 ? relative.slice(slash + 1) : relative;
  const fileName =
    options.names === "pattern" ? buildExportFileName(options.pattern, note.basename, options.now) : originalFile;
  if (options.layout === "flat" || !directory) return fileName;
  return `${directory}/${fileName}`;
}

function relativeNotePath(notePath: string, rootFolder: string): string {
  const note = normalizeVaultPath(notePath);
  const root = normalizeVaultPath(rootFolder);
  if (!note) return notePath;
  if (!root) return note;
  if (note === root) return note.split("/").pop() ?? note;
  const prefix = `${root}/`;
  if (note.startsWith(prefix)) return note.slice(prefix.length);
  return note;
}

function claimEntryName(desired: string, used: Set<string>): string {
  if (take(desired, used)) return desired;

  const slash = desired.lastIndexOf("/");
  const directory = slash >= 0 ? desired.slice(0, slash) : "";
  const fileName = slash >= 0 ? desired.slice(slash + 1) : desired;

  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const nextFile = suffixedFileName(fileName, suffix);
    const candidate = directory ? `${directory}/${nextFile}` : nextFile;
    if (take(candidate, used)) return candidate;
  }

  throw new Error("No se encontró un nombre libre dentro del zip.");
}

function take(name: string, used: Set<string>): boolean {
  const key = name.toLowerCase();
  if (used.has(key)) return false;
  used.add(key);
  return true;
}
