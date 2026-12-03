import { App, ButtonComponent, Modal } from "obsidian";

export interface ConfirmText {
  title: string;
  body: string;
  ok: string;
  cancel: string;
}

/** Asks before going on; Cancel is the default, and closing the dialog cancels too. */
class ConfirmModal extends Modal {
  private decided = false;

  constructor(app: App, private t: ConfirmText, private resolve: (ok: boolean) => void) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(this.t.title);
    this.contentEl.createEl("p", { text: this.t.body });
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    const cancel = new ButtonComponent(buttons).setButtonText(this.t.cancel).onClick(() => this.finish(false));
    new ButtonComponent(buttons).setButtonText(this.t.ok).setCta().onClick(() => this.finish(true));
    // Enter must not go on by accident.
    window.setTimeout(() => cancel.buttonEl.focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.decided) this.resolve(false);
  }

  private finish(ok: boolean): void {
    this.decided = true;
    this.resolve(ok);
    this.close();
  }
}

export function confirm(app: App, t: ConfirmText): Promise<boolean> {
  return new Promise((resolve) => new ConfirmModal(app, t, resolve).open());
}
