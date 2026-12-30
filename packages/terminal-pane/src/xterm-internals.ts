// Parts of xterm.js outside its public API: the WebGL renderer's glyph atlas, and the window a
// terminal draws with. They live here in one place, and every lookup tolerates their absence.
import type { Terminal } from "@xterm/xterm";

interface Atlas {
  _tmpCanvas?: unknown;
  pages?: { canvas?: unknown }[];
}

interface Internals {
  _core?: {
    _coreBrowserService?: { window?: unknown };
    _renderService?: { _renderer?: { value?: { _charAtlas?: Atlas } }; _renderDebouncer?: { dispose?: () => void } };
  };
}

/**
 * Makes a terminal draw with the frames of the window its element is in now. xterm.js keeps using
 * those of the window it was opened in, which stop while that window is hidden, so a terminal
 * moved to a popout would take keys without showing them. Returns whether the window changed.
 */
export function followWindow(term: Terminal, parent: HTMLElement): boolean {
  const core = (term as unknown as Internals)._core;
  const used = core?._coreBrowserService?.window;
  if (!used || used === parent.ownerDocument.defaultView) return false;
  // A draw still queued in the old window would hold back every later one. Disposing the queue
  // only cancels that draw; the queue works on afterwards.
  core?._renderService?._renderDebouncer?.dispose?.();
  // On a terminal already open, this only switches the window.
  term.open(parent);
  term.refresh(0, term.rows - 1);
  return true;
}

/**
 * The 2D canvases of the WebGL renderer's glyph atlas: the one each new glyph is drawn on, and the
 * pages it is copied to before going to the GPU. The atlas is shared by every terminal with the
 * same font and colors.
 */
export function glyphCanvases(term: Terminal): HTMLCanvasElement[] {
  const atlas = (term as unknown as Internals)._core?._renderService?._renderer?.value?._charAtlas;
  if (!atlas) return [];
  return [atlas._tmpCanvas, ...(atlas.pages ?? []).map((page) => page.canvas)]
    .filter((canvas): canvas is HTMLCanvasElement => canvas instanceof HTMLCanvasElement);
}
