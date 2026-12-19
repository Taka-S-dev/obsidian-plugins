import { test } from "node:test";
import assert from "node:assert/strict";
import { BAD_NAME, formatValue, kindOf, normalize, parseInput, parseTsv, planPaste, replaceIn, suggest, tokenStart, toTsv } from "../src/edit.ts";

test("kindOf maps Obsidian's widgets and edits anything else as text", () => {
  assert.equal(kindOf("multitext"), "list");
  assert.equal(kindOf("aliases"), "list");
  assert.equal(kindOf("tags"), "tags");
  assert.equal(kindOf("number"), "number");
  assert.equal(kindOf("something-new"), "text");
  assert.equal(kindOf(undefined), "text");
});

test("empty input clears the cell", () => {
  for (const kind of ["text", "list", "tags", "number", "date", "datetime"] as const) {
    assert.deepEqual(parseInput("  ", kind), { ok: true, value: null }, kind);
  }
});

test("lists split on commas and line breaks, drop blanks and repeats; tags drop #", () => {
  assert.deepEqual(parseInput("a, b,,a\nc、d", "list"), { ok: true, value: ["a", "b", "c", "d"] });
  assert.deepEqual(parseInput("#stew, ##soup, #", "tags"), { ok: true, value: ["stew", "soup"] });
});

test("numbers accept thousands separators and refuse other text", () => {
  assert.deepEqual(parseInput("1,234.5", "number"), { ok: true, value: 1234.5 });
  assert.deepEqual(parseInput("abc", "number"), { ok: false, reason: "number" });
});

test("checkboxes accept common words and refuse others", () => {
  assert.deepEqual(parseInput("TRUE", "checkbox"), { ok: true, value: true });
  assert.deepEqual(parseInput("はい", "checkbox"), { ok: true, value: true });
  assert.deepEqual(parseInput("", "checkbox"), { ok: true, value: false });
  assert.deepEqual(parseInput("maybe", "checkbox"), { ok: false, reason: "checkbox" });
});

test("dates copied from a spreadsheet are stored with hyphens", () => {
  assert.deepEqual(parseInput("2026/1/5", "date"), { ok: true, value: "2026-01-05" });
  assert.deepEqual(parseInput("2026/12/19 09:30", "datetime"), { ok: true, value: "2026-12-19 09:30" });
  assert.deepEqual(parseInput("2026-12-19", "date"), { ok: true, value: "2026-12-19" });
});

test("text is trimmed and kept as is", () => {
  assert.deepEqual(parseInput("  miso ", "text"), { ok: true, value: "miso" });
});

test("formatValue writes lists with commas and empty values as nothing", () => {
  assert.equal(formatValue(["a", "b"]), "a, b");
  assert.equal(formatValue(null), "");
  assert.equal(formatValue(undefined), "");
  assert.equal(formatValue(3), "3");
  assert.equal(formatValue(false), "false");
  assert.equal(formatValue({ a: 1 }), '{"a":1}');
});

test("tab-separated text round-trips, quoting tabs, line breaks and quotes", () => {
  const grid = [["a", "b\tc"], ['say "hi"', "line1\nline2"], ["", "x"]];
  assert.deepEqual(parseTsv(toTsv(grid)), grid);
});

test("parseTsv reads spreadsheet output with CRLF and a trailing line break", () => {
  assert.deepEqual(parseTsv("a\tb\r\nc\td\r\n"), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseTsv("one"), [["one"]]);
  assert.deepEqual(parseTsv("a\t\tb"), [["a", "", "b"]]);
  assert.deepEqual(parseTsv(""), []);
});

test("normalize puts a range's corners in order", () => {
  assert.deepEqual(normalize({ r0: 3, c0: 2, r1: 1, c1: 0 }), { r0: 1, c0: 0, r1: 3, c1: 2 });
});

test("one copied cell fills the whole selection", () => {
  assert.deepEqual(planPaste([["x"]], { r0: 0, c0: 1, r1: 1, c1: 2 }, 10, 10), [
    { r: 0, c: 1, text: "x" },
    { r: 0, c: 2, text: "x" },
    { r: 1, c: 1, text: "x" },
    { r: 1, c: 2, text: "x" },
  ]);
});

test("a block goes in from the top-left and is cut at the table's edge", () => {
  assert.deepEqual(planPaste([["a", "b"], ["c", "d"]], { r0: 1, c0: 1, r1: 1, c1: 1 }, 2, 2), [{ r: 1, c: 1, text: "a" }]);
});

test("a block repeats when the selection is a whole multiple of it", () => {
  const out = planPaste([["a"], ["b"]], { r0: 0, c0: 0, r1: 3, c1: 0 }, 10, 10);
  assert.deepEqual(out.map((w) => w.text), ["a", "b", "a", "b"]);
  // Not a multiple: pasted once.
  assert.equal(planPaste([["a"], ["b"]], { r0: 0, c0: 0, r1: 2, c1: 0 }, 10, 10).length, 2);
});

test("names with characters that break files or links are refused", () => {
  assert.ok(BAD_NAME.test("a/b"));
  assert.ok(BAD_NAME.test("note#1"));
  assert.ok(BAD_NAME.test("[x]"));
  assert.ok(!BAD_NAME.test("鍋料理 白菜、豚肉"));
});

test("tokenStart finds the list item being typed", () => {
  assert.equal(tokenStart("de", false), 0);
  assert.equal(tokenStart("a, b, de", true), 6);
  assert.equal(tokenStart("a,de", true), 2);
  assert.equal(tokenStart("de", true), 0);
});

test("suggest puts values starting with the text before values containing it", () => {
  const values = ["vinegar", "soup", "sorbet", "Soup", "miso", "mochi"];
  assert.deepEqual(suggest(values, "so"), ["sorbet", "soup", "miso"]);
  assert.deepEqual(suggest(values, "m"), ["miso", "mochi"]);
  assert.deepEqual(suggest(values, ""), ["miso", "mochi", "sorbet", "soup", "vinegar"]);
});

test("suggest leaves out items already in the list and an exact lone match", () => {
  assert.deepEqual(suggest(["a", "b", "c"], "", ["B"]), ["a", "c"]);
  assert.deepEqual(suggest(["sorbet"], "sorbet"), []);
  assert.deepEqual(suggest(["soup", "soups"], "soup"), ["soup", "soups"]);
});

test("replaceIn replaces a single value and leaves others alone", () => {
  assert.deepEqual(replaceIn("stew", "stew", "soup", "text"), { changed: true, value: "soup" });
  assert.deepEqual(replaceIn("miso", "stew", "soup", "text"), { changed: false, value: "miso" });
  assert.deepEqual(replaceIn("stew", "stew", null, "text"), { changed: true, value: null });
  assert.deepEqual(replaceIn(3, "3", 4, "number"), { changed: true, value: 4 });
});

test("replaceIn fills empty cells only when replacing the blank value", () => {
  assert.deepEqual(replaceIn(null, "", "miso", "text"), { changed: true, value: "miso" });
  assert.deepEqual(replaceIn(undefined, "", "miso", "text"), { changed: true, value: "miso" });
  assert.deepEqual(replaceIn("x", "", "miso", "text"), { changed: false, value: "x" });
  assert.deepEqual(replaceIn([], "", ["a"], "list"), { changed: true, value: ["a"] });
});

test("replaceIn changes only the matching list item and merges repeats", () => {
  assert.deepEqual(replaceIn(["a", "b"], "a", ["c"], "list"), { changed: true, value: ["c", "b"] });
  assert.deepEqual(replaceIn(["a", "b"], "a", ["b"], "list"), { changed: true, value: ["b"] });
  assert.deepEqual(replaceIn(["a"], "a", null, "list"), { changed: true, value: null });
  assert.deepEqual(replaceIn(["a", "b"], "z", ["c"], "list"), { changed: false, value: ["a", "b"] });
});

test("replaceIn compares tags without their #", () => {
  assert.deepEqual(replaceIn(["Stew", "soup"], "#Stew", ["stew"], "tags"), { changed: true, value: ["stew", "soup"] });
  assert.deepEqual(replaceIn(["stew"], "#stew", ["stew"], "tags"), { changed: false, value: ["stew"] });
});
