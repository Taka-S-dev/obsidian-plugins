import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../src/checks.ts";
import { STRINGS } from "../src/i18n.ts";
import { addSubtask, classifyDue, parseDueTasks, plainLinks, progress, reminderTextFor, removeBlock, uncheckTask } from "../src/tasks.ts";

const note = [
  "# ToDo",
  "- [ ] Renew the passport 📅 2026-11-19",
  "- [/] Review the contract ⏫ 📅 2026-11-20",
  "- [x] Book the room 📅 2026-11-18 ✅ 2026-11-18",
  "- [-] Cancelled call 📅 2026-11-18",
  "  * [ ] Nested item 🔁 every week 📅 2026-11-21",
  "1. [ ] Numbered item 📅️ 2026-11-22",
  "- [ ] No due date",
  "- [ ] Scheduled only ⏳ 2026-11-19",
  "- [ ] Impossible date 📅 2026-02-30",
  "Plain line 📅 2026-11-19",
  "- [ ] 📅 2026-11-19",
].join("\r\n");

test("open tasks with a due date are read; done, cancelled and invalid ones are not", () => {
  const tasks = parseDueTasks(note, "ToDo.md");
  assert.deepEqual(
    tasks.map((t) => [t.line, t.text, t.due]),
    [
      [1, "Renew the passport", "2026-11-19"],
      [2, "Review the contract", "2026-11-20"],
      [5, "Nested item", "2026-11-21"],
      [6, "Numbered item", "2026-11-22"],
      [11, "📅 2026-11-19", "2026-11-19"],
    ],
  );
  assert.ok(tasks.every((t) => t.path === "ToDo.md"));
});

test("a note without a due date is skipped", () => {
  assert.deepEqual(parseDueTasks("- [ ] a\n- [ ] b ⏳ 2026-11-19", "a.md"), []);
});

test("tasks are split into overdue, today and tomorrow by local date", () => {
  const tasks = parseDueTasks(note, "ToDo.md");
  const due = classifyDue(tasks, new Date(2026, 10, 20, 23, 59));
  assert.deepEqual(due.overdue.map((t) => t.text), ["📅 2026-11-19", "Renew the passport"]);
  assert.deepEqual(due.today.map((t) => t.text), ["Review the contract"]);
  assert.deepEqual(due.tomorrow.map((t) => t.text), ["Nested item"]);
});

test("tomorrow crosses the end of a month", () => {
  const due = classifyDue(parseDueTasks("- [ ] x 📅 2026-12-01", "a.md"), new Date(2026, 10, 30, 9, 0));
  assert.equal(due.tomorrow.length, 1);
});

test("tasks due after tomorrow are kept apart, soonest first", () => {
  const lines = ["- [ ] c 📅 2027-01-05", "- [ ] a 📅 2026-11-27", "- [ ] b 📅 2026-11-26"].join("\n");
  const due = classifyDue(parseDueTasks(lines, "a.md"), new Date(2026, 10, 25, 9, 0));
  assert.deepEqual(due.tomorrow.map((t) => t.text), ["b"]);
  assert.deepEqual(due.later.map((t) => t.text), ["a", "c"]);
});

const snap = (dueTasks: ReturnType<typeof parseDueTasks> | null, now = new Date(2026, 10, 20, 12, 0)) => ({
  now,
  inbox: [],
  reminders: null,
  bulletins: [],
  rejected: [],
  dueTasks,
});

test("due tasks show in the status bar and alert once per summary time", () => {
  const s = STRINGS.en;
  const r = evaluate(snap(parseDueTasks(note, "ToDo.md")), "09:00", s);
  assert.equal(r.status, "Overdue 2 · Due today 1");
  const alert = r.alerts.find((a) => a.key === "due@09:00");
  assert.ok(alert);
  assert.equal(alert.title, "Due: 2 overdue, 1 today, 1 tomorrow");
  assert.equal(alert.body.split("\n")[0], "2026-11-19 📅 2026-11-19");
  assert.ok(r.details.includes("Overdue (2)"));
});

test("only tomorrow: listed and announced, but not in the status bar", () => {
  const s = STRINGS.ja;
  const r = evaluate(snap(parseDueTasks("- [ ] 準備 📅 2026-11-21", "a.md")), "16:30", s);
  assert.equal(r.status, s.status.clear);
  assert.equal(r.alerts[0].title, "期限: 明日 1 件");
  assert.deepEqual(r.details, ["明日が期限 (1)", "・2026-11-21 準備"]);
});

test("before the first summary time and with the check off, nothing is announced", () => {
  const s = STRINGS.en;
  assert.deepEqual(evaluate(snap(parseDueTasks(note, "ToDo.md")), null, s).alerts, []);
  const off = evaluate(snap(null), "09:00", s);
  assert.equal(off.status, s.status.clear);
  assert.deepEqual(off.alerts, []);
});

test("links in a task are listed as the words Obsidian shows", () => {
  const lines = [
    "- [ ] [Call the bank](https://example.com/a_(b)) 📅 2026-11-19",
    "- [/] [Fix \\[draft\\] title](app://open?id=1a2b-3c) 📅 2026-11-19",
    "- [ ] [Fix [draft] title](https://example.com) 📅 2026-11-19",
    "- [ ] Read [[Meeting notes]] and [[Plan#Budget|the budget]] 📅 2026-11-19",
    "- [ ] Check [[Plan#Risks]] ![[chart.png]] 📅 2026-11-19",
    "- [ ] [](https://example.com) 📅 2026-11-19",
  ].join("\n");
  assert.deepEqual(
    parseDueTasks(lines, "a.md").map((t) => t.text),
    [
      "Call the bank",
      "Fix [draft] title",
      "Fix [draft] title",
      "Read Meeting notes and the budget",
      "Check Plan > Risks chart.png",
      // nothing would be left, so the line stays as written
      "[](https://example.com)",
    ],
  );
});

test("text without links, and brackets that are not links, are left alone", () => {
  assert.equal(plainLinks("Buy milk [urgent] (today)"), "Buy milk [urgent] (today)");
  assert.equal(plainLinks("See [[#Heading]]"), "See Heading");
  assert.equal(plainLinks('[Spec](<C:/My Docs/spec.md> "title")'), "Spec");
});

test("task lines indented under a due task are its subtasks, up to the next line not indented more", () => {
  const text = [
    "- [ ] Get ready for the trip 📅 2026-12-10",
    "    - [x] Book the room",
    "    - [ ] Buy the tickets",
    "\t\t- [ ] Pick the seats",
    "",
    "    - a note, not a task",
    "    - [-] Cancelled step",
    "    - [ ] [Pack](https://example.com)",
    "- [ ] Next task",
    "    - [ ] Not under the trip",
  ].join("\r\n");
  const [trip] = parseDueTasks(text, "Trip.md");
  assert.deepEqual(
    trip.subtasks.map((s) => [s.line, s.body, s.done, s.depth]),
    [
      [1, "Book the room", true, 1],
      [2, "Buy the tickets", false, 1],
      [3, "Pick the seats", false, 2],
      [7, "[Pack](https://example.com)", false, 1],
    ],
  );
  assert.equal(trip.subtasks[0].raw, "    - [x] Book the room");
  assert.deepEqual(progress(trip.subtasks), { done: 1, total: 4 });
});

test("a due task without indented task lines has no subtasks", () => {
  const [task] = parseDueTasks("- [ ] Alone 📅 2026-12-10\n- [ ] Sibling\n  more text", "a.md");
  assert.deepEqual(task.subtasks, []);
});

test("a reminder for a due task links to its note unless the text already does", () => {
  const [task] = parseDueTasks("- [ ] Renew the passport 📅 2026-12-10", "Errands.md");
  assert.equal(reminderTextFor(task, "[[Errands]]"), "Renew the passport [[Errands]]");
  const [linked] = parseDueTasks("- [ ] Read [[Errands]] again 📅 2026-12-10", "Errands.md");
  assert.equal(reminderTextFor(linked, "[[Errands]]"), "Read [[Errands]] again");
});

test("a subtask is added after the last line under the task, indented like the others", () => {
  const note = ["- [ ] Trip 📅 2026-12-10", "    - [x] Book the room", "        - [ ] Pick a floor", "", "- [ ] Next"].join("\r\n");
  assert.equal(
    addSubtask(note, 0, "- [ ] Trip 📅 2026-12-10", " Buy the tickets "),
    ["- [ ] Trip 📅 2026-12-10", "    - [x] Book the room", "        - [ ] Pick a floor", "    - [ ] Buy the tickets", "", "- [ ] Next"].join("\r\n"),
  );
});

test("the first subtask goes one level under the task, and a moved task is still found", () => {
  const note = "# Plan\n\t- [ ] Trip 📅 2026-12-10\n- [ ] Next";
  assert.equal(addSubtask(note, 0, "\t- [ ] Trip 📅 2026-12-10", "Pack"), "# Plan\n\t- [ ] Trip 📅 2026-12-10\n\t\t- [ ] Pack\n- [ ] Next");
  assert.equal(addSubtask("- [ ] Trip 📅 2026-12-10", 0, "- [ ] Trip", "Pack"), null);
});

test("a subtask is deleted with the lines under it", () => {
  const note = ["- [ ] Trip 📅 2026-12-10", "  - [ ] Tickets", "    - [ ] Seats", "  - [ ] Bags", ""].join("\r\n");
  const [task] = parseDueTasks(note, "a.md");
  const tickets = task.subtasks[0];
  const out = removeBlock(note, tickets.line, tickets.raw)!;
  assert.deepEqual(out.removed, ["  - [ ] Tickets", "    - [ ] Seats"]);
  assert.equal(out.content, ["- [ ] Trip 📅 2026-12-10", "  - [ ] Bags", ""].join("\r\n"));
  assert.equal(removeBlock(note, tickets.line, "  - [ ] Other"), null);
});

test("a done task line is opened again without its done date", () => {
  assert.equal(uncheckTask("    - [x] Tickets ✅ 2026-12-03"), "    - [ ] Tickets");
  assert.equal(uncheckTask("- [X] Seats ⏫ ✅ 2026-12-03 🔁 every week"), "- [ ] Seats ⏫ 🔁 every week");
  assert.equal(uncheckTask("- [ ] Bags"), null);
});
