// The reminders note: one task line per reminder, written by hand, by a script or by an assistant.
// Pure module (no Obsidian imports).
//
//   # Reminders
//
//   - [ ] 2026-11-20 15:00 Renew the car insurance
//   - [x] 2026-11-19 09:30 Check the deadline        <- checked off by the plugin once announced
//   - [ ] 2026-11-21 10:00 Pack for the trip
//       Passport and charger                          <- details: plain lines right under it
//       - [ ] Charge the camera                       <- subtasks: task lines indented under it
//   - [ ] 2026-12-16 21:00 Pick the gifts 📅 2026-12-31   <- a due date too, as the Tasks plugin writes it
//   - [ ] Renew the passport 📅 2027-01-31         <- a due date alone: a task, read with the due dates

import { attachmentsOf, type Attachment } from "./attachments.ts";
import { notesOf } from "./notes.ts";
import { linksOf } from "./link-lines.ts";
import { addDays, lastLineUnder, plainLinks, removeBlock, subtasksOf, type DueTask, type SubTask } from "./tasks.ts";
import { daysBetween, NO_REPEAT, nextOccurrence, repeatField, splitRepeat, type RepeatRule } from "./repeat.ts";
import { hm, ymd } from "./time.ts";

export interface Reminder {
  /** Index of the line in the note (lines split on "\n"). */
  line: number;
  /** The line as read, without a trailing "\r". Used to make sure it has not changed before writing. */
  raw: string;
  date: string;
  time: string;
  /** The text, without the due date. */
  text: string;
  /** YYYY-MM-DD from "📅 YYYY-MM-DD" in the line; "" when it has none. */
  due: string;
  done: boolean;
  /** Open and done task lines under it; cancelled ones are left out. */
  subtasks: SubTask[];
  /** Files linked on lines under it (see attachments.ts); empty for a done reminder. */
  attachments: Attachment[];
  /** The details written under it (see notes.ts), one line each; "" for none or a done reminder. */
  notes: string;
  /** The links kept with it (see link-lines.ts), as written; empty for none or a done reminder. */
  links: string[];
  /** How often it comes back (see repeat.ts); its repeat is "" for a reminder that goes off once. */
  rule: RepeatRule;
}

const LINE = /^\s*[-*+]\s+\[([ xX])\]\s+(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s+(.+)$/;

function validDate(y: number, m: number, d: number): boolean {
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function parseReminders(content: string): Reminder[] {
  const out: Reminder[] = [];
  const lines = content.split("\n").map((l) => l.replace(/\r$/, ""));
  lines.forEach((raw, line) => {
    const m = raw.match(LINE);
    if (!m) return;
    const [, mark, y, mo, d, h, mi, rest] = m;
    if (!validDate(+y, +mo, +d) || +h > 23 || +mi > 59) return;
    const { text: withoutRepeat, rule } = splitRepeat(rest);
    const { text, due } = splitDue(withoutRepeat);
    const done = mark !== " ";
    // A done reminder's subtasks and attachments are not shown anywhere, so they are not read.
    const subtasks = done ? [] : subtasksOf(lines, line);
    const attachments = done ? [] : attachmentsOf(lines, line);
    const notes = done ? "" : notesOf(lines, line);
    const links = done ? [] : linksOf(lines, line);
    out.push({ line, raw, date: `${y}-${mo}-${d}`, time: `${h.padStart(2, "0")}:${mi}`, text, due, done, subtasks, attachments, notes, links, rule });
  });
  return out;
}

const DUE_FIELD = /\s*📅️?\s*(\d{4})-(\d{2})-(\d{2})/u;

/** A reminder's text and its due date (📅), taken out of the text. An impossible date stays in it. */
function splitDue(rest: string): { text: string; due: string } {
  const m = rest.match(DUE_FIELD);
  if (!m || !validDate(+m[1], +m[2], +m[3])) return { text: rest.trim(), due: "" };
  return { text: rest.replace(DUE_FIELD, "").replace(/\s+/g, " ").trim(), due: `${m[1]}-${m[2]}-${m[3]}` };
}

/** The text as the line holds it: with " 📅 YYYY-MM-DD" after it when there is a due date. */
function withDue(text: string, due: string, rule: RepeatRule = NO_REPEAT): string {
  const t = text.replace(/\s*[\r\n]+\s*/g, " ").trim() + repeatField(rule);
  return due ? `${t} 📅 ${due}` : t;
}

/**
 * Open reminders with a due date, as due tasks, so they count with the others: in the status bar,
 * the summaries, and (see listedAsDue) the panel's due dates.
 */
export function reminderDueTasks(list: Reminder[], path: string): DueTask[] {
  return list
    .filter((r) => !r.done && r.due !== "")
    .map((r) => ({
      path,
      line: r.line,
      text: plainLinks(r.text) || r.text,
      body: r.text,
      due: r.due,
      raw: r.raw,
      subtasks: r.subtasks,
      remindAt: { date: r.date, time: r.time },
    }));
}

/**
 * Where the panel lists a reminder with a due date, so it is listed once: with the due dates once
 * the due date is tomorrow or sooner, unless it reminds today (or has already, and waits to be
 * checked off), when it stays with today's reminders. Otherwise with the reminders.
 */
export function listedAsDue(r: { due: string; date: string }, now: Date): boolean {
  const today = ymd(now);
  return r.due !== "" && r.due <= addDays(today, 1) && r.date > today;
}

/** Whether a task line is a reminder (it starts with a date and a time), not a task with only a due date. */
export function isReminderLine(raw: string): boolean {
  return LINE.test(raw);
}

const key = (r: Pick<Reminder, "date" | "time">) => `${r.date} ${r.time}`;
const nowKey = (now: Date) => `${ymd(now)} ${hm(now)}`;

/** Not yet checked off and due at or before now, oldest first. */
export function dueReminders(list: Reminder[], now: Date): Reminder[] {
  const k = nowKey(now);
  return list.filter((r) => !r.done && key(r) <= k).sort((a, b) => key(a).localeCompare(key(b)));
}

/** Still to come today, soonest first. */
export function upcomingToday(list: Reminder[], now: Date): Reminder[] {
  const today = ymd(now), k = nowKey(now);
  return list.filter((r) => !r.done && r.date === today && key(r) > k).sort((a, b) => key(a).localeCompare(key(b)));
}

/** Not checked off and on a later day. */
export function laterDays(list: Reminder[], now: Date): Reminder[] {
  const today = ymd(now);
  return list.filter((r) => !r.done && r.date > today);
}

/**
 * Checks the reminder off. Returns null, leaving the note alone, when that line is no longer the
 * line that was read (edited or moved meanwhile).
 */
export function markDone(content: string, r: Reminder): string | null {
  const lines = content.split("\n");
  const current = lines[r.line];
  if (current === undefined || current.replace(/\r$/, "") !== r.raw) return null;
  lines[r.line] = current.replace(/\[ \]/, "[x]");
  return lines.join("\n");
}

/**
 * Deletes the reminder's line and the lines under it (its subtasks), which would otherwise end up
 * under the reminder above. Returns the note and the lines taken out (without "\r"), so they can be
 * put back; null, leaving the note alone, when that line changed meanwhile.
 */
export function removeReminder(content: string, r: Reminder): { content: string; removed: string[] } | null {
  return removeBlock(content, r.line, r.raw);
}

export type ReminderCheck =
  | { ok: true; date: string; time: string; text: string; due: string }
  | { ok: false; reason: "text" | "date" | "time" | "timeOrDue" | "due" | "past" };

/**
 * A reminder from the modal's fields: the text, a date picker's "YYYY-MM-DD" and a time picker's
 * "HH:MM", and an optional due date. A time that has already passed is refused, so nothing goes off
 * the moment it is added. With `taskAllowed`, no time and a due date make a task that is not
 * announced; its date and time are then "".
 */
export function checkReminder(text: string, date: string, time: string, now: Date, due = "", taskAllowed = false): ReminderCheck {
  const t = text.replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (t === "") return { ok: false, reason: "text" };
  const dd = due.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (due !== "" && (!dd || !validDate(+dd[1], +dd[2], +dd[3]))) return { ok: false, reason: "due" };
  if (time === "" && taskAllowed) return due ? { ok: true, date: "", time: "", text: t, due } : { ok: false, reason: "timeOrDue" };
  const d = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!d || !validDate(+d[1], +d[2], +d[3])) return { ok: false, reason: "date" };
  const h = time.match(/^(\d{2}):(\d{2})(?::\d{2})?$/);
  if (!h || +h[1] > 23 || +h[2] > 59) return { ok: false, reason: "time" };
  const at = `${h[1]}:${h[2]}`;
  if (`${date} ${at}` <= nowKey(now)) return { ok: false, reason: "past" };
  return { ok: true, date, time: at, text: t, due };
}

/** Days from today to `date` ("YYYY-MM-DD"): 0 today, 1 tomorrow, negative in the past. */
export function daysFrom(date: string, now: Date): number {
  const [y, m, d] = date.split("-").map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86_400_000);
}

/**
 * Moves the reminder to a new date and time, leaving it unchecked so it goes off again. Returns
 * null, leaving the note alone, when that line is no longer the line that was read.
 */
export function reschedule(
  content: string,
  r: Reminder,
  date: string,
  time: string,
  text = r.text,
  due = r.due,
  rule: RepeatRule = r.rule,
): string | null {
  const lines = content.split("\n");
  const current = lines[r.line];
  if (current === undefined || current.replace(/\r$/, "") !== r.raw) return null;
  const at = current.match(/\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s+/);
  if (!at || at.index === undefined) return null;
  const cr = current.endsWith("\r") ? "\r" : "";
  lines[r.line] = `${current.slice(0, at.index)}${date} ${time} ${withDue(text, due, rule)}${cr}`;
  return lines.join("\n");
}

/** The same time on the day after today. */
export function tomorrowAt(now: Date, time: string): { date: string; time: string } {
  return { date: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), time };
}

/** The date and time `minutes` from now, as a reminder line writes them. */
export function later(now: Date, minutes: number): { date: string; time: string } {
  const at = new Date(now.getTime() + minutes * 60_000);
  return { date: ymd(at), time: hm(at) };
}

export function formatReminder(date: string, time: string, text: string, due = "", rule: RepeatRule = NO_REPEAT): string {
  return `- [ ] ${date} ${time} ${withDue(text, due, rule)}`;
}

/**
 * The next of a repeating reminder, for above it: its line with the next date (and its due date
 * moved as far), and the lines under it with their tasks open again. Null for one that does not
 * repeat or whose line changed.
 */
function nextBlock(lines: string[], r: Reminder, now: Date): string[] | null {
  if (r.rule.repeat === "") return null;
  const current = lines[r.line];
  if (current === undefined || current.replace(/\r$/, "") !== r.raw) return null;
  const next = nextOccurrence(r.date, r.time, r.rule, now);
  const due = r.due ? addDays(r.due, daysBetween(r.date, next.date)) : "";
  const at = r.raw.match(/\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s+/);
  if (!at || at.index === undefined) return null;
  // The line's own indent and list marker, its box open.
  const prefix = r.raw.slice(0, at.index).replace(/\[[^\]]\]/, "[ ]");
  const head = `${prefix}${next.date} ${r.time} ${withDue(r.text, due, { ...r.rule, day: next.day })}`;
  const under = lines.slice(r.line + 1, lastLineUnder(lines, r.line) + 1).map((l) =>
    l
      .replace(/\r$/, "")
      .replace(/^(\s*[-*+]\s+)\[[^\]]\]/, "$1[ ]")
      .replace(/\s*✅\uFE0F?\s*\d{4}-\d{2}-\d{2}/u, ""),
  );
  return [head, ...under];
}

/**
 * Checks a repeating reminder off and puts the next one above it. Returns the note and the lines
 * that now stand where the reminder's line was (the next one's, then the checked line), so Undo can
 * put the line back as it was; null when it does not repeat or its line changed.
 */
export function completeRepeating(content: string, r: Reminder, now: Date): { content: string; lines: string[] } | null {
  const lines = content.split("\n");
  const block = nextBlock(lines, r, now);
  if (block === null) return null;
  const cr = lines[r.line].endsWith("\r") ? "\r" : "";
  const checked = r.raw.replace(/\[ \]/, "[x]");
  lines.splice(r.line, 1, ...block.map((l) => l + cr), checked + cr);
  return { content: lines.join("\n"), lines: [...block, checked] };
}

/**
 * Moves only this time of a reminder (snoozed, or moved from the alert). One that repeats goes on
 * as it was: the next one is put above it, and the one moved becomes a reminder of its own.
 */
export function rescheduleOnce(content: string, r: Reminder, date: string, time: string, now: Date, text = r.text, due = r.due): string | null {
  const block = nextBlock(content.split("\n"), r, now);
  const moved = reschedule(content, r, date, time, text, due, NO_REPEAT);
  if (block === null || moved === null) return moved;
  const lines = moved.split("\n");
  const cr = lines[r.line].endsWith("\r") ? "\r" : "";
  lines.splice(r.line, 0, ...block.map((l) => l + cr));
  return lines.join("\n");
}

/** A task with a due date and no reminder time, as the Tasks plugin writes it. */
export function formatTask(text: string, due: string): string {
  return `- [ ] ${withDue(text, due)}`;
}

/**
 * Quick input: "15:00 text" (today, or tomorrow when 15:00 has passed) or "2026-11-21 09:30 text".
 * Returns null when it does not start with a valid time.
 */
export function parseReminderInput(input: string, now: Date): { date: string; time: string; text: string } | null {
  const m = input.trim().match(/^(?:(\d{4})-(\d{1,2})-(\d{1,2})\s+)?(\d{1,2}):(\d{2})\s+(.+)$/s);
  if (!m) return null;
  const [, y, mo, d, h, mi, text] = m;
  if (+h > 23 || +mi > 59) return null;
  const time = `${h.padStart(2, "0")}:${mi}`;
  if (y) {
    if (!validDate(+y, +mo, +d)) return null;
    return { date: `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`, time, text: text.trim() };
  }
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (time <= hm(now)) day.setDate(day.getDate() + 1);
  return { date: ymd(day), time, text: text.trim() };
}
