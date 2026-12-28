import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFontSize } from "../src/font-zoom.ts";

test("scrolling up grows the text and down shrinks it, one pixel a step", () => {
  assert.equal(nextFontSize(16, -100), 17);
  assert.equal(nextFontSize(16, 100), 15);
});

test("the size stays within 10 and 30", () => {
  assert.equal(nextFontSize(30, -100), 30);
  assert.equal(nextFontSize(10, 100), 10);
});
