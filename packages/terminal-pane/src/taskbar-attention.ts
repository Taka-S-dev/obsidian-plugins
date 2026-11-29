interface FlashWindow {
  id: number;
  flashFrame(flag: boolean): void;
}

const pending = new Map<object, { target: FlashWindow; clear: () => void }>();

export function stopFlashing(pane: object): void {
  const entry = pending.get(pane);
  if (!entry) return;
  pending.delete(pane);
  entry.clear();
  if (![...pending.values()].some(other => other.target.id === entry.target.id)) {
    try { entry.target.flashFrame(false); } catch { /* Window already closed. */ }
  }
}

export function flashTaskbar(pane: object, doc: Document): void {
  const win = doc.defaultView;
  const target = (win as (Window & { electronWindow?: FlashWindow }) | null)?.electronWindow;
  if (!win || !target) return;
  stopFlashing(pane);
  const focus = () => {
    for (const [owner, entry] of pending) {
      if (entry.target.id === target.id) stopFlashing(owner);
    }
  };
  try {
    target.flashFrame(true);
    win.addEventListener("focus", focus);
    pending.set(pane, { target, clear: () => win.removeEventListener("focus", focus) });
  } catch { /* Native window unavailable or already closed. */ }
}
