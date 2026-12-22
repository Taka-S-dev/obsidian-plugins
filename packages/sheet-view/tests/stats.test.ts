import { test } from "node:test";
import assert from "node:assert/strict";
import { formatNumber, parseNumber, summarize } from "../src/stats.ts";

test("parseNumber reads plain and grouped numbers only", () => {
  assert.equal(parseNumber("12"), 12);
  assert.equal(parseNumber(" -3.5 "), -3.5);
  assert.equal(parseNumber("+7"), 7);
  assert.equal(parseNumber("1,234.5"), 1234.5);
  for (const text of ["", "abc", "2026-12-19", "1.2.3", "12,34", "3 apples", "1e3", "true"]) assert.equal(parseNumber(text), null, text);
});

test("summarize counts filled cells and sums the numeric ones", () => {
  const s = summarize([["3"], ["4.5"], ["soup"], [""], [], ["1", "2"]]);
  assert.deepEqual(s, { count: 4, numbers: 2, sum: 7.5 });
});

test("summarize reports no numbers when none are numeric", () => {
  assert.deepEqual(summarize([["soup"], ["2026-12-19"]]), { count: 2, numbers: 0, sum: 0 });
});

test("formatNumber rounds away float noise", () => {
  assert.equal(formatNumber(0.1 + 0.2, "en"), "0.3");
  assert.equal(formatNumber(1234.5, "en"), "1,234.5");
  assert.equal(formatNumber(10 / 3, "en"), "3.333333");
});
