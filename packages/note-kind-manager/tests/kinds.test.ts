import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasesOf, cleanPath, compare, fieldStats, fieldsOf, frontmatterOf, isBlank, kindOfNote, kindOfPath, kindValue, loadSettings, unregisteredValues, baseUsesKind, baseForKind } from "../src/kinds.ts";

const kinds = [
  { name: "Pantry", folder: "pantry", template: "templates/Pantry.md" },
  { name: "Soup", folder: "pantry/soup", template: "templates/Soup.md" },
  { name: "Broken", folder: "", template: "templates/X.md" },
];

test("a note takes the kind of the deepest folder holding it", () => {
  assert.equal(kindOfPath("pantry/a.md", kinds)?.name, "Pantry");
  assert.equal(kindOfPath("pantry/soup/b.md", kinds)?.name, "Soup");
  assert.equal(kindOfPath("pantry-other/c.md", kinds), null);
  assert.equal(kindOfPath("d.md", kinds), null);
});

test("a kind's template is not a note of the kind", () => {
  const k = [{ name: "T", folder: "templates", template: "templates/T.md" }];
  assert.equal(kindOfPath("templates/T.md", k), null);
  assert.equal(kindOfPath("templates/other.md", k)?.name, "T");
});

test("the front matter is found after a script block at the top", () => {
  const text = ["<%*", "let title = tp.file.title;", "-%>", "---", "category:", "tags:", "  - pantry", "---", "", "# <% title %>"].join("\r\n");
  assert.equal(frontmatterOf(text), "category:\ntags:\n  - pantry");
  assert.equal(frontmatterOf("---\na: 1\n---\nbody"), "a: 1");
  assert.equal(frontmatterOf("no front matter"), null);
  assert.equal(frontmatterOf("---\nnever closed"), null);
});

test("fields keep their order and mark values the template fills in", () => {
  const fields = fieldsOf({ category: null, status: "simmering", tags: ["pantry"], created: "<% now %>", when: "{{date}}" });
  assert.deepEqual(fields.map((f) => [f.key, f.computed]), [
    ["category", false],
    ["status", false],
    ["tags", false],
    ["created", true],
    ["when", true],
  ]);
  assert.equal(fields[1].default, "simmering");
  assert.deepEqual(fieldsOf(null), []);
  assert.deepEqual(fieldsOf(["a"]), []);
});

test("settings drop malformed entries and clean paths", () => {
  assert.deepEqual(loadSettings(null), { kinds: [], openOnCreate: true, kindProperty: "note_type", basesFolder: "" });
  const s = loadSettings({ openOnCreate: false, kindProperty: " fileClass ", basesFolder: "/Sys/Bases/", kinds: [{ name: "K", folder: "/a\\b/", template: 3 }, "x"] });
  assert.deepEqual(s, { openOnCreate: false, kindProperty: "fileClass", basesFolder: "Sys/Bases", kinds: [{ name: "K", folder: "a/b", template: "" }] });
  assert.equal(cleanPath(" /x/y/ "), "x/y");
});

test("compare finds fields some notes lack and keys the template does not define", () => {
  const fields = fieldsOf({ category: null, status: "simmering", created: "<% now %>" });
  const notes = [{ category: "soup", status: "served", created: "x" }, { category: "soup", old: 1 }, { old: 2, other: true }];
  const { missing, extra } = compare(fields, notes);
  assert.deepEqual(missing, [
    { key: "category", count: 1, default: null },
    { key: "status", count: 2, default: "simmering" },
  ]);
  // created is in the template, though filled in by it, so it is not extra.
  assert.deepEqual(extra, [
    { key: "old", count: 2 },
    { key: "other", count: 1 },
  ]);
});

test("compare reports nothing when every note has every field", () => {
  const fields = fieldsOf({ a: 1 });
  assert.deepEqual(compare(fields, [{ a: 2 }, { a: null }]), { missing: [], extra: [] });
});

test("a note's kind property wins over its folder", () => {
  const values = new Map([["Pantry", "pantry"], ["Soup", "soup-note"]]);
  const valueOf = (k: { name: string }) => values.get(k.name) ?? null;
  const at = (path: string, fm?: Record<string, unknown>) => kindOfNote(path, fm, kinds, "fileClass", valueOf)?.name ?? null;
  // Anywhere in the vault, the property decides.
  assert.equal(at("daily/x.md", { fileClass: "pantry" }), "Pantry");
  assert.equal(at("pantry/x.md", { fileClass: "soup-note" }), "Soup");
  assert.equal(at("daily/x.md", { fileClass: ["pantry"] }), "Pantry");
  // A value no kind gives: no kind, even inside a kind's folder.
  assert.equal(at("pantry/x.md", { fileClass: "sorbet" }), null);
  // Without the property, the folder decides.
  assert.equal(at("pantry/x.md", {}), "Pantry");
  assert.equal(at("pantry/x.md", { fileClass: "" }), "Pantry");
  assert.equal(at("daily/x.md", undefined), null);
});

test("a kind's value is the one its template gives the kind property", () => {
  assert.equal(kindValue(fieldsOf({ fileClass: "pantry", a: 1 }), "fileClass"), "pantry");
  assert.equal(kindValue(fieldsOf({ fileClass: null }), "fileClass"), null);
  assert.equal(kindValue(fieldsOf({ fileClass: "<% x %>" }), "fileClass"), null);
  assert.equal(kindValue(null, "fileClass"), null);
});

test("fieldStats counts filled, empty and missing values for each field", () => {
  const fields = fieldsOf({ category: null, tags: [], created: "<% now %>" });
  const notes = [{ category: "soup", tags: ["a"] }, { category: "", tags: [] }, { tags: null }];
  assert.deepEqual(fieldStats(fields, notes), [
    { key: "category", computed: false, filled: 1, empty: 1, missing: 1 },
    { key: "tags", computed: false, filled: 1, empty: 2, missing: 0 },
    { key: "created", computed: true, filled: 0, empty: 0, missing: 3 },
  ]);
  assert.equal(isBlank("  "), true);
  assert.equal(isBlank(0), false);
  assert.equal(isBlank(false), false);
});

test("unregisteredValues lists kind values no kind gives, most used first", () => {
  const notes = [
    { path: "a.md", frontmatter: { fileClass: "sorbet" } },
    { path: "b.md", frontmatter: { fileClass: "pantry" } },
    { path: "c.md", frontmatter: { fileClass: ["sorbet"] } },
    { path: "d.md", frontmatter: { fileClass: "knowlege" } },
    { path: "e.md", frontmatter: { other: 1 } },
    { path: "f.md", frontmatter: undefined },
  ];
  assert.deepEqual(unregisteredValues(notes, "fileClass", ["pantry"]), [
    { value: "sorbet", paths: ["a.md", "c.md"] },
    { value: "knowlege", paths: ["d.md"] },
  ]);
});

test("baseUsesKind finds a base filtering on the kind's value", () => {
  assert.equal(baseUsesKind('filters:\n  and:\n    - fileClass == "pantry"\n', "fileClass", "pantry"), true);
  assert.equal(baseUsesKind("    - note.fileClass == 'pantry'", "fileClass", "pantry"), true);
  assert.equal(baseUsesKind('    - fileClass == "pantry-x"', "fileClass", "pantry"), false);
  assert.equal(baseUsesKind('    - type == "pantry"', "fileClass", "pantry"), false);
});

test("baseForKind writes a table of the kind's notes and properties", () => {
  const kind = { name: "Pantry", folder: "", template: "templates/Pantry.md" };
  const text = baseForKind(kind, "pantry", "fileClass", fieldsOf({ fileClass: "pantry", category: null, "due date": null }));
  assert.equal(
    text,
    [
      "filters:",
      "  and:",
      '    - "fileClass == \\"pantry\\""',
      '    - "!file.inFolder(\\"templates\\")"',
      "views:",
      "  - type: table",
      "    name: Pantry",
      "    order:",
      "      - file.name",
      "      - category",
      "      - due date",
      "",
    ].join("\n"),
  );
  assert.ok(baseUsesKind(text, "fileClass", "pantry"));
});

test("aliasesOf reads a list, a comma-separated text and the old alias key", () => {
  assert.deepEqual(aliasesOf({ aliases: ["Soup", " stew ", "", null, 3] }), ["Soup", "stew", "3"]);
  assert.deepEqual(aliasesOf({ aliases: "soup, stew" }), ["soup", "stew"]);
  assert.deepEqual(aliasesOf({ alias: "broth" }), ["broth"]);
  assert.deepEqual(aliasesOf({}), []);
  assert.deepEqual(aliasesOf({ aliases: null }), []);
});
