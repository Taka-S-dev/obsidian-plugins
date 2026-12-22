// What the status bar shows for a selection of cells, as in a spreadsheet. Pure module (no
// Obsidian imports) so it is testable.

export interface Summary {
  /** Cells that hold anything; a list counts once. */
  count: number;
  /** Cells that hold one number; only these are summed and averaged. */
  numbers: number;
  sum: number;
}

/** A number written in a cell: "12", "-3.5", "1,234". Dates, versions and words are not. */
export function parseNumber(text: string): number | null {
  const t = text.trim();
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(t)) return null;
  return Number(t.replace(/,/g, ""));
}

/** Each cell is given as its values: none or one blank for an empty cell, several for a list. */
export function summarize(cells: string[][]): Summary {
  const out: Summary = { count: 0, numbers: 0, sum: 0 };
  for (const values of cells) {
    const filled = values.filter((v) => v.trim() !== "");
    if (!filled.length) continue;
    out.count++;
    const n = filled.length === 1 ? parseNumber(filled[0]!) : null;
    if (n === null) continue;
    out.numbers++;
    out.sum += n;
  }
  return out;
}

/** Up to six decimals, with float noise such as 0.1 + 0.2 rounded away. */
export function formatNumber(n: number, locale?: string): string {
  return n.toLocaleString(locale, { maximumFractionDigits: 6 });
}
