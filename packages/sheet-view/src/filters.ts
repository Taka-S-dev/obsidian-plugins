// Column filters for the table view. Pure module (no Obsidian imports) so it can be tested.
//
// A column's filter is either the list of values to keep, the way a spreadsheet's filter button
// keeps the ticked values, or a text condition such as "contains desi". A row stays when it
// passes every filtered column. A cell holds several values when its property is a list.
// An empty cell has the single value EMPTY.

/** In the order a spreadsheet's text filter lists them. */
export const TEXT_OPS = ["equals", "notEquals", "contains", "notContains", "startsWith", "endsWith"] as const;
export type TextOp = (typeof TEXT_OPS)[number];

/** A text condition, matched without regard to case. Kept as a condition, so values added later follow it. */
export interface TextCondition {
  op: TextOp;
  text: string;
}

/** Kept values, or a text condition. */
export type ColumnFilter = string[] | TextCondition;

/** Filters by property id, such as `note.category`. A column with no entry is not filtered. */
export type ColumnFilters = Record<string, ColumnFilter>;

/** The value of an empty cell. */
export const EMPTY = "";

/** Reads filters stored in the view's config, dropping anything malformed. */
export function readFilters(raw: unknown): ColumnFilters {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: ColumnFilters = {};
  for (const [prop, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      out[prop] = [...new Set(value.filter((v): v is string => typeof v === "string"))];
    } else if (isCondition(value)) {
      out[prop] = { op: value.op, text: value.text };
    }
  }
  return out;
}

export function isCondition(f: unknown): f is TextCondition {
  if (!f || typeof f !== "object" || Array.isArray(f)) return false;
  const c = f as Record<string, unknown>;
  return TEXT_OPS.includes(c.op as TextOp) && typeof c.text === "string" && c.text.trim() !== "";
}

/** Whether one value meets a text condition. An empty cell contains nothing. */
export function meets(value: string, cond: TextCondition): boolean {
  const v = value.toLowerCase();
  const t = cond.text.trim().toLowerCase();
  switch (cond.op) {
    case "equals":
      return v === t;
    case "notEquals":
      return v !== t;
    case "contains":
      return v.includes(t);
    case "notContains":
      return !v.includes(t);
    case "startsWith":
      return v.startsWith(t);
    case "endsWith":
      return v.endsWith(t);
  }
}

/**
 * Whether a cell's values pass a column's filter. A list passes when any item is kept or meets
 * the condition; for the negative conditions no item may match, so a tag list holding the text
 * is hidden as a whole.
 */
export function cellPasses(values: readonly string[], filter: ColumnFilter): boolean {
  if (!isCondition(filter)) {
    const set = new Set(filter);
    return values.some((v) => set.has(v));
  }
  const negative = filter.op === "notContains" || filter.op === "notEquals";
  return negative ? values.every((v) => meets(v, filter)) : values.some((v) => meets(v, filter));
}

/** Whether a row passes every column filter, leaving out `except` (used to list that column's values). */
export function passes(valuesOf: (prop: string) => string[], filters: ColumnFilters, except?: string): boolean {
  for (const [prop, filter] of Object.entries(filters)) {
    if (prop === except) continue;
    if (!cellPasses(valuesOf(prop), filter)) return false;
  }
  return true;
}

/** The offered values a column's filter lets through, to tick in its list. */
export function keptValues(filter: ColumnFilter | undefined, offered: readonly string[]): string[] {
  if (!filter) return [...offered];
  return offered.filter((v) => cellPasses([v], filter));
}

/**
 * The values to keep when OK is pressed. While the list is narrowed by a search, only the ticked
 * values still shown are kept, as in a spreadsheet; without a search every ticked value is.
 */
export function chosenValues(boxes: readonly { value: string; checked: boolean; shown: boolean }[], searching: boolean): string[] {
  return boxes.filter((b) => b.checked && (!searching || b.shown)).map((b) => b.value);
}

/** The filters with one column's filter set to a text condition, or removed when the text is blank. */
export function withCondition(filters: ColumnFilters, prop: string, cond: TextCondition): ColumnFilters {
  const out = { ...filters };
  if (isCondition(cond)) out[prop] = { op: cond.op, text: cond.text.trim() };
  else delete out[prop];
  return out;
}

export interface ValueCount {
  value: string;
  count: number;
}

/**
 * The values a column takes over the given rows, each with the number of rows holding it,
 * in natural order with the empty value last.
 */
export function distinctValues<T>(rows: readonly T[], valuesOf: (row: T) => string[]): ValueCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const v of new Set(valuesOf(row))) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => compareValues(a.value, b.value));
}

/** Natural order ("2" before "10"), case-insensitive, with the empty value last. */
export function compareValues(a: string, b: string): number {
  if (a === b) return 0;
  if (a === EMPTY) return 1;
  if (b === EMPTY) return -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }) || (a < b ? -1 : 1);
}

/**
 * The filters with one column's kept values replaced. Keeping every value the column offers, or
 * passing null, removes the column's filter, so a new value added later is not hidden.
 */
export function withColumn(filters: ColumnFilters, prop: string, kept: readonly string[] | null, offered: readonly string[]): ColumnFilters {
  const out = { ...filters };
  const keep = kept ? [...new Set(kept)] : null;
  if (!keep || offered.every((v) => keep.includes(v))) delete out[prop];
  else out[prop] = keep;
  return out;
}

/** Whether any column is filtered. */
export function isFiltered(filters: ColumnFilters): boolean {
  return Object.keys(filters).length > 0;
}
