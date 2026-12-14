import { test } from "node:test";
import assert from "node:assert/strict";
import { dateOn, firstDate, nextOccurrence, repeatField, rule, ruleLabel, splitRepeat } from "../src/repeat.ts";
import { completeRepeating, formatReminder, parseReminders, reschedule, rescheduleOnce } from "../src/reminders.ts";

const at = (s: string) => new Date(s);

test("the repeat field is read out of the text, and written back the same", () => {
  assert.deepEqual(splitRepeat("Take out the bins 🔄 every week"), { text: "Take out the bins", rule: rule("week") });
  assert.deepEqual(splitRepeat("Rent 🔄 every month on 31"), { text: "Rent", rule: rule("month", [], 31) });
  assert.deepEqual(splitRepeat("Gym 🔄 every week on thu,mon"), { text: "Gym", rule: rule("week", [1, 4]) });
  assert.deepEqual(splitRepeat("No field here"), { text: "No field here", rule: rule("") });
  assert.deepEqual(splitRepeat("Not a rule 🔄 every fortnight"), { text: "Not a rule 🔄 every fortnight", rule: rule("") });
  assert.equal(repeatField(rule("week")), " 🔄 every week");
  assert.equal(repeatField(rule("week", [4, 1])), " 🔄 every week on mon,thu");
  assert.equal(repeatField(rule("month", [], 31)), " 🔄 every month on 31");
  assert.equal(repeatField(rule("week", [], 31)), " 🔄 every week");
  assert.equal(repeatField(rule("")), "");
});

test("the next one comes one step on, at the same time", () => {
  const now = at("2026-12-16T21:05");
  assert.deepEqual(nextOccurrence("2026-12-16", "21:00", rule("day", [], null), now), { date: "2026-12-17", day: null });
  assert.deepEqual(nextOccurrence("2026-12-16", "21:00", rule("week", [], null), now), { date: "2026-12-23", day: null });
  assert.deepEqual(nextOccurrence("2026-12-16", "21:00", rule("year", [], null), now), { date: "2027-12-16", day: null });
});

test("checked off early, a daily one still goes on to the next day", () => {
  assert.deepEqual(nextOccurrence("2026-12-16", "21:00", rule("day", [], null), at("2026-12-16T10:00")), { date: "2026-12-17", day: null });
});

test("weekdays skip Saturday and Sunday", () => {
  // 2026-12-18 is a Friday.
  assert.deepEqual(nextOccurrence("2026-12-18", "09:00", rule("weekday", [], null), at("2026-12-18T09:10")), { date: "2026-12-21", day: null });
});

test("a series missed for days goes on from the next one to come", () => {
  const now = at("2026-12-20T12:00");
  assert.deepEqual(nextOccurrence("2026-12-16", "21:00", rule("day", [], null), now), { date: "2026-12-20", day: null });
  assert.deepEqual(nextOccurrence("2026-12-01", "08:00", rule("week", [], null), now), { date: "2026-12-22", day: null });
});

test("a monthly one on the 31st falls on the last day of a shorter month, and back on the 31st after", () => {
  const feb = nextOccurrence("2027-01-31", "09:00", rule("month", [], null), at("2027-01-31T10:00"));
  assert.deepEqual(feb, { date: "2027-02-28", day: 31 });
  assert.deepEqual(nextOccurrence(feb.date, "09:00", rule("month", [], feb.day), at("2027-02-28T10:00")), { date: "2027-03-31", day: null });
});

test("a yearly one on 29 February falls on the 28th in other years", () => {
  assert.deepEqual(nextOccurrence("2028-02-29", "09:00", rule("year", [], null), at("2028-02-29T10:00")), { date: "2029-02-28", day: 29 });
});

const NOTE = [
  "# Reminders",
  "- [ ] 2026-12-16 21:00 Take out the bins 🔄 every week 📅 2026-12-17",
  "    Bags are under the sink.",
  "    - [x] Kitchen ✅ 2026-12-16",
  "    - [ ] Bathroom",
  "- [ ] 2026-12-20 10:00 Other",
].join("\n");

test("a repeating reminder is read with its rule, and its text without it", () => {
  const r = parseReminders(NOTE)[0];
  assert.equal(r.text, "Take out the bins");
  assert.equal(r.rule.repeat, "week");
  assert.equal(r.due, "2026-12-17");
  assert.equal(formatReminder("2026-12-16", "21:00", "Bins", "2026-12-17", rule("week")), "- [ ] 2026-12-16 21:00 Bins 🔄 every week 📅 2026-12-17");
});

test("checking one off puts the next above it, with its due date moved and its subtasks open", () => {
  const r = parseReminders(NOTE)[0];
  const out = completeRepeating(NOTE, r, new Date("2026-12-16T21:05"))!;
  assert.deepEqual(out.content.split("\n").slice(1, 10), [
    "- [ ] 2026-12-23 21:00 Take out the bins 🔄 every week 📅 2026-12-24",
    "    Bags are under the sink.",
    "    - [ ] Kitchen",
    "    - [ ] Bathroom",
    "- [x] 2026-12-16 21:00 Take out the bins 🔄 every week 📅 2026-12-17",
    "    Bags are under the sink.",
    "    - [x] Kitchen ✅ 2026-12-16",
    "    - [ ] Bathroom",
    "- [ ] 2026-12-20 10:00 Other",
  ]);
  assert.deepEqual(out.lines, out.content.split("\n").slice(1, 6));
  assert.equal(parseReminders(out.content).filter((x) => !x.done).length, 2);
});

test("a reminder that does not repeat, or whose line changed, is not completed this way", () => {
  const list = parseReminders(NOTE);
  assert.equal(completeRepeating(NOTE, list[1], new Date()), null);
  assert.equal(completeRepeating(NOTE.replace("Take out", "Put out"), list[0], new Date()), null);
});

test("snoozing one time of a repeating reminder keeps the series where it was", () => {
  const r = parseReminders(NOTE)[0];
  const out = rescheduleOnce(NOTE, r, "2026-12-16", "21:15", new Date("2026-12-16T21:05"))!;
  const list = parseReminders(out);
  assert.deepEqual(list.map((x) => [x.date, x.time, x.rule.repeat]), [
    ["2026-12-23", "21:00", "week"],
    ["2026-12-16", "21:15", ""],
    ["2026-12-20", "10:00", ""],
  ]);
  // One that does not repeat just moves.
  const other = parseReminders(NOTE)[1];
  assert.equal(rescheduleOnce(NOTE, other, "2026-12-21", "10:00", new Date()), reschedule(NOTE, other, "2026-12-21", "10:00"));
});

test("the rule can be changed or taken off when a reminder is edited", () => {
  const r = parseReminders(NOTE)[0];
  assert.match(reschedule(NOTE, r, "2026-12-16", "21:00", r.text, r.due, rule("day"))!, /Take out the bins 🔄 every day 📅/);
  assert.match(reschedule(NOTE, r, "2026-12-16", "21:00", r.text, r.due, rule(""))!, /Take out the bins 📅 2026-12-17/);
});

test("a weekly one on several days goes on to the next of them", () => {
  // 2026-12-14 is a Monday; Monday and Thursday.
  const gym = rule("week", [1, 4]);
  assert.deepEqual(nextOccurrence("2026-12-14", "07:00", gym, at("2026-12-14T08:00")), { date: "2026-12-17", day: null });
  assert.deepEqual(nextOccurrence("2026-12-17", "07:00", gym, at("2026-12-17T08:00")), { date: "2026-12-21", day: null });
});

test("a new series starts on the first day its rule falls on", () => {
  // 2026-12-16 is a Wednesday.
  assert.equal(firstDate("2026-12-16", rule("week", [1])), "2026-12-21");
  assert.equal(firstDate("2026-12-16", rule("week", [3, 5])), "2026-12-16");
  assert.equal(firstDate("2026-12-19", rule("weekday")), "2026-12-21");
  assert.equal(firstDate("2026-12-16", rule("month")), "2026-12-16");
});

test("a rule is named with the days it keeps", () => {
  const w = {
    repeatNone: "Once", repeatDay: "Every day", repeatWeekday: "Weekdays",
    repeatWeek: (d: string) => `Every week (${d})`, repeatMonth: (d: number) => `Every month (day ${d})`,
    repeatYear: (m: number, d: number) => `Every year (${m}/${d})`, repeatMonthLast: "Every month (last day)",
    weekdayShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], daySeparator: ", ",
  };
  assert.equal(ruleLabel(w, rule("week"), "2026-12-16"), "Every week (Wed)");
  assert.equal(ruleLabel(w, rule("week", [1, 4]), "2026-12-14"), "Every week (Mon, Thu)");
  assert.equal(ruleLabel(w, rule("month", [], 31), "2027-02-28"), "Every month (last day)");
  assert.equal(ruleLabel(w, rule("month"), "2026-12-14"), "Every month (day 14)");
});

test("the days are named Monday first, whatever order they were picked in", () => {
  const w = {
    repeatNone: "", repeatDay: "", repeatWeekday: "", repeatWeek: (d: string) => d,
    repeatMonth: () => "", repeatMonthLast: "", repeatYear: () => "",
    weekdayShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], daySeparator: ",",
  };
  assert.equal(ruleLabel(w, rule("week", [3, 0, 1]), "2026-12-16"), "Mon,Wed,Sun");
});

test("a monthly or yearly series picked by its day starts on the next such day", () => {
  assert.equal(dateOn("2026-12-14", 20), "2026-12-20");
  assert.equal(dateOn("2026-12-14", 10), "2027-01-10");
  assert.equal(dateOn("2026-12-14", 14), "2026-12-14");
  assert.equal(dateOn("2027-02-03", 31), "2027-02-28");
  assert.equal(dateOn("2026-12-14", 15, 3), "2027-03-15");
  assert.equal(dateOn("2026-12-14", 20, 12), "2026-12-20");
  assert.equal(dateOn("2026-12-14", 1, 12), "2027-12-01");
  assert.equal(dateOn("2027-01-01", 29, 2), "2027-02-28");
});
