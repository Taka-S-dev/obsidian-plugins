import type { App, PaneType, TFile, WorkspaceLeaf } from "obsidian";

/** View option: where a plain click on a note name opens it, "here" (the default) or "side". */
export const OPEN_IN_KEY = "openIn";

export type Target = "here" | "tab" | "side" | "window";

/**
 * Where a click on a note name opens the note. Modifier keys mean what they mean elsewhere in
 * Obsidian, except that Ctrl+Alt reuses the side pane rather than adding a split each time.
 * Without them the view's choice decides.
 */
export function targetFor(mod: PaneType | boolean, openIn: unknown): Target {
  if (mod === "window") return "window";
  if (mod === "split") return "side";
  if (mod) return "tab";
  return openIn === "side" ? "side" : "here";
}

/**
 * One pane beside the sheets that notes open in. It is made on first use and reused after, so
 * reading down a list does not pile up splits. Shared by every sheet.
 */
export class SidePane {
  private readonly app: App;
  private leaf: WorkspaceLeaf | null = null;

  constructor(app: App) {
    this.app = app;
  }

  /** Opens the file in the side pane, leaving the focus on the sheet. */
  async open(file: TFile, sheetLeaf: WorkspaceLeaf | null): Promise<void> {
    let leaf = this.reusable(sheetLeaf);
    if (!leaf) {
      leaf = sheetLeaf ? this.app.workspace.createLeafBySplit(sheetLeaf, "vertical") : this.app.workspace.getLeaf("split", "vertical");
      this.leaf = leaf;
    }
    await leaf.openFile(file, { active: false });
    // A new split takes the active state; give it back so arrow keys keep moving through the sheet.
    if (sheetLeaf && this.app.workspace.getMostRecentLeaf() !== sheetLeaf) this.app.workspace.setActiveLeaf(sheetLeaf, { focus: false });
  }

  /** The remembered pane, unless it was closed, pinned, or now holds the sheet itself. */
  private reusable(sheetLeaf: WorkspaceLeaf | null): WorkspaceLeaf | null {
    const leaf = this.leaf;
    if (!leaf || leaf === sheetLeaf) return null;
    let open = false;
    this.app.workspace.iterateAllLeaves((l) => {
      if (l === leaf) open = true;
    });
    if (!open || leaf.getViewState().pinned) return null;
    return leaf;
  }
}
