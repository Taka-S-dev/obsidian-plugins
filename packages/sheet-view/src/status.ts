import type { App } from "obsidian";

/**
 * The status bar text for the selected cells. Every sheet reports its own; the one in the active
 * pane is shown, and nothing when another pane is active. Shared by every sheet.
 */
export class SelectionStatus {
  private readonly texts = new Map<HTMLElement, string>();

  constructor(private readonly app: App, private readonly el: HTMLElement) {
    el.addClass("sheet-view-status");
    this.refresh();
  }

  /** Sets what a sheet, known by its root element, shows; null when there is nothing to show. */
  set(root: HTMLElement, text: string | null): void {
    if (text) this.texts.set(root, text);
    else this.texts.delete(root);
    this.refresh();
  }

  /** Shows the text of the sheet in the active pane. */
  refresh(): void {
    const pane = this.app.workspace.getMostRecentLeaf()?.view.containerEl;
    let text = "";
    for (const [root, t] of this.texts) if (pane?.contains(root)) text = t;
    this.el.setText(text);
    this.el.toggle(text !== "");
  }
}
