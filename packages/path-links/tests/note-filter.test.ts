import { test } from "node:test";
import assert from "node:assert/strict";
import { noteFilter } from "../src/note-filter.ts";

/** Lines, then each path with whether git check-ignore leaves it out (answers taken from git). */
const CASES: [string, [string, boolean][]][] = [
  ["Daily/\n", [["Daily/2026-12/2026-12-19.md", true], ["notes/Daily/x.md", true], ["Daily.md", false], ["a.md", false]]],
  ["*\n!*/\n!Knowledge/**\n", [["Knowledge/a.md", false], ["Knowledge/sub/b.md", false], ["Guides/c.md", true], ["root.md", true]]],
  // As in git, * also matches the files inside, so bringing back the folder alone is not enough.
  ["*\n!Knowledge/\n", [["Knowledge/a.md", true], ["root.md", true]]],
  // As in git, a file cannot be brought back from a folder left out as a whole.
  ["Knowledge/\n!Knowledge/keep.md\n", [["Knowledge/keep.md", true], ["Knowledge/x.md", true]]],
  ["Daily/*\n!Daily/keep.md\n", [["Daily/keep.md", false], ["Daily/x.md", true], ["Daily/sub/y.md", true]]],
  ["/Daily\n", [["Daily/a.md", true], ["x/Daily/a.md", false]]],
  ["**/drafts/**\n", [["a/drafts/b.md", true], ["drafts/c.md", true], ["a/b/drafts/c/d.md", true], ["drafts.md", false]]],
  ["a/**/b.md\n", [["a/b.md", true], ["a/x/y/b.md", true], ["c/a/b.md", false]]],
  ["*.excalidraw.md\n# comment\n\n\\#hash.md\n", [["Excalidraw/x.excalidraw.md", true], ["x.md", false], ["#hash.md", true], ["# comment", false]]],
  ["ab?.md\n[0-9]*.md\n", [["abc.md", true], ["abcd.md", false], ["9x.md", true], ["x9.md", false], ["d/1.md", true]]],
  ["手順/\n", [["手順/a.md", true], ["x/手順/b.md", true]]],
  ["trailing.md   \n", [["trailing.md", true]]],
];

test("noteFilter leaves out the same notes as git check-ignore", () => {
  for (const [lines, paths] of CASES) {
    const searched = noteFilter(lines);
    for (const [path, ignored] of paths) assert.equal(searched(path), !ignored, `${JSON.stringify(lines)} ${path}`);
  }
});

test("noteFilter searches everything when nothing is written, and survives broken lines", () => {
  assert.equal(noteFilter("")("a/b.md"), true);
  assert.equal(noteFilter("[\n\\\n!\n")("a/b.md"), true);
  assert.equal(noteFilter("Daily/")("/not-relative.md"), true);
});
