import type { Plugin } from "obsidian";
import type { SessionContext } from "./session.ts";
import type { TerminalView } from "./view.ts";

/** Empty native tabs do not stop a terminal window being a terminal group. Notes do. */
export function isTerminalTabGroup(popout: boolean, types: readonly string[]): boolean {
  return popout && types.includes("terminal-pane") && types.every(t => t === "terminal-pane" || t === "empty");
}

type Tabs = { containerEl: HTMLElement; children: { view: { getViewType(): string } }[] };
type Target = { view: TerminalView; tabs: Tabs; label: HTMLElement; original: string | null };

/** Delegate the native plus button only in popout groups containing terminals and empty tabs. */
export function installTerminalTabButtons(plugin: Plugin & Pick<SessionContext, "settings" | "s">): void {
  const targets = new Map<Element, Target>();
  const documents = new Map<Document, () => void>();
  const restore = () => {
    for (const { label, original } of targets.values()) {
      if (original === null) label.removeAttribute("aria-label");
      else label.setAttribute("aria-label", original);
    }
    targets.clear();
  };
  const click = (event: MouseEvent) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const el = event.target as Element | null;
    const button = el?.closest?.(".workspace-tab-header-new-tab");
    const target = button && targets.get(button);
    if (!target || !isTerminalTabGroup(button.ownerDocument !== document, target.tabs.children.map(l => l.view.getViewType()))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void target.view.openTab(plugin.settings.defaultProfile).catch(error => console.error("Terminal Pane: could not open terminal tab", error));
  };
  const sync = () => {
    restore();
    const needed = new Set<Document>();
    for (const leaf of plugin.app.workspace.getLeavesOfType("terminal-pane")) {
      const tabs = leaf.parent as unknown as Tabs;
      const doc = tabs.containerEl.ownerDocument;
      if (!isTerminalTabGroup(doc !== document, tabs.children.map(l => l.view.getViewType()))) continue;
      const button = tabs.containerEl.querySelector(".workspace-tab-header-new-tab");
      if (!button || targets.has(button)) continue;
      const label = button.querySelector<HTMLElement>(".clickable-icon");
      if (!label) continue;
      targets.set(button, { view: leaf.view as TerminalView, tabs, label, original: label.getAttribute("aria-label") });
      label.setAttribute("aria-label", plugin.s.tabs.newTerminal);
      needed.add(doc);
    }
    for (const [doc, remove] of documents) {
      if (!needed.has(doc)) { remove(); documents.delete(doc); }
    }
    for (const doc of needed) {
      if (documents.has(doc)) continue;
      doc.addEventListener("click", click, true);
      documents.set(doc, () => doc.removeEventListener("click", click, true));
    }
  };
  plugin.registerEvent(plugin.app.workspace.on("layout-change", sync));
  plugin.registerEvent(plugin.app.workspace.on("active-leaf-change", sync));
  plugin.register(() => { restore(); for (const remove of documents.values()) remove(); documents.clear(); });
  sync();
}
