// Cell editing for the table view: turning typed text into a property value and back, reading
// and writing tab-separated text for the clipboard, and planning where pasted cells go.
// Pure module (no Obsidian imports) so it can be tested.

/** The kinds of property Obsidian assigns (its "widget"), as far as editing tells them apart. */
export type Kind = "text" | "list" | "tags" | "number" | "checkbox" | "date" | "datetime";

/** Maps Obsidian's widget name to a kind. Unknown widgets edit as text. */
export function kindOf(widget: string | undefined): Kind {
  switch (widget) {
    case "multitext":
    case "aliases":
      return "list";
    case "tags":
      return "tags";
    case "number":
    case "checkbox":
    case "date":
    case "datetime":
      return widget;
    default:
      return "text";
  }
}

export type Parsed = { ok: true; value: unknown } | { ok: false; reason: "number" | "checkbox" };

const TRUE = new Set(["true", "yes", "y", "1", "on", "はい", "✓", "☑"]);
const FALSE = new Set(["false", "no", "n", "0", "off", "いいえ", "", "☐"]);

/**
 * The value to store for text typed into a cell. Empty text clears the cell (null, which Obsidian
 * shows as an empty property). Lists split on commas and line breaks; tags drop a leading #.
 */
export function parseInput(text: string, kind: Kind): Parsed {
  const t = text.trim();
  switch (kind) {
    case "list":
    case "tags": {
      const items = t.split(/[,\n、]/).map((s) => s.trim()).filter(Boolean);
      const out = kind === "tags" ? items.map((s) => s.replace(/^#+/, "")).filter(Boolean) : items;
      return { ok: true, value: out.length ? [...new Set(out)] : null };
    }
    case "number": {
      if (t === "") return { ok: true, value: null };
      const n = Number(t.replace(/,/g, ""));
      return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, reason: "number" };
    }
    case "checkbox": {
      const l = t.toLowerCase();
      if (TRUE.has(l)) return { ok: true, value: true };
      if (FALSE.has(l)) return { ok: true, value: false };
      return { ok: false, reason: "checkbox" };
    }
    case "date":
    case "datetime":
      // Spreadsheets copy dates as 2026/12/19; properties are stored as 2026-12-19.
      return { ok: true, value: t === "" ? null : t.replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/, (_, y, m, d) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`) };
    default:
      return { ok: true, value: t === "" ? null : t };
  }
}

/** The text a stored property value is edited and copied as. */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(formatValue).filter(Boolean).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Tab-separated text, quoting cells that hold a tab, line break or quote, as spreadsheets do. */
export function toTsv(grid: readonly (readonly string[])[]): string {
  const cell = (s: string) => (/[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return grid.map((row) => row.map(cell).join("\t")).join("\n");
}

/** Reads tab-separated text from a spreadsheet or another table, with quoted cells. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const src = text.replace(/\r\n?/g, "\n");
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 2;
        continue;
      }
      if (ch === '"') quoted = false;
      else cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
    i++;
  }
  // A trailing line break, which spreadsheets add, does not start another row.
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** The range with its corners in order. */
export function normalize(r: Range): Range {
  return { r0: Math.min(r.r0, r.r1), c0: Math.min(r.c0, r.c1), r1: Math.max(r.r0, r.r1), c1: Math.max(r.c0, r.c1) };
}

export interface CellWrite {
  r: number;
  c: number;
  text: string;
}

/**
 * Where pasted cells go. One copied cell fills the whole selection. A block of cells goes in from
 * the selection's top-left corner; it repeats to fill the selection when the selection is a whole
 * multiple of it, as in a spreadsheet. Cells past the table's last row or column are dropped.
 */
export function planPaste(grid: readonly (readonly string[])[], selection: Range, rows: number, cols: number): CellWrite[] {
  const sel = normalize(selection);
  const h = grid.length;
  const w = Math.max(0, ...grid.map((r) => r.length));
  if (!h || !w) return [];
  const selH = sel.r1 - sel.r0 + 1;
  const selW = sel.c1 - sel.c0 + 1;
  const tile = selH % h === 0 && selW % w === 0;
  const outH = tile ? selH : h;
  const outW = tile ? selW : w;
  const out: CellWrite[] = [];
  for (let i = 0; i < outH; i++) {
    for (let j = 0; j < outW; j++) {
      const r = sel.r0 + i;
      const c = sel.c0 + j;
      if (r >= rows || c >= cols) continue;
      out.push({ r, c, text: grid[i % h][j % w] ?? "" });
    }
  }
  return out;
}

/** Characters a file name cannot hold on some system Obsidian runs on, or that break links. */
export const BAD_NAME = /[\\/:*?"<>|#^[\]]/;

/** Where the item being typed starts: after the last separator in a list, else at the start. */
export function tokenStart(text: string, list: boolean): number {
  if (!list) return 0;
  const m = /[,\n、][ \t]*(?=[^,\n、]*$)/.exec(text);
  return m ? m.index + m[0].length : 0;
}

/**
 * Suggestions for what is being typed: values starting with it first, then values containing it,
 * case-insensitive, each group in natural order. `taken` (items already in a list) are left out,
 * and so is a value equal to what was typed when it is the only match.
 */
export function suggest(candidates: readonly string[], typed: string, taken: readonly string[] = [], limit = 50): string[] {
  const q = typed.trim().toLowerCase();
  const skip = new Set(taken.map((t) => t.toLowerCase()));
  const seen = new Set<string>();
  const starts: string[] = [];
  const contains: string[] = [];
  for (const c of candidates) {
    const l = c.toLowerCase();
    if (!c || seen.has(l) || skip.has(l)) continue;
    seen.add(l);
    if (!q || l.startsWith(q)) starts.push(c);
    else if (l.includes(q)) contains.push(c);
  }
  const order = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  const out = [...starts.sort(order), ...contains.sort(order)].slice(0, limit);
  return out.length === 1 && out[0].toLowerCase() === q ? [] : out;
}

/**
 * A property value with one value replaced, for replacing a value across many notes. `from` is the
 * value as the filter list shows it (EMPTY for an empty cell); `to` is the new value as stored,
 * or null to remove it. In a list only the matching item changes, and repeats are merged; an
 * empty cell is filled only when `from` is EMPTY. Tags compare without their #.
 */
export function replaceIn(raw: unknown, from: string, to: unknown, kind: Kind): { changed: boolean; value: unknown } {
  const tags = kind === "tags";
  const key = (v: unknown) => (tags ? String(v).trim().replace(/^#+/, "") : String(v).trim());
  const want = tags ? from.replace(/^#+/, "") : from;
  const isEmptyRaw = raw === null || raw === undefined || raw === "" || (Array.isArray(raw) && raw.length === 0);
  let value: unknown;
  if (kind === "list" || tags) {
    const items: unknown[] = Array.isArray(raw) ? raw : isEmptyRaw ? [] : [raw];
    const toItems: unknown[] = to === null || to === undefined ? [] : Array.isArray(to) ? to : [to];
    if (want === EMPTY_VALUE) {
      if (!isEmptyRaw) return { changed: false, value: raw };
      value = toItems.length ? toItems : null;
    } else {
      if (!items.some((i) => key(i) === want)) return { changed: false, value: raw };
      const seen = new Set<string>();
      const out: unknown[] = [];
      for (const item of items.flatMap((i) => (key(i) === want ? toItems : [i]))) {
        const k = key(item);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(item);
      }
      value = out.length ? out : null;
    }
  } else if (want === EMPTY_VALUE) {
    if (!isEmptyRaw) return { changed: false, value: raw };
    value = to ?? null;
  } else {
    if (isEmptyRaw || Array.isArray(raw) || key(raw) !== want) return { changed: false, value: raw };
    value = to ?? null;
  }
  return { changed: JSON.stringify(value ?? null) !== JSON.stringify(raw ?? null), value };
}

/** The filter list's value for an empty cell; the same as EMPTY in filters.ts. */
const EMPTY_VALUE = "";
