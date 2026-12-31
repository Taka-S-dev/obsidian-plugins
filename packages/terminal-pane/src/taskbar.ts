// Popouts with a terminal on the Windows taskbar: a button of their own, with a small terminal badge.
// Windows puts the windows of one app under one button, which would also show the badge as Obsidian's.
interface NativeWindow {
  id: number;
  isDestroyed(): boolean;
  setOverlayIcon(image: unknown, description: string): void;
  setAppDetails(options: { appId: string }): void;
}

interface Electron {
  nativeImage: { createFromBitmap(data: Buffer, size: { width: number; height: number }): unknown };
  remote?: { getCurrentWindow(): NativeWindow };
}

/** What the taskbar groups windows by: Obsidian's own id, and the one for windows with a terminal. */
const OBSIDIAN_ID = "md.obsidian";
const TERMINAL_ID = "md.obsidian.terminal-pane";

const owners = new Map<number, Set<TaskbarBadge>>();

/** Native bitmap data is BGRA; no browser canvas or font is needed for this mark. */
function terminalBadge(): Buffer {
  const data = Buffer.alloc(16 * 16 * 4);
  const pixel = (x: number, y: number, white = false) => {
    const i = (y * 16 + x) * 4;
    data.set(white ? [255, 255, 255, 255] : [190, 104, 30, 255], i);
  };
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) pixel(x, y);
  for (let i = 0; i < 4; i++) {
    pixel(4 + i, 4 + i, true);
    pixel(4 + i, 10 - i, true);
  }
  for (let x = 9; x < 13; x++) pixel(x, 10, true);
  return data;
}

export class TaskbarBadge {
  private target: NativeWindow | undefined;

  update(el: HTMLElement): void {
    if (process.platform !== "win32") return;
    try {
      const win = el.ownerDocument.defaultView;
      const electron = (win as (Window & { require?: (name: string) => Electron }) | null)?.require?.("electron");
      const target = win && win !== window ? electron?.remote?.getCurrentWindow() : undefined;
      if (target?.id === this.target?.id) return;
      this.dispose();
      if (!target || !electron) return;
      // Split first: a badge set while the windows share a button stays on Obsidian's after the split.
      target.setAppDetails({ appId: TERMINAL_ID });
      target.setOverlayIcon(electron.nativeImage.createFromBitmap(terminalBadge(), { width: 16, height: 16 }), "Terminal Pane");
      this.target = target;
      const set = owners.get(target.id) ?? new Set<TaskbarBadge>();
      set.add(this);
      owners.set(target.id, set);
    } catch (error) {
      console.warn("Terminal Pane: could not update taskbar badge", error);
    }
  }

  dispose(): void {
    const target = this.target;
    this.target = undefined;
    if (!target) return;
    const set = owners.get(target.id);
    set?.delete(this);
    if (set?.size) return;
    owners.delete(target.id);
    try {
      if (target.isDestroyed()) return;
      target.setOverlayIcon(null, "");
      target.setAppDetails({ appId: OBSIDIAN_ID });
    } catch { /* The popout may already have closed. */ }
  }
}
