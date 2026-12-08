// Headings, how deep each line sits under them, and the stylesheet that shows it.
// Pure module (no Obsidian imports), so all of it is unit-testable.

export type Level = 1 | 2 | 3 | 4 | 5 | 6;
export const LEVELS: Level[] = [1, 2, 3, 4, 5, 6];

/** The deepest a line is indented: under an H6. */
export const MAX_DEPTH = 6;

/** The widest one step may be, in pixels. */
export const MAX_INDENT = 80;

export interface Heading {
  /** 0-based line number. */
  line: number;
  level: Level;
}

/**
 * The headings in Markdown text, by line. Lines in the front matter and in fenced code blocks are
 * not headings, whatever they start with.
 */
export function findHeadings(text: string): Heading[] {
  const lines = text.split(/\r?\n/);
  const out: Heading[] = [];
  let i = 0;
  if (lines[0]?.trimEnd() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(l));
    if (end > 0) i = end + 1;
  }
  let fence: { char: string; length: number } | null = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      // A fence ends with the same character, at least as many, and nothing else on the line.
      if (f && f[1][0] === fence.char && f[1].length >= fence.length && line.trim() === f[1]) fence = null;
      continue;
    }
    if (f) {
      fence = { char: f[1][0], length: f[1].length };
      continue;
    }
    const h = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(line);
    if (h) out.push({ line: i, level: h[1].length as Level });
  }
  return out;
}

/**
 * How many steps each line is indented, by line: the text under a heading one step per level, the
 * heading itself one step less, so it stands out to the left of its text. Lines before the first
 * heading are not indented. With `fromTop`, the highest level in the text counts as the first, so
 * a note whose headings start at H2 is not indented by an empty step.
 */
export function depthsOf(headings: Heading[], lineCount: number, fromTop: boolean): number[] {
  const depths = new Array<number>(lineCount).fill(0);
  if (headings.length === 0) return depths;
  const shift = fromTop ? Math.min(...headings.map((h) => h.level)) - 1 : 0;
  for (let n = 0; n < headings.length; n++) {
    const h = headings[n];
    const step = Math.min(h.level - shift, MAX_DEPTH);
    const end = n + 1 < headings.length ? headings[n + 1].line : lineCount;
    if (h.line < lineCount) depths[h.line] = step - 1;
    for (let line = h.line + 1; line < Math.min(end, lineCount); line++) depths[line] = step;
  }
  return depths;
}

export type Weight = "theme" | "normal" | "semibold" | "bold";
export type Underline = "none" | "thin" | "thick";
export type Color = "theme" | "muted" | "custom";

export interface LevelStyle {
  /** Size against the text, as 1.5 for one and a half times; 0 leaves the theme's size. */
  size: number;
  weight: Weight;
  color: Color;
  /** #rrggbb, used when color is "custom". */
  custom: string;
  underline: Underline;
}

export interface Settings {
  /** Indenting (and its guides) on; heading styles apply either way. */
  indenting: boolean;
  /** On a phone or a narrow window, every step half as wide. */
  narrowHalf: boolean;
  /** Pixels each step adds, by step (the first is under the top level); 0 adds nothing. */
  indents: number[];
  /** The highest heading in a note counts as the first level. */
  fromTop: boolean;
  /** A thin vertical line for each step, so it shows which heading a line sits under. */
  guides: boolean;
  levels: Record<Level, LevelStyle>;
}

const THEME_STYLE: LevelStyle = { size: 0, weight: "theme", color: "theme", custom: "#5b8def", underline: "none" };

/** Indenting on, every heading as the theme draws it. */
export function defaultSettings(): Settings {
  return {
    indenting: true,
    narrowHalf: true,
    indents: new Array<number>(MAX_DEPTH).fill(24),
    fromTop: true,
    guides: true,
    levels: Object.fromEntries(LEVELS.map((l) => [l, { ...THEME_STYLE }])) as Record<Level, LevelStyle>,
  };
}

/**
 * Headings set apart by size, weight and space, in the theme's colours: larger and heavier from
 * H1 down, a thin line under H1, and H5 and H6 a little muted, close to the text.
 */
export function suggestedLevels(): Record<Level, LevelStyle> {
  const size: Record<Level, number> = { 1: 1.6, 2: 1.35, 3: 1.15, 4: 1.05, 5: 1, 6: 0.95 };
  return Object.fromEntries(
    LEVELS.map((l) => [
      l,
      {
        ...THEME_STYLE,
        size: size[l],
        weight: l === 1 ? "bold" : "semibold",
        color: l >= 5 ? "muted" : "theme",
        underline: l === 1 ? "thin" : "none",
      },
    ]),
  ) as Record<Level, LevelStyle>;
}

const WEIGHTS = new Set<string>(["theme", "normal", "semibold", "bold"]);
const UNDERLINES = new Set<string>(["none", "thin", "thick"]);
const COLORS = new Set<string>(["theme", "muted", "custom"]);

/** Settings as saved, with anything missing or out of range set back to the default. */
export function loadSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (raw === null || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const px = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.round(v), 0), MAX_INDENT) : fallback);
  const savedIndents = Array.isArray(r.indents) ? r.indents : [];
  const indents = d.indents.map((def, i) => px(savedIndents[i], def));
  const fromTop = typeof r.fromTop === "boolean" ? r.fromTop : d.fromTop;
  const guides = typeof r.guides === "boolean" ? r.guides : d.guides;
  const indenting = typeof r.indenting === "boolean" ? r.indenting : d.indenting;
  const narrowHalf = typeof r.narrowHalf === "boolean" ? r.narrowHalf : d.narrowHalf;
  const saved = (r.levels !== null && typeof r.levels === "object" ? r.levels : {}) as Record<string, unknown>;
  const levels = Object.fromEntries(
    LEVELS.map((l) => {
      const v = (saved[l] !== null && typeof saved[l] === "object" ? saved[l] : {}) as Record<string, unknown>;
      const base = d.levels[l];
      return [
        l,
        {
          size: typeof v.size === "number" && v.size >= 0.5 && v.size <= 3 ? v.size : base.size,
          weight: typeof v.weight === "string" && WEIGHTS.has(v.weight) ? (v.weight as Weight) : base.weight,
          color: typeof v.color === "string" && COLORS.has(v.color) ? (v.color as Color) : base.color,
          custom: typeof v.custom === "string" && /^#[0-9a-f]{6}$/i.test(v.custom) ? v.custom.toLowerCase() : base.custom,
          underline: typeof v.underline === "string" && UNDERLINES.has(v.underline) ? (v.underline as Underline) : base.underline,
        },
      ];
    }),
  ) as Record<Level, LevelStyle>;
  return { indenting, narrowHalf, indents, fromTop, guides, levels };
}

/** The class a line, or a block in reading view, gets for its depth; none at depth 0. */
export function depthClass(depth: number): string | null {
  return depth > 0 ? `heading-levels-d${Math.min(depth, MAX_DEPTH)}` : null;
}

/** A note with this in its cssclasses property is shown as if the plugin were off. */
export const OFF_CLASS = "heading-levels-off";

/** A window at most this wide counts as narrow. */
export const NARROW_PX = 600;

/** The class names in a note's cssclasses property, which may be a list or one string of names. */
export function classesOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,]+/) : [])
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * A note's cssclasses property with `cls` added or taken out. The property may be a list or one
 * string of names; the result is a list, or undefined when nothing is left, so the property goes.
 */
export function withClass(value: unknown, cls: string, on: boolean): string[] | undefined {
  const rest = classesOf(value).filter((n) => n !== cls);
  const out = on ? [...rest, cls] : rest;
  return out.length > 0 ? out : undefined;
}

const WEIGHT_VALUE: Record<Exclude<Weight, "theme">, string> = { normal: "400", semibold: "600", bold: "700" };
const LINE: Record<Exclude<Underline, "none">, string> = {
  thin: "1px solid color-mix(in srgb, currentColor 30%, transparent)",
  thick: "2px solid color-mix(in srgb, currentColor 60%, transparent)",
};

/**
 * Where each depth starts, in pixels from the left: the steps above it added up, so a step can be
 * wider or narrower than the next. Index 0 is depth 0.
 */
export function offsets(indents: number[]): number[] {
  const out = [0];
  for (let d = 1; d <= MAX_DEPTH; d++) out.push(out[d - 1] + (indents[d - 1] ?? 0));
  return out;
}

/**
 * Where the guide of each step is drawn for a line at `depth`, in pixels from where depth 0
 * starts: a little into each step, none for a step 0 wide.
 */
export function guidePositions(indents: number[], depth: number): number[] {
  const at = offsets(indents);
  const out: number[] = [];
  for (let k = 1; k <= Math.min(depth, MAX_DEPTH); k++) {
    const width = indents[k - 1] ?? 0;
    if (width > 0) out.push(at[k - 1] + Math.min(6, Math.floor(width / 2)));
  }
  return out;
}

/**
 * The stylesheet for the settings: the indent of each depth in the editor and in reading view,
 * its guides, and each heading's size, weight, colour and underline. Only what differs from the
 * theme is written, so a theme's own heading styles are left alone. A note with OFF_CLASS gets
 * none of it. A note embedded in another is not indented inside its frame, which is indented with
 * the text around it already.
 */
export function buildCss(s: Settings): string {
  const editor = `.markdown-source-view.mod-cm6:not(.${OFF_CLASS})`;
  const reading = `.markdown-preview-view:not(.${OFF_CLASS})`;
  // The exclusion is on the section itself: the note around an embed is an ancestor of the embed's sections too.
  const readingBlocks = `.markdown-preview-view:not(.${OFF_CLASS}) .markdown-preview-section:not(.markdown-embed *)`;
  const out: string[] = [];
  // Every width is scaled by a variable, so a phone or a narrow window can halve them all at once.
  const scaled = (n: number) => `calc(${n}px * var(--heading-levels-scale, 1))`;
  const at = offsets(s.indents);
  for (let d = 1; d <= MAX_DEPTH && s.indenting; d++) {
    const total = at[d];
    if (total === 0) continue;
    const px = scaled(total);
    // Lines in the editor carry their own padding (lists hang their wrapped text with it), and
    // Obsidian holds their margins at 0, so a line is moved right and made as much narrower.
    // Blocks drawn in place of text (tables, callouts, embeds) get the same.
    out.push(`${editor} .cm-content > .heading-levels-d${d} { position: relative; inset-inline-start: ${px}; width: calc(100% - ${px}); }`);
    out.push(`${readingBlocks} > .heading-levels-d${d} { position: relative; padding-inline-start: ${px}; }`);
    const guides = s.guides ? guidePositions(s.indents, d) : [];
    if (guides.length > 0) {
      const lines = [
        `content: ""; position: absolute; top: 0; bottom: 0; width: ${px}; pointer-events: none;`,
        `background-image: ${guides.map(() => "linear-gradient(var(--indentation-guide-color), var(--indentation-guide-color))").join(", ")};`,
        `background-size: 1px 100%; background-repeat: no-repeat; background-position: ${guides.map((x) => `${scaled(x)} 0`).join(", ")};`,
      ].join(" ");
      // In the editor the line has been moved, so the guides go in the space it left; in reading
      // view the block is padded, so they go in the padding.
      out.push(`${editor} .cm-content > .heading-levels-d${d}::after { ${lines} inset-inline-end: 100%; }`);
      out.push(`${readingBlocks} > .heading-levels-d${d}::after { ${lines} inset-inline-start: 0; }`);
    }
  }
  if (s.indenting && s.narrowHalf) {
    out.push(`body.is-phone { --heading-levels-scale: 0.5; }`);
    out.push(`@media (max-width: ${NARROW_PX}px) { body { --heading-levels-scale: 0.5; } }`);
  }
  const vars: string[] = [];
  for (const l of LEVELS) {
    const v = s.levels[l];
    if (v.size > 0) vars.push(`--h${l}-size: ${v.size}em;`);
    if (v.weight !== "theme") vars.push(`--h${l}-weight: ${WEIGHT_VALUE[v.weight]};`);
    if (v.color === "muted") vars.push(`--h${l}-color: var(--text-muted);`);
    if (v.color === "custom") vars.push(`--h${l}-color: ${v.custom};`);
    if (v.underline !== "none") {
      out.push(`${reading} h${l} { padding-bottom: 0.2em; border-bottom: ${LINE[v.underline]}; }`);
      out.push(`${editor} .cm-line.HyperMD-header-${l} { padding-bottom: 0.15em; border-bottom: ${LINE[v.underline]}; }`);
    }
  }
  if (vars.length > 0) out.unshift(`${editor}, ${reading} { ${vars.join(" ")} }`);
  return out.join("\n");
}
