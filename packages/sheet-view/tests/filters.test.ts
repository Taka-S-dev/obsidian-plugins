import { test } from "node:test";
import assert from "node:assert/strict";
import { cellPasses, chosenValues, compareValues, distinctValues, EMPTY, isFiltered, keptValues, meets, passes, readFilters, withColumn, withCondition, type TextOp } from "../src/filters.ts";

const rows = [
  { category: ["soup"], tags: ["a", "b"] },
  { category: ["sorbet"], tags: ["b"] },
  { category: [EMPTY], tags: [EMPTY] },
];
const of = (row: (typeof rows)[number]) => (prop: string) => (row as Record<string, string[]>)[prop] ?? [EMPTY];

test("readFilters keeps string lists and drops anything malformed", () => {
  assert.deepEqual(readFilters(null), {});
  assert.deepEqual(readFilters(["x"]), {});
  assert.deepEqual(readFilters({ a: ["x", 1, "x"], b: "y", c: [] }), { a: ["x"], c: [] });
});

test("a row passes when every filtered column keeps one of its values", () => {
  const f = { "category": ["soup", "sorbet"] };
  assert.deepEqual(rows.map((r) => passes(of(r), f)), [true, true, false]);
  assert.deepEqual(rows.map((r) => passes(of(r), { tags: ["a"] })), [true, false, false]);
  assert.deepEqual(rows.map((r) => passes(of(r), { category: [EMPTY] })), [false, false, true]);
  assert.deepEqual(rows.map((r) => passes(of(r), { category: ["soup", "sorbet"], tags: ["b"] })), [true, true, false]);
});

test("passes can leave one column out, for listing that column's values", () => {
  const f = { category: ["soup"], tags: ["b"] };
  assert.deepEqual(rows.map((r) => passes(of(r), f, "category")), [true, true, false]);
});

test("distinctValues counts rows per value, a list item once per row, empty last", () => {
  assert.deepEqual(distinctValues(rows, (r) => r.tags), [
    { value: "a", count: 1 },
    { value: "b", count: 2 },
    { value: EMPTY, count: 1 },
  ]);
  assert.deepEqual(distinctValues([{ v: ["x", "x"] }], (r) => r.v), [{ value: "x", count: 1 }]);
});

test("compareValues sorts naturally and puts empty last", () => {
  assert.deepEqual(["10", EMPTY, "2", "B", "a"].sort(compareValues), ["2", "10", "a", "B", EMPTY]);
});

test("withColumn removes a filter that keeps every offered value", () => {
  const offered = ["soup", "sorbet", EMPTY];
  assert.deepEqual(withColumn({}, "category", ["soup"], offered), { category: ["soup"] });
  assert.deepEqual(withColumn({ category: ["soup"] }, "category", offered, offered), {});
  assert.deepEqual(withColumn({ category: ["soup"], x: ["1"] }, "category", null, offered), { x: ["1"] });
  assert.equal(isFiltered({}), false);
});

test("readFilters keeps text conditions and drops malformed ones", () => {
  assert.deepEqual(readFilters({ a: { op: "contains", text: "sorb" } }), { a: { op: "contains", text: "sorb" } });
  assert.deepEqual(readFilters({ a: { op: "matches", text: "x" }, b: { op: "contains", text: " " }, c: { op: "contains" } }), {});
  assert.deepEqual(readFilters({ a: ["x"], b: { op: "endsWith", text: "bet", extra: 1 } }), { a: ["x"], b: { op: "endsWith", text: "bet" } });
});

test("text conditions ignore case and treat an empty cell as holding nothing", () => {
  const values = ["soup", "Sorbet", EMPTY];
  const run = (op: TextOp, text: string) => values.filter((v) => meets(v, { op, text }));
  assert.deepEqual(run("contains", "SORB"), ["Sorbet"]);
  assert.deepEqual(run("notContains", "sorb"), ["soup", EMPTY]);
  assert.deepEqual(run("startsWith", "so"), ["soup", "Sorbet"]);
  assert.deepEqual(run("endsWith", "bet"), ["Sorbet"]);
  assert.deepEqual(run("equals", "SORBET"), ["Sorbet"]);
  assert.deepEqual(run("equals", "sorb"), []);
  assert.deepEqual(run("notEquals", "sorbet"), ["soup", EMPTY]);
});

test("not-equals hides only the exact value and lets new values through", () => {
  const ne = { op: "notEquals" as const, text: "sorbet" };
  assert.equal(cellPasses(["sorbet-cup"], ne), true);
  assert.equal(cellPasses(["ux"], ne), true);
  assert.equal(cellPasses(["a", "sorbet"], ne), false);
  assert.equal(cellPasses(["a", "sorbet"], { op: "equals", text: "sorbet" }), true);
});

test("a list cell passes a condition on any item, but not-contains needs every item clear", () => {
  const tags = ["a", "sorbet"];
  assert.equal(cellPasses(tags, { op: "contains", text: "sorb" }), true);
  assert.equal(cellPasses(tags, { op: "notContains", text: "sorb" }), false);
  assert.equal(cellPasses(["a", "b"], { op: "notContains", text: "sorb" }), true);
  assert.equal(cellPasses(tags, ["a"]), true);
});

test("passes applies text conditions alongside kept values", () => {
  const f = { category: { op: "notContains" as const, text: "sorb" } };
  assert.deepEqual(rows.map((r) => passes(of(r), f)), [true, false, true]);
  assert.deepEqual(rows.map((r) => passes(of(r), { ...f, tags: ["b"] })), [true, false, false]);
});

test("keptValues ticks the values a filter lets through", () => {
  const offered = ["soup", "sorbet", EMPTY];
  assert.deepEqual(keptValues(undefined, offered), offered);
  assert.deepEqual(keptValues(["soup"], offered), ["soup"]);
  assert.deepEqual(keptValues({ op: "contains", text: "sorb" }, offered), ["sorbet"]);
});

test("OK after a search keeps only the ticked values still shown", () => {
  const boxes = [
    { value: "soup", checked: true, shown: false },
    { value: "sorbet", checked: true, shown: true },
    { value: "stew", checked: false, shown: true },
  ];
  assert.deepEqual(chosenValues(boxes, true), ["sorbet"]);
  assert.deepEqual(chosenValues(boxes, false), ["soup", "sorbet"]);
});

test("withCondition sets a condition and removes the filter for blank text", () => {
  assert.deepEqual(withCondition({}, "c", { op: "contains", text: " sorb " }), { c: { op: "contains", text: "sorb" } });
  assert.deepEqual(withCondition({ c: ["soup"], x: ["1"] }, "c", { op: "contains", text: "  " }), { x: ["1"] });
});
