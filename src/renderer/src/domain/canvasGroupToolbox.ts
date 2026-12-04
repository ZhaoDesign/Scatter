import type { CanvasGroup, CanvasGroupToolboxTemplate, ScatterEdge, ScatterNode } from "../../../shared/types";

export interface CanvasGroupToolboxPlacement {
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
}

/** Clone a saved group graph, remap all graph IDs/references, and translate it to a new canvas position. */
export function instantiateCanvasGroupTemplate(
  template: Pick<CanvasGroupToolboxTemplate, "nodes" | "edges" | "groups">,
  destination: { x: number; y: number },
  nextId: () => string
): CanvasGroupToolboxPlacement {
  const idMap = new Map<string, string>();
  for (const item of [...template.nodes, ...template.edges, ...template.groups]) {
    if (!idMap.has(item.id)) idMap.set(item.id, nextId());
  }
  const remapValue = (value: unknown): unknown => {
    if (typeof value === "string") return idMap.get(value) ?? value;
    if (Array.isArray(value)) return value.map(remapValue);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [idMap.get(key) ?? key, remapValue(child)]));
  };

  const minX = Math.min(...template.nodes.map((node) => node.position.x), ...template.groups.map((group) => group.bounds?.x ?? Number.POSITIVE_INFINITY));
  const minY = Math.min(...template.nodes.map((node) => node.position.y), ...template.groups.map((group) => group.bounds?.y ?? Number.POSITIVE_INFINITY));
  const originX = Number.isFinite(minX) ? minX : 0;
  const originY = Number.isFinite(minY) ? minY : 0;
  const dx = destination.x - originX;
  const dy = destination.y - originY;

  const nodes = template.nodes.map((node) => {
    const cloned = remapValue(node) as ScatterNode;
    return { ...cloned, position: { x: node.position.x + dx, y: node.position.y + dy }, selected: false, dragging: false };
  });
  const edges = template.edges.map((edge) => ({
    ...(remapValue(edge) as ScatterEdge),
    id: idMap.get(edge.id) ?? nextId(),
    source: idMap.get(edge.source) ?? edge.source,
    target: idMap.get(edge.target) ?? edge.target,
    selected: false
  }));
  const rootGroupId = template.groups.find((group) => !group.parentGroupId)?.id;
  const groups = template.groups.map((group) => {
    const cloned = remapValue(group) as CanvasGroup;
    return {
      ...cloned,
      id: idMap.get(group.id) ?? nextId(),
      nodeIds: group.nodeIds.map((id) => idMap.get(id) ?? id),
      childGroupIds: group.childGroupIds.map((id) => idMap.get(id) ?? id),
      ...(group.id === rootGroupId ? { parentGroupId: undefined } : {}),
      ...(group.bounds ? { bounds: { ...group.bounds, x: group.bounds.x + dx, y: group.bounds.y + dy } } : {})
    };
  });
  return { nodes, edges, groups };
}

/** Remove run-specific state before duplicating a workflow subgraph. */
export function resetCanvasGroupNodeRuntime(node: ScatterNode): ScatterNode {
  const runtimeKey = /(?:Status|Error|Progress(?:Phase|Percent)?|JobId|TaskIds|TaskStatuses|RunCount|RunHistory|RunStartedAt|RunNumber|ResultIndex|OutputNodeId|ActiveRunId|QueuePosition|EstimatedWaitSeconds|CostCredits|ServiceStatus|RecoveryMode|RecoverySnapshot|RequestSnapshot|ResponseSnapshot|Artifacts|Records|LastRunAt|OutputText|Trace|GenerationSnapshot)$/i;
  const data = Object.fromEntries(Object.entries(node.data).filter(([key]) => !runtimeKey.test(key)));
  return {
    ...node,
    selected: false,
    data: {
      ...(data as ScatterNode["data"]),
      attachments: (node.data.attachments || []).map((attachment) => ({ ...attachment }))
    }
  };
}
