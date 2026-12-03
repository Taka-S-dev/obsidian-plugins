// Due dates written the way the Tasks plugin writes them, anywhere in the vault. Pure module (no Obsidian imports).
//
//   - [ ] Renew the passport 📅 2026-11-25
//   - [/] Review the contract ⏫ 📅 2026-11-21     <- in progress still counts
//   - [x] Book the room 📅 2026-11-20 ✅ 2026-11-19 <- done, ignored
//
//   - [ ] [Call the bank](https://example.com) 📅 2026-11-22  <- listed as "Call the bank"
//
//   - [ ] Get ready for the trip 📅 2026-12-10
//       - [x] Book the room        <- subtasks: the task lines indented under it
//       - [ ] Buy the tickets
//
// Only the due date (📅) is read. Recurrence, priorities and other fields are left to the Tasks plugin.

import { ymd } from "./time.ts";

/** A task line indented under a due task. */
export interface SubTask {
  line: number;
  /** The line as it was read, without a trailing "\r". */
  raw: string;
  done: boolean;
  /** The text with links, as for a due task. */
  body: string;
  /** 1 for a task right under the due task, 2 for one under that, and so on. */
  depth: number;
}

/** A line with subtasks under it, as the panel shows them: a due task or a reminder. */
export interface SubtaskHost {
  path: string;
  line: number;
  /** The line as it was read, without a trailing "\r". */
  raw: string;
  /** Its text, which may hold links. */
  text: string;
  subtasks: SubTask[];
}

export interface DueTask {
  path: string;
  /** Index of the line in the note (lines split on "\n"). */
  line: number;
  /** The task text without the Tasks fields, with links shown as their words. */
  text: string;
  /** The same text as written, links included, for the panel to show them as links. */
  body: string;
  /** YYYY-MM-DD */
  due: string;
  /** The line as it was read, without a trailing "\r", so a write can check it is still there. */
  raw: string;
  /** Open and done task lines under it; cancelled ones are left out. */
  subtasks: SubTask[];
  /** For a reminder with a due date (see reminderDueTasks): when it reminds. */
  remindAt?: { date: string; time: string };
}

const TASK = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]\s+(.*)$/;
const DUE = /📅️?\s*(\d{4})-(\d{2})-(\d{2})/u;
/** Done and cancelled, as the Tasks plugin marks them. Any other status is still open. */
const CLOSED = new Set(["x", "X", "-"]);
/** Where the Tasks fields start: dates, recurrence, priorities, id and dependencies. */
const FIELDS = /\s*(?:📅|⏳|🛫|➕|✅|❌|🔁|⏫|🔼|🔽|🔺|⏬|🆔|⛔|🏁)/u;

function validDate(y: number, m: number, d: number): boolean {
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Open tasks with a due date. A note without "📅" is skipped without splitting it into lines. */
export function parseDueTasks(content: string, path: string): DueTask[] {
  if (!content.includes("📅")) return [];
  const out: DueTask[] = [];
  const lines = content.split("\n").map((l) => l.replace(/\r$/, ""));
  lines.forEach((raw, line) => {
    const m = raw.match(TASK);
    if (!m || CLOSED.has(m[1])) return;
    const due = m[2].match(DUE);
    if (!due) return;
    const [, y, mo, d] = due;
    if (!validDate(+y, +mo, +d)) return;
    const body = beforeFields(m[2]);
    out.push({ path, line, text: plainLinks(body) || body, body, due: `${y}-${mo}-${d}`, raw, subtasks: subtasksOf(lines, line) });
  });
  return out;
}

/** Leading spaces, a tab counting as four. */
function indentOf(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

/**
 * The task lines indented under the one at `at`, up to the first line that is not indented more.
 * Blank lines and other list items in between do not end them, as in a Markdown list.
 */
export function subtasksOf(lines: string[], at: number): SubTask[] {
  const base = indentOf(lines[at]);
  const out: SubTask[] = [];
  // The indents of the lines above, to tell how deep each one sits.
  const stack: number[] = [base];
  for (let line = at + 1; line < lines.length; line++) {
    const raw = lines[line];
    if (raw.trim() === "") continue;
    const indent = indentOf(raw);
    if (indent <= base) break;
    while (stack.length > 1 && indent <= stack[stack.length - 1]) stack.pop();
    stack.push(indent);
    const m = raw.match(TASK);
    if (!m || m[1] === "-") continue;
    out.push({ line, raw, done: CLOSED.has(m[1]), body: beforeFields(m[2]), depth: stack.length - 1 });
  }
  return out;
}

/**
 * Index of the last line indented under the one at `at` (`at` itself when there is none). Blank
 * lines between them belong to it; blank lines after the last one do not. Lines may end in "\r".
 */
export function lastLineUnder(lines: string[], at: number): number {
  const base = indentOf(lines[at]);
  let last = at;
  for (let i = at + 1; i < lines.length; i++) {
    if (lines[i].trim() === "") continue;
    if (indentOf(lines[i]) <= base) break;
    last = i;
  }
  return last;
}

/**
 * Deletes the line at `line` and the lines indented under it. Returns the note and the lines taken
 * out (without "\r"), so they can be put back; null, leaving the note alone, when that line is no
 * longer the one that was read.
 */
export function removeBlock(content: string, line: number, raw: string): { content: string; removed: string[] } | null {
  const lines = content.split("\n");
  const current = lines[line];
  if (current === undefined || current.replace(/\r$/, "") !== raw) return null;
  const removed = lines.splice(line, lastLineUnder(lines, line) - line + 1).map((l) => l.replace(/\r$/, ""));
  return { content: lines.join("\n"), removed };
}

/**
 * The note with a new open subtask added after the last line under the task, indented as its
 * other subtasks are (one level deeper than the task when it has none yet). The task is looked
 * for at its line, then anywhere, as it was read; null when it is no longer there.
 */
export function addSubtask(content: string, line: number, raw: string, text: string): string | null {
  return addUnder(content, line, raw, `- [ ] ${text.trim()}`);
}

/** The note with `item` (a list line without indent) added under the line, as addSubtask does. */
export function addUnder(content: string, line: number, raw: string, item: string): string | null {
  const lines = content.split("\n");
  const plain = (i: number) => lines[i].replace(/\r$/, "");
  const at = line < lines.length && plain(line) === raw ? line : lines.findIndex((_, i) => plain(i) === raw);
  if (at < 0) return null;
  const last = lastLineUnder(lines, at);
  const first = lines.slice(at + 1, last + 1).find((l) => l.trim() !== "");
  const childIndent = first === undefined ? null : first.match(/^[ \t]*/)![0];
  const own = raw.match(/^\s*/)![0];
  const indent = childIndent ?? own + (own.includes("\t") ? "\t" : "    ");
  const eol = lines[at].endsWith("\r") ? "\r" : "";
  lines.splice(last + 1, 0, `${indent}${item}${eol}`);
  return lines.join("\n");
}

/** How many subtasks are done, of those there are. */
export function progress(subtasks: SubTask[]): { done: number; total: number } {
  return { done: subtasks.filter((s) => s.done).length, total: subtasks.length };
}

/**
 * A reminder's text for a due task: the task's text and a link to its note, so the alert leads
 * back to it. The link is left off when the text already links to that note.
 */
export function reminderTextFor(task: DueTask, link: string): string {
  return task.body.includes(link) ? task.body : `${task.body} ${link}`;
}

/** A task's text up to the Tasks fields. */
function beforeFields(body: string): string {
  const cut = body.search(FIELDS);
  return (cut < 0 ? body : body.slice(0, cut)).trim() || body.trim();
}

/** A task's text without the Tasks fields, with links shown as their words. */
function words(body: string): string {
  const text = beforeFields(body);
  return plainLinks(text) || text;
}

/** The task line with its due date (📅) changed to date; everything else stays as written. */
export function setDue(raw: string, date: string): string {
  return raw.replace(DUE, (field) => field.replace(/\d{4}-\d{2}-\d{2}/, date));
}

/** YYYY-MM-DD, n days after the given one. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + n));
}

/** Whole days from one YYYY-MM-DD to another; positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d).getTime();
  };
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/** A task line as the panel shows it: no checkbox and no Tasks fields. */
export function taskText(raw: string): string {
  const m = raw.match(TASK);
  return words(m ? m[2] : raw);
}

/**
 * A task line checked off where the Tasks plugin is not there to do it: only the checkbox changes.
 * Null for a line that is not an open task.
 */
export function checkTask(raw: string): string | null {
  const m = raw.match(TASK);
  if (!m || CLOSED.has(m[1])) return null;
  return raw.replace(/\[.\]/, "[x]");
}

/**
 * A done task line opened again where the Tasks plugin is not there to do it: the checkbox is
 * cleared and its done date (✅) dropped. Null for a line that is not a done task.
 */
export function uncheckTask(raw: string): string | null {
  const m = raw.match(TASK);
  if (!m || (m[1] !== "x" && m[1] !== "X")) return null;
  return raw.replace(/\[[xX]\]/, "[ ]").replace(/\s*✅️?\s*\d{4}-\d{2}-\d{2}/u, "");
}

/**
 * `[text](url)` and `![alt](url)`. The text may hold escaped brackets or one level of balanced
 * ones, as CommonMark allows; the url may be in <...>.
 */
const MD_LINK = /!?\[((?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]])*\])*)\]\((?:<[^>]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)/g;
/** `[[note]]`, `[[note|alias]]`, `[[note#heading]]`, and embeds `![[...]]`. */
const WIKI_LINK = /!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g;

/**
 * Links turned into the words Obsidian shows for them, so a summary or a notification reads
 * "Renew the passport" instead of the link markup and its address.
 */
export function plainLinks(text: string): string {
  return text
    .replace(MD_LINK, (_, label: string) => label.replace(/\\(.)/g, "$1"))
    .replace(WIKI_LINK, (_, target: string, alias?: string) => (alias ?? target.replace(/^#\^?/, "").replace(/#\^?/, " > ")).trim())
    .replace(/\s+/g, " ")
    .trim();
}

export interface DueSummary {
  overdue: DueTask[];
  today: DueTask[];
  /** Due tomorrow, so it can be prepared for. */
  tomorrow: DueTask[];
  /** Due after tomorrow; the panel counts them and lists them when opened. */
  later: DueTask[];
}

/** Splits open tasks by how close their due date is to now (local dates), soonest first. */
export function classifyDue(tasks: DueTask[], now: Date): DueSummary {
  const today = ymd(now);
  const tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const sorted = [...tasks].sort((a, b) => a.due.localeCompare(b.due) || a.text.localeCompare(b.text));
  return {
    overdue: sorted.filter((t) => t.due < today),
    today: sorted.filter((t) => t.due === today),
    tomorrow: sorted.filter((t) => t.due === tomorrow),
    later: sorted.filter((t) => t.due > tomorrow),
  };
}
