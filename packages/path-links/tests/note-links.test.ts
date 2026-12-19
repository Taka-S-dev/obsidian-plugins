import { test } from "node:test";
import assert from "node:assert/strict";
import { extractLinks, findLinks, linkKey, linkTitle, matchSpans, type LinkedNote, type NoteLink } from "../src/note-links.ts";

test("extractLinks finds file and web links with their text and line", () => {
  const text = [
    "# Places",
    "- [Shared drive](<file://server/share/team>) and [Site](https://example.com/a)",
    "- [C\\:\\\\Users\\\\me](<file:///C:/Users/me>)",
    "- <https://example.com/b> then https://example.com/c.",
    "- [[A note]] and [doc](other.md) are not outside links",
  ].join("\n");
  assert.deepEqual(
    extractLinks(text).map(({ label, target, kind, line }) => ({ label, target, kind, line })),
    [
      { label: "Shared drive", target: "\\\\server\\share\\team", kind: "file", line: 1 },
      { label: "Site", target: "https://example.com/a", kind: "web", line: 1 },
      { label: "C:\\Users\\me", target: "C:\\Users\\me", kind: "file", line: 2 },
      { label: "https://example.com/b", target: "https://example.com/b", kind: "web", line: 3 },
      { label: "https://example.com/c", target: "https://example.com/c", kind: "web", line: 3 },
    ],
  );
});

test("extractLinks skips code blocks and does not count a link twice", () => {
  const text = ["```", "[x](https://example.com/in-code)", "```", "[y](<https://example.com/y>)"].join("\n");
  assert.deepEqual(extractLinks(text).map((l) => l.target), ["https://example.com/y"]);
});

test("extractLinks keeps the heading above and the words on the line", () => {
  const text = [
    "# Archive path",
    "[C\\:\\\\arch](<file:///C:/arch>)",
    "## Team",
    "- Reports: [\\\\\\srv\\share](<file://srv/share>)",
    "- [ ] https://example.com/x",
    "- Docs -> https://example.com/docs",
    "- 🔗 [\\\\\\srv\\y](<file://srv/y>)",
  ].join("\n");
  const links = extractLinks(text);
  // A mark alone before a link (🔗) is not taken as its name.
  assert.deepEqual(links.map((l) => [l.heading, l.context]), [["Archive path", ""], ["Team", "Reports"], ["Team", ""], ["Team", "Docs"], ["Team", ""]]);
  // A link shown as its path takes its name from the words beside it, else from the heading.
  assert.deepEqual(links.map(linkTitle), ["Archive path", "Reports", "Team", "Docs", "Team"]);
  const named: NoteLink = { label: "Site", target: "https://example.com", kind: "web", line: 0, heading: "Team", context: "", parent: "", more: "" };
  assert.equal(linkTitle(named), "Site");
});

test("a link listed under an item is named after that item", () => {
  const text = [
    "# Reminders",
    "- [ ] 2026-12-16 21:00 Choose the gifts",
    "\t- 🔗 [C\\:\\\\gifts](<file:///C:/gifts>)",
    "\t\t- [x](https://example.com/deeper)",
    "- [ ] Call the bank",
    "    - https://example.com/bank",
    "Plain text ends the list",
    "  - https://example.com/loose",
  ].join("\n");
  const links = extractLinks(text);
  assert.deepEqual(links.map((l) => l.parent), ["2026-12-16 21:00 Choose the gifts", "", "Call the bank", ""]);
  assert.deepEqual(links.map(linkTitle), ["2026-12-16 21:00 Choose the gifts", "x", "Call the bank", "Reminders"]);
  assert.deepEqual(findLinks([{ path: "r.md", name: "r", aliases: [], links }], "bank").map((f) => f.link.target), ["https://example.com/bank"]);
});

test("a link in a table is named after the row's first cell with words", () => {
  const text = [
    "# Places",
    "| Name | Where | Note |",
    "|---|---|---|",
    "| Archive | [C\\:\\\\arch](<file:///C:/arch>) | old papers |",
    "| | https://example.com/x | |",
  ].join("\n");
  const links = extractLinks(text);
  assert.deepEqual(links.map((l) => [l.context, l.more]), [["Archive", "old papers"], ["", ""]]);
  assert.deepEqual(links.map(linkTitle), ["Archive", "Places"]);
  // The other cells find it, without being shown.
  assert.deepEqual(findLinks([{ path: "p.md", name: "p", aliases: [], links }], "papers").map((f) => f.link.target), ["C:\\arch"]);
});

const link = (label: string, target: string, heading = ""): NoteLink =>
  ({ label, target, kind: target.startsWith("http") ? "web" : "file", line: 0, heading, context: "", parent: "", more: "" });
const notes: LinkedNote[] = [
  { path: "Work links.md", name: "Work links", aliases: ["Office"], links: [link("Expenses", "\\\\server\\share\\accounts"), link("Timesheet", "https://example.com/time")] },
  { path: "Notes 2026.md", name: "Notes 2026", aliases: [], links: [link("Shared", "\\\\server\\share\\work"), link("\\\\srv\\x", "\\\\srv\\x", "Archive path")] },
];

test("findLinks: a note found by its name brings all its links, first", () => {
  const found = findLinks(notes, "work");
  assert.deepEqual(found.map((f) => f.link.label), ["Expenses", "Timesheet", "Shared"]);
  // An alias finds the note as its name does.
  assert.deepEqual(findLinks(notes, "office").map((f) => f.link.label), ["Expenses", "Timesheet"]);
  // The heading above a link finds it too.
  assert.deepEqual(findLinks(notes, "archive").map((f) => f.link.target), ["\\\\srv\\x"]);
});

test("findLinks puts notes found by a link's name before those found only by a path", () => {
  const ranked: LinkedNote[] = [
    { path: "a.md", name: "a", aliases: [], links: [link("x", "C:\\reports\\x.pdf")] },
    { path: "b.md", name: "b", aliases: [], links: [link("Y", "c:\\y", "Reports")] },
    { path: "c.md", name: "c", aliases: [], links: [link("Monthly reports", "C:\\m"), link("z", "C:\\z")] },
  ];
  // c by the link's name, b by its heading, a only by the path.
  assert.deepEqual(findLinks(ranked, "reports").map((f) => f.note.name), ["c", "b", "a"]);
  // The note's name still comes first, and the words can be split across places.
  assert.deepEqual(findLinks([...ranked, { path: "Reports.md", name: "Reports", aliases: [], links: [link("q", "C:\\q")] }], "reports").map((f) => f.note.name), ["Reports", "c", "b", "a"]);
  assert.deepEqual(findLinks(ranked, "c monthly").map((f) => f.link.label), ["Monthly reports"]);
});

test("findLinks marks links found only in their path", () => {
  const plain: LinkedNote[] = [{ path: "n.md", name: "n", aliases: [], links: [link("Soup", "C:\\folder\\soup"), link("folder", "C:\\folder")] }];
  // Soup comes first in the note, but only its path has "fol", so folder goes before it.
  assert.deepEqual(findLinks(plain, "fol").map((f) => [f.link.label, f.byPath]), [["folder", false], ["Soup", true]]);
  // Nothing typed, or the note found by its name: nothing is found by its path alone.
  assert.deepEqual(findLinks(plain, "").map((f) => [f.link.label, f.byPath]), [["Soup", false], ["folder", false]]);
  assert.deepEqual(findLinks(plain, "n").map((f) => [f.link.label, f.byPath]), [["Soup", false], ["folder", false]]);
});

test("matchSpans marks every word typed, ignoring case, joining overlaps", () => {
  assert.deepEqual(matchSpans("C:\\Folder\\folder", ["fol"]), [[3, 6], [10, 13]]);
  assert.deepEqual(matchSpans("Monthly reports", ["month", "nthly", "rep"]), [[0, 7], [8, 11]]);
  assert.deepEqual(matchSpans("soup", []), []);
  assert.deepEqual(matchSpans("soup", ["x"]), []);
  // Lowercasing İ adds a letter, so nothing is marked rather than the wrong letters.
  assert.deepEqual(matchSpans("İstanbul", ["stan"]), []);
});

test("findLinks matches every word, in the link's text or target too", () => {
  assert.deepEqual(findLinks(notes, "share acc").map((f) => f.link.label), ["Expenses"]);
  assert.deepEqual(findLinks(notes, "TIME").map((f) => f.link.label), ["Timesheet"]);
  assert.equal(findLinks(notes, "").length, 4);
  assert.equal(findLinks(notes, "nothing").length, 0);
});

test("a link is keyed by its kind and target", () => {
  assert.equal(linkKey({ kind: "web", target: "https://example.com/time" }), "web:https://example.com/time");
});
