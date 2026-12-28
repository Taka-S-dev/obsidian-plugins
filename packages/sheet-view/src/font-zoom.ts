import type { App } from "obsidian";

/** The note text size one Ctrl+scroll step leads to: 1px per step, kept within 10 to 30. */
export function nextFontSize(current: number, deltaY: number): number {
  return Math.min(30, Math.max(10, current + (deltaY < 0 ? 1 : -1)));
}

/** Undocumented App methods behind the "Quick font size adjustment" setting. */
interface FontSizeApp {
  getBaseFontSize(): number;
  setBaseFontSize(size: number): void;
}

function fontSizeApp(app: App): FontSizeApp | null {
  const a = app as unknown as Partial<FontSizeApp>;
  return typeof a.getBaseFontSize === "function" && typeof a.setBaseFontSize === "function" ? (a as FontSizeApp) : null;
}

/**
 * Ctrl+scroll over a view changes the note text size, as it does over a note, when the
 * "Quick font size adjustment" setting is on. Like a note, a Ctrl+scroll just after plain
 * scrolling is ignored, so a scroll still coasting does not change the size.
 */
export function zoomOnCtrlWheel(app: App, register: (cb: (evt: WheelEvent) => void) => void): void {
  let lastPlain = 0;
  register((evt) => {
    const vault = app.vault as unknown as { getConfig(key: string): unknown };
    if (evt.defaultPrevented || !vault.getConfig("baseFontSizeAction")) return;
    const now = Date.now();
    if (!evt.ctrlKey || lastPlain > now - 500) {
      lastPlain = now;
      return;
    }
    const fonts = fontSizeApp(app);
    if (!fonts || evt.deltaY === 0) return;
    fonts.setBaseFontSize(nextFontSize(fonts.getBaseFontSize(), evt.deltaY));
  });
}
