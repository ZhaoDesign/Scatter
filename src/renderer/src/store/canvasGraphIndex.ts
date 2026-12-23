import type { ScatterEdge, ScatterNode } from "../../../shared/types";

type EdgeIndex = {
  incomingSourceIds: Map<string, string[]>;
  incomingSourceIdsWithoutHandles: Map<string, string[]>;
  incomingSourceIdsByHandle: Map<string, Map<string, string[]>>;
  outgoingTargetIds: Map<string, string[]>;
  nodesWithIncomingEdges: Set<string>;
  nodesWithOutgoingEdges: Set<string>;
};

const nodeIndexes = new WeakMap<ScatterNode[], Map<string, ScatterNode>>();
const edgeIndexes = new WeakMap<ScatterEdge[], EdgeIndex>();

function getNodeIndex(nodes: ScatterNode[]): Map<string, ScatterNode> {
  let index = nodeIndexes.get(nodes);
  if (!index) {
    index = new Map(nodes.map((node) => [node.id, node]));
    nodeIndexes.set(nodes, index);
  }
  return index;
}

function appendUnique(map: Map<string, string[]>, sets: Map<string, Set<string>>, key: string, value: string): void {
  let seen = sets.get(key);
  if (!seen) {
    seen = new Set<string>();
    sets.set(key, seen);
  }
  if (seen.has(value)) return;
  seen.add(value);
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}

function getEdgeIndex(edges: ScatterEdge[]): EdgeIndex {
  let index = edgeIndexes.get(edges);
  if (index) return index;

  const incomingSourceIds = new Map<string, string[]>();
  const incomingSourceIdsWithoutHandles = new Map<string, string[]>();
  const incomingSourceIdsByHandle = new Map<string, Map<string, string[]>>();
  const outgoingTargetIds = new Map<string, string[]>();
  const incomingSeen = new Map<string, Set<string>>();
  const incomingWithoutHandlesSeen = new Map<string, Set<string>>();
  const outgoingSeen = new Map<string, Set<string>>();
  const nodesWithIncomingEdges = new Set<string>();
  const nodesWithOutgoingEdges = new Set<string>();

  for (const edge of edges) {
    nodesWithIncomingEdges.add(edge.target);
    nodesWithOutgoingEdges.add(edge.source);
    appendUnique(incomingSourceIds, incomingSeen, edge.target, edge.source);
    appendUnique(outgoingTargetIds, outgoingSeen, edge.source, edge.target);

    if (!edge.targetHandle) {
      appendUnique(incomingSourceIdsWithoutHandles, incomingWithoutHandlesSeen, edge.target, edge.source);
    } else {
      let byHandle = incomingSourceIdsByHandle.get(edge.target);
      if (!byHandle) {
        byHandle = new Map<string, string[]>();
        incomingSourceIdsByHandle.set(edge.target, byHandle);
      }
      const values = byHandle.get(edge.targetHandle);
      if (values) values.push(edge.source);
      else byHandle.set(edge.targetHandle, [edge.source]);
    }
  }

  index = {
    incomingSourceIds,
    incomingSourceIdsWithoutHandles,
    incomingSourceIdsByHandle,
    outgoingTargetIds,
    nodesWithIncomingEdges,
    nodesWithOutgoingEdges
  };
  edgeIndexes.set(edges, index);
  return index;
}

function resolveNodes(ids: string[] | undefined, nodes: ScatterNode[]): ScatterNode[] {
  if (!ids?.length) return [];
  const byId = getNodeIndex(nodes);
  const result: ScatterNode[] = [];
  for (const id of ids) {
    const node = byId.get(id);
    if (node) result.push(node);
  }
  return result;
}

export function selectConnectedSourceNodes(
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  nodeId: string,
  includeTargetHandles = true
): ScatterNode[] {
  const index = getEdgeIndex(edges);
  const sourceIds = includeTargetHandles
    ? index.incomingSourceIds.get(nodeId)
    : index.incomingSourceIdsWithoutHandles.get(nodeId);
  return resolveNodes(sourceIds, nodes);
}

export function selectConnectedSourceNodesForHandle(
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  nodeId: string,
  targetHandleId: string
): ScatterNode[] {
  const sourceIds = getEdgeIndex(edges).incomingSourceIdsByHandle.get(nodeId)?.get(targetHandleId);
  return resolveNodes(sourceIds, nodes);
}

export function selectConnectedSourceEntriesByHandle(
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  nodeId: string
): Array<string | ScatterNode> {
  const byHandle = getEdgeIndex(edges).incomingSourceIdsByHandle.get(nodeId);
  if (!byHandle?.size) return [];
  const nodeById = getNodeIndex(nodes);
  const entries: Array<string | ScatterNode> = [];
  for (const [handle, sourceIds] of byHandle) {
    for (const sourceId of sourceIds) {
      const source = nodeById.get(sourceId);
      if (source) entries.push(handle, source);
    }
  }
  return entries;
}

export function selectConnectedTargetNodes(nodes: ScatterNode[], edges: ScatterEdge[], nodeId: string): ScatterNode[] {
  return resolveNodes(getEdgeIndex(edges).outgoingTargetIds.get(nodeId), nodes);
}

export function hasIncomingCanvasEdge(edges: ScatterEdge[], nodeId: string): boolean {
  return getEdgeIndex(edges).nodesWithIncomingEdges.has(nodeId);
}

export function hasOutgoingCanvasEdge(edges: ScatterEdge[], nodeId: string): boolean {
  return getEdgeIndex(edges).nodesWithOutgoingEdges.has(nodeId);
}
