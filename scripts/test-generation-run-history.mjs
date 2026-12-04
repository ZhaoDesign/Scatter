import assert from "node:assert/strict";
import { appendGenerationRun, updateGenerationRun } from "../src/renderer/src/domain/generationRunHistory.ts";

const first = { runId: "run-1", nodeId: "node-1", nodeKind: "pixverse-image-generation", nodeTitle: "Portrait", runNumber: 1, status: "running", startedAt: "one", parameters: {}, taskIds: [], outputs: [] };
const history = appendGenerationRun([], first);
const next = updateGenerationRun(history, "run-1", { status: "completed", taskIds: ["task-1"] });
assert.equal(history[0].status, "running", "update returns a new array without mutating the old history");
assert.equal(next[0].runId, "run-1");
assert.equal(next[0].status, "completed");
assert.deepEqual(next[0].taskIds, ["task-1"]);
assert.equal(updateGenerationRun(next, "missing", { status: "failed" }), next);

console.log("generation run history checks passed");
