import type { PixverseCompletedResult, PixverseRunRecord, ScatterDocument, ScatterEdge, ScatterNode } from "./types";

const outputWidth = 400;
const outputHeight = 920;
const outputGapX = 180;
const outputGapY = 72;

function mediaOutputKind(node: ScatterNode): "image" | "video" | null {
  if (node.data.nodeKind === "image-reference") return "image";
  if (node.data.nodeKind === "video-reference") return "video";
  if (node.data.nodeKind === "media-reference") {
    return node.data.mediaKind === "image" || node.data.mediaKind === "video" ? node.data.mediaKind : null;
  }
  return null;
}

function outputPosition(document: ScatterDocument, source: ScatterNode, resultIndex: number): { x: number; y: number } {
  const baseX = source.position.x + (source.width || outputWidth) + outputGapX;
  const rows = [0, 1, -1, 2, -2, 3, -3, 4, -4];
  const overlaps = (x: number, y: number): boolean => document.nodes.some((node) => {
    const width = node.width || outputWidth;
    const height = node.data.nodeKind === "image-reference" || node.data.nodeKind === "video-reference" || node.data.nodeKind === "media-reference"
      ? outputHeight
      : node.height || 360;
    return x < node.position.x + width + 80 && x + outputWidth + 80 > node.position.x
      && y < node.position.y + height + 80 && y + outputHeight + 80 > node.position.y;
  });
  for (let column = Math.max(0, resultIndex - 1); column < resultIndex + 9; column += 1) {
    for (const row of rows) {
      const position = { x: baseX + column * (outputWidth + outputGapX), y: source.position.y + row * (outputHeight + outputGapY) };
      if (!overlaps(position.x, position.y)) return position;
    }
  }
  return { x: baseX + resultIndex * (outputWidth + outputGapX), y: source.position.y };
}

function createOutputNode(
  source: ScatterNode,
  record: PixverseRunRecord,
  result: PixverseCompletedResult,
  id: string,
  position: { x: number; y: number }
): ScatterNode {
  const kind = record.mode === "image" ? "image" : "video";
  const title = `${record.outputTitle} · ${record.roundLabel} · ${result.index}`;
  return {
    id,
    type: "task",
    position,
    data: {
      nodeKind: kind === "image" ? "image-reference" : "video-reference",
      title,
      body: "",
      attachments: [result.attachment],
      effort: "medium",
      planMode: false,
      runMode: "node",
      mediaKind: kind,
      mediaRole: "reference",
      pixverseGenerationNodeId: source.id,
      pixverseRunId: record.runId,
      pixverseTaskId: result.taskId,
      pixverseRunNumber: record.runNumber,
      pixverseResultIndex: result.index,
      ...(record.generationSnapshot ? { generationSnapshot: record.generationSnapshot } : {})
    }
  };
}

function isSameResult(node: ScatterNode, record: PixverseRunRecord, result: PixverseCompletedResult): boolean {
  return node.data.pixverseRunId === record.runId
    && node.data.pixverseTaskId === result.taskId
    && node.data.attachments.some((attachment) => attachment.remoteAssetId === result.taskId);
}

function mergeResult(document: ScatterDocument, record: PixverseRunRecord, result: PixverseCompletedResult): { document: ScatterDocument; outputId: string } {
  const source = document.nodes.find((node) => node.id === record.nodeId);
  if (!source) return { document, outputId: "" };
  const kind = record.mode === "image" ? "image" : "video";
  let nodes = [...document.nodes];
  let edges = [...document.edges];

  let output = nodes.find((node) => node.data.pixverseRunId === record.runId && node.data.pixverseTaskId === result.taskId);
  if (output && !isSameResult(output, record, result)) {
    // Keep a user-modified result node intact and recover this task into a separate sibling.
    output = undefined;
  }
  if (!output && result.index === 1) {
    const linkedEmpty = edges
      .filter((edge) => edge.source === source.id)
      .map((edge) => nodes.find((node) => node.id === edge.target))
      .find((node) => Boolean(node && mediaOutputKind(node) === kind && !node.data.attachments.length));
    output = linkedEmpty;
  }

  const stableId = `pixverse-${record.runId}-${result.index}`;
  if (output && isSameResult(output, record, result)) {
    // The durable journal and the live canvas can both reconcile the same result.
  } else {
    const id = output?.id || stableId;
    const position = output?.position || outputPosition({ ...document, nodes }, source, result.index);
    const nextOutput = createOutputNode(source, record, result, id, position);
    if (output) nodes = nodes.map((node) => node.id === output!.id ? nextOutput : node);
    else {
      const collision = nodes.some((node) => node.id === id);
      const actualId = collision ? `${stableId}-recovered` : id;
      nodes.push(actualId === id ? nextOutput : createOutputNode(source, record, result, actualId, outputPosition({ ...document, nodes }, source, result.index)));
      output = nodes.find((node) => node.id === actualId);
    }
    output = output || nextOutput;
  }

  const outputId = output.id;
  if (!edges.some((edge) => edge.source === source.id && edge.target === outputId)) {
    edges.push({ id: `pixverse-${record.runId}-${result.index}-source`, source: source.id, target: outputId } satisfies ScatterEdge);
  }

  const comparisonNodes = source.data.replicationAnalysisNodeId
    ? nodes.filter((node) => node.data.nodeKind === "replication-comparison"
      && node.data.replicationAnalysisNodeId === source.data.replicationAnalysisNodeId)
    : [];
  for (const comparison of comparisonNodes) {
    if (!edges.some((edge) => edge.source === outputId && edge.target === comparison.id)) {
      edges.push({ id: `pixverse-${record.runId}-${result.index}-${comparison.id}`, source: outputId, target: comparison.id } satisfies ScatterEdge);
    }
    const current = nodes.find((node) => node.id === comparison.id);
    if (current && !current.data.referenceAssignments?.[outputId]) {
      const assignments = current.data.referenceAssignments || {};
      const nextOrder = Math.max(-1, ...Object.values(assignments).map((assignment) => assignment.order)) + 1;
      nodes = nodes.map((node) => node.id === comparison.id ? { ...node, data: { ...node.data, referenceAssignments: {
        ...assignments,
        [outputId]: {
          kind,
          alias: "",
          purpose: `PixVerse generated result, round ${record.runNumber}`,
          order: nextOrder,
          analysisOnly: true,
          analysisOnlyManual: true
        }
      } } } : node);
    }
  }
  return { document: { ...document, nodes, edges }, outputId };
}

function mergeRecord(document: ScatterDocument, record: PixverseRunRecord): ScatterDocument {
  if (!document.canvasId || record.canvasId !== document.canvasId) return document;
  let next = document;
  const outputIds: string[] = [];
  for (const result of [...record.completedResults].sort((a, b) => a.index - b.index)) {
    const merged = mergeResult(next, record, result);
    next = merged.document;
    if (merged.outputId) outputIds[result.index - 1] = merged.outputId;
  }

  const source = next.nodes.find((node) => node.id === record.nodeId);
  if (!source) return next;
  const active = !source.data.pixverseActiveRunId || source.data.pixverseActiveRunId === record.runId;
  const terminalFailure = record.status === "failed";
  const data = { ...source.data };
  if (active) {
    data.pixverseStatus = record.status === "running" && !record.error ? "running"
      : record.status === "completed" ? "completed" : "error";
    data.pixverseProgress = record.status === "running" && !record.error ? record.phase : undefined;
    data.pixverseRunStartedAt = record.status === "running" && !record.error ? data.pixverseRunStartedAt || Date.parse(record.createdAt) : undefined;
    data.pixverseCompletedCount = record.status === "running" ? record.completedResults.length : undefined;
    data.pixverseTotalCount = record.taskIds.length || undefined;
    data.pixverseTaskIds = record.status === "completed" || terminalFailure ? undefined : record.taskIds.length ? record.taskIds : undefined;
    data.pixverseTaskStatuses = record.status === "completed" ? undefined : record.taskStatuses;
    data.pixverseError = record.status === "completed" ? undefined : record.error;
    data.pixverseOutputNodeId = outputIds.find(Boolean) || data.pixverseOutputNodeId;
    if (record.status === "completed") {
      data.pixverseRunCount = Math.max(data.pixverseRunCount || 0, record.runNumber);
      data.pixverseActiveRunId = undefined;
      data.pixversePendingRunNumber = undefined;
      data.pixverseRecoveryMode = undefined;
      data.pixverseRecoverySnapshot = undefined;
    } else if (terminalFailure) {
      data.pixverseActiveRunId = undefined;
      data.pixversePendingRunNumber = undefined;
      data.pixverseRecoveryMode = undefined;
      data.pixverseRecoverySnapshot = undefined;
    } else {
      data.pixverseActiveRunId = record.runId;
      data.pixversePendingRunNumber = record.runNumber;
      data.pixverseRecoveryMode = record.mode;
      data.pixverseRecoverySnapshot = record.generationSnapshot;
    }
  }
  if (record.completedResults.length) data.pixverseRunCount = Math.max(data.pixverseRunCount || 0, record.runNumber);
  return { ...next, nodes: next.nodes.map((node) => node.id === source.id ? { ...node, data } : node) };
}

export function reconcilePixverseRunJournal(document: ScatterDocument, records: PixverseRunRecord[]): ScatterDocument {
  return records
    .filter((record) => record.canvasId === document.canvasId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.updatedAt.localeCompare(b.updatedAt))
    .reduce(mergeRecord, document);
}
