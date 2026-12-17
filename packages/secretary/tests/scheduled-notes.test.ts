import { test } from "node:test";
import assert from "node:assert/strict";
import { dueOccurrence, latestOccurrence, loadMade, loadScheduled, nextOccurrence, notePath, stamp } from "../src/scheduled-notes.ts";

// 2026-12-20 is a Sunday.
const sunday = { template: "Templates/Weekly.md", weekday: 0, time: "20:00", note: "" };
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

test("latestOccurrence is the last set time on or before now", () => {
  assert.equal(stamp(latestOccurrence(sunday, at(20, 20))!), "2026-12-20 20:00");
  assert.equal(stamp(latestOccurrence(sunday, at(20, 19, 59))!), "2026-12-13 20:00");
  assert.equal(stamp(latestOccurrence(sunday, at(23, 9))!), "2026-12-20 20:00");
  assert.equal(latestOccurrence({ ...sunday, time: "25:00" }, at(20, 21)), null);
  assert.equal(latestOccurrence({ ...sunday, weekday: 7 }, at(20, 21)), null);
});

test("dueOccurrence makes each time once", () => {
  assert.equal(stamp(dueOccurrence(sunday, undefined, at(20, 20))!), "2026-12-20 20:00");
  assert.equal(dueOccurrence(sunday, "2026-12-20 20:00", at(20, 20, 5)), null);
  // Made last week: this week's is due.
  assert.equal(stamp(dueOccurrence(sunday, "2026-12-13 20:00", at(20, 20))!), "2026-12-20 20:00");
});

test("dueOccurrence makes a missed one until the end of the next day", () => {
  assert.equal(stamp(dueOccurrence(sunday, "2026-12-13 20:00", at(21, 23, 59))!), "2026-12-20 20:00");
  assert.equal(dueOccurrence(sunday, "2026-12-13 20:00", at(22, 0, 0)), null);
});

test("nextOccurrence is a missed one still due, else the next set time", () => {
  assert.equal(stamp(nextOccurrence(sunday, "2026-12-13 20:00", at(21, 9))!), "2026-12-20 20:00");
  assert.equal(stamp(nextOccurrence(sunday, "2026-12-20 20:00", at(21, 9))!), "2026-12-27 20:00");
  assert.equal(stamp(nextOccurrence(sunday, undefined, at(17, 9))!), "2026-12-20 20:00");
  assert.equal(nextOccurrence({ ...sunday, time: "" }, undefined, at(17, 9)), null);
});

test("notePath fills only what is in braces", () => {
  // The folder names hold letters a date format would read (D, a, y, W, e, k); they stay as they are.
  assert.equal(notePath("Daily/Weekly/{{GGGG-[W]WW}}", (f) => `<${f}>`), "Daily/Weekly/<GGGG-[W]WW>.md");
  assert.equal(notePath("Review {{ YYYY }}-{{MM}}", (f) => f.toLowerCase()), "Review yyyy-mm.md");
});

test("loadScheduled and loadMade drop what is malformed", () => {
  assert.deepEqual(loadScheduled([{ template: " a.md ", weekday: 1, time: "09:00" }, { template: 1 }, null]), [
    { template: "a.md", weekday: 1, time: "09:00", note: "" },
  ]);
  assert.deepEqual(loadScheduled("x"), []);
  assert.deepEqual(loadMade({ a: "2026-12-20 20:00", b: 3 }), { a: "2026-12-20 20:00" });
});
