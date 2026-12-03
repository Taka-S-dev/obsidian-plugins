// Where the alert shows when Obsidian has popout windows open.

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
