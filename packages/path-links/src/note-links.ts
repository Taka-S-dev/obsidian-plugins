// The links written in notes, for the link finder: found in a note's text, then narrowed down by
// what is typed. Pure module (no Obsidian imports) so it is testable.

import { filePath } from "./paths.ts";

export interface NoteLink {
  /** The link's text as shown, or its target when it has none. */
  label: string;
  /** A Windows path for a file:// link, the URL for a web link. */
  target: string;
  kind: "file" | "web";
  /** 0-based line in the note. */
  line: number;
  /** The nearest heading above it, without the #s; "" for none. */
  heading: string;
  /** The rest of its line, without the links and the list marker: often what it is for. */
  context: string;
  /** For a link in a list item indented under another, the words of that item; "" otherwise. */
  parent: string;
  /** Other words on its line that are not its name (the other cells of a table row): found, not shown. */
  more: string;
}

export interface LinkedNote {
  path: string;
  /** The note's name, without folder or extension. */
  name: string;
  /** Its other names (the aliases property), found like the name. */
  aliases: string[];
  links: NoteLink[];
}

export interface FoundLink {
  note: LinkedNote;
  link: NoteLink;
}

// [label](<target>) or [label](target); the label may hold escaped brackets.
const MARKDOWN = /\[((?:\\.|[^\]\\\n])*)\]\((?:<([^>\n]*)>|([^\s)]+))\)/g;
// <https://...> or <file:...>
const AUTOLINK = /<((?:https?|file):[^>\s]+)>/gi;
// A bare https:// URL, which Obsidian shows as a link too.
const BARE = /(?<![(<\w])https?:\/\/[^\s<>)\]]+/gi;
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const LIST_MARK = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/;

/** A Markdown escape taken off: "C\:\\a" reads "C:\a". */
function unescape(text: string): string {
  return text.replace(/\\([\\`*_{}[\]()#+\-.!|~=%&<>$:])/g, "$1");
}

type Found = Omit<NoteLink, "heading" | "context" | "parent" | "more">;

function toLink(label: string, href: string, line: number): Found | null {
  if (/^https?:\/\//i.test(href)) return { label: label || href, target: href, kind: "web", line };
  const path = filePath(href);
  return path === null ? null : { label: label || path, target: path, kind: "file", line };
}

/**
 * What to call a link in a list. Links pasted as paths show the path as their text, so what they
 * are for is written next to them, in the item they are listed under, or in the heading above:
 * that comes first then, in that order.
 */
export function linkTitle(link: NoteLink): string {
  if (link.label !== link.target) return link.label;
  return link.context || link.parent || link.heading || link.label;
}

/** How far a line is indented, a tab counting as four spaces. */
function indentOf(line: string): number {
  return (/^[ \t]*/.exec(line)?.[0] ?? "").replace(/\t/g, "    ").length;
}

/** The file:// and web links in a note, in order. Links in code blocks are left out. */
export function extractLinks(text: string): NoteLink[] {
  const found: NoteLink[] = [];
  let fence: string | null = null;
  let heading = "";
  // The list items above, outermost first, each with its indent and words.
  let items: { indent: number; words: string }[] = [];
  text.split(/\r?\n/).forEach((source, line) => {
    const open = FENCE.exec(source);
    if (open) {
      if (fence === null) fence = open[1];
      else if (open[1] === fence) fence = null;
      return;
    }
    if (fence !== null) return;
    const h = HEADING.exec(source);
    if (h) {
      heading = unescape(h[1]);
      items = [];
    }
    // Each match blanks what it took, so an autolink or bare URL is not found twice.
    let rest = source;
    const links: Found[] = [];
    const take = (re: RegExp, make: (m: RegExpMatchArray) => Found | null) => {
      for (const m of rest.matchAll(re)) {
        const link = make(m);
        if (link) links.push(link);
        rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index! + m[0].length);
      }
    };
    take(MARKDOWN, (m) => toLink(unescape(m[1]).trim(), (m[2] ?? m[3]).trim(), line));
    take(AUTOLINK, (m) => toLink("", m[1], line));
    // A full stop or comma right after a bare URL ends the sentence, not the URL.
    take(BARE, (m) => toLink("", m[0].replace(/[.,;:!?]+$/, ""), line));
    // The line's own words, with separators left between links ("Name: ", " / ") trimmed off.
    // Marks alone (an emoji put before a link, say) do not say what it is for.
    const words = (t: string) => {
      // An arrow left pointing at the link ("Site ->") goes too.
      const w = unescape(t).replace(/\s+/g, " ").replace(/(?:\s*(?:->|=>|→))+\s*$/, "").replace(/^[\s:：|/、,-]+|[\s:：|/、,-]+$/g, "");
      return /[\p{L}\p{N}]/u.test(w) ? w : "";
    };
    let context = "";
    let more = "";
    if (TABLE_ROW.test(source)) {
      // A table row: the first cell with words names it; the other cells are found, not shown.
      const cells = rest.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(words).filter(Boolean);
      context = cells[0] ?? "";
      more = cells.slice(1).join(" ");
    } else if (!h) {
      context = words(rest.replace(LIST_MARK, ""));
    }
    const indent = indentOf(source);
    const isItem = LIST_MARK.test(source);
    if (source.trim() !== "" && !h) {
      // Items at this depth or deeper are done; a line that is not an item ends the list.
      items = isItem ? items.filter((i) => i.indent < indent) : indent > 0 ? items.filter((i) => i.indent < indent) : [];
    }
    const parent = isItem && items.length > 0 ? items[items.length - 1].words : "";
    if (isItem) items.push({ indent, words: context });
    for (const link of links) found.push({ ...link, heading, context, parent, more });
  });
  return found;
}

/**
 * The links for what is typed, grouped by note. Every word typed must appear in the note's name or
 * aliases, or in the link's text or target: a note found by its name brings all its links. Notes whose
 * name matches come first; within that, the order given (most recently changed first, say).
 */
export function findLinks(notes: LinkedNote[], query: string): FoundLink[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const byName: FoundLink[] = [];
  const byLink: FoundLink[] = [];
  for (const note of notes) {
    const names = [note.name, ...note.aliases].join(" ");
    if (has(names)) {
      for (const link of note.links) byName.push({ note, link });
      continue;
    }
    for (const link of note.links) {
      if (has(`${names} ${link.heading} ${link.parent} ${link.context} ${link.more} ${link.label} ${link.target}`)) byLink.push({ note, link });
    }
  }
  return [...byName, ...byLink];
}

/** What marks a link as the same one when it is opened again. */
export function linkKey(link: Pick<NoteLink, "kind" | "target">): string {
  return `${link.kind}:${link.target}`;
}

/** The recently opened list after opening one: it goes to the top, the list kept to `limit`. */
export function remember(recent: string[], key: string, limit: number): string[] {
  return [key, ...recent.filter((k) => k !== key)].slice(0, limit);
}
