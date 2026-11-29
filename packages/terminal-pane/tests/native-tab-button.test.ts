import { test } from "node:test";
import assert from "node:assert/strict";
import { isTerminalTabGroup } from "../src/native-tab-button.ts";

test("plus creates terminals only in terminal popout groups", () => {
  assert.equal(isTerminalTabGroup(true, ["terminal-pane"]), true);
  assert.equal(isTerminalTabGroup(true, ["terminal-pane", "empty"]), true);
  assert.equal(isTerminalTabGroup(true, ["terminal-pane", "terminal-pane"]), true);
  assert.equal(isTerminalTabGroup(false, ["terminal-pane"]), false);
  assert.equal(isTerminalTabGroup(true, ["terminal-pane", "markdown"]), false);
  assert.equal(isTerminalTabGroup(true, ["terminal-pane", "canvas"]), false);
  assert.equal(isTerminalTabGroup(true, ["empty"]), false);
  assert.equal(isTerminalTabGroup(true, []), false);
});
