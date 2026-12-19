import { test } from "node:test";
import assert from "node:assert/strict";
import { targetFor } from "../src/open.ts";

test("a plain click opens a new tab, never the overview's own", () => {
  assert.equal(targetFor(false), "tab");
});

test("modifier keys choose a tab, the side pane or a window", () => {
  assert.equal(targetFor("tab"), "tab");
  assert.equal(targetFor(true), "tab");
  assert.equal(targetFor("split"), "side");
  assert.equal(targetFor("window"), "window");
});
