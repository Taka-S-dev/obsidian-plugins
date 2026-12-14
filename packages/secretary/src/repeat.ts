// Reminders that repeat: a field at the end of the reminder's text says how often.
//
//   - [ ] 2026-12-16 21:00 Take out the bins 🔄 every week                <- on the date's weekday
//   - [ ] 2026-12-17 09:00 Gym 🔄 every week on mon,thu                    <- on the days named
//   - [ ] 2027-01-31 09:00 Pay the rent 🔄 every month
//   - [ ] 2027-02-28 09:00 Pay the rent 🔄 every month on 31   <- a day the month did not have
//
// Not the Tasks plugin's 🔁: ticked in the note, Tasks would copy the whole line, its date and time
// included, as the next task, and the copy would go off at once. Pure module (no Obsidian imports).

import { hm, ymd } from "./time.ts";

export type Repeat = "" | "day" | "weekday" | "week" | "month" | "year";

export const REPEATS: Exclude<Repeat, "">[] = ["day", "weekday", "week", "month", "year"];

/** How a reminder repeats. */
export interface RepeatRule {
  repeat: Repeat;
  /** A monthly or yearly one: the day of the month it falls on, when its date could not show it. */
  day: number | null;
  /** A weekly one: the days of the week it falls on (0 Sunday … 6 Saturday); empty for its date's. */
  weekdays: number[];
}

export const NO_REPEAT: RepeatRule = { repeat: "", day: null, weekdays: [] };

export function rule(repeat: Repeat, weekdays: number[] = [], day: number | null = null): RepeatRule {
  return { repeat, day, weekdays };
}

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const NAME = DAY_NAMES.join("|");
const FIELD = new RegExp(
  String.raw`\s*🔄️?\s*every\s+(day|weekday|week|month|year)(?:\s+on\s+(\d{1,2}|(?:${NAME})(?:\s*,\s*(?:${NAME}))*))?(?=\s|$)`,
  "iu",
);

/** The text with its repeat field taken out, and the rule the field gave. */
export function splitRepeat(text: string): { text: string; rule: RepeatRule } {
  const m = text.match(FIELD);
  if (!m) return { text, rule: NO_REPEAT };
  const repeat = m[1].toLowerCase() as Repeat;
  const on = (m[2] ?? "").toLowerCase();
  const day = /^\d+$/.test(on) && (repeat === "month" || repeat === "year") && +on >= 1 && +on <= 31 ? +on : null;
  const weekdays =
    repeat === "week" && /^[a-z]/.test(on) ? [...new Set(on.split(/\s*,\s*/).map((n) => DAY_NAMES.indexOf(n)))].sort((a, b) => a - b) : [];
  return { text: text.replace(FIELD, "").replace(/\s+/g, " ").trim(), rule: { repeat, day, weekdays } };
}

/** The field as the line writes it, with a leading space; "" for no repeat. */
export function repeatField(r: RepeatRule): string {
  if (r.repeat === "") return "";
  let on = "";
  if (r.repeat === "week" && r.weekdays.length > 0) on = ` on ${[...r.weekdays].sort((a, b) => a - b).map((d) => DAY_NAMES[d]).join(",")}`;
  if ((r.repeat === "month" || r.repeat === "year") && r.day !== null) on = ` on ${r.day}`;
  return ` 🔄 every ${r.repeat}${on}`;
}

function parse(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysIn(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** One step on from `at`; `anchor` is the day of the month a monthly or yearly one falls on. */
function step(at: Date, r: RepeatRule, anchor: number): Date {
  const y = at.getFullYear(), m = at.getMonth();
  switch (r.repeat) {
    case "day":
      return new Date(y, m, at.getDate() + 1);
    case "weekday":
      return nextDayIn(at, [1, 2, 3, 4, 5]);
    case "week":
      return r.weekdays.length > 0 ? nextDayIn(at, r.weekdays) : new Date(y, m, at.getDate() + 7);
    case "month":
      return new Date(y, m + 1, Math.min(anchor, daysIn(y, m + 1)));
    default:
      return new Date(y + 1, m, Math.min(anchor, daysIn(y + 1, m)));
  }
}

/** The first day after `at` that falls on one of `weekdays`. */
function nextDayIn(at: Date, weekdays: number[]): Date {
  const next = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1);
  while (!weekdays.includes(next.getDay())) next.setDate(next.getDate() + 1);
  return next;
}

/**
 * The first date from `date` on (that day included) that a weekly rule falls on, for the first
 * time of a new series: "every week on Monday" picked on a Wednesday starts the Monday after.
 */
export function firstDate(date: string, r: RepeatRule): string {
  const at = parse(date);
  const days = r.repeat === "weekday" ? [1, 2, 3, 4, 5] : r.repeat === "week" ? r.weekdays : [];
  if (days.length === 0 || days.includes(at.getDay())) return date;
  return ymd(nextDayIn(at, days));
}

/**
 * The first date from `date` on (that day included) on the given day of the month, and in the
 * given month (1–12) for a yearly one: for the first time of a monthly or yearly series picked by
 * its day. A day the month does not have falls on its last day; 31 is the last day of every month.
 */
export function dateOn(date: string, day: number, month: number | null = null): string {
  const at = parse(date);
  const on = (y: number, m: number) => new Date(y, m, Math.min(day, daysIn(y, m)));
  let y = at.getFullYear();
  let m = month === null ? at.getMonth() : month - 1;
  let next = on(y, m);
  while (next < at) {
    if (month === null) m++;
    else y++;
    next = on(y, m);
  }
  return ymd(next);
}

/**
 * The next time a repeating reminder goes off after `now`: on from its date by its rule, as many
 * steps as it takes, so a series missed for days goes on from the next one to come rather than one
 * for each missed day. `day` in the result is what the next line should say for a monthly or
 * yearly one (null when the date shows it).
 */
export function nextOccurrence(date: string, time: string, r: RepeatRule, now: Date): { date: string; day: number | null } {
  if (r.repeat === "") return { date, day: null };
  const anchor = r.day ?? parse(date).getDate();
  const nowKey = `${ymd(now)} ${hm(now)}`;
  let at = parse(date);
  // A bound on the loop: a date written decades back still ends in a few thousand steps.
  for (let i = 0; i < 100_000; i++) {
    at = step(at, r, anchor);
    if (`${ymd(at)} ${time}` > nowKey) break;
  }
  const clamped = (r.repeat === "month" || r.repeat === "year") && at.getDate() !== anchor;
  return { date: ymd(at), day: clamped ? anchor : null };
}

/** Days from one date to another, for moving a due date along with its reminder. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

/** The words a rule is shown with. */
export interface RuleWords {
  repeatNone: string;
  repeatDay: string;
  repeatWeekday: string;
  repeatWeek: (days: string) => string;
  repeatMonth: (d: number) => string;
  repeatMonthLast: string;
  repeatYear: (m: number, d: number) => string;
  weekdayShort: string[];
  daySeparator: string;
}

/** How a rule reads, with the days it keeps ("Every week (Mon, Thu)"), for a reminder on `date`. */
export function ruleLabel(w: RuleWords, r: RepeatRule, date: string): string {
  const at = parse(date);
  const day = r.day ?? at.getDate();
  switch (r.repeat) {
    case "day":
      return w.repeatDay;
    case "weekday":
      return w.repeatWeekday;
    case "week": {
      // Monday first, Sunday last, as the week is laid out.
      const days = (r.weekdays.length > 0 ? [...r.weekdays] : [at.getDay()]).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      return w.repeatWeek(days.map((d) => w.weekdayShort[d]).join(w.daySeparator));
    }
    case "month":
      return day >= 31 ? w.repeatMonthLast : w.repeatMonth(day);
    case "year":
      return w.repeatYear(at.getMonth() + 1, day);
    default:
      return w.repeatNone;
  }
}
