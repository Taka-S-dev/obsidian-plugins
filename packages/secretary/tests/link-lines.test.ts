import { test } from "node:test";
import assert from "node:assert/strict";
import { linkFromInput, linksOf, nameOf, renamed, setLinks, withExtras } from "../src/link-lines.ts";
import { parseReminders } from "../src/reminders.ts";

const note = [
  "- [ ] 2026-12-16 10:00 Send the quote",
  "    Ask about the date.",
  "    - 🔗 [plan.xlsx](<file:///C:/work/plan.xlsx>)",
  "    - [ ] Check the prices",
  "        - 🔗 <https://example.com/sub>",
  "    - 📎 [[list.png]]",
  "- [ ] 2026-12-17 09:00 Next",
].join("\n");

test("links are the 🔗 lines right under the reminder, not its subtasks' ones", () => {
  assert.deepEqual(linksOf(note.split("\n"), 0), ["[plan.xlsx](<file:///C:/work/plan.xlsx>)"]);
  const r = parseReminders(note)[0];
  assert.deepEqual(r.links, ["[plan.xlsx](<file:///C:/work/plan.xlsx>)"]);
  assert.equal(r.notes, "Ask about the date.");
  assert.equal(r.subtasks.length, 1);
  assert.equal(r.attachments.length, 1);
});

test("replacing the links keeps them where they were, and the line endings", () => {
  const crlf = note.replace(/\n/g, "\r\n");
  const out = setLinks(crlf, 0, ["<https://a.example>", "[[Plan]]"])!;
  const lines = out.split("\r\n");
  assert.deepEqual(lines.slice(1, 5), ["    Ask about the date.", "    - 🔗 <https://a.example>", "    - 🔗 [[Plan]]", "    - [ ] Check the prices"]);
  assert.equal(lines[5], "        - 🔗 <https://example.com/sub>");
  assert.ok(!out.replace(/\r\n/g, "").includes("\n"));
  assert.deepEqual(linksOf(setLinks(out, 0, [])!.split("\n"), 0), []);
});

test("new links go right after the details, before subtasks", () => {
  const plain = "- [ ] 2026-12-16 10:00 A\n    detail\n    - [ ] sub";
  assert.equal(setLinks(plain, 0, ["<https://a.example>"]), "- [ ] 2026-12-16 10:00 A\n    detail\n    - 🔗 <https://a.example>\n    - [ ] sub");
  assert.equal(setLinks("- [ ] 2026-12-16 10:00 A", 0, ["[[N]]"]), "- [ ] 2026-12-16 10:00 A\n    - 🔗 [[N]]");
  assert.equal(setLinks("a", 2, []), null);
});

test("a new line is written with its details and links under it", () => {
  assert.equal(withExtras("- [ ] 2026-12-16 10:00 A", "x", ["[[N]]"]), "- [ ] 2026-12-16 10:00 A\n    x\n    - 🔗 [[N]]");
  assert.equal(withExtras("- [ ] A", "", [], ["- [ ] b", "- 📎 [[c.png]]"]), "- [ ] A\n    - [ ] b\n    - 📎 [[c.png]]");
  assert.equal(withExtras("- [ ] 2026-12-16 10:00 A", "", []), "- [ ] 2026-12-16 10:00 A");
});

test("a path or address typed in the links field becomes a link; other text does not", () => {
  const B = String.fromCharCode(92);
  assert.match(linkFromInput(`"C:${B}work${B}plan.xlsx"`) ?? "", /^\[.+\]\(<file:\/\/\/C:\/work\/plan\.xlsx>\)$/);
  assert.equal(linkFromInput("https://example.com/a"), "<https://example.com/a>");
  assert.equal(linkFromInput("[[Plan]]"), "[[Plan]]");
  assert.equal(linkFromInput("just words"), null);
  assert.equal(linkFromInput("see [[Plan]]"), null);
});

test("a link can be given a name, and the name taken off again", () => {
  const B = String.fromCharCode(92);
  const path = `[C:${B}${B}work${B}${B}plan.xlsx](<file:///C:/work/plan.xlsx>)`;
  assert.equal(nameOf(path), "");
  const named = renamed(path, "Price list [2026]");
  assert.equal(nameOf(named), "Price list [2026]");
  assert.match(named, /\(<file:\/\/\/C:\/work\/plan\.xlsx>\)$/);
  assert.equal(nameOf(renamed(named, "")), "");
  assert.match(renamed(named, ""), /\(<file:\/\/\/C:\/work\/plan\.xlsx>\)$/);

  const web = renamed("<https://example.com/a>", "Status");
  assert.equal(web, "[Status](<https://example.com/a>)");
  assert.equal(nameOf(web), "Status");
  assert.equal(renamed(web, " "), "<https://example.com/a>");

  assert.equal(renamed("[[Plan]]", "The plan"), "[[Plan|The plan]]");
  assert.equal(nameOf("[[Plan|The plan]]"), "The plan");
  assert.equal(nameOf("[[Plan]]"), "");
  assert.equal(renamed("[[Plan|The plan]]", ""), "[[Plan]]");
});
