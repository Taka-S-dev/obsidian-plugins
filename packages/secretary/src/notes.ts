// A reminder's details: text too long for its line, written as plain lines indented right under it,
// before any subtask or attachment. That is how Markdown continues a list item, so the note reads
// the same in any editor, and Obsidian shows the lines under the reminder. Pure module (no Obsidian
// imports).
//
//   - [ ] 2026-12-16 10:00 Send the quote
//       Ask about the delivery date too.             <- details, one or more lines
//       - [ ] Check the prices                       <- links, subtasks and attachments come after
//
// A line that would read as something else under a list item (a list item, a heading, a quote, a
// table, a code fence) gets a backslash, which Markdown hides: "- x" is written "\- x".

/** The start of a line Markdown would read as something other than text. */
const SPECIAL = /^(?:[-*+]\s|\d+[.)]\s|#|>|\||```|~~~)/;

function indentWidth(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

/** The lines of the details under the line at `at`: indices from `at + 1`, possibly none. */
export function noteRange(lines: string[], at: number): { from: number; to: number } {
  const base = indentWidth(lines[at] ?? "");
  let to = at + 1;
  while (to < lines.length) {
    const line = lines[to].replace(/\r$/, "");
    if (line.trim() === "" || indentWidth(line) <= base || SPECIAL.test(line.trimStart())) break;
    to++;
  }
  return { from: at + 1, to };
}

/** The details under the reminder at `at`, one line each, "" when there are none. */
export function notesOf(lines: string[], at: number): string {
  const { from, to } = noteRange(lines, at);
  return lines
    .slice(from, to)
    .map((l) => unescape(l.replace(/\r$/, "").trim()))
    .join("\n");
}

/** The details as lines to write under a reminder, at `indent`. Empty lines are left out. */
export function noteLines(notes: string, indent: string): string[] {
  return notes
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .map((l) => indent + escape(l));
}

/** A line Markdown would read as something else, made to read as itself. */
function escape(line: string): string {
  if (!SPECIAL.test(line)) return line;
  // "1. x" becomes "1\. x": a backslash before a digit would show.
  const ordered = /^(\d+)[.)]/.exec(line);
  return ordered ? `${ordered[1]}\\${line.slice(ordered[1].length)}` : `\\${line}`;
}

function unescape(line: string): string {
  return line.replace(/^\\(?=[-*+#>|`~])/, "").replace(/^(\d+)\\([.)])/, "$1$2");
}

/** The indent for lines under a reminder: as the lines under it already are, or one level deeper. */
export function childIndent(lines: string[], at: number): string {
  const own = (lines[at] ?? "").match(/^[ \t]*/)![0];
  const next = lines[at + 1]?.replace(/\r$/, "");
  if (next !== undefined && next.trim() !== "" && indentWidth(next) > indentWidth(own)) return next.match(/^[ \t]*/)![0];
  return own + (own.includes("\t") ? "\t" : "    ");
}

/**
 * The note with the details under the line at `at` replaced by `notes` (taken off when empty);
 * null when there is no such line. Line endings follow the reminder's own line.
 */
export function setNotes(content: string, at: number, notes: string): string | null {
  const lines = content.split("\n");
  if (at < 0 || at >= lines.length) return null;
  const eol = lines[at].endsWith("\r") ? "\r" : "";
  const { from, to } = noteRange(lines, at);
  lines.splice(from, to - from);
  const added = noteLines(notes, childIndent(lines, at)).map((l) => l + eol);
  lines.splice(from, 0, ...added);
  return lines.join("\n");
}
