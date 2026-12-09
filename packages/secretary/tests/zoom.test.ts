import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SCALE, clampScale, fitScale, fitted, isFitted, toggleZoom, zoomAt } from "../src/zoom.ts";

const stage = { width: 800, height: 600 };

test("a large picture is fitted inside the stage and centred", () => {
  const image = { width: 1600, height: 800 };
  assert.equal(fitScale(image, stage), 0.5);
  assert.deepEqual(fitted(image, stage), { scale: 0.5, x: 0, y: 100 });
});

test("a small picture is shown at its own size, not enlarged", () => {
  const image = { width: 200, height: 100 };
  assert.equal(fitScale(image, stage), 1);
  assert.deepEqual(fitted(image, stage), { scale: 1, x: 300, y: 250 });
});

test("a picture with no size is treated as its own size", () => {
  assert.equal(fitScale({ width: 0, height: 0 }, stage), 1);
});

test("zooming keeps the point under the pointer in place", () => {
  const view = { scale: 0.5, x: 0, y: 100 };
  const z = zoomAt(view, 2, 200, 300, 0.5);
  assert.equal(z.scale, 1);
  // The picture point under (200, 300) before: ((200-0)/0.5, (300-100)/0.5) = (400, 400).
  assert.equal((200 - z.x) / z.scale, 400);
  assert.equal((300 - z.y) / z.scale, 400);
});

test("the scale stays within bounds", () => {
  assert.equal(clampScale(100, 0.5), MAX_SCALE);
  assert.equal(clampScale(0.001, 0.5), 0.1);
  // A fitted scale below the minimum is still reachable.
  assert.equal(clampScale(0.001, 0.02), 0.02);
});

test("a double click goes from fit to the picture's own size, and back", () => {
  const image = { width: 1600, height: 800 };
  const fit = fitted(image, stage);
  const big = toggleZoom(fit, image, stage, 400, 300);
  assert.equal(big.scale, 1);
  assert.ok(!isFitted(big, 0.5));
  assert.deepEqual(toggleZoom(big, image, stage, 10, 10), fit);
});

test("a double click on a small picture doubles it", () => {
  const image = { width: 200, height: 100 };
  const z = toggleZoom(fitted(image, stage), image, stage, 400, 300);
  assert.equal(z.scale, 2);
});
