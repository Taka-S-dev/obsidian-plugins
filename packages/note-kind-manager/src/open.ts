import type { App, PaneType, TFile, WorkspaceLeaf } from "obsidian";

export type Target = "tab" | "side" | "window";

/**
 * Where a click in the overview opens a note. Never in the overview's own tab, so a plain click
 * opens a new tab. Ctrl+Alt reuses the side pane rather than adding a split each time, and the
 * other modifier keys mean what they mean elsewhere in Obsidian.
 */
export function targetFor(mod: PaneType | boolean): Target {
  if (mod === "window") return "window";
  if (mod === "split") return "side";
  return "tab";
}

/** One pane beside the overview that notes open in, made on first use and reused after. */
export class SidePane {
  private readonly app: App;
  private leaf: WorkspaceLeaf | null = null;

  constructor(app: App) {
    this.app = app;
  }

  /** Opens the file in the side pane, leaving the overview active. */
  async open(file: TFile, from: WorkspaceLeaf): Promise<void> {
    let leaf = this.reusable(from);
    if (!leaf) {
      leaf = this.app.workspace.createLeafBySplit(from, "vertical");
      this.leaf = leaf;
    }
    await leaf.openFile(file, { active: false });
    // A new split takes the active state; give it back so the overview keeps the keyboard.
    if (this.app.workspace.getMostRecentLeaf() !== from) this.app.workspace.setActiveLeaf(from, { focus: false });
  }

  /** The remembered pane, unless it was closed, pinned, or is the overview itself. */
  private reusable(from: WorkspaceLeaf): WorkspaceLeaf | null {
    const leaf = this.leaf;
    if (!leaf || leaf === from) return null;
    let open = false;
    this.app.workspace.iterateAllLeaves((l) => {
      if (l === leaf) open = true;
    });
    if (!open || leaf.getViewState().pinned) return null;
    return leaf;
  }
}
