import { test } from "node:test";
import assert from "node:assert/strict";
import { noteLines, notesOf, setNotes } from "../src/notes.ts";
import { parseReminders } from "../src/reminders.ts";

const note = [
  "# Reminders",
  "- [ ] 2026-12-16 10:00 Send the quote",
  "    Ask about the delivery date too.",
  "    [quote.xlsx](<file:///C:/work/quote.xlsx>)",
  "    - [ ] Check the prices",
  "    - 📎 [[list.png]]",
  "- [ ] 2026-12-17 09:00 Next",
].join("\n");

test("details are the plain lines right under the reminder", () => {
  const lines = note.split("\n");
  assert.equal(notesOf(lines, 1), "Ask about the delivery date too.\n[quote.xlsx](<file:///C:/work/quote.xlsx>)");
  assert.equal(notesOf(lines, 6), "");
});

test("details do not change how subtasks and attachments are read", () => {
  const r = parseReminders(note)[0];
  assert.equal(r.subtasks.length, 1);
  assert.equal(r.attachments.length, 1);
  assert.equal(r.notes, "Ask about the delivery date too.\n[quote.xlsx](<file:///C:/work/quote.xlsx>)");
});

test("a line under a list item that is not indented is not a detail", () => {
  assert.equal(notesOf(["- [ ] 2026-12-16 10:00 A", "Not mine"], 0), "");
  assert.equal(notesOf(["- [ ] 2026-12-16 10:00 A", "", "    After a blank line"], 0), "");
});

test("replacing the details keeps subtasks, attachments and line endings", () => {
  const crlf = note.replace(/\n/g, "\r\n");
  const out = setNotes(crlf, 1, "One\n\n  Two  ")!;
  assert.equal(
    out,
    [
      "# Reminders",
      "- [ ] 2026-12-16 10:00 Send the quote",
      "    One",
      "    Two",
      "    - [ ] Check the prices",
      "    - 📎 [[list.png]]",
      "- [ ] 2026-12-17 09:00 Next",
    ].join("\r\n"),
  );
  assert.equal(setNotes(out, 1, ""), crlf.replace("    Ask about the delivery date too.\r\n    [quote.xlsx](<file:///C:/work/quote.xlsx>)\r\n", ""));
});

test("details are indented as the lines under the reminder, or one level deeper", () => {
  assert.equal(setNotes("- [ ] 2026-12-16 10:00 A", 0, "x"), "- [ ] 2026-12-16 10:00 A\n    x");
  assert.equal(setNotes("\t- [ ] 2026-12-16 10:00 A\n\t\t- [ ] sub", 0, "x"), "\t- [ ] 2026-12-16 10:00 A\n\t\tx\n\t\t- [ ] sub");
  assert.equal(setNotes("a", 3, "x"), null);
});

test("a detail that Markdown would read as a list item, heading or quote stays text", () => {
  const lines = noteLines("- not a subtask\n1. not a list\n# not a heading\n> not a quote\nplain", "  ");
  assert.deepEqual(lines, ["  \\- not a subtask", "  1\\. not a list", "  \\# not a heading", "  \\> not a quote", "  plain"]);
  const all = ["- [ ] 2026-12-16 10:00 A", ...lines];
  assert.equal(notesOf(all, 0), "- not a subtask\n1. not a list\n# not a heading\n> not a quote\nplain");
  assert.equal(parseReminders(all.join("\n"))[0].subtasks.length, 0);
});
