import { test } from "node:test";
import assert from "node:assert/strict";
import { flashTaskbar, stopFlashing } from "../src/taskbar-attention.ts";

function windowFor(id: number) {
  const calls: boolean[] = [];
  const win = Object.assign(new EventTarget(), { electronWindow: { id, flashFrame: (flag: boolean) => calls.push(flag) } });
  return { win, calls, doc: { defaultView: win } as unknown as Document };
}

test("notifications and focus clearing stay in their own window", () => {
  const a = windowFor(1), b = windowFor(2);
  const one = {}, two = {};
  flashTaskbar(one, a.doc);
  flashTaskbar(two, b.doc);
  a.win.dispatchEvent(new Event("focus"));
  assert.deepEqual(a.calls, [true, false]);
  assert.deepEqual(b.calls, [true]);
  stopFlashing(two);
  assert.deepEqual(b.calls, [true, false]);
});

test("clearing one pane preserves another pending notification in the same window", () => {
  const a = windowFor(3);
  const one = {}, two = {};
  flashTaskbar(one, a.doc);
  flashTaskbar(two, a.doc);
  stopFlashing(one);
  assert.deepEqual(a.calls, [true, true]);
  stopFlashing(two);
  assert.deepEqual(a.calls, [true, true, false]);
});
