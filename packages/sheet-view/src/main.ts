import { getLanguage, Plugin, type BasesAllOptions } from "obsidian";
import { History } from "./grid.ts";
import { stringsFor } from "./i18n.ts";
import { OPEN_IN_KEY, SidePane } from "./open.ts";
import { SelectionStatus } from "./status.ts";
import { SheetView, SUGGEST_KEY, VIEW_TYPE } from "./view.ts";

/** Adds the sheet to the view types a base can show. */
export default class SheetViewPlugin extends Plugin {
  onload(): void {
    const s = stringsFor(getLanguage());
    // Shared by every sheet, so Ctrl+Z still undoes an edit after switching views.
    const history = new History(this.app);
    // Shared too, so every sheet opens notes in the same side pane.
    const sidePane = new SidePane(this.app);
    // Count, sum and average of the selected cells, in the status bar as in a spreadsheet.
    const status = new SelectionStatus(this.app, this.addStatusBarItem());
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => status.refresh()));
    // From the command palette, or a hotkey of one's own, the last table edit can be undone
    // with the focus anywhere.
    this.addCommand({ id: "undo", name: s.cmdUndo, callback: () => void history.step(false, s) });
    this.addCommand({ id: "redo", name: s.cmdRedo, callback: () => void history.step(true, s) });
    // Returns false when the Bases core plugin is off; there is nothing to add then.
    this.registerBasesView(VIEW_TYPE, {
      name: s.viewName,
      icon: "table-properties",
      factory: (controller, containerEl) => new SheetView(controller, containerEl, s, history, sidePane, status),
      options: (): BasesAllOptions[] => [
        {
          type: "dropdown",
          key: SUGGEST_KEY,
          displayName: s.suggestFrom,
          default: "base",
          options: { base: s.suggestFromBase, vault: s.suggestFromVault },
        },
        {
          type: "dropdown",
          key: OPEN_IN_KEY,
          displayName: s.openIn,
          default: "here",
          options: { here: s.openInHere, side: s.openInSide },
        },
      ],
    });
  }
}
