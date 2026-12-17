// The inbox note: one unchecked task line per item not yet sorted. Pure module (no Obsidian imports).
// An item is removed once it has been sorted, so every unchecked line counts as waiting.
//
//   # Inbox
//
//   - [ ] 2026-11-19 10:32 Return the library books by Friday
//       The card is in the drawer.                        <- details, links and files, indented under
//       - 🔗 <https://example.com/library>                   it and written as a reminder's are
//       - 📎 [[receipt.png]]

import { attachmentsOf, type Attachment } from "./attachments.ts";
import { linkLineIndices, linksOf } from "./link-lines.ts";
import { noteRange, notesOf } from "./notes.ts";
import { lastLineUnder, removeBlock } from "./tasks.ts";
import { hm, ymd } from "./time.ts";

const OPEN = /^\s*[-*+]\s+\[ \]\s*(.*)$/;

export interface InboxItem {
  /** Index of the line in the note (lines split on "\n"). */
  line: number;
  /** The line as read, without a trailing "\r". Used to make sure it has not changed before removing it. */
  raw: string;
  text: string;
  /** The details written under it, one line each; "" when there are none. */
  notes: string;
  /** The links kept with it, as written. */
  links: string[];
  attachments: Attachment[];
}

/** Each unchecked item, in order. */
export function inboxItems(content: string): InboxItem[] {
  const items: InboxItem[] = [];
  const lines = content.split("\n").map((l) => l.replace(/\r$/, ""));
  lines.forEach((raw, line) => {
    const m = raw.match(OPEN);
    if (m) items.push({ line, raw, text: m[1].trim(), notes: notesOf(lines, line), links: linksOf(lines, line), attachments: attachmentsOf(lines, line) });
  });
  return items;
}

/** The item as the note has it now: at its line, or else the first that reads the same. Null when gone. */
export function findItem(content: string, item: InboxItem): InboxItem | null {
  const items = inboxItems(content);
  return items.find((i) => i.line === item.line && i.raw === item.raw) ?? items.find((i) => i.raw === item.raw) ?? null;
}

/**
 * Removes the item, with the lines under it, once it has gone elsewhere. Also returns the lines
 * taken out, so they can be put back; null when its line changed meanwhile.
 */
export function removeItem(content: string, item: InboxItem): { content: string; removed: string[] } | null {
  return removeBlock(content, item.line, item.raw);
}

/**
 * The lines under the item other than its details, links and files (tasks added by hand, for one),
 * for moving them with it. Their common indent is taken off.
 */
export function otherLines(content: string, item: InboxItem): string[] {
  const lines = content.split("\n").map((l) => l.replace(/\r$/, ""));
  const { to } = noteRange(lines, item.line);
  const known = new Set([...linkLineIndices(lines, item.line), ...item.attachments.map((a) => a.line)]);
  const rest: string[] = [];
  for (let i = to; i <= lastLineUnder(lines, item.line); i++) if (!known.has(i) && lines[i].trim() !== "") rest.push(lines[i]);
  const indent = Math.min(...rest.map((l) => l.length - l.trimStart().length));
  return rest.map((l) => l.slice(indent));
}

/** Checks the item off: it is dealt with, and stays in the note as a record. Null when its line changed. */
export function checkItem(content: string, item: InboxItem): string | null {
  const lines = content.split("\n");
  const current = lines[item.line];
  if (current === undefined || current.replace(/\r$/, "") !== item.raw) return null;
  lines[item.line] = current.replace(/\[ \]/, "[x]");
  return lines.join("\n");
}

/** Replaces the item's text, keeping its checkbox and the date and time it was added. Null when its line changed. */
export function editItem(content: string, item: InboxItem, text: string): string | null {
  const lines = content.split("\n");
  const current = lines[item.line];
  if (current === undefined || current.replace(/\r$/, "") !== item.raw) return null;
  const head = item.raw.match(/^\s*[-*+]\s+\[ \]\s*(?:\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s+)?/);
  if (!head) return null;
  const cr = current.endsWith("\r") ? "\r" : "";
  lines[item.line] = `${head[0]}${text.replace(/\s*[\r\n]+\s*/g, " ").trim()}${cr}`;
  return lines.join("\n");
}

/** An item's text without the date and time it was added ("2026-11-19 10:32 text" -> "text"). */
export function withoutStamp(text: string): string {
  return text.replace(/^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s+/, "");
}

/**
 * An item split into when it was added, shortened for the panel, and its text:
 * "2026-11-19 10:32 text" -> { stamp: "11/19 10:32", text: "text" } in 2026. Null without a stamp.
 */
export function splitStamp(item: string, today: string): { stamp: string; text: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})\s+/.exec(item);
  if (!m) return null;
  return { stamp: `${shortDate(m[1], today)} ${m[2]}`, text: item.slice(m[0].length) };
}

/** A YYYY-MM-DD date as M/D in the current year, and as YYYY/M/D in any other. */
export function shortDate(date: string, today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const md = `${Number(m[2])}/${Number(m[3])}`;
  return m[1] === today.slice(0, 4) ? md : `${m[1]}/${md}`;
}

/** One inbox line. Line breaks in the text become spaces so the item stays one line. */
export function formatEntry(now: Date, text: string): string {
  return `- [ ] ${ymd(now)} ${hm(now)} ${text.replace(/\s*[\r\n]+\s*/g, " ").trim()}`;
}

/** Appends the entry at the end. An empty note gets the header first. */
export function appendEntry(content: string, entry: string, header: string): string {
  const body = content.trim() === "" ? `${header}\n` : content.replace(/\s+$/, "");
  return `${body}\n${entry}\n`;
}

/** Folder part of a vault path ("a/b/c.md" -> "a/b", "c.md" -> ""). */
export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}
