// Links kept with a reminder: a path, a web address or a note to open with one click. One line
// each, indented under the reminder after its details. Pure module (no Obsidian imports).
//
//   - [ ] 2026-12-16 10:00 Send the quote
//       Ask about the delivery date too.                 <- details (see notes.ts)
//       - 🔗 [plan.xlsx](<file:///C:/work/plan.xlsx>)      <- a link: a list item starting with 🔗
//       - [ ] Check the prices                           <- subtasks and attachments come after

import { childIndent, noteLines, noteRange } from "./notes.ts";
import { escapeLabel, pastedLink, segments, toFileUri, type Segment } from "./links.ts";
import { lastLineUnder } from "./tasks.ts";

const LINK_LINE = /^(\s*)[-*+]\s+🔗\s*(\S.*)$/u;

function indentWidth(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

/** The line written for a link. */
export function linkLine(link: string): string {
  return `- 🔗 ${link}`;
}

/** The indices of the link lines right under the entry at `at` (not those of its subtasks). */
export function linkLineIndices(lines: string[], at: number): number[] {
  const last = lastLineUnder(lines, at);
  let level = Infinity;
  for (let i = at + 1; i <= last; i++) {
    if (lines[i].trim() !== "") level = Math.min(level, indentWidth(lines[i]));
  }
  const out: number[] = [];
  for (let i = at + 1; i <= last; i++) {
    const m = lines[i].replace(/\r$/, "").match(LINK_LINE);
    if (m && indentWidth(m[1]) === level) out.push(i);
  }
  return out;
}

/** The links kept with the reminder at `at`, as written. Lines may end in "\r". */
export function linksOf(lines: string[], at: number): string[] {
  return linkLineIndices(lines, at).map((i) => lines[i].replace(/\r$/, "").match(LINK_LINE)![2].trim());
}

/**
 * The note with the links under the line at `at` replaced by `links`: where the first one was, or
 * else right after the details. Null when there is no such line.
 */
export function setLinks(content: string, at: number, links: string[]): string | null {
  const lines = content.split("\n");
  if (at < 0 || at >= lines.length) return null;
  const eol = lines[at].endsWith("\r") ? "\r" : "";
  const old = linkLineIndices(lines, at);
  const indent = childIndent(lines, at);
  for (const i of [...old].reverse()) lines.splice(i, 1);
  const where = old.length > 0 ? old[0] : noteRange(lines, at).to;
  lines.splice(where, 0, ...links.map((l) => `${indent}${linkLine(l)}${eol}`));
  return lines.join("\n");
}

/**
 * A new reminder, task or inbox line with its details, its links and any `more` lines (files,
 * subtasks) under it, for appending to the note.
 */
export function withExtras(line: string, notes: string, links: string[], more: string[] = []): string {
  const indent = childIndent([line], 0);
  return [line, ...noteLines(notes, indent), ...links.map((l) => indent + linkLine(l)), ...more.map((l) => indent + l)].join("\n");
}

/**
 * What typed or pasted text becomes in the links field: a Windows path or web address becomes a
 * link, and a link already written in Markdown stays as it is. Null for anything else.
 */
export function linkFromInput(value: string): string | null {
  const pasted = pastedLink(value);
  if (pasted !== null) return pasted;
  const text = value.trim();
  const parts = segments(text);
  return parts.length === 1 && parts[0].kind !== "text" ? text : null;
}

type LinkPart = Exclude<Segment, { kind: "text" }>;

function onlyLink(link: string): LinkPart | null {
  const parts = segments(link.trim());
  return parts.length === 1 && parts[0].kind !== "text" ? parts[0] : null;
}

/** The link as written with no name of its own: a path shows its file name, an address its site. */
function plain(part: LinkPart): string {
  if (part.kind === "file") return `[${escapeLabel(part.path)}](<${toFileUri(part.path)}>)`;
  if (part.kind === "web") return `<${encodeAngles(part.url)}>`;
  return `[[${part.target}]]`;
}

function encodeAngles(url: string): string {
  return url.replace(/</g, "%3C").replace(/>/g, "%3E");
}

/** The name given to a link, "" when it shows its own path, address or note. */
export function nameOf(link: string): string {
  const part = onlyLink(link);
  if (!part) return "";
  const own = onlyLink(plain(part));
  return own && own.text === part.text ? "" : part.text;
}

/** The link shown as `name` instead (its own path, address or note when the name is empty). */
export function renamed(link: string, name: string): string {
  const part = onlyLink(link);
  if (!part) return link;
  const label = name.trim().replace(/[\r\n]+/g, " ");
  if (label === "") return plain(part);
  if (part.kind === "note") return `[[${part.target}|${label.replace(/[|\]]/g, "")}]]`;
  const dest = part.kind === "file" ? toFileUri(part.path) : encodeAngles(part.url);
  return `[${escapeLabel(label)}](<${dest}>)`;
}
