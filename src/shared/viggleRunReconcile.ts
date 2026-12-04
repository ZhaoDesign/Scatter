import type {
  ScatterDocument,
  ScatterEdge,
  ScatterNode,
  ViggleDurableRunRecord,
  GenerationRunRecord,
  ViggleRunRecord,
  ViggleImageRunRecord,
  ViggleSwapDemoStageRecord
} from "./types";

const stageOrder = ["three-view", "source-frame", "replaced-frame", "animate"] as const;

function latestResponse(record: ViggleDurableRunRecord): Record<string, unknown> | undefined {
  return record.responses[record.responses.length - 1]?.response;
}

function outputNodeFor(record: ViggleDurableRunRecord, attachment: NonNullable<ViggleDurableRunRecord["attachment"]>): ScatterNode {
  const seed = record.tracking.outputNodeSeed;
  const snapshot = record.tracking.generationSnapshot;
  const stage = record.stage;
  const trace = {
    runId: record.tracking.runId,
    kind: record.tracking.kind,
    ...(stage ? { stage } : {}),
    ...(record.jobId ? { jobId: record.jobId } : {}),
    status: record.status === "failed" ? "failed" as const
      : record.status === "stopped" ? "stopped" as const
        : record.status === "submission-unknown" ? "unknown" as const
          : "completed" as const,
    createdAt: record.createdAt,
    completedAt: record.updatedAt,
    ...(record.request ? { request: record.request } : {}),
    responses: record.responses,
    ...(record.error ? { error: String(record.error) } : {}),
    ...(typeof record.costCredits === "number" ? { costCredits: record.costCredits } : {}),
    ...(typeof record.width === "number" ? { width: record.width } : {}),
    ...(typeof record.height === "number" ? { height: record.height } : {})
  };
  return {
    ...seed,
    selected: false,
    data: {
      ...seed.data,
      attachments: [attachment],
      mediaKind: attachment.kind === "video" ? "video" : "image",
      mediaRole: seed.data.mediaRole || "reference",
      ...(snapshot ? { generationSnapshot: snapshot } : {}),
      viggleGenerationNodeId: record.tracking.nodeId,
      viggleRunNumber: undefined,
      viggleResultIndex: 1,
      viggleTrace: trace,
      ...(record.tracking.kind === "swap-demo" ? {
        viggleSwapDemoNodeId: record.tracking.nodeId,
        viggleSwapDemoStage: stage,
        viggleSwapDemoJobId: record.jobId
      } : {}),
      ...(record.tracking.kind === "swap-demo2" ? {
        viggleSwapDemo2NodeId: record.tracking.nodeId,
        viggleSwapDemo2JobId: record.jobId
      } : {})
    }
  };
}

function restoreOrphanedRemakeResult(document: ScatterDocument, record: ViggleDurableRunRecord): ScatterDocument {
  const attachment = record.attachment;
  if (!attachment) return document;

  const baseOutputId = record.tracking.outputNodeId;
  const alreadyRestored = document.nodes.find((node) => node.data.viggleTrace?.runId === record.tracking.runId);
  let outputId = alreadyRestored?.id || baseOutputId;
  const baseOccupied = document.nodes.find((node) => node.id === baseOutputId);
  if (!alreadyRestored && baseOccupied?.data.attachments.length) {
    const suffix = record.tracking.runId.slice(0, 8);
    let collision = 0;
    do {
      outputId = `${baseOutputId}-viggle-${suffix}${collision ? `-${collision}` : ""}`;
      collision += 1;
    } while (document.nodes.some((node) => node.id === outputId));
  }

  const nextRecord = {
    ...record,
    tracking: {
      ...record.tracking,
      outputNodeId: outputId,
      outputNodeSeed: { ...record.tracking.outputNodeSeed, id: outputId }
    }
  };
  const output = outputNodeFor(nextRecord, attachment);
  const previousRuns = document.nodes
    .flatMap((node) => node.data.generationRunHistory || [])
    .filter((run) => run.nodeId === record.tracking.nodeId);
  const previousRun = previousRuns.find((run) => run.runId === record.tracking.runId);
  const generationRun: GenerationRunRecord = {
    runId: record.tracking.runId,
    nodeId: record.tracking.nodeId,
    nodeKind: "viggle-remake",
    nodeTitle: record.tracking.generationSnapshot?.model || "Viggle Remake",
    runNumber: previousRun?.runNumber ?? Math.max(0, ...previousRuns.map((run) => run.runNumber)) + 1,
    status: record.status === "failed" || record.status === "submission-unknown" ? "failed"
      : record.status === "stopped" ? "cancelled"
        : record.status === "running" ? "running" : "completed",
    startedAt: record.createdAt,
    ...(record.status === "running" || record.status === "review" ? {} : { completedAt: record.updatedAt }),
    prompt: record.tracking.generationSnapshot?.prompt,
    model: record.tracking.generationSnapshot?.model || "Viggle Remake",
    parameters: record.tracking.generationSnapshot?.parameters || {},
    ...(record.tracking.generationSnapshot ? { generationSnapshot: record.tracking.generationSnapshot } : {}),
    taskIds: record.jobId ? [record.jobId] : [],
    outputs: [{ outputNodeId: outputId, index: 1, attachment }],
    ...(typeof record.progress === "number" ? { progress: record.progress } : {}),
    ...(record.queuePosition !== undefined ? { queuePosition: record.queuePosition } : {}),
    ...(record.estimatedWaitSeconds !== undefined ? { estimatedWaitSeconds: record.estimatedWaitSeconds } : {}),
    ...(record.error ? { error: String(record.error) } : {})
  };
  output.data.generationRunHistory = [
    ...(output.data.generationRunHistory || []).filter((run) => run.runId !== generationRun.runId),
    generationRun
  ];

  const nodes = document.nodes.some((node) => node.id === outputId)
    ? document.nodes.map((node) => node.id === outputId ? output : node)
    : [...document.nodes, output];
  return { ...document, nodes };
}

function mergeOne(document: ScatterDocument, record: ViggleDurableRunRecord): ScatterDocument {
  if (!document.canvasId || record.tracking.canvasId !== document.canvasId) return document;

  let nodes = [...document.nodes];
  let edges = [...document.edges];
  let source = nodes.find((node) => node.id === record.tracking.nodeId);
  if (!source) {
    return record.tracking.kind === "remake"
      ? restoreOrphanedRemakeResult(document, record)
      : document;
  }

  let outputId = record.tracking.outputNodeId;
  if (record.attachment) {
    let output = nodes.find((node) => node.id === outputId);
    if (!output) {
      output = outputNodeFor(record, record.attachment);
      nodes.push(output);
    } else {
      const belongsToThisRun = output.data.viggleTrace?.runId === record.tracking.runId;
      const isPreviousResultFromSameGenerator = output.data.viggleGenerationNodeId === source.id
        || output.data.viggleSwapDemoNodeId === source.id && output.data.viggleSwapDemoStage === record.stage
        || output.data.viggleSwapDemo2NodeId === source.id;
      if (!output.data.attachments.length || belongsToThisRun || isPreviousResultFromSameGenerator) {
        output = outputNodeFor(record, record.attachment);
        nodes = nodes.map((node) => node.id === outputId ? output! : node);
      } else {
        // Keep a user's newly occupied output slot intact and retain this result in a sibling recovery node.
        outputId = `${outputId}-viggle-${record.tracking.runId.slice(0, 8)}`;
        output = nodes.find((node) => node.id === outputId);
        if (!output) {
          output = outputNodeFor({
            ...record,
            tracking: {
              ...record.tracking,
              outputNodeId: outputId,
              outputNodeSeed: { ...record.tracking.outputNodeSeed, id: outputId, position: { ...record.tracking.outputNodeSeed.position, y: record.tracking.outputNodeSeed.position.y + 220 } }
            }
          }, record.attachment);
          nodes.push(output);
        }
      }
    }
    const edgeId = `viggle-${record.tracking.runId}-${outputId}`;
    if (!edges.some((edge) => edge.source === source!.id && edge.target === outputId)) {
      edges.push({ id: edgeId, source: source.id, target: outputId } satisfies ScatterEdge);
    }
  }

  source = nodes.find((node) => node.id === record.tracking.nodeId);
  if (!source) return { ...document, nodes, edges };
  const data = { ...source.data };
  const isLatest = !data.viggleActiveRunId || data.viggleActiveRunId === record.tracking.runId;

  if (record.tracking.kind === "remake") {
    const previous = data.viggleRunHistory || [];
    const run: ViggleRunRecord = {
      runId: record.tracking.runId,
      ...(record.jobId ? { jobId: record.jobId } : {}),
      enhanceMode: (record.tracking.generationSnapshot?.parameters.enhanceMode as ViggleRunRecord["enhanceMode"]) || "planner",
      costCredits: record.costCredits || 0,
      estimatedCostCredits: record.tracking.estimatedCostCredits,
      status: record.status === "running" ? "running" : record.status === "stopped" ? "cancelled" : record.status === "failed" || record.status === "submission-unknown" ? "failed" : "ready",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      phase: record.phase,
      progress: record.progress,
      serviceStatus: record.serviceStatus,
      queuePosition: record.queuePosition,
      estimatedWaitSeconds: record.estimatedWaitSeconds,
      request: record.request,
      responses: record.responses,
      error: record.error as ViggleRunRecord["error"],
      ...(record.attachment ? { outputNodeId: outputId } : {}),
      ...(record.tracking.generationSnapshot ? { generationSnapshot: record.tracking.generationSnapshot } : {})
    };
    const runHistory = [...previous.filter((item) => item.runId !== run.runId), run];
    const runNumber = runHistory.filter((item) => item.status === "ready").length;
    if (isLatest) Object.assign(data, {
      viggleStatus: run.status === "running" ? "running" : run.status === "failed" || run.status === "cancelled" ? "error" : "completed",
      viggleProgressPhase: run.status === "running" ? record.phase : undefined,
      viggleProgressPercent: run.status === "running" ? record.progress : undefined,
      viggleRunStartedAt: run.status === "running" ? Date.parse(record.createdAt) : undefined,
      viggleEstimatedCostCredits: record.tracking.estimatedCostCredits,
      viggleActiveRunId: run.status === "running" ? run.runId : undefined,
      viggleServiceStatus: record.serviceStatus,
      viggleQueuePosition: record.queuePosition,
      viggleEstimatedWaitSeconds: record.estimatedWaitSeconds,
      viggleError: record.error,
      viggleJobId: record.jobId,
      viggleCostCredits: record.costCredits,
      viggleOutputNodeId: record.attachment ? outputId : data.viggleOutputNodeId,
      viggleRunCount: runNumber
    });
    data.viggleRunHistory = runHistory;
  } else if (record.tracking.kind === "swap-demo") {
    const stage = record.stage;
    if (stage) {
      const previous = data.viggleSwapDemoRecords || [];
      const stageRecord: ViggleSwapDemoStageRecord = {
        runId: record.tracking.runId,
        stage,
        status: record.status === "running" ? "running" : record.status === "failed" || record.status === "submission-unknown" || record.status === "stopped" ? "failed" : "ready",
        phase: record.phase,
        serviceStatus: record.serviceStatus,
        progress: record.progress,
        queuePosition: record.queuePosition,
        estimatedWaitSeconds: record.estimatedWaitSeconds,
        ...(typeof record.tracking.generationSnapshot?.prompt === "string" && record.tracking.generationSnapshot.prompt ? { prompt: record.tracking.generationSnapshot.prompt } : {}),
        ...(record.jobId ? { jobId: record.jobId } : {}),
        ...(typeof record.costCredits === "number" ? { costCredits: record.costCredits } : {}),
        ...(record.request ? { request: record.request } : {}),
        ...(latestResponse(record) ? { response: latestResponse(record) } : {}),
        ...(record.responses.length ? { responses: record.responses } : {}),
        ...(record.attachment ? { outputNodeId: outputId } : {}),
        createdAt: record.createdAt,
        ...(record.error ? { error: record.error as ViggleSwapDemoStageRecord["error"] } : {})
      };
      data.viggleSwapDemoRecords = [...previous.filter((item) => item.runId !== stageRecord.runId), stageRecord];
      if (record.attachment) {
        data.viggleSwapDemoArtifacts = {
          ...(data.viggleSwapDemoArtifacts || {}),
          [stage]: {
            outputNodeId: outputId,
            attachmentId: record.attachment.id,
            storedPath: record.attachment.storedPath,
            ...(record.jobId ? { jobId: record.jobId } : {}),
            ...(typeof record.costCredits === "number" ? { costCredits: record.costCredits } : {})
          }
        };
      }
    }
    if (isLatest) {
      const nextStage = stage ? stageOrder[stageOrder.indexOf(stage) + 1] : undefined;
      const status = record.status === "running" ? "running"
        : record.status === "failed" || record.status === "submission-unknown" ? "error"
          : record.status === "stopped" ? "stopped"
            : nextStage ? "review" : "completed";
      Object.assign(data, {
        viggleSwapDemoStatus: status,
        viggleSwapDemoStage: nextStage || stage,
        viggleSwapDemoPhase: record.status === "running" ? record.phase : undefined,
        viggleSwapDemoPercent: record.progress,
        viggleSwapDemoJobId: record.jobId,
        viggleSwapDemoError: record.error,
        viggleActiveRunId: record.status === "running" ? record.tracking.runId : undefined
      });
      if (record.attachment && stage === "source-frame") Object.assign(data, { viggleSwapDemoFrameWidth: record.width, viggleSwapDemoFrameHeight: record.height });
    }
  } else if (record.tracking.kind === "swap-demo2") {
    if (isLatest) Object.assign(data, {
      viggleSwapDemo2Status: record.status === "running" ? "running"
        : record.status === "failed" || record.status === "submission-unknown" ? "error"
          : record.status === "stopped" ? "idle" : "completed",
      viggleSwapDemo2Phase: record.status === "running" ? record.phase : undefined,
      viggleSwapDemo2Percent: record.progress,
      viggleSwapDemo2JobId: record.jobId,
      viggleSwapDemo2Error: record.error,
      viggleSwapDemo2OutputNodeId: record.attachment ? outputId : data.viggleSwapDemo2OutputNodeId,
      viggleSwapDemo2RequestSnapshot: record.request,
      viggleSwapDemo2ResponseSnapshot: latestResponse(record),
      viggleActiveRunId: record.status === "running" ? record.tracking.runId : undefined
    });
    data.viggleSwapDemo2Record = {
      runId: record.tracking.runId,
      stage: "animate",
      status: record.status === "running" ? "running" : record.status === "failed" || record.status === "submission-unknown" || record.status === "stopped" ? "failed" : "ready",
      phase: record.phase,
      serviceStatus: record.serviceStatus,
      progress: record.progress,
      queuePosition: record.queuePosition,
      estimatedWaitSeconds: record.estimatedWaitSeconds,
      ...(record.jobId ? { jobId: record.jobId } : {}),
      ...(typeof record.costCredits === "number" ? { costCredits: record.costCredits } : {}),
      ...(record.request ? { request: record.request } : {}),
      ...(latestResponse(record) ? { response: latestResponse(record) } : {}),
      ...(record.responses.length ? { responses: record.responses } : {}),
      ...(record.attachment ? { outputNodeId: outputId } : {}),
      createdAt: record.createdAt,
      ...(record.error ? { error: record.error as ViggleSwapDemoStageRecord["error"] } : {})
    };
  } else {
    const previous = data.viggleImageRunHistory || [];
    const run: ViggleImageRunRecord = {
      runId: record.tracking.runId,
      ...(record.jobId ? { jobId: record.jobId } : {}),
      status: record.status === "running" ? "running"
        : record.status === "stopped" ? "cancelled" : record.status === "failed" || record.status === "submission-unknown" ? "failed" : "ready",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      phase: record.phase,
      serviceStatus: record.serviceStatus,
      progress: record.progress,
      queuePosition: record.queuePosition,
      estimatedWaitSeconds: record.estimatedWaitSeconds,
      estimatedCostCredits: record.tracking.estimatedCostCredits,
      costCredits: record.costCredits,
      ...(record.request ? { request: record.request } : {}),
      ...(record.responses.length ? { responses: record.responses } : {}),
      ...(record.error ? { error: String(record.error) } : {}),
      ...(record.attachment ? { outputNodeId: outputId } : {}),
      ...(record.tracking.generationSnapshot ? { generationSnapshot: record.tracking.generationSnapshot } : {})
    };
    const history = [...previous.filter((item) => item.runId !== run.runId), run];
    if (isLatest) Object.assign(data, {
      viggleImageStatus: run.status === "running" ? "running" : run.status === "failed" || run.status === "cancelled" ? "error" : "completed",
      viggleImageProgressPhase: run.status === "running" ? record.phase : undefined,
      viggleImageProgressPercent: run.status === "running" ? record.progress : undefined,
      viggleImageRunStartedAt: run.status === "running" ? Date.parse(record.createdAt) : undefined,
      viggleImageServiceStatus: record.status === "running" ? record.serviceStatus : undefined,
      viggleImageQueuePosition: record.status === "running" ? record.queuePosition : undefined,
      viggleImageEstimatedWaitSeconds: record.status === "running" ? record.estimatedWaitSeconds : undefined,
      viggleImageEstimatedCostCredits: record.tracking.estimatedCostCredits,
      viggleImageActiveRunId: run.status === "running" ? run.runId : undefined,
      viggleImageJobId: record.jobId,
      viggleImageError: record.error,
      viggleImageOutputNodeId: record.attachment ? outputId : data.viggleImageOutputNodeId,
      viggleImageRunCount: history.filter((item) => item.status === "ready").length
    });
    data.viggleImageRunHistory = history;
  }

  nodes = nodes.map((node) => node.id === source!.id ? { ...node, data } : node);
  return { ...document, nodes, edges };
}

export function reconcileViggleRunJournal(document: ScatterDocument, records: ViggleDurableRunRecord[]): ScatterDocument {
  return records
    .filter((record) => record.tracking.canvasId === document.canvasId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.updatedAt.localeCompare(b.updatedAt))
    .reduce(mergeOne, document);
}
