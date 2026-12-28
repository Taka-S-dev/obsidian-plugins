// Kinds of note and their definitions. Pure module (no Obsidian imports) so it can be tested.
//
// A kind ties a folder to a template. The template's front matter is the kind's definition: its
// keys, in order, are the properties a note of that kind has, and their values are the defaults.
// A note says its kind with one property (the kind property, set in the settings) holding the
// value the template gives it; a note without that property takes the kind of its folder.

export interface NoteKind {
  /** Shown in the form's title, such as "Knowledge". */
  name: string;
  /** Vault path of the folder whose notes (and those in its subfolders) are of this kind. */
  folder: string;
  /** Vault path of the template whose front matter defines the kind. */
  template: string;
}

export interface Settings {
  kinds: NoteKind[];
  /** Open the form when a new note of a kind gets its properties. */
  openOnCreate: boolean;
  /** The property that names a note's kind, such as note_type: knowledge. */
  kindProperty: string;
  /** Where a base made from the overview goes; empty for the kind's folder, or the vault's top. */
  basesFolder: string;
}

export const DEFAULT_KIND_PROPERTY = "note_type";

export function defaultSettings(): Settings {
  return { kinds: [], openOnCreate: true, kindProperty: DEFAULT_KIND_PROPERTY, basesFolder: "" };
}

/** Reads saved settings, dropping anything malformed. */
export function loadSettings(raw: unknown): Settings {
  const out = defaultSettings();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.openOnCreate === "boolean") out.openOnCreate = r.openOnCreate;
  if (typeof r.kindProperty === "string" && r.kindProperty.trim()) out.kindProperty = r.kindProperty.trim();
  out.basesFolder = cleanPath(r.basesFolder);
  if (Array.isArray(r.kinds)) {
    for (const k of r.kinds) {
      if (!k || typeof k !== "object") continue;
      const { name, folder, template } = k as Record<string, unknown>;
      out.kinds.push({ name: typeof name === "string" ? name : "", folder: cleanPath(folder), template: cleanPath(template) });
    }
  }
  return out;
}

/** A vault path without leading or trailing slashes; "" for anything not a string. */
export function cleanPath(p: unknown): string {
  return typeof p === "string" ? p.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") : "";
}

/**
 * The kind of the note at a path: the kind whose folder holds it, the deepest folder when several
 * do. The kind's own template is never of the kind.
 */
export function kindOfPath(path: string, kinds: readonly NoteKind[]): NoteKind | null {
  let best: NoteKind | null = null;
  for (const k of kinds) {
    if (!k.folder || !k.template || path === k.template) continue;
    if (!path.startsWith(k.folder + "/")) continue;
    if (!best || k.folder.length > best.folder.length) best = k;
  }
  return best;
}

/**
 * The kind of a note: the kind whose template gives the note's kind property its value, or, for a
 * note without the property, the kind of its folder. A note whose property names something else
 * (a kind not set up here) is of no kind, wherever it is. `valueOf` gives each kind's value, from
 * its template; a kind whose template has none is found by folder only.
 */
export function kindOfNote(
  path: string,
  frontmatter: Record<string, unknown> | undefined,
  kinds: readonly NoteKind[],
  kindProperty: string,
  valueOf: (kind: NoteKind) => string | null,
): NoteKind | null {
  const raw = frontmatter?.[kindProperty];
  const said = typeof raw === "string" ? raw.trim() : Array.isArray(raw) && typeof raw[0] === "string" ? raw[0].trim() : "";
  if (said) {
    const k = kinds.find((k) => k.template && path !== k.template && valueOf(k) === said);
    return k ?? null;
  }
  return kindOfPath(path, kinds);
}

/** The value a kind's template gives the kind property, or null when it gives none. */
export function kindValue(fields: readonly Field[] | null, kindProperty: string): string | null {
  const f = fields?.find((f) => f.key === kindProperty);
  return f && !f.computed && typeof f.default === "string" && f.default.trim() ? f.default.trim() : null;
}

/**
 * The YAML of a template's front matter. A template may start with a script block (such as one
 * that asks for the note's name) before the front matter, so the first "---" line is looked for
 * rather than the first line.
 */
export function frontmatterOf(text: string): string | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const open = lines.findIndex((l) => l.trim() === "---");
  if (open < 0) return null;
  const close = lines.findIndex((l, i) => i > open && l.trim() === "---");
  if (close < 0) return null;
  return lines.slice(open + 1, close).join("\n");
}

export interface Field {
  key: string;
  /** The template's value, used when a note does not have the property yet. */
  default: unknown;
  /**
   * Filled in by the template when a note is made (a date, say), so the form leaves it alone.
   * Told by template syntax in the value: <% %>, {{ }}.
   */
  computed: boolean;
}

/** The fields a parsed front matter defines, in its order. */
export function fieldsOf(frontmatter: unknown): Field[] {
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) return [];
  return Object.entries(frontmatter as Record<string, unknown>).map(([key, value]) => ({
    key,
    default: value ?? null,
    computed: typeof value === "string" && /<%|\{\{/.test(value),
  }));
}

export interface KeyCount {
  key: string;
  /** Notes without the key (for a missing field), or with it (for a key not in the template). */
  count: number;
  /** For a missing field: the template's value, which is what is added. */
  default?: unknown;
}

/**
 * How notes of a kind differ from its template: the template's fields some notes lack (fields the
 * template fills in itself are left out, as their value is not known), and keys some notes have
 * that the template does not.
 */
export function compare(fields: readonly Field[], notes: readonly Record<string, unknown>[]): { missing: KeyCount[]; extra: KeyCount[] } {
  const has = (fm: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(fm, key);
  const missing = fields
    .filter((f) => !f.computed)
    .map((f) => ({ key: f.key, count: notes.filter((fm) => !has(fm, f.key)).length, default: f.default }))
    .filter((m) => m.count > 0);
  const defined = new Set(fields.map((f) => f.key));
  const extraCounts = new Map<string, number>();
  for (const fm of notes) for (const key of Object.keys(fm)) if (!defined.has(key)) extraCounts.set(key, (extraCounts.get(key) ?? 0) + 1);
  const extra = [...extraCounts].map(([key, count]) => ({ key, count })).sort((a, b) => a.key.localeCompare(b.key));
  return { missing, extra };
}

export interface FieldStat {
  key: string;
  computed: boolean;
  /** Notes with a value. */
  filled: number;
  /** Notes with the property but no value (null, "", or an empty list). */
  empty: number;
  /** Notes without the property. */
  missing: number;
}

/** Whether a property value counts as empty. */
export function isBlank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
}

/** A note's aliases from its front matter: a list, or one comma-separated text, under aliases or alias. */
export function aliasesOf(fm: Record<string, unknown>): string[] {
  const v = fm.aliases ?? fm.alias;
  const items = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return items.filter((a): a is string | number => typeof a === "string" || typeof a === "number").map((a) => String(a).trim()).filter(Boolean);
}

/** For each of a kind's fields, how many of its notes have a value, have it empty, or lack it. */
export function fieldStats(fields: readonly Field[], notes: readonly Record<string, unknown>[]): FieldStat[] {
  return fields.map((f) => {
    let filled = 0;
    let empty = 0;
    let missing = 0;
    for (const fm of notes) {
      if (!Object.prototype.hasOwnProperty.call(fm, f.key)) missing++;
      else if (isBlank(fm[f.key])) empty++;
      else filled++;
    }
    return { key: f.key, computed: f.computed, filled, empty, missing };
  });
}

/**
 * Values of the kind property that no set-up kind gives, each with the paths of the notes holding
 * it, most used first. They are kinds not set up yet, or misspellings of ones that are.
 */
export function unregisteredValues(notes: readonly { path: string; frontmatter: Record<string, unknown> | undefined }[], kindProperty: string, known: readonly string[]): { value: string; paths: string[] }[] {
  const byValue = new Map<string, string[]>();
  const knownSet = new Set(known);
  for (const n of notes) {
    const raw = n.frontmatter?.[kindProperty];
    const values = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean);
    for (const v of new Set(values)) {
      if (knownSet.has(v)) continue;
      byValue.set(v, [...(byValue.get(v) ?? []), n.path]);
    }
  }
  return [...byValue].map(([value, paths]) => ({ value, paths })).sort((a, b) => b.paths.length - a.paths.length || a.value.localeCompare(b.value));
}

/** Whether a base's text filters on a kind's value: kindProperty == "value", in either quotes. */
export function baseUsesKind(text: string, kindProperty: string, value: string): boolean {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const prop = `(?:note\\.)?${esc(kindProperty)}`;
  const val = esc(value);
  return new RegExp(`${prop}\\s*==\\s*(?:"${val}"|'${val}'|\\\\"${val}\\\\")`).test(text);
}

/** A YAML string, quoted when it would not read back as the same plain string. */
function yamlString(s: string): string {
  return /^[\w぀-鿿][\w぀-鿿 .\-ー・（）()]*$/.test(s) && !/^(true|false|null|yes|no|~|\d)/i.test(s) ? s : JSON.stringify(s);
}

/**
 * A new base for a kind: its notes (by the kind property), not the template's folder, as a table
 * whose columns are the kind's properties other than the kind property itself.
 */
export function baseForKind(kind: NoteKind, value: string, kindProperty: string, fields: readonly Field[]): string {
  const templateFolder = kind.template.includes("/") ? kind.template.slice(0, kind.template.lastIndexOf("/")) : "";
  const filter = `${kindProperty} == ${JSON.stringify(value)}`;
  const lines = ["filters:", "  and:", `    - ${yamlString(filter)}`];
  if (templateFolder) lines.push(`    - ${yamlString(`!file.inFolder(${JSON.stringify(templateFolder)})`)}`);
  lines.push("views:", "  - type: table", `    name: ${yamlString(kind.name || value)}`, "    order:", "      - file.name");
  for (const f of fields) if (f.key !== kindProperty) lines.push(`      - ${yamlString(f.key)}`);
  return lines.join("\n") + "\n";
}
