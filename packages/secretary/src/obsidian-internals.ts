// Obsidian internals the plugin reads. They are not part of the public API, so they live here in
// one place and every use tolerates their absence.
import { TFile, type App, type WorkspaceLeaf } from "obsidian";

/** The leaf's tab in Obsidian's tab bar (or sidebar tab strip), or undefined if not available. */
export function tabHeaderEl(leaf: WorkspaceLeaf): HTMLElement | undefined {
  const el = (leaf as unknown as { tabHeaderEl?: unknown }).tabHeaderEl;
  return el instanceof HTMLElement ? el : undefined;
}

/**
 * The Tasks plugin's own way to check a task off (its public API, version 1): it adds the done
 * date and, for a repeating task, the next one's line above or below, as its settings say.
 * Undefined when the plugin is not installed or enabled.
 */
export function tasksToggle(app: App): ((line: string, path: string) => string) | undefined {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
  const api = (plugins?.["obsidian-tasks-plugin"] as { apiV1?: { executeToggleTaskDoneCommand?: unknown } } | undefined)?.apiV1;
  const toggle = api?.executeToggleTaskDoneCommand;
  return typeof toggle === "function" ? (line, path) => String(toggle.call(api, line, path)) : undefined;
}

/**
 * Templater's way to make a note from a template, running the template's code as its own command
 * does. Undefined when the plugin is not installed or enabled.
 */
export function templaterCreate(app: App): ((template: TFile, folder?: string, name?: string) => Promise<TFile | undefined>) | undefined {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
  const t = (plugins?.["templater-obsidian"] as { templater?: { create_new_note_from_template?: unknown } } | undefined)?.templater;
  const create = t?.create_new_note_from_template;
  if (typeof create !== "function") return undefined;
  return async (template, folder, name) => {
    const made = (await create.call(t, template, folder, name, false)) as unknown;
    return made instanceof TFile ? made : undefined;
  };
}

/**
 * Files dragged from Obsidian's own file list: they carry no File objects, only Obsidian's record
 * of what is being dragged. Empty when nothing from the vault is being dragged.
 */
export function draggedVaultFiles(app: App): TFile[] {
  const d = (app as unknown as { dragManager?: { draggable?: { type?: string; file?: unknown; files?: unknown } } }).dragManager?.draggable;
  if (!d) return [];
  const list = d.type === "file" ? [d.file] : d.type === "files" && Array.isArray(d.files) ? d.files : [];
  return list.filter((f): f is TFile => f instanceof TFile);
}

/** Where a dropped or picked file is on disk; empty for a pasted image, which has no path. */
export function diskPathOf(file: File): string {
  try {
    const electron = require("electron") as { webUtils?: { getPathForFile(f: File): string } };
    const path = electron.webUtils?.getPathForFile(file);
    if (path) return path;
  } catch {
    // Not in Electron, or too old for webUtils: older ones put the path on the File.
  }
  return (file as unknown as { path?: string }).path ?? "";
}

/**
 * Runs `show` with Obsidian's main window as the one notices and modals go to. Obsidian puts them
 * in `activeWindow`, the window last focused, so an alert would otherwise come up in a popout
 * window being worked in (and shared on screen) rather than in the main one. Both values are set
 * back at once; if Obsidian stops reading them, things show where they did before.
 */
export function inMainWindow<T>(show: () => T): T {
  const w = window as unknown as { activeWindow: Window; activeDocument: Document };
  const prevWindow = w.activeWindow;
  const prevDocument = w.activeDocument;
  w.activeWindow = window;
  w.activeDocument = document;
  try {
    return show();
  } finally {
    w.activeWindow = prevWindow;
    w.activeDocument = prevDocument;
  }
}

/** Whether a popout window, not the main one, is the window being worked in. */
export function workingInPopout(): boolean {
  const active = (window as unknown as { activeWindow?: Window }).activeWindow;
  return active !== undefined && active !== window;
}
