import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCss, classesOf, defaultSettings, depthClass, depthsOf, findHeadings, guidePositions, loadSettings, OFF_CLASS, offsets, suggestedLevels, withClass } from "../src/levels.ts";

test("headings are found by line, not in front matter or fenced code", () => {
  const text = [
    "---", // 0
    "# not a heading: front matter",
    "---",
    "# Soup", // 3
    "text",
    "```",
    "# a comment in code",
    "```",
    "## Stock", // 8
    "~~~~",
    "## still code, ``` does not close a tilde fence",
    "```",
    "~~~~",
    "###### Salt", // 13
    "####### seven is not a heading",
    "#hashtag",
    "   ### three spaces before is still one", // 16
    "#", // 17: empty heading
  ].join("\n");
  assert.deepEqual(findHeadings(text), [
    { line: 3, level: 1 },
    { line: 8, level: 2 },
    { line: 13, level: 6 },
    { line: 16, level: 3 },
    { line: 17, level: 1 },
  ]);
});

test("an unclosed front matter is ordinary text", () => {
  assert.deepEqual(findHeadings("---\n# Soup"), [{ line: 1, level: 1 }]);
});

test("text sits one step under its heading, the heading one step less", () => {
  const text = ["intro", "# Soup", "a", "## Stock", "b", "# Bread", "c"].join("\n");
  const depths = depthsOf(findHeadings(text), 7, false);
  assert.deepEqual(depths, [0, 0, 1, 1, 2, 0, 1]);
});

test("counting from the highest heading in the note", () => {
  const text = ["## Soup", "a", "### Stock", "b"].join("\n");
  assert.deepEqual(depthsOf(findHeadings(text), 4, true), [0, 1, 1, 2]);
  assert.deepEqual(depthsOf(findHeadings(text), 4, false), [1, 2, 2, 3]);
});

test("no headings, no indent", () => {
  assert.deepEqual(depthsOf([], 3, true), [0, 0, 0]);
});

test("depth classes stop at the deepest level", () => {
  assert.equal(depthClass(0), null);
  assert.equal(depthClass(2), "heading-levels-d2");
  assert.equal(depthClass(9), "heading-levels-d6");
});

test("saved settings are checked, and anything wrong is set back", () => {
  const s = loadSettings({ indents: [999, -5, "x", 30.4], fromTop: "yes", levels: { 1: { size: 1.6, weight: "bold", color: "custom", custom: "#ABCDEF", underline: "thin" }, 2: { size: 9, weight: "heavy", color: "red" } } });
  assert.deepEqual(s.indents, [80, 0, 24, 30, 24, 24]);
  assert.equal(s.fromTop, true);
  assert.deepEqual(s.levels[1], { size: 1.6, weight: "bold", color: "custom", custom: "#abcdef", underline: "thin" });
  assert.deepEqual(s.levels[2], defaultSettings().levels[2]);
  assert.deepEqual(loadSettings(null), defaultSettings());
});

test("with the theme's styles, only the indent is written", () => {
  const css = buildCss(defaultSettings());
  assert.match(css, /\.cm-content > \.heading-levels-d1 \{ position: relative; inset-inline-start: calc\(24px \* var\(--heading-levels-scale, 1\)\); width: calc\(100% - calc\(24px \* var\(--heading-levels-scale, 1\)\)\); \}/);
  assert.match(css, /\.markdown-preview-section:not\(\.markdown-embed \*\) > \.heading-levels-d6 \{ position: relative; padding-inline-start: calc\(144px \* var\(--heading-levels-scale, 1\)\); \}/);
  assert.doesNotMatch(css, /--h\d-/);
  assert.doesNotMatch(css, /border-bottom/);
  assert.ok(css.includes(`:not(.${OFF_CLASS})`));
});

test("each depth is moved by the steps above it added up", () => {
  const s = defaultSettings();
  s.indents = [30, 10, 0, 0, 0, 0];
  const css = buildCss(s);
  assert.match(css, /heading-levels-d1 \{ position: relative; inset-inline-start: calc\(30px \* var\(--heading-levels-scale, 1\)\);/);
  assert.match(css, /heading-levels-d2 \{ position: relative; padding-inline-start: calc\(40px \* var\(--heading-levels-scale, 1\)\); \}/);
  assert.match(css, /heading-levels-d6 \{ position: relative; padding-inline-start: calc\(40px \* var\(--heading-levels-scale, 1\)\); \}/);
});

test("chosen styles become Obsidian's heading variables, and underlines", () => {
  const s = defaultSettings();
  s.indents = [0, 0, 0, 0, 0, 0];
  s.levels = suggestedLevels();
  s.levels[3] = { ...s.levels[3], color: "custom", custom: "#112233" };
  const css = buildCss(s);
  assert.doesNotMatch(css, /inset-inline-start/);
  assert.match(css, /--h1-size: 1\.6em; --h1-weight: 700;/);
  assert.match(css, /--h3-color: #112233;/);
  assert.match(css, /--h5-color: var\(--text-muted\);/);
  assert.match(css, /h1 \{ padding-bottom: 0\.2em; border-bottom: 1px solid/);
  assert.match(css, /\.cm-line\.HyperMD-header-1 \{/);
  assert.doesNotMatch(css, /h2 \{ padding-bottom/);
});

test("each depth starts where the steps above it end", () => {
  assert.deepEqual(offsets([22, 14, 10, 10, 0, 0]), [0, 22, 36, 46, 56, 56, 56]);
});

test("guides sit a little into each step, and a step 0 wide has none", () => {
  assert.deepEqual(guidePositions([22, 14, 10, 10, 0, 0], 3), [6, 28, 41]);
  assert.deepEqual(guidePositions([22, 0, 4], 3), [6, 24]);
  assert.deepEqual(guidePositions([22, 14], 0), []);
});

test("guides are drawn only when on", () => {
  const s = defaultSettings();
  assert.match(buildCss(s), /heading-levels-d2::after \{ content: ""; .*background-position: calc\(6px \* var\(--heading-levels-scale, 1\)\) 0, calc\(30px \* var\(--heading-levels-scale, 1\)\) 0;/);
  s.guides = false;
  assert.doesNotMatch(buildCss(s), /::after/);
});

test("a note embedded in another is not indented inside its frame", () => {
  const css = buildCss(defaultSettings());
  assert.ok(css.includes(".markdown-preview-section:not(.markdown-embed *) > .heading-levels-d1"));
});

test("older settings without guides keep them on", () => {
  assert.equal(loadSettings({ indents: [10] }).guides, true);
  assert.equal(loadSettings({ guides: false }).guides, false);
});

test("with indenting off, nothing is moved, and heading styles stay", () => {
  const s = defaultSettings();
  s.indenting = false;
  s.levels = suggestedLevels();
  const css = buildCss(s);
  assert.doesNotMatch(css, /inset-inline-start|padding-inline-start|::after|--heading-levels-scale: 0\.5/);
  assert.match(css, /--h1-size: 1\.6em;/);
});

test("a phone or a narrow window halves every step, unless turned off", () => {
  const s = defaultSettings();
  assert.match(buildCss(s), /body\.is-phone \{ --heading-levels-scale: 0\.5; \}/);
  assert.match(buildCss(s), /@media \(max-width: 600px\) \{ body \{ --heading-levels-scale: 0\.5; \} \}/);
  s.narrowHalf = false;
  assert.doesNotMatch(buildCss(s), /--heading-levels-scale: 0\.5/);
});

test("the cssclasses property is read as a list or as one string", () => {
  assert.deepEqual(classesOf(["wide", " heading-levels-off "]), ["wide", "heading-levels-off"]);
  assert.deepEqual(classesOf("wide, dark  tidy"), ["wide", "dark", "tidy"]);
  assert.deepEqual(classesOf(undefined), []);
  assert.deepEqual(classesOf([1, null, "a"]), ["a"]);
});

test("turning a note off adds the class once, and on again takes it out", () => {
  assert.deepEqual(withClass(undefined, "heading-levels-off", true), ["heading-levels-off"]);
  assert.deepEqual(withClass(["wide", "heading-levels-off"], "heading-levels-off", true), ["wide", "heading-levels-off"]);
  assert.deepEqual(withClass("wide heading-levels-off", "heading-levels-off", false), ["wide"]);
  // With nothing left, the property goes rather than staying empty.
  assert.equal(withClass(["heading-levels-off"], "heading-levels-off", false), undefined);
});

test("older settings turn indenting and halving on", () => {
  const s = loadSettings({ indents: [10] });
  assert.equal(s.indenting, true);
  assert.equal(s.narrowHalf, true);
  assert.equal(loadSettings({ indenting: false }).indenting, false);
});
