import assert from "node:assert/strict";
import { test } from "node:test";
import { pathLength, pathStops, pointOnPath, type Point } from "./agent-path.ts";

const path: Point[] = [
  { x: 0, z: 0 },
  { x: 4, z: 0 },
  { x: 4, z: 3, wait: 1 },
];

test("a courier follows the segments, faces its direction, and loops", () => {
  assert.equal(pathLength(path), 7);
  assert.deepEqual(pointOnPath(path, 2), { x: 2, z: 0, heading: Math.PI / 2 });
  assert.deepEqual(pointOnPath(path, 5.5), { x: 4, z: 1.5, heading: 0 });
  assert.deepEqual(pointOnPath(path, 9), pointOnPath(path, 2));
  assert.deepEqual(pathStops(path), [{ at: 7, wait: 1 }]);
});
