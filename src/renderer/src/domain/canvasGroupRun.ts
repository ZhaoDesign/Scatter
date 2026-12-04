import type { CanvasGroup, ScatterEdge, ScatterNode } from "../../../shared/types";

export interface CanvasGroupRunPlan {
  memberIds: string[];
  batches: string[][];
  cycleNodeIds: string[];
}

function collectMembers(groupId: string, groups: CanvasGroup[], seen = new Set<string>()): string[] {
  if (seen.has(groupId)) return [];
  seen.add(groupId);
  const group = groups.find((item) => item.id === groupId);
  if (!group) return [];
  return [...group.nodeIds, ...group.childGroupIds.flatMap((childId) => collectMembers(childId, groups, seen))];
}

/** Stable topological layers for the full recursively nested group subgraph. */
export function planCanvasGroupRun(groupId: string, nodes: ScatterNode[], edges: ScatterEdge[], groups: CanvasGroup[]): CanvasGroupRunPlan {
  const memberIds = collectMembers(groupId, groups).filter((id, index, values) => values.indexOf(id) === index && nodes.some((node) => node.id === id));
  const memberSet = new Set(memberIds);
  const order = new Map(memberIds.map((id, index) => [id, index]));
  const indegree = new Map(memberIds.map((id) => [id, 0]));
  const outgoing = new Map(memberIds.map((id) => [id, [] as string[]]));

  const seenEdges = new Set<string>();
  for (const edge of edges) {
    if (!memberSet.has(edge.source) || !memberSet.has(edge.target)) continue;
    const edgeKey = `${edge.source}\u0000${edge.target}`;
    if (seenEdges.has(edgeKey)) continue;
    seenEdges.add(edgeKey);
    outgoing.get(edge.source)!.push(edge.target);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }

  const batches: string[][] = [];
  const visited = new Set<string>();
  while (visited.size < memberIds.length) {
    const ready = memberIds
      .filter((id) => !visited.has(id) && indegree.get(id) === 0)
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    if (!ready.length) break;
    batches.push(ready);
    for (const id of ready) {
      visited.add(id);
      for (const target of outgoing.get(id) ?? []) indegree.set(target, (indegree.get(target) ?? 0) - 1);
    }
  }

  return {
    memberIds,
    batches,
    cycleNodeIds: memberIds.filter((id) => !visited.has(id))
  };
}
