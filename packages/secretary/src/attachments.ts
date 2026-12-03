// Files attached to a reminder: one line each, indented under it, holding a link. Pure module (no
// Obsidian imports).
//
//   - [ ] 2026-12-16 21:00 Pick the gifts
//       - [ ] Compare the lists
//       - 📎 [[gift list.png]]        <- an attachment: a list item (no checkbox) starting with 📎
//
// A file the plugin copied into the vault for an attachment is its own. Once no note links to it
// any more (the line was taken off, or the reminder deleted, and not undone), it goes to the trash.

import { lastLineUnder } from "./tasks.ts";

export interface Attachment {
  line: number;
  /** The line as it was read, without a trailing "\r". */
  raw: string;
  /** The link as written, such as "[[gift list.png]]" or "[list](gift%20list.png)". */
  link: string;
  /** Where the link points, as written, without a heading or alias: "gift list.png". */
  target: string;
}

const ATTACHMENT = /^\s*[-*+]\s+📎\s*(\S.*)$/u;
const WIKI = /^!?\[\[([^\]|#]*)[^\]]*\]\]/;
const MARKDOWN = /^!?\[[^\]]*\]\(<?([^)>]*)>?\)/;

/** The attachment lines under the line at `at`. Lines may end in "\r". */
export function attachmentsOf(lines: string[], at: number): Attachment[] {
  const out: Attachment[] = [];
  const last = lastLineUnder(lines, at);
  for (let line = at + 1; line <= last; line++) {
    const raw = lines[line].replace(/\r$/, "");
    const m = raw.match(ATTACHMENT);
    if (!m) continue;
    const link = m[1].trim();
    out.push({ line, raw, link, target: linkTarget(link) });
  }
  return out;
}

/** Where a link points, without a heading or alias; the text itself when it is not a link. */
export function linkTarget(link: string): string {
  const wiki = link.match(WIKI);
  if (wiki) return wiki[1].trim();
  const md = link.match(MARKDOWN);
  if (md) {
    try {
      return decodeURI(md[1].replace(/#.*$/, "")).trim();
    } catch {
      return md[1].trim();
    }
  }
  return link;
}

/** The line written for an attachment. */
export function attachmentLine(link: string): string {
  return `- 📎 ${link}`;
}

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;

export function isImage(path: string): boolean {
  return IMAGE.test(path);
}

/**
 * A file name that is safe in a vault: characters Obsidian or Windows refuse become "-". A pasted
 * image without a real name gets one from the time. Not "Pasted image …", as Obsidian names the
 * ones pasted into a note: plugins that rename those would ask about this one too.
 */
export function attachmentName(name: string, now: Date): string {
  const clean = name.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/^\.+/, "").trim();
  if (clean !== "" && !/^image\.\w+$/i.test(clean)) return clean;
  const ext = clean.match(/\.\w+$/)?.[0] ?? ".png";
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `Clipboard ${stamp}${ext}`;
}

/** `name` in `folder`, numbered ("name 1.png") when that path is taken. */
export function freePath(folder: string, name: string, taken: (path: string) => boolean): string {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  const at = (n: number) => `${folder ? `${folder}/` : ""}${n === 0 ? base : `${base} ${n}`}${ext}`;
  let n = 0;
  while (taken(at(n))) n++;
  return at(n);
}

/**
 * The files a canvas shows, from its JSON: Obsidian's link index covers notes only, so a picture
 * placed on a canvas would otherwise look unused. Empty for a canvas that cannot be read.
 */
export function canvasFiles(json: string): string[] {
  try {
    const nodes = (JSON.parse(json) as { nodes?: unknown }).nodes;
    if (!Array.isArray(nodes)) return [];
    return nodes.flatMap((n) => {
      const node = n as { type?: unknown; file?: unknown };
      return node.type === "file" && typeof node.file === "string" ? [node.file] : [];
    });
  } catch {
    return [];
  }
}

/** When each own file was first seen unlinked, as data.json keeps it; anything else is dropped. */
export function loadSince(raw: unknown, owned: string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (raw === null || typeof raw !== "object") return out;
  for (const [path, at] of Object.entries(raw as Record<string, unknown>)) {
    if (owned.includes(path) && typeof at === "number" && Number.isFinite(at)) out.set(path, at);
  }
  return out;
}

/**
 * The plugin's own files to trash: those no note has linked to for `graceMs`, so a line put back
 * with Undo, or a link the metadata cache has not caught up with yet, keeps its file. `since`
 * holds when each was first seen unlinked and is updated in place.
 */
export function filesToTrash(owned: string[], linked: Set<string>, since: Map<string, number>, now: number, graceMs: number): string[] {
  const out: string[] = [];
  for (const path of [...since.keys()]) if (!owned.includes(path) || linked.has(path)) since.delete(path);
  for (const path of owned) {
    if (linked.has(path)) continue;
    const first = since.get(path);
    if (first === undefined) since.set(path, now);
    else if (now - first >= graceMs) out.push(path);
  }
  return out;
}
