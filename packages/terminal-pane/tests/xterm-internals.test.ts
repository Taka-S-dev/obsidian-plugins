import { test } from "node:test";
import assert from "node:assert/strict";
import type { Terminal } from "@xterm/xterm";
import { followWindow } from "../src/xterm-internals.ts";

/** A terminal opened in one window, noting what is called on it, and its element in another. */
function moved(from: object, to: object) {
  const calls: string[] = [];
  const service = { window: from };
  const term = {
    rows: 24,
    open: () => { calls.push("open"); service.window = to; },
    refresh: (start: number, end: number) => calls.push(`refresh ${start}-${end}`),
    _core: { _coreBrowserService: service, _renderService: { _renderDebouncer: { dispose: () => calls.push("cancel") } } },
  };
  const parent = { ownerDocument: { defaultView: to } };
  return { calls, term: term as unknown as Terminal, parent: parent as unknown as HTMLElement };
}

test("a terminal moved to another window cancels its queued draw, switches and redraws", () => {
  const { calls, term, parent } = moved({}, {});
  assert.equal(followWindow(term, parent), true);
  assert.deepEqual(calls, ["cancel", "open", "refresh 0-23"]);
  assert.equal(followWindow(term, parent), false);
  assert.equal(calls.length, 3);
});

test("a terminal still in its window, or without the internals, is left alone", () => {
  const win = {};
  const { calls, term, parent } = moved(win, win);
  assert.equal(followWindow(term, parent), false);
  assert.deepEqual(calls, []);
  assert.equal(followWindow({} as Terminal, parent), false);
});
