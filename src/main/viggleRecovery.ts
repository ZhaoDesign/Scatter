import { randomUUID } from "node:crypto";
import type {
  Attachment,
  ScatterDocument,
  ScatterNode,
  VideoGenerationReferenceRole,
  VideoGenerationReferenceSnapshot,
  VideoGenerationSnapshot,
  ViggleDurableRunRecord,
  ViggleRunTracking,
  ViggleSwapDemoStage
} from "../shared/types";
import { readViggleApiKey } from "./settingsStore";
import { downloadRemoteMediaToTemp } from "./remoteMedia";
import { saveAttachments } from "./projectStore";
import { extractVideoFirstFrame } from "./videoFrameExtraction";
import {
  adoptLegacyViggleRun,
  isViggleRunActive,
  listViggleRunJournal,
  redactViggleSnapshot,
  updateRecoveredViggleRun
} from "./viggleRunJournal";

const baseUrl = "https://apis.viggle.ai/v1";
const pollIntervalMs = 4_000;
const pollTimeoutMs = 3 * 60 * 60 * 1000;
const recoveryInFlight = new Set<string>();
const maxRecordedExchanges = 5_000;
const legacyMediaNodeKinds = new Set(["media-reference", "image-reference", "video-reference"]);

function attachedMedia(node: ScatterNode | undefined, kind?: "image" | "video"): Attachment | undefined {
  return node?.data.attachments.find((attachment) => (attachment.kind === "image" || attachment.kind === "video") && (!kind || attachment.kind === kind));
}

function promptText(node: ScatterNode | undefined): string {
  if (!node) return "";
  if (node.data.nodeKind === "model-call") return String(node.data.modelOutputText || node.data.body || "").trim();
  if (node.data.nodeKind === "generic-prompt") return String(node.data.genericPromptText || node.data.body || "").trim();
  return String(node.data.body || "").trim();
}

function reference(
  source: ScatterNode,
  attachment: Attachment,
  role: VideoGenerationReferenceRole,
  alias: string,
  purpose: string,
  order: number
): VideoGenerationReferenceSnapshot {
  return { role, alias, purpose, order, sourceNodeId: source.id, sourceTitle: source.data.title, attachment: { ...attachment } };
}

function nonOverlappingPosition(document: ScatterDocument, source: ScatterNode): { x: number; y: number } {
  const width = 420;
  const height = 480;
  const overlaps = (x: number, y: number): boolean => document.nodes.some((node) => {
    const nodeWidth = node.width || 400;
    const nodeHeight = node.height || 360;
    return x < node.position.x + nodeWidth + 80 && x + width + 80 > node.position.x
      && y < node.position.y + nodeHeight + 80 && y + height + 80 > node.position.y;
  });
  const rows = [0, 1, -1, 2, -2, 3, -3, 4, -4];
  for (let column = 0; column < 8; column += 1) {
    for (const row of rows) {
      const position = { x: source.position.x + 620 + column * 500, y: source.position.y + row * 560 };
      if (!overlaps(position.x, position.y)) return position;
    }
  }
  return { x: source.position.x + 620, y: source.position.y + 560 };
}

function outputSeed(
  document: ScatterDocument,
  source: ScatterNode,
  kind: "image" | "video",
  title: string
): ScatterNode {
  const nodeKind = kind === "image" ? "image-reference" : "video-reference";
  const existingEmpty = document.edges
    .filter((edge) => edge.source === source.id)
    .map((edge) => document.nodes.find((node) => node.id === edge.target))
    .find((node) => Boolean(node && legacyMediaNodeKinds.has(String(node.data.nodeKind)) && !node.data.attachments.length
      && (node.data.nodeKind === "media-reference" || node.data.nodeKind === nodeKind || node.data.mediaKind === kind)));
  if (existingEmpty) return { ...existingEmpty, selected: false };
  return {
    id: randomUUID(),
    type: "task",
    position: nonOverlappingPosition(document, source),
    data: {
      nodeKind,
      title,
      body: "",
      attachments: [],
      effort: "medium",
      planMode: false,
      runMode: "node",
      mediaKind: kind,
      mediaRole: "reference"
    }
  };
}

function stageSource(document: ScatterDocument, nodeId: string, handle: string): ScatterNode | undefined {
  const edge = document.edges.find((item) => item.target === nodeId && item.targetHandle === handle);
  return edge ? document.nodes.find((item) => item.id === edge.source) : undefined;
}

function legacyRun(
  projectPath: string,
  document: ScatterDocument,
  node: ScatterNode,
  jobId: string,
  kind: ViggleRunTracking["kind"],
  stage?: ViggleSwapDemoStage
): ViggleDurableRunRecord | null {
  const now = new Date().toISOString();
  const enhanceMode = String(node.data[kind === "swap-demo2" ? "viggleSwapDemo2EnhanceMode" : kind === "swap-demo" ? "viggleSwapDemoEnhanceMode" : "viggleEnhanceMode"] || "normal");
  const watermark = Boolean(node.data[kind === "swap-demo2" ? "viggleSwapDemo2Watermark" : kind === "swap-demo" ? "viggleSwapDemoWatermark" : "viggleWatermark"]);
  let prompt = "";
  let references: VideoGenerationReferenceSnapshot[] = [];
  let outputKind: "image" | "video" = "video";
  let outputTitle = "Animate 视频";

  if (kind === "swap-demo2") {
    const frameNode = stageSource(document, node.id, "replaced-frame");
    const videoNode = stageSource(document, node.id, "source-video");
    const frame = attachedMedia(frameNode, "image");
    const video = attachedMedia(videoNode, "video");
    if (!frameNode || !videoNode || !frame || !video) return null;
    references = [
      reference(frameNode, frame, "character-image", "换人后的首帧", "Animate 角色外观", 0),
      reference(videoNode, video, "driving-video", "驱动视频", "动作与镜头驱动", 1)
    ];
  } else if (kind === "swap-demo") {
    const currentStage = stage || "animate";
    const artifacts = (node.data.viggleSwapDemoArtifacts || {}) as Partial<Record<ViggleSwapDemoStage, { outputNodeId?: string }>>;
    const artifactAttachment = (artifactStage: ViggleSwapDemoStage, mediaKind: "image" | "video") => {
      const artifactNodeId = artifacts[artifactStage]?.outputNodeId;
      const artifactNode = artifactNodeId ? document.nodes.find((item) => item.id === artifactNodeId) : undefined;
      const attachment = attachedMedia(artifactNode, mediaKind);
      return artifactNode && attachment ? { node: artifactNode, attachment } : undefined;
    };
    if (currentStage === "three-view") {
      const personNode = stageSource(document, node.id, "person-photo");
      const person = attachedMedia(personNode, "image");
      prompt = promptText(stageSource(document, node.id, "tri-view-prompt"));
      if (!personNode || !person) return null;
      references = [reference(personNode, person, "character-image", "人物照片", "三视图角色依据", 0)];
      outputKind = "image";
      outputTitle = "角色三视图";
    } else if (currentStage === "replaced-frame") {
      const threeView = artifactAttachment("three-view", "image");
      const sourceFrame = artifactAttachment("source-frame", "image");
      prompt = promptText(stageSource(document, node.id, "keyframe-prompt"));
      if (!threeView || !sourceFrame) return null;
      references = [
        reference(threeView.node, threeView.attachment, "character-image", "角色三视图", "关键帧换人角色参考", 0),
        reference(sourceFrame.node, sourceFrame.attachment, "reference-image", "原视频首帧", "保留原视频构图", 1)
      ];
      outputKind = "image";
      outputTitle = "换人后的首帧";
    } else if (currentStage === "animate") {
      const frame = artifactAttachment("replaced-frame", "image");
      const videoNode = stageSource(document, node.id, "source-video");
      const video = attachedMedia(videoNode, "video");
      if (!frame || !videoNode || !video) return null;
      references = [
        reference(frame.node, frame.attachment, "character-image", "换人后的首帧", "Animate 角色外观", 0),
        reference(videoNode, video, "driving-video", "驱动视频", "动作与镜头驱动", 1)
      ];
    } else {
      return null;
    }
  } else {
    const inputEdges = document.edges.filter((edge) => edge.target === node.id);
    let imageOrder = 0;
    let videoOrder = 0;
    for (const edge of inputEdges) {
      const source = document.nodes.find((item) => item.id === edge.source);
      if (!source || !legacyMediaNodeKinds.has(String(source.data.nodeKind))) continue;
      const image = attachedMedia(source, "image");
      const video = attachedMedia(source, "video");
      if (video && videoOrder === 0) {
        references.push(reference(source, video, "driving-video", "@视频1", "驱动动作与镜头", videoOrder++));
      } else if (image) {
        references.push(reference(source, image, "character-image", `@图${++imageOrder}`, "角色外观参考", imageOrder - 1));
      }
    }
    if (!references.some((item) => item.role === "driving-video")) return null;
    prompt = String(node.data.vigglePrompt || node.data.body || "").trim();
    outputTitle = "Viggle Remake 视频";
  }

  const createdAt = now;
  const snapshot: VideoGenerationSnapshot = {
    provider: "viggle-remake",
    model: outputKind === "image" ? "Viggle Image" : "Viggle Remake",
    mode: outputKind === "image" ? "image" : "remake",
    prompt,
    parameters: { ...(stage ? { stage } : {}), enhanceMode, watermark },
    references,
    createdAt
  };
  const runId = typeof node.data.viggleActiveRunId === "string" && /^[a-zA-Z0-9_-]+$/.test(node.data.viggleActiveRunId)
    ? node.data.viggleActiveRunId
    : `legacy-${jobId}`;
  const targetNode = outputSeed(document, node, outputKind, outputTitle);
  const tracking: ViggleRunTracking = {
    runId,
    nodeId: node.id,
    projectPath,
    canvasId: document.canvasId || "",
    kind,
    outputNodeId: targetNode.id,
    outputNodeSeed: targetNode,
    generationSnapshot: snapshot
  };
  return {
    tracking,
    ...(stage ? { stage } : {}),
    legacyRecovery: true,
    status: "running",
    createdAt,
    updatedAt: createdAt,
    phase: "generating",
    jobId,
    request: { endpoint: `GET /v1/${outputKind === "image" ? "images" : "videos"}/{job_id}`, job_id: jobId, recovery: "legacy-canvas-job" },
    responses: []
  };
}

export async function adoptLegacyViggleRuns(
  projectPath: string,
  document: ScatterDocument,
  canvasId: string,
  onUpdated: (record: ViggleDurableRunRecord) => void
): Promise<void> {
  if (document.canvasId !== canvasId) return;
  const records = await listViggleRunJournal(projectPath);
  const candidates: Array<{ node: ScatterNode; kind: ViggleRunTracking["kind"]; stage?: ViggleSwapDemoStage; jobId: string }> = [];
  for (const node of document.nodes) {
    const data = node.data;
    if (data.nodeKind === "viggle-remake" && data.viggleStatus === "running" && data.viggleJobId) {
      candidates.push({ node, kind: "remake", jobId: data.viggleJobId });
    }
    if (data.nodeKind === "viggle-swap-demo" && (data.viggleSwapDemoStatus === "running" || data.viggleSwapDemoStatus === "review") && data.viggleSwapDemoJobId) {
      const stage = data.viggleSwapDemoStage || "animate";
      const stageRecords = (data.viggleSwapDemoRecords || []) as Array<{ stage?: string; jobId?: string; status?: string }>;
      if (!stageRecords.some((record) => record.stage === stage && record.jobId === data.viggleSwapDemoJobId && record.status === "ready")) {
        candidates.push({ node, kind: "swap-demo", stage, jobId: data.viggleSwapDemoJobId });
      }
    }
    if (data.nodeKind === "viggle-swap-demo2" && data.viggleSwapDemo2Status === "running" && data.viggleSwapDemo2JobId) {
      candidates.push({ node, kind: "swap-demo2", stage: "animate", jobId: data.viggleSwapDemo2JobId });
    }
  }

  for (const candidate of candidates) {
    if (records.some((record) => record.tracking.canvasId === canvasId
      && record.tracking.nodeId === candidate.node.id && record.jobId === candidate.jobId)) continue;
    const recovered = legacyRun(projectPath, document, candidate.node, candidate.jobId, candidate.kind, candidate.stage);
    if (!recovered) continue;
    const adopted = await adoptLegacyViggleRun(projectPath, recovered);
    onUpdated(adopted);
  }
}

function runKey(projectPath: string, runId: string): string {
  return `${projectPath}::${runId}`;
}

function outputName(record: ViggleDurableRunRecord, image: boolean): string {
  const extension = image ? "png" : "mp4";
  const stage = record.tracking.kind === "image-generation" ? "image-generation" : record.stage || "remake";
  return `viggle-${stage}-${record.jobId?.slice(0, 8) || record.tracking.runId.slice(0, 8)}.${extension}`;
}

function resultUrl(payload: Record<string, unknown>, imageJob: boolean): string {
  if (imageJob) {
    const images = Array.isArray(payload.images) ? payload.images : [];
    const first = images[0] && typeof images[0] === "object" ? images[0] as Record<string, unknown> : {};
    return typeof first.url === "string" ? first.url : "";
  }
  return typeof payload.video_url === "string" ? payload.video_url : "";
}

async function recoverOne(
  projectPath: string,
  initial: ViggleDurableRunRecord,
  onUpdated: (record: ViggleDurableRunRecord) => void
): Promise<void> {
  const key = runKey(projectPath, initial.tracking.runId);
  if (recoveryInFlight.has(key) || isViggleRunActive(projectPath, initial.tracking.runId)) return;
  recoveryInFlight.add(key);
  try {
    let record = initial;
    if (record.tracking.kind === "swap-demo" && record.stage === "source-frame") {
      const sourceVideo = record.tracking.generationSnapshot?.references?.find((reference) => reference.role === "driving-video");
      if (!sourceVideo) throw new Error("video-required");
      const extracted = await extractVideoFirstFrame({
        projectPath,
        inputPath: sourceVideo.attachment.storedPath,
        inputName: sourceVideo.attachment.originalName
      });
      const request = { operation: "local ffmpeg extraction", input: sourceVideo.attachment.originalName, frame_time: 0, output: "PNG" };
      const response = { width: extracted.width, height: extracted.height, attachmentId: extracted.attachment.id };
      const recovered = await updateRecoveredViggleRun(projectPath, record, {
        status: "review",
        phase: undefined,
        request,
        attachment: extracted.attachment,
        width: extracted.width,
        height: extracted.height,
        responses: [...record.responses, {
          at: new Date().toISOString(),
          endpoint: "local ffmpeg extraction",
          request,
          response
        }].slice(-maxRecordedExchanges)
      });
      onUpdated(recovered);
      return;
    }
    if (!record.jobId) {
      const uncertain = record.phase === "uploading" && !record.responses.some((exchange) => typeof exchange.httpStatus === "number" || Boolean(exchange.response));
      const next = await updateRecoveredViggleRun(projectPath, record, {
        status: uncertain ? "submission-unknown" : "failed",
        error: uncertain ? "request-failed" : "generation-failed",
        phase: undefined
      });
      onUpdated(next);
      return;
    }
    const jobId = record.jobId;

    let apiKey: string | null;
    try { apiKey = await readViggleApiKey(); } catch { return; }
    if (!apiKey) return;
    const imageJob = record.tracking.kind === "image-generation" || record.stage === "three-view" || record.stage === "replaced-frame";
    const endpoint = imageJob ? "images" : "videos";
    const deadline = Date.now() + pollTimeoutMs;
    while (Date.now() < deadline) {
      const response = await fetch(`${baseUrl}/${endpoint}/${encodeURIComponent(jobId)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(60_000)
      });
      let payload: Record<string, unknown> = {};
      try {
        const raw: unknown = await response.json();
        if (raw && typeof raw === "object" && !Array.isArray(raw)) payload = raw as Record<string, unknown>;
      } catch { /* Preserve the HTTP status in the durable record below. */ }
      if (!response.ok) {
        const failed = await updateRecoveredViggleRun(projectPath, record, {
          status: "failed",
          error: response.status === 401 || response.status === 403 ? "auth-failed" : response.status === 404 ? "generation-failed" : "request-failed",
          phase: undefined,
          responses: [...record.responses, {
            at: new Date().toISOString(),
            endpoint: `GET /v1/${endpoint}/{job_id}`,
            request: { endpoint: `GET /v1/${endpoint}/{job_id}`, job_id: jobId },
            httpStatus: response.status,
            response: redactViggleSnapshot(payload) as Record<string, unknown>
          }].slice(-maxRecordedExchanges)
        });
        onUpdated(failed);
        return;
      }

      const status = typeof payload.status === "string" ? payload.status : "processing";
      const safePayload = redactViggleSnapshot(payload) as Record<string, unknown>;
      const progress = imageJob && typeof payload.progress === "number" ? payload.progress : undefined;
      const queuePosition = typeof payload.queue_position === "number" ? payload.queue_position : undefined;
      const estimatedWaitSeconds = typeof payload.estimated_wait_seconds === "number" ? payload.estimated_wait_seconds : undefined;
      const stateChanged = status !== record.serviceStatus || progress !== record.progress
        || queuePosition !== record.queuePosition || estimatedWaitSeconds !== record.estimatedWaitSeconds;
      record = await updateRecoveredViggleRun(projectPath, record, {
        status: "running",
        phase: status === "queued" ? "queued" : status === "ready" ? "downloading" : "generating",
        serviceStatus: status,
        progress,
        queuePosition,
        estimatedWaitSeconds,
        responses: [...record.responses, {
          at: new Date().toISOString(),
          endpoint: `GET /v1/${endpoint}/{job_id}`,
          request: { endpoint: `GET /v1/${endpoint}/{job_id}`, job_id: jobId },
          httpStatus: response.status,
          response: safePayload
        }].slice(-maxRecordedExchanges)
      });
      if (stateChanged) onUpdated(record);

      if (status === "failed" || status === "cancelled") {
        const failed = await updateRecoveredViggleRun(projectPath, record, {
          status: "failed",
          phase: undefined,
          error: "generation-failed"
        });
        onUpdated(failed);
        return;
      }

      if (status === "ready") {
        const url = resultUrl(payload, imageJob);
        if (!url) {
          const failed = await updateRecoveredViggleRun(projectPath, record, {
            status: "failed",
            phase: undefined,
            error: "download-failed"
          });
          onUpdated(failed);
          return;
        }
        const name = outputName(record, imageJob);
        const temporary = await downloadRemoteMediaToTemp(url, name, imageJob ? 100 * 1024 * 1024 : 500 * 1024 * 1024);
        try {
          const [attachment] = await saveAttachments(projectPath, [{ name, mime: temporary.mime || (imageJob ? "image/png" : "video/mp4"), source: "generated", path: temporary.path }]);
          if (!attachment) throw new Error("download-failed");
          const completed = await updateRecoveredViggleRun(projectPath, record, {
            status: record.tracking.kind === "swap-demo" && record.stage !== "animate" ? "review" : "completed",
            phase: undefined,
            attachment,
            error: undefined
          });
          onUpdated(completed);
        } finally {
          await temporary.cleanup().catch(() => undefined);
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
    const timedOut = await updateRecoveredViggleRun(projectPath, record, { status: "running", phase: "generating" });
    onUpdated(timedOut);
  } catch (error) {
    const localExtraction = initial.tracking.kind === "swap-demo" && initial.stage === "source-frame";
    const current = await updateRecoveredViggleRun(projectPath, initial, {
      status: localExtraction ? "failed" : "running",
      phase: localExtraction ? undefined : "generating",
      ...(localExtraction ? { error: "generation-failed" } : {}),
      responses: [...initial.responses, {
        at: new Date().toISOString(),
        endpoint: localExtraction ? "local ffmpeg extraction" : "Viggle task recovery",
        response: { error: error instanceof Error ? error.message : "request-failed" }
      }].slice(-maxRecordedExchanges)
    }).catch(() => null);
    if (current) onUpdated(current);
  } finally {
    recoveryInFlight.delete(key);
  }
}

export async function resumePendingViggleRuns(
  projectPath: string,
  canvasId: string,
  onUpdated: (record: ViggleDurableRunRecord) => void
): Promise<void> {
  const records = await listViggleRunJournal(projectPath);
  const pending = records.filter((record) => record.tracking.canvasId === canvasId && record.status === "running");
  await Promise.all(pending.map((record) => recoverOne(projectPath, record, onUpdated)));
}
