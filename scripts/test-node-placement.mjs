import assert from "node:assert/strict";
import { suggestBatchPositions, suggestNodePosition } from "../src/renderer/src/domain/nodePlacement.ts";

const free = suggestNodePosition({ x: 10, y: 20 }, { width: 120, height: 90 }, [], "right");
assert.deepEqual(free, { x: 10, y: 20 });

const obstacles = [{ x: 10, y: 20, width: 120, height: 90 }];
const right = suggestNodePosition({ x: 10, y: 20 }, { width: 120, height: 90 }, obstacles, "right", 32);
assert.ok(right.x >= 162, "right placement leaves the requested gap");
assert.deepEqual(obstacles[0], { x: 10, y: 20, width: 120, height: 90 }, "existing positions are immutable");

const boxes = Array.from({ length: 8 }, (_, index) => ({ width: 120 + (index % 2) * 30, height: 90 + (index % 3) * 20 }));
const batch = suggestBatchPositions({ x: 0, y: 0 }, boxes, obstacles, 32, 3);
assert.equal(batch.length, boxes.length);
const placed = [...obstacles];
for (const [index, point] of batch.entries()) {
  const box = { ...point, ...boxes[index] };
  assert.ok(placed.every((other) => box.x + box.width + 32 <= other.x
    || other.x + other.width + 32 <= box.x
    || box.y + box.height + 32 <= other.y
    || other.y + other.height + 32 <= box.y), `batch item ${index} does not overlap`);
  placed.push(box);
}

console.log("node placement checks passed");
