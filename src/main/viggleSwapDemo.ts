import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type {
  Attachment,
  ViggleEnhanceMode,
  ViggleSwapDemoError,
  ViggleSwapDemoProgress,
  ViggleSwapDemoRequest,
  ViggleSwapDemoResult,
  ViggleSwapDemoStage,
  ViggleImageGenerationRequest,
  ViggleImageGenerationResult,
  ViggleImageGenerationProgress
} from "../shared/types";
import { assertProjectExecutionAllowed, isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";
import { extractVideoFirstFrame } from "./videoFrameExtraction";
import { translateVigglePromptReferences } from "./viggleRemake";
import { readViggleApiKey } from "./settingsStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl, type TemporaryRemoteMedia } from "./remoteMedia";

const baseUrl = "https://apis.viggle.ai/v1";
const requestTimeoutMs = 60_000;
const imagePollMs = 3_000;
const videoPollMs = 5_000;
const imagePollTimeoutMs = 45 * 60 * 1000;
const videoPollTimeoutMs = 3 * 60 * 60 * 1000;
const stopRequests = new Set<string>();

type ProgressListener = (progress: ViggleSwapDemoProgress) => void;
type ApiObject = Record<string, unknown>;

class ViggleSwapDemoApiError extends Error {
  readonly requestSnapshot?: Record<string, unknown>;
  readonly responseSnapshot?: Record<string, unknown>;
  readonly jobId?: string;

  constructor(message: string, requestSnapshot?: Record<string, unknown>, responseSnapshot?: Record<string, unknown>, jobId?: string) {
    super(message);
    this.name = "ViggleSwapDemoApiError";
    this.requestSnapshot = requestSnapshot;
    this.responseSnapshot = responseSnapshot;
    this.jobId = jobId;
  }
}

function runKey(projectPath: string, nodeId: string): string {
  return `${path.resolve(projectPath)}::${nodeId}`;
}

function assertNotStopped(request: ViggleSwapDemoRequest): void {
  if (stopRequests.has(runKey(request.projectPath, request.nodeId))) throw new Error("workflow-stopped");
}

export function requestStopViggleSwapDemo(projectPath: string, nodeId: string): void {
  if (projectPath && nodeId) stopRequests.add(runKey(projectPath, nodeId));
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function mimeForPath(inputPath: string, fallback: "image" | "video"): string {
  const extension = path.extname(inputPath).toLowerCase();
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  if (extension === ".gif") return "image/gif";
  if (extension === ".heic" || extension === ".heif") return "image/heic";
  if (extension === ".bmp") return "image/bmp";
  if (extension === ".tif" || extension === ".tiff") return "image/tiff";
  if (extension === ".mov") return "video/quicktime";
  if (extension === ".webm") return "video/webm";
  if (extension === ".m4v") return "video/x-m4v";
  if (extension === ".mp4") return "video/mp4";
  return fallback === "image" ? "image/jpeg" : "video/mp4";
}

async function prepareInput(
  projectPath: string,
  inputPath: string,
  name: string,
  kind: "image" | "video",
  maxBytes: number,
  temporaryInputs: TemporaryRemoteMedia[]
): Promise<{ path: string; mime: string; name: string }> {
  const remoteUrl = normalizeRemoteMediaUrl(inputPath);
  if (remoteUrl) {
    const temporary = await downloadRemoteMediaToTemp(remoteUrl, name, maxBytes);
    temporaryInputs.push(temporary);
    return { path: temporary.path, mime: temporary.mime || mimeForPath(name, kind), name };
  }
  if (/^https?:/i.test(inputPath)) throw new Error("invalid-request");
  const assetRoot = await realpath(path.join(projectPath, ".scatter", "assets"));
  const absolutePath = await realpath(inputPath);
  if (!isInside(assetRoot, absolutePath) && !isAllowedLinkedMediaPath(absolutePath)) throw new Error("invalid-request");
  const fileStat = await stat(absolutePath);
  if (!fileStat.isFile()) throw new Error("invalid-request");
  if (fileStat.size > maxBytes) throw new Error("file-too-large");
  return { path: absolutePath, mime: mimeForPath(absolutePath, kind), name: path.basename(absolutePath) };
}

function errorForStatus(status: number): ViggleSwapDemoError {
  if (status === 401 || status === 403) return "auth-failed";
  if (status === 402) return "insufficient-credits";
  if (status === 429) return "rate-limited";
  if (status >= 500) return "service-error";
  return "request-failed";
}

async function readApiObject(response: Response): Promise<ApiObject> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body as ApiObject : {};
  } catch {
    return {};
  }
}

function closestAspectRatio(width?: number, height?: number): string {
  if (!width || !height) return "9:16";
  const options: Array<[string, number]> = [
    ["1:1", 1], ["16:9", 16 / 9], ["9:16", 9 / 16], ["4:3", 4 / 3],
    ["3:4", 3 / 4], ["3:2", 3 / 2], ["2:3", 2 / 3]
  ];
  const ratio = width / height;
  return options.reduce((best, candidate) => Math.abs(candidate[1] - ratio) < Math.abs(best[1] - ratio) ? candidate : best)[0];
}

async function getApiKey(): Promise<string> {
  let key: string | null;
  try {
    key = await readViggleApiKey();
  } catch {
    throw new Error("encryption-unavailable");
  }
  if (!key) throw new Error("key-not-configured");
  return key;
}

async function saveRemoteResult(
  projectPath: string,
  url: string,
  name: string,
  kind: "image" | "video",
  maxBytes: number
): Promise<Attachment> {
  const temporary = await downloadRemoteMediaToTemp(url, name, maxBytes);
  try {
    const [attachment] = await saveAttachments(projectPath, [{
      name,
      mime: temporary.mime || mimeForPath(name, kind),
      source: "generated",
      path: temporary.path
    }]);
    if (!attachment) throw new Error("download-failed");
    return attachment;
  } finally {
    await temporary.cleanup().catch(() => undefined);
  }
}

function imageJobProgress(
  job: ApiObject,
  nodeId: string,
  stage: ViggleSwapDemoStage,
  listener: ProgressListener,
  requestSnapshot?: Record<string, unknown>,
  responseSnapshot?: Record<string, unknown>
): void {
  const status = typeof job.status === "string" ? job.status : "processing";
  listener({
    nodeId,
    stage,
    phase: status === "queued" ? "queued" : "generating",
    jobId: typeof job.id === "string" ? job.id : undefined,
    serviceStatus: status,
    queuePosition: typeof job.queue_position === "number" ? job.queue_position : undefined,
    estimatedWaitSeconds: typeof job.estimated_wait_seconds === "number" ? job.estimated_wait_seconds : undefined,
    progress: typeof job.progress === "number" ? job.progress : undefined,
    requestSnapshot,
    responseSnapshot
  });
}

async function createImage(
  request: ViggleSwapDemoRequest,
  prompt: string,
  referencePaths: Array<{ path: string; name: string; kind: "image" }>,
  aspectRatio: string,
  outputName: string,
  apiKey: string,
  listener: ProgressListener,
  resolution: "1K" | "2K" = "1K"
): Promise<ViggleSwapDemoResult> {
  const temporaryInputs: TemporaryRemoteMedia[] = [];
  try {
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "preparing" });
    const prepared: Array<{ path: string; mime: string; name: string }> = [];
    for (const ref of referencePaths) {
      assertNotStopped(request);
      prepared.push(await prepareInput(request.projectPath, ref.path, ref.name, ref.kind, 24 * 1024 * 1024, temporaryInputs));
    }
    assertNotStopped(request);
    const form = new FormData();
    form.append("prompt", prompt);
    form.append("n", "1");
    form.append("resolution", resolution);
    form.append("aspect_ratio", aspectRatio);
    for (const ref of prepared) {
      const buffer = await readFile(ref.path);
      form.append("reference_image", new Blob([buffer], { type: ref.mime }), ref.name);
    }
    const requestSnapshot: Record<string, unknown> = {
      endpoint: "POST /v1/images",
      prompt,
      n: 1,
      resolution,
      aspect_ratio: aspectRatio,
      reference_images: prepared.map((ref) => ({ name: ref.name, mime: ref.mime }))
    };
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "uploading", requestSnapshot });
    assertNotStopped(request);
    let createdResponse: Response;
    try {
      createdResponse = await fetch(`${baseUrl}/images`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
    } catch (error) {
      throw new ViggleSwapDemoApiError(error instanceof Error ? error.message : "request-failed", requestSnapshot);
    }
    const created = await readApiObject(createdResponse);
    const postResponse = { httpStatus: createdResponse.status, body: created };
    if (!createdResponse.ok) throw new ViggleSwapDemoApiError(errorForStatus(createdResponse.status), requestSnapshot, postResponse);
    const jobId = typeof created.id === "string" ? created.id : "";
    if (!jobId) throw new ViggleSwapDemoApiError("generation-failed", requestSnapshot, postResponse);
    imageJobProgress(created, request.nodeId, request.stage, listener, requestSnapshot, postResponse);
    const startedAt = Date.now();
    let job: ApiObject = created;
    while (job.status !== "ready" && job.status !== "failed") {
      if (Date.now() - startedAt > imagePollTimeoutMs) throw new ViggleSwapDemoApiError("timeout", requestSnapshot, { created, lastPoll: job }, jobId);
      await new Promise((resolve) => setTimeout(resolve, imagePollMs));
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/images/${encodeURIComponent(jobId)}`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(requestTimeoutMs)
        });
      } catch (error) {
        throw new ViggleSwapDemoApiError(error instanceof Error ? error.message : "request-failed", requestSnapshot, { created, lastPoll: job }, jobId);
      }
      job = await readApiObject(response);
      const getRequest = { endpoint: "GET /v1/images/{job_id}", job_id: jobId };
      const pollResponse = { httpStatus: response.status, body: job };
      if (!response.ok) throw new ViggleSwapDemoApiError(errorForStatus(response.status), requestSnapshot, { created, poll: pollResponse }, jobId);
      imageJobProgress(job, request.nodeId, request.stage, listener, getRequest, pollResponse);
    }
    const responseSnapshot = { created, final: job };
    if (job.status !== "ready") {
      return { ok: false, stage: request.stage, jobId, requestSnapshot, responseSnapshot, error: "generation-failed" };
    }
    const images = Array.isArray(job.images) ? job.images : [];
    const image = images[0] && typeof images[0] === "object" ? images[0] as ApiObject : {};
    const imageUrl = typeof image.url === "string" ? image.url : "";
    if (!imageUrl) return { ok: false, stage: request.stage, jobId, requestSnapshot, responseSnapshot, error: "generation-failed" };
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "downloading", jobId, serviceStatus: "ready", requestSnapshot: { endpoint: "GET /v1/images/{job_id}", job_id: jobId }, responseSnapshot: { body: job } });
    let attachment: Attachment;
    try {
      attachment = await saveRemoteResult(request.projectPath, imageUrl, outputName, "image", 80 * 1024 * 1024);
    } catch (error) {
      throw new ViggleSwapDemoApiError(error instanceof Error ? error.message : "download-failed", requestSnapshot, responseSnapshot, jobId);
    }
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "saving", jobId, serviceStatus: "ready", requestSnapshot, responseSnapshot });
    return {
      ok: true,
      stage: request.stage,
      attachment,
      jobId,
      costCredits: resolution === "2K" ? 2 : 1,
      width: typeof image.width === "number" ? image.width : undefined,
      height: typeof image.height === "number" ? image.height : undefined,
      requestSnapshot,
      responseSnapshot
    };
  } finally {
    await Promise.all(temporaryInputs.map((temporary) => temporary.cleanup().catch(() => undefined)));
  }
}

export async function runViggleImageGeneration(
  request: ViggleImageGenerationRequest,
  listener: (progress: ViggleImageGenerationProgress) => void = () => undefined
): Promise<ViggleImageGenerationResult> {
  try {
    await assertProjectExecutionAllowed(request.projectPath);
    if (!request.projectPath || !request.nodeId) throw new Error("invalid-request");
    if (!request.prompt.trim()) throw new Error("prompt-required");
    if (!request.referenceImagePaths.length) throw new Error("image-required");
    if (request.referenceImagePaths.length > 8) throw new Error("too-many-images");
    const apiKey = await getApiKey();
    const internalRequest: ViggleSwapDemoRequest = {
      projectPath: request.projectPath,
      nodeId: request.nodeId,
      stage: "replaced-frame"
    };
    const result = await createImage(
      internalRequest,
      request.prompt.trim(),
      request.referenceImagePaths.map((imagePath, index) => ({ path: imagePath, name: `reference-image-${index + 1}`, kind: "image" as const })),
      request.aspectRatio,
      "viggle-image-result.png",
      apiKey,
      (progress) => listener({
        nodeId: progress.nodeId,
        phase: progress.phase,
        ...(request.tracking?.runId ? { runId: request.tracking.runId } : {}),
        ...(progress.jobId ? { jobId: progress.jobId } : {}),
        ...(progress.serviceStatus ? { serviceStatus: progress.serviceStatus } : {}),
        ...(typeof progress.queuePosition === "number" ? { queuePosition: progress.queuePosition } : {}),
        ...(typeof progress.estimatedWaitSeconds === "number" ? { estimatedWaitSeconds: progress.estimatedWaitSeconds } : {}),
        ...(typeof progress.progress === "number" ? { progress: progress.progress } : {}),
        ...(progress.requestSnapshot ? { requestSnapshot: progress.requestSnapshot } : {}),
        ...(progress.responseSnapshot ? { responseSnapshot: progress.responseSnapshot } : {})
      }),
      request.resolution
    );
    return {
      ok: result.ok,
      ...(result.attachment ? { attachment: result.attachment } : {}),
      ...(result.jobId ? { jobId: result.jobId } : {}),
      ...(typeof result.costCredits === "number" ? { costCredits: result.costCredits } : {}),
      ...(typeof result.width === "number" ? { width: result.width } : {}),
      ...(typeof result.height === "number" ? { height: result.height } : {}),
      ...(result.requestSnapshot ? { requestSnapshot: result.requestSnapshot } : {}),
      ...(result.responseSnapshot ? { responseSnapshot: result.responseSnapshot } : {}),
      ...(result.error ? { error: result.error } : {})
    };
  } catch (error) {
    return { ok: false, error: mappedError(error) };
  } finally {
    stopRequests.delete(runKey(request.projectPath, request.nodeId));
  }
}

async function createRemake(
  request: ViggleSwapDemoRequest,
  apiKey: string,
  enhanceMode: ViggleEnhanceMode,
  listener: ProgressListener
): Promise<ViggleSwapDemoResult> {
  const temporaryInputs: TemporaryRemoteMedia[] = [];
  try {
    if (!request.sourceVideoPath || !request.replacedFramePath) throw new Error("invalid-request");
    const driving = await prepareInput(request.projectPath, request.sourceVideoPath, "source-video.mp4", "video", 100 * 1024 * 1024, temporaryInputs);
    const character = await prepareInput(request.projectPath, request.replacedFramePath, "replaced-first-frame.png", "image", 20 * 1024 * 1024, temporaryInputs);
    const durationMs = request.sourceVideoDurationMs;
    const maxSeconds = enhanceMode === "agent" ? 60 : 16;
    if (typeof durationMs === "number" && (durationMs < 5000 || durationMs > maxSeconds * 1000)) throw new Error("invalid-request");
    const form = new FormData();
    const videoBuffer = await readFile(driving.path);
    form.append("driving_video", new Blob([videoBuffer], { type: driving.mime || "video/mp4" }), driving.name);
    const imageBuffer = await readFile(character.path);
    form.append("character_image", new Blob([imageBuffer], { type: character.mime || "image/png" }), character.name);
    form.append("enhance_mode", enhanceMode);
    form.append("watermark", request.watermark ? "true" : "false");
    const prompt = request.prompt?.trim();
    const translatedPrompt = prompt ? translateVigglePromptReferences(prompt) : "";
    if (translatedPrompt) form.append("prompt", translatedPrompt);
    const requestSnapshot: Record<string, unknown> = {
      endpoint: "POST /v1/videos",
      mode: "Viggle Remake",
      ...(prompt ? { prompt, translated_prompt: translatedPrompt } : {}),
      driving_video: { name: driving.name, mime: driving.mime },
      character_image: { name: character.name, mime: character.mime },
      enhance_mode: enhanceMode,
      watermark: Boolean(request.watermark),
      ...(typeof durationMs === "number" ? { driving_video_duration_ms: durationMs } : {})
    };
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "uploading", requestSnapshot });
    assertNotStopped(request);
    let createdResponse: Response;
    try {
      createdResponse = await fetch(`${baseUrl}/videos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
    } catch (error) {
      throw new ViggleSwapDemoApiError(error instanceof Error ? error.message : "request-failed", requestSnapshot);
    }
    const created = await readApiObject(createdResponse);
    const postResponse = { httpStatus: createdResponse.status, body: created };
    if (!createdResponse.ok) throw new ViggleSwapDemoApiError(errorForStatus(createdResponse.status), requestSnapshot, postResponse);
    const jobId = typeof created.id === "string" ? created.id : "";
    if (!jobId) throw new ViggleSwapDemoApiError("generation-failed", requestSnapshot, postResponse);
    const initialStatus = typeof created.status === "string" ? created.status : "queued";
    listener({
      nodeId: request.nodeId,
      stage: request.stage,
      phase: initialStatus === "queued" ? "queued" : "generating",
      jobId,
      serviceStatus: initialStatus,
      progress: typeof created.progress === "number" ? created.progress : undefined,
      requestSnapshot,
      responseSnapshot: postResponse
    });
    const startedAt = Date.now();
    let job: ApiObject = created;
    while (job.status !== "ready" && job.status !== "failed" && job.status !== "cancelled") {
      if (Date.now() - startedAt > videoPollTimeoutMs) throw new ViggleSwapDemoApiError("timeout", requestSnapshot, { created, lastPoll: job }, jobId);
      await new Promise((resolve) => setTimeout(resolve, videoPollMs));
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/videos/${encodeURIComponent(jobId)}`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(requestTimeoutMs)
        });
      } catch (error) {
        throw new ViggleSwapDemoApiError(error instanceof Error ? error.message : "request-failed", requestSnapshot, { created, lastPoll: job }, jobId);
      }
      job = await readApiObject(response);
      const getRequest = { endpoint: "GET /v1/videos/{job_id}", job_id: jobId };
      const pollResponse = { httpStatus: response.status, body: job };
      if (!response.ok) throw new ViggleSwapDemoApiError(errorForStatus(response.status), requestSnapshot, { created, poll: pollResponse }, jobId);
      const status = typeof job.status === "string" ? job.status : "processing";
      listener({
        nodeId: request.nodeId,
        stage: request.stage,
        phase: status === "queued" ? "queued" : "generating",
        jobId,
        serviceStatus: status,
        progress: typeof job.progress === "number" ? job.progress : undefined,
        requestSnapshot: getRequest,
        responseSnapshot: pollResponse
      });
    }
    const responseSnapshot = { created, final: job };
    if (job.status !== "ready") {
      return { ok: false, stage: request.stage, jobId, requestSnapshot, responseSnapshot, error: "generation-failed" };
    }
    const videoUrl = typeof job.video_url === "string" ? job.video_url : "";
    if (!videoUrl) return { ok: false, stage: request.stage, jobId, requestSnapshot, responseSnapshot, error: "generation-failed" };
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "downloading", jobId, serviceStatus: "ready", requestSnapshot: { endpoint: "GET /v1/videos/{job_id}", job_id: jobId }, responseSnapshot: { body: job } });
    let attachment: Attachment;
    try {
      attachment = await saveRemoteResult(request.projectPath, videoUrl, `viggle-animate-${jobId.slice(0, 8)}.mp4`, "video", 500 * 1024 * 1024);
    } catch (error) {
      throw new ViggleSwapDemoApiError(error instanceof Error ? error.message : "download-failed", requestSnapshot, responseSnapshot, jobId);
    }
    listener({ nodeId: request.nodeId, stage: request.stage, phase: "saving", jobId, serviceStatus: "ready", requestSnapshot, responseSnapshot });
    const rate = enhanceMode === "normal" ? 1 : enhanceMode === "agent" ? 10 : 5;
    const costCredits = typeof durationMs === "number" ? Math.ceil(durationMs / 1000) * rate : undefined;
    return { ok: true, stage: request.stage, attachment, jobId, costCredits, requestSnapshot, responseSnapshot };
  } finally {
    await Promise.all(temporaryInputs.map((temporary) => temporary.cleanup().catch(() => undefined)));
  }
}

function mappedError(error: unknown): ViggleSwapDemoError {
  const message = error instanceof Error ? error.message : "request-failed";
  const allowed: ViggleSwapDemoError[] = [
    "key-not-configured", "encryption-unavailable", "invalid-request", "prompt-required", "image-required", "too-many-images", "video-required",
    "file-too-large", "auth-failed", "insufficient-credits", "rate-limited", "timeout", "service-error", "generation-failed", "download-failed", "request-failed",
    "workflow-stopped"
  ];
  if (allowed.includes(message as ViggleSwapDemoError)) return message as ViggleSwapDemoError;
  if (message === "remote-media-too-large") return "file-too-large";
  if (message === "remote-media-invalid") return "invalid-request";
  if (message.includes("download")) return "download-failed";
  if (message === "AbortError" || message.includes("timeout") || message.includes("timed out")) return "timeout";
  return "request-failed";
}

export async function runViggleSwapDemoStage(
  request: ViggleSwapDemoRequest,
  listener: ProgressListener = () => undefined
): Promise<ViggleSwapDemoResult> {
  let stage = request.stage;
  try {
    await assertProjectExecutionAllowed(request.projectPath);
    if (!request.projectPath || !request.nodeId) throw new Error("invalid-request");
    listener({ nodeId: request.nodeId, stage, phase: "preparing" });
    assertNotStopped(request);
    if (stage === "source-frame") {
      if (!request.sourceVideoPath) throw new Error("video-required");
      const frame = await extractVideoFirstFrame({ projectPath: request.projectPath, inputPath: request.sourceVideoPath, inputName: "source-video.mp4" });
      return {
        ok: true,
        stage,
        attachment: frame.attachment,
        width: frame.width,
        height: frame.height,
        requestSnapshot: { operation: "local ffmpeg extraction", input: "source video", frame_time: 0, output: "PNG" },
        responseSnapshot: { width: frame.width, height: frame.height, attachmentId: frame.attachment.id }
      };
    }
    const apiKey = await getApiKey();
    if (stage === "three-view") {
      if (!request.prompt?.trim()) throw new Error("prompt-required");
      if (!request.personImagePath) throw new Error("image-required");
      return await createImage(request, request.prompt.trim(), [{ path: request.personImagePath, name: "character-photo", kind: "image" }], "16:9", "viggle-character-three-view.png", apiKey, listener);
    }
    if (stage === "replaced-frame") {
      if (!request.prompt?.trim()) throw new Error("prompt-required");
      if (!request.threeViewImagePath || !request.sourceFramePath) throw new Error("image-required");
      return await createImage(
        request,
        request.prompt.trim(),
        [
          { path: request.threeViewImagePath, name: "character-three-view.png", kind: "image" },
          { path: request.sourceFramePath, name: "source-video-first-frame.png", kind: "image" }
        ],
        closestAspectRatio(request.sourceFrameWidth, request.sourceFrameHeight),
        "viggle-replaced-first-frame.png",
        apiKey,
        listener
      );
    }
    if (stage === "animate") {
      const mode = request.enhanceMode || "normal";
      return await createRemake(request, apiKey, mode, listener);
    }
    throw new Error("invalid-request");
  } catch (error) {
    if (error instanceof ViggleSwapDemoApiError) {
      return {
        ok: false,
        stage,
        error: mappedError(error),
        ...(error.jobId ? { jobId: error.jobId } : {}),
        ...(error.requestSnapshot ? { requestSnapshot: error.requestSnapshot } : {}),
        ...(error.responseSnapshot ? { responseSnapshot: error.responseSnapshot } : {})
      };
    }
    return { ok: false, stage, error: mappedError(error) };
  } finally {
    stopRequests.delete(runKey(request.projectPath, request.nodeId));
  }
}
