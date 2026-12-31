import { test } from "node:test";
import assert from "node:assert/strict";
import { TaskbarBadge } from "../src/taskbar.ts";

/** A window as the badge sees it, noting what is called on its native side. */
function fakeWindow(id: number) {
  const calls: string[] = [];
  const native = {
    id,
    isDestroyed: () => false,
    setOverlayIcon: (image: unknown) => calls.push(image ? "badge" : "no badge"),
    setAppDetails: ({ appId }: { appId: string }) => calls.push(appId),
  };
  const electron = { nativeImage: { createFromBitmap: () => ({}) }, remote: { getCurrentWindow: () => native } };
  const win = { require: () => electron };
  return { calls, win, el: { ownerDocument: { defaultView: win } } as unknown as HTMLElement };
}

const main = fakeWindow(1);
(globalThis as { window?: unknown }).window = main.win;
const skip = process.platform !== "win32";

test("a popout gets its own taskbar button before its badge, and goes back when the last terminal leaves", { skip }, () => {
  const popout = fakeWindow(2);
  const [a, b] = [new TaskbarBadge(), new TaskbarBadge()];
  a.update(popout.el);
  a.update(popout.el);
  assert.deepEqual(popout.calls, ["md.obsidian.terminal-pane", "badge"]);
  b.update(popout.el);
  popout.calls.length = 0;
  a.dispose();
  assert.deepEqual(popout.calls, []);
  b.update(main.el);
  assert.deepEqual(popout.calls, ["no badge", "md.obsidian"]);
});

test("the main window is left alone", { skip }, () => {
  new TaskbarBadge().update(main.el);
  assert.deepEqual(main.calls, []);
});
