import { test } from "node:test";
import assert from "node:assert/strict";
import { attachmentLine, attachmentName, canvasFiles, filesToTrash, freePath, isImage, linkTarget, loadSince } from "../src/attachments.ts";
import { parseReminders, removeReminder } from "../src/reminders.ts";
import { addUnder } from "../src/tasks.ts";

const NOTE = [
  "# Reminders",
  "- [ ] 2026-12-20 10:00 Pick the gifts",
  "    - [ ] Compare the lists",
  "    - 📎 [[gift list.png]]",
  "    - 📎 [the order](Attachments/order%20form.pdf)",
  "- [ ] 2026-12-21 10:00 Water the plants",
  "",
].join("\r\n");

test("attachment lines under a reminder are read, and are not subtasks", () => {
  const [gifts, plants] = parseReminders(NOTE);
  assert.deepEqual(gifts.attachments.map((a) => [a.line, a.link, a.target]), [
    [3, "[[gift list.png]]", "gift list.png"],
    [4, "[the order](Attachments/order%20form.pdf)", "Attachments/order form.pdf"],
  ]);
  assert.deepEqual(gifts.subtasks.map((s) => s.body), ["Compare the lists"]);
  assert.deepEqual(plants.attachments, []);
  // Deleting the reminder takes them with it.
  assert.equal(removeReminder(NOTE, gifts)!.removed.length, 4);
});

test("an attachment is written under the reminder, indented like the rest", () => {
  const [gifts] = parseReminders(NOTE);
  const after = addUnder(NOTE, gifts.line, gifts.raw, attachmentLine("[[ribbon.jpg]]"))!;
  assert.equal(after.split("\r\n")[5], "    - 📎 [[ribbon.jpg]]");
  assert.equal(parseReminders(after)[0].attachments.length, 3);
});

test("link targets without heading or alias", () => {
  assert.equal(linkTarget("[[a/b.png|the picture]]"), "a/b.png");
  assert.equal(linkTarget("![[c.pdf#page=2]]"), "c.pdf");
  assert.equal(linkTarget("[x](<d e.png>)"), "d e.png");
  assert.equal(linkTarget("plain"), "plain");
  assert.ok(isImage("a/B.JPG") && !isImage("a.pdf"));
});

test("names that are safe in a vault, and free", () => {
  const now = new Date(2026, 11, 3, 9, 5, 7);
  assert.equal(attachmentName("image.png", now), "Clipboard 20261203090507.png");
  assert.equal(attachmentName("a:b?.pdf", now), "a-b-.pdf");
  const taken = new Set(["Att/x.png", "Att/x 1.png"]);
  assert.equal(freePath("Att", "x.png", (p) => taken.has(p)), "Att/x 2.png");
  assert.equal(freePath("", "y", () => false), "y");
});

test("an own file goes to the trash only after it has stayed unlinked for the grace time", () => {
  const since = new Map<string, number>();
  const owned = ["A/x.png", "A/y.png"];
  assert.deepEqual(filesToTrash(owned, new Set(["A/y.png"]), since, 0, 100), []);
  assert.deepEqual(filesToTrash(owned, new Set(["A/y.png"]), since, 50, 100), []);
  // Linked again meanwhile (Undo): the wait starts over.
  assert.deepEqual(filesToTrash(owned, new Set(["A/x.png", "A/y.png"]), since, 60, 100), []);
  assert.deepEqual(filesToTrash(owned, new Set(), since, 70, 100), []);
  assert.deepEqual(filesToTrash(owned, new Set(), since, 170, 100), ["A/x.png", "A/y.png"]);
  // A file not the plugin's own is never named.
  assert.deepEqual(filesToTrash([], new Set(), since, 999, 100), []);
});

test("files placed on a canvas, and the unlinked times kept in data.json", () => {
  const canvas = JSON.stringify({ nodes: [{ type: "file", file: "A/x.png" }, { type: "text", text: "hi" }, { type: "file", file: 3 }], edges: [] });
  assert.deepEqual(canvasFiles(canvas), ["A/x.png"]);
  assert.deepEqual(canvasFiles("{not json"), []);
  assert.deepEqual([...loadSince({ "A/x.png": 5, "A/y.png": "6", "B/z.png": 7 }, ["A/x.png", "A/y.png"])], [["A/x.png", 5]]);
  assert.deepEqual([...loadSince(null, ["A/x.png"])], []);
});
