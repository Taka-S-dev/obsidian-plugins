import { test } from "node:test";
import assert from "node:assert/strict";
import { formatValue, kindOf, parseInput, suggest, tokenStart, valueLike } from "../src/values.ts";

test("kindOf maps Obsidian's widgets and edits anything else as text", () => {
  assert.equal(kindOf("multitext"), "list");
  assert.equal(kindOf("tags"), "tags");
  assert.equal(kindOf("date"), "date");
  assert.equal(kindOf(undefined), "text");
});

test("parseInput stores lists, tags, numbers and empty values", () => {
  assert.deepEqual(parseInput("a, b, a", "list"), { ok: true, value: ["a", "b"] });
  assert.deepEqual(parseInput("#x, y", "tags"), { ok: true, value: ["x", "y"] });
  assert.deepEqual(parseInput("12", "number"), { ok: true, value: 12 });
  assert.deepEqual(parseInput("x", "number"), { ok: false, reason: "number" });
  assert.deepEqual(parseInput(" ", "text"), { ok: true, value: null });
  assert.deepEqual(parseInput("2026/1/5", "date"), { ok: true, value: "2026-01-05" });
});

test("formatValue writes lists with commas", () => {
  assert.equal(formatValue(["a", "b"]), "a, b");
  assert.equal(formatValue(null), "");
});

test("suggest ranks values starting with the text first and skips taken items", () => {
  assert.deepEqual(suggest(["sorbet", "soup", "miso"], "so"), ["sorbet", "soup", "miso"]);
  assert.deepEqual(suggest(["a", "b"], "", ["a"]), ["b"]);
  assert.equal(tokenStart("a, b", true), 3);
});

test("valueLike keeps the template value's type, and empty means no value", () => {
  assert.equal(valueLike("simmering", "simmering"), "simmering");
  assert.equal(valueLike("", "simmering"), null);
  assert.deepEqual(valueLike("a, b", ["x"]), ["a", "b"]);
  assert.equal(valueLike("3", 1), 3);
  assert.equal(valueLike("abc", 1), "abc");
  assert.equal(valueLike("true", false), true);
  assert.equal(valueLike("served", null), "served");
});
