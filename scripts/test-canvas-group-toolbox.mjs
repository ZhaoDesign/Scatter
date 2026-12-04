import assert from "node:assert/strict";
import { instantiateCanvasGroupTemplate } from "../src/renderer/src/domain/canvasGroupToolbox.ts";

const template = {
  id: "template-1",
  name: "Portrait flow",
  createdAt: "now",
  updatedAt: "now",
  nodeCount: 2,
  groupCount: 2,
  nodes: [
    { id: "node-a", type: "task", position: { x: 100, y: 50 }, data: { title: "Prompt", body: "", attachments: [], linkedNodeId: "node-b" } },
    { id: "node-b", type: "image-reference", position: { x: 500, y: 70 }, data: { title: "Image", body: "", attachments: [], linkedGroupId: "group-child" } }
  ],
  edges: [{ id: "edge-a", source: "node-a", target: "node-b" }],
  groups: [
    { id: "group-root", name: "Root", nodeIds: ["node-a"], childGroupIds: ["group-child"], bounds: { x: 80, y: 30, width: 700, height: 400 } },
    { id: "group-child", name: "Nested", nodeIds: ["node-b"], childGroupIds: [], parentGroupId: "group-root", bounds: { x: 450, y: 40, width: 300, height: 300 }, layout: { childOrder: ["node-b"] } }
  ]
};
let serial = 0;
const cloned = instantiateCanvasGroupTemplate(template, { x: 1000, y: 800 }, () => `new-${++serial}`);
assert.deepEqual(cloned.nodes.map((node) => node.position), [{ x: 1020, y: 820 }, { x: 1420, y: 840 }]);
assert.notEqual(cloned.nodes[0].id, "node-a");
assert.equal(cloned.nodes[0].data.linkedNodeId, cloned.nodes[1].id);
assert.equal(cloned.nodes[1].data.linkedGroupId, cloned.groups[1].id);
assert.equal(cloned.edges[0].source, cloned.nodes[0].id);
assert.equal(cloned.edges[0].target, cloned.nodes[1].id);
assert.equal(cloned.groups[0].parentGroupId, undefined);
assert.equal(cloned.groups[0].childGroupIds[0], cloned.groups[1].id);
assert.equal(cloned.groups[1].parentGroupId, cloned.groups[0].id);
assert.equal(cloned.groups[1].layout.childOrder[0], cloned.nodes[1].id);
assert.deepEqual(cloned.groups[0].bounds, { x: 1000, y: 800, width: 700, height: 400 });

console.log("canvas group toolbox checks passed");
