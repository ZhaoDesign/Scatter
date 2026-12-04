import assert from "node:assert/strict";
import { planCanvasGroupRun } from "../src/renderer/src/domain/canvasGroupRun.ts";

const node = (id) => ({ id, type: "task", position: { x: 0, y: 0 }, data: { title: id, body: "", attachments: [] } });
const nodes = [node("a"), node("b"), node("c"), node("outside")];
const groups = [
  { id: "parent", name: "Parent", nodeIds: ["a"], childGroupIds: ["child"] },
  { id: "child", name: "Child", nodeIds: ["b", "c"], childGroupIds: [], parentGroupId: "parent" }
];
const plan = planCanvasGroupRun("parent", nodes, [
  { id: "ab", source: "a", target: "b" },
  { id: "bc", source: "b", target: "c" },
  { id: "external", source: "outside", target: "c" }
], groups);
assert.deepEqual(plan.memberIds, ["a", "b", "c"]);
assert.deepEqual(plan.batches, [["a"], ["b"], ["c"]]);
assert.deepEqual(plan.cycleNodeIds, []);

const cyclic = planCanvasGroupRun("parent", nodes, [
  { id: "ab", source: "a", target: "b" },
  { id: "ba", source: "b", target: "a" }
], groups);
assert.deepEqual(cyclic.cycleNodeIds, ["a", "b"]);

console.log("canvas group run checks passed");
