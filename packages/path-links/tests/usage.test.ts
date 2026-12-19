import { test } from "node:test";
import assert from "node:assert/strict";
import { LINKS_KEPT, loadUses, mostUsed, recordUse, useScore } from "../src/usage.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 19);

test("recent opens weigh more than old ones", () => {
  assert.equal(useScore([NOW - DAY], NOW), 100);
  assert.equal(useScore([NOW - 10 * DAY], NOW), 70);
  assert.equal(useScore([NOW - 200 * DAY], NOW), 10);
  assert.equal(useScore(undefined, NOW), 0);
  // Five opens last month beat one open yesterday.
  assert.ok(useScore(Array(5).fill(NOW - 20 * DAY), NOW) > useScore([NOW - DAY], NOW));
});

test("recording an open puts it first and keeps ten times per link", () => {
  let uses = {};
  for (let i = 0; i < 12; i++) uses = recordUse(uses, "a", NOW - (12 - i) * 1000);
  assert.equal(uses.a.length, 10);
  assert.equal(uses.a[0], NOW - 1000);
});

test("only the links that score highest are kept", () => {
  let uses = {};
  for (let i = 0; i < LINKS_KEPT; i++) uses = recordUse(uses, `k${i}`, NOW - 300 * DAY);
  uses = recordUse(uses, "daily", NOW - DAY);
  uses = recordUse(uses, "daily", NOW);
  uses = recordUse(uses, "new", NOW);
  assert.equal(Object.keys(uses).length, LINKS_KEPT);
  assert.ok(uses.daily && uses.new);
});

test("most used comes first, ties broken by the latest open, unused left out", () => {
  const uses = {
    once: [NOW - DAY],
    daily: [NOW - 2 * DAY, NOW - 3 * DAY, NOW - 3.5 * DAY],
    lately: [NOW - 1000],
  };
  assert.deepEqual(mostUsed(["once", "never", "daily", "lately"], uses, NOW), ["daily", "lately", "once"]);
});

test("saved uses are read back and malformed entries dropped", () => {
  assert.deepEqual(loadUses({ a: [NOW, "x", NaN], b: "bad", c: [] }, undefined, NOW), { a: [NOW] });
  assert.deepEqual(loadUses(null, null, NOW), {});
});

test("an older recent list keeps its order as one open each", () => {
  const uses = loadUses(undefined, ["first", 3, "second"], NOW);
  assert.deepEqual(Object.keys(uses), ["first", "second"]);
  assert.deepEqual(mostUsed(["second", "first"], uses, NOW), ["first", "second"]);
});
