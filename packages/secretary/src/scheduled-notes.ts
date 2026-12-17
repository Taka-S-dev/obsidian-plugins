// Notes made from a template on a day of the week at a set time, such as a weekly review every
// Sunday evening. Pure module: main.ts makes the notes and keeps when each was last made.

import { hm, ymd } from "./time.ts";

export interface ScheduledNote {
  /** Path of the template in the vault. */
  template: string;
  /** Day of the week, 0 for Sunday. */
  weekday: number;
  /** HH:MM. */
  time: string;
  /**
   * Where the note is expected, without ".md". Each {{...}} in it is a date format (moment's) of the
   * time it is made for, such as "Weekly/{{GGGG-[W]WW}}". Optional: when the note is already there,
   * it is not made again.
   */
  note: string;
}

/** Ties the record of the last note made to these settings: changing them starts afresh. */
export function scheduleKey(s: ScheduledNote): string {
  return `${s.template}|${s.weekday}|${s.time}`;
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The note's path: each {{format}} filled with the date written that way, the rest as it is. */
export function notePath(pattern: string, format: (f: string) => string): string {
  return `${pattern.replace(/\{\{([^{}]+)\}\}/g, (_, f: string) => format(f.trim()))}.md`;
}

/** The latest time on or before now that the note is set for; null when the time is not valid. */
export function latestOccurrence(s: ScheduledNote, now: Date): Date | null {
  const m = TIME.exec(s.time);
  if (!m || !Number.isInteger(s.weekday) || s.weekday < 0 || s.weekday > 6) return null;
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]));
  at.setDate(at.getDate() - ((at.getDay() - s.weekday + 7) % 7));
  if (at > now) at.setDate(at.getDate() - 7);
  return at;
}

/** How a time the note was made for is recorded. */
export function stamp(at: Date): string {
  return `${ymd(at)} ${hm(at)}`;
}

/**
 * The time to make the note for now, or null. Each time is made once. One missed while Obsidian
 * was closed is still made until the end of the next day: a template that names the note by the
 * day it is made (a weekly one made on Monday for the week before, say) still gets it right then.
 */
export function dueOccurrence(s: ScheduledNote, last: string | undefined, now: Date): Date | null {
  const at = latestOccurrence(s, now);
  if (!at || (last !== undefined && last >= stamp(at))) return null;
  const until = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 2);
  return now < until ? at : null;
}

/** When the note will be made next: a missed one still due, else the next set time. */
export function nextOccurrence(s: ScheduledNote, last: string | undefined, now: Date): Date | null {
  const due = dueOccurrence(s, last, now);
  if (due) return due;
  const at = latestOccurrence(s, now);
  if (!at) return null;
  at.setDate(at.getDate() + 7);
  return at;
}

/** Saved entries, with anything malformed dropped. */
export function loadScheduled(saved: unknown): ScheduledNote[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((e) => {
    const x = e as Partial<ScheduledNote> | null;
    if (!x || typeof x.template !== "string" || typeof x.weekday !== "number" || typeof x.time !== "string") return [];
    return [{ template: x.template.trim(), weekday: x.weekday, time: x.time.trim(), note: typeof x.note === "string" ? x.note.trim() : "" }];
  });
}

/** The saved record of the last time each was made, keyed by scheduleKey. */
export function loadMade(saved: unknown): Record<string, string> {
  if (!saved || typeof saved !== "object") return {};
  return Object.fromEntries(Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === "string"));
}
