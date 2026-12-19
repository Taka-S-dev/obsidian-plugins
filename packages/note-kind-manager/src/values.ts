// Turning typed text into a property value and back, and ranking suggestions for what is being
// typed. Pure module (no Obsidian imports) so it can be tested.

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
 * The value typed for a property to add, in the type of the template's value: a list for a list,
 * a number or true/false where the template has one, else text. Empty text adds it without a value.
 */
export function valueLike(text: string, template: unknown): unknown {
  const kind: Kind = Array.isArray(template) ? "list" : typeof template === "number" ? "number" : typeof template === "boolean" ? "checkbox" : "text";
  const parsed = parseInput(text, kind);
  return parsed.ok ? parsed.value : text.trim() || null;
}
