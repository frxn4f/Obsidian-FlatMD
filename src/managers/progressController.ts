import { Modal, type App } from "obsidian";

const PROGRESS_IMAGE_THRESHOLD = 8;

export class ProgressController {
  private modal: ProgressModal | null = null;
  private readonly abortController = new AbortController();
  private batch = false;
  private noteCompleted = 0;
  private noteTotal = 0;
  private imageCompleted = 0;
  private imageTotal = 0;

  constructor(private readonly app: App) {}

  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  update(progress: { completed: number; total: number }): Promise<void> {
    this.imageCompleted = progress.completed;
    this.imageTotal = progress.total;
    if (!this.batch && progress.total < PROGRESS_IMAGE_THRESHOLD) return Promise.resolve();
    return this.show(false);
  }

  updateNotes(completed: number, total: number): Promise<void> {
    this.batch = true;
    this.noteCompleted = completed;
    this.noteTotal = total;
    this.imageCompleted = 0;
    this.imageTotal = 0;
    return this.show(true);
  }

  close(): void {
    this.modal?.dismiss();
    this.modal = null;
  }

  private show(yieldAlways: boolean): Promise<void> {
    const justOpened = this.modal === null;
    if (!this.modal) {
      this.modal = new ProgressModal(this.app, () => this.abortController.abort());
      this.modal.open();
    }

    if (this.batch) {
      this.modal.setHeading("Procesando notas");
      const images =
        this.imageTotal > 0 ? ` Imágenes de esta nota: ${this.imageCompleted} de ${this.imageTotal}.` : "";
      this.modal.setStatus(`Notas procesadas: ${this.noteCompleted} de ${this.noteTotal}.${images}`);
    } else {
      this.modal.setStatus(`Imágenes procesadas: ${this.imageCompleted} de ${this.imageTotal}.`);
    }

    if (!justOpened && !yieldAlways) return Promise.resolve();

    // Let the dialog paint before the next file is read.
    // window.setTimeout follows the window that owns this call, including a popout.
    return new Promise((resolve) => {
      window.setTimeout(resolve, 0);
    });
  }
}

class ProgressModal extends Modal {
  private statusEl: HTMLElement | null = null;
  private dismissed = false;

  constructor(
    app: App,
    private readonly onCancel: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText("Procesando imágenes");
    this.statusEl = this.contentEl.createEl("p", { text: "Preparando la nota…" });
    this.contentEl.createEl("p", {
      text: "Puedes cancelar. En ese caso no se copia ni se guarda nada.",
    });

    const button = this.contentEl.createEl("button", { text: "Cancelar" });
    button.addEventListener("click", () => this.close());
  }

  override onClose(): void {
    const shouldCancel = !this.dismissed;
    this.dismissed = true;
    this.contentEl.empty();
    if (shouldCancel) this.onCancel();
  }

  setHeading(title: string): void {
    this.titleEl.setText(title);
  }

  setStatus(status: string): void {
    this.statusEl?.setText(status);
  }

  dismiss(): void {
    if (this.dismissed) return;
    this.dismissed = true;
    this.close();
  }
}
