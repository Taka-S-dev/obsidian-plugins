import { test } from "node:test";
import assert from "node:assert/strict";
import { targetFor } from "../src/open.ts";

test("modifier keys win over the view's choice", () => {
  for (const openIn of ["here", "side", undefined]) {
    assert.equal(targetFor("tab", openIn), "tab");
    assert.equal(targetFor(true, openIn), "tab");
    assert.equal(targetFor("split", openIn), "side");
    assert.equal(targetFor("window", openIn), "window");
  }
});

test("a plain click follows the view's choice", () => {
  assert.equal(targetFor(false, "side"), "side");
  assert.equal(targetFor(false, "here"), "here");
});

test("a missing or unknown choice opens here", () => {
  assert.equal(targetFor(false, undefined), "here");
  assert.equal(targetFor(false, null), "here");
  assert.equal(targetFor(false, "split"), "here");
});
