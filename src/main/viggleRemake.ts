import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type {
  Attachment,
  ViggleCreditsResult,
  ViggleGenerationError,
  ViggleRemakeProgress,
  ViggleRemakeRequest,
  ViggleRemakeResult
} from "../shared/types";
import { viggleCostCredits } from "../shared/vigglePricing";
import { assertProjectExecutionAllowed, isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";
import { readViggleApiKey } from "./settingsStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl, type TemporaryRemoteMedia } from "./remoteMedia";

const baseUrl = "https://apis.viggle.ai/v1";
const pollIntervalMs = 5000;
const pollTimeoutMs = 60 * 60 * 1000;
const requestTimeoutMs = 60_000;

export { viggleCostCredits, viggleEnhanceRates } from "../shared/vigglePricing";

/** Translate Scatter's material aliases into the prompt vocabulary Viggle Remake understands. */
export function translateVigglePromptReferences(prompt: string, characterImageAliases: string[] = []): string {
  const withoutAliases = prompt.replace(/@(?:图|视频)\d+/g, "");
  const usesChinese = /[\u3400-\u9fff]/.test(withoutAliases) || !/[A-Za-z]/.test(withoutAliases);
  const drivingVideoLabel = usesChinese ? "驱动视频" : "driving video";
  const characterIndexes = new Map<string, number>();
  characterImageAliases.forEach((alias, index) => {
    if (alias && !characterIndexes.has(alias)) characterIndexes.set(alias, index + 1);
  });

  return prompt
    .replace(/@图(\d+)/g, (_alias, rawIndex: string) => {
      const alias = `@图${Number(rawIndex)}`;
      const characterIndex = characterIndexes.get(alias) ?? Number(rawIndex);
      return `<Character${characterIndex}>`;
    })
    // Remake receives its only video through `driving_video`; the API defines no video prompt token.
    .replace(/@视频\d+/g, drivingVideoLabel);
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function validateAssetPath(projectPath: string, inputPath: string): Promise<string> {
  const assetRoot = await realpath(path.join(projectPath, ".scatter", "assets"));
  const absolutePath = await realpath(inputPath);
  if (!isInside(assetRoot, absolutePath) && !isAllowedLinkedMediaPath(absolutePath)) throw new Error("invalid-request");
  const fileStat = await stat(absolutePath);
  if (!fileStat.isFile()) throw new Error("invalid-request");
  return absolutePath;
}

function mapError(error: unknown): ViggleGenerationError {
  if (error instanceof Error) {
    if (error.message === "invalid-request") return "invalid-request";
    if (error.message === "prompt-required") return "prompt-required";
    if (error.message === "driving-video-required") return "driving-video-required";
    if (error.message === "character-required") return "character-required";
    if (error.message === "driving-video-too-long") return "driving-video-too-long";
    if (error.message === "driving-video-too-short") return "driving-video-too-short";
    if (error.message === "too-many-characters") return "too-many-characters";
    if (error.message === "file-too-large") return "file-too-large";
    if (/timeout|abort/i.test(error.message)) return "timeout";
  }
  return "generation-failed";
}

function errorFromStatus(status: number): ViggleGenerationError {
  if (status === 401 || status === 403) return "auth-failed";
  if (status === 402) return "insufficient-credits";
  if (status === 429) return "rate-limited";
  if (status === 400) return "invalid-request";
  if (status >= 500) return "service-error";
  return "request-failed";
}

export async function getViggleCredits(): Promise<ViggleCreditsResult> {
  let apiKey: string | null;
  try { apiKey = await readViggleApiKey(); } catch { return { ok: false, error: "encryption-unavailable" }; }
  if (!apiKey) return { ok: false, error: "key-not-configured" };
  try {
    const response = await fetch(`${baseUrl}/credits`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(requestTimeoutMs)
    });
    if (!response.ok) return { ok: false, error: errorFromStatus(response.status) };
    const payload = (await response.json()) as { balance?: unknown };
    if (typeof payload.balance !== "number") return { ok: false, error: "request-failed" };
    return { ok: true, balance: payload.balance };
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") return { ok: false, error: "timeout" };
    return { ok: false, error: "request-failed" };
  }
}

export async function runViggleRemake(request: ViggleRemakeRequest, onProgress?: (progress: ViggleRemakeProgress) => void): Promise<ViggleRemakeResult> {
  const notify = (phase: ViggleRemakeProgress["phase"], details: Omit<Partial<ViggleRemakeProgress>, "nodeId" | "phase"> = {}): void => onProgress?.({ nodeId: request.nodeId, phase, ...details });
  const temporaryInputs: TemporaryRemoteMedia[] = [];
  let apiRequest: Record<string, unknown> | undefined;
  let jobId: string | undefined;
  try {
    notify("preparing");
    await assertProjectExecutionAllowed(request.projectPath);
    const enhanceMode = request.enhanceMode === "normal" || request.enhanceMode === "agent" ? request.enhanceMode : "planner";
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!request.drivingVideoPath) throw new Error("driving-video-required");
    if (!request.characterImagePaths?.length) throw new Error("character-required");
    if (request.characterImagePaths.length > 10) throw new Error("too-many-characters");
    const durationMs = request.drivingVideoDurationMs;
    if (durationMs !== undefined) {
      if (enhanceMode === "agent" ? durationMs < 5000 || durationMs > 60000 : durationMs < 5000 || durationMs > 16000) {
        // 16.0s is the precise planner/normal ceiling; agent is checked per whole second.
        if (durationMs < 5000) throw new Error("driving-video-too-short");
        throw new Error("driving-video-too-long");
      }
    }
    const prepareInput = async (inputPath: string, name: string, maxBytes: number): Promise<{ path: string; mime: string }> => {
      const remoteUrl = normalizeRemoteMediaUrl(inputPath);
      if (remoteUrl) {
        const temporary = await downloadRemoteMediaToTemp(remoteUrl, name, maxBytes);
        temporaryInputs.push(temporary);
        return { path: temporary.path, mime: temporary.mime };
      }
      const resolved = await validateAssetPath(request.projectPath, inputPath);
      const fileStat = await stat(resolved);
      if (fileStat.size > maxBytes) throw new Error("file-too-large");
      const extension = path.extname(resolved).toLowerCase();
      const mime = extension === ".png" ? "image/png" : extension === ".webp" ? "image/webp" : extension === ".mp4" ? "video/mp4" : "image/jpeg";
      return { path: resolved, mime };
    };
    const drivingInput = await prepareInput(request.drivingVideoPath, "driving-video.mp4", 100 * 1024 * 1024);
    const characterInputs: Array<{ path: string; mime: string }> = [];
    for (let index = 0; index < request.characterImagePaths.length; index += 1) {
      characterInputs.push(await prepareInput(request.characterImagePaths[index], "character-" + (index + 1) + ".png", 20 * 1024 * 1024));
    }
    let apiKey: string | null;
    try { apiKey = await readViggleApiKey(); } catch { return { ok: false, attachments: [], error: "encryption-unavailable" }; }
    if (!apiKey) return { ok: false, attachments: [], error: "key-not-configured" };

    apiRequest = {
      endpoint: "POST /v1/videos",
      mode: "Viggle Remake",
      driving_video: { name: path.basename(drivingInput.path), mime: drivingInput.mime, duration_ms: durationMs },
      character_images: characterInputs.map((input, index) => ({ alias: request.characterImageAliases?.[index] || `@图${index + 1}`, name: path.basename(input.path), mime: input.mime })),
      ...(prompt ? {
        prompt,
        translated_prompt: translateVigglePromptReferences(prompt, request.characterImageAliases)
      } : {}),
      enhance_mode: enhanceMode,
      watermark: Boolean(request.watermark)
    };
    notify("uploading", { requestSnapshot: apiRequest });
    const form = new FormData();
    const drivingBuffer = await readFile(drivingInput.path);
    form.append("driving_video", new Blob([drivingBuffer], { type: "video/mp4" }), path.basename(drivingInput.path));
    for (const input of characterInputs) {
      const buf = await readFile(input.path);
      form.append("character_image", new Blob([buf], { type: input.mime || "image/jpeg" }), path.basename(input.path));
    }
    if (typeof apiRequest.translated_prompt === "string" && apiRequest.translated_prompt) {
      form.append("prompt", apiRequest.translated_prompt);
    }
    form.append("enhance_mode", enhanceMode);
    form.append("watermark", request.watermark ? "true" : "false");

    const submit = await fetch(`${baseUrl}/videos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(requestTimeoutMs)
    });
    const createdPayload = await submit.json().catch(() => ({})) as Record<string, unknown>;
    const created = createdPayload as { id?: unknown; status?: unknown; queue_position?: unknown; estimated_wait_seconds?: unknown };
    const postResponse = { httpStatus: submit.status, body: createdPayload };
    if (!submit.ok) return { ok: false, attachments: [], requestSnapshot: apiRequest, responseSnapshot: postResponse, error: errorFromStatus(submit.status) };
    jobId = typeof created.id === "string" ? created.id : undefined;
    if (!jobId) return { ok: false, attachments: [], requestSnapshot: apiRequest, responseSnapshot: postResponse, error: "generation-failed" };
    const initialStatus = typeof created.status === "string" ? created.status : "queued";
    notify("queued", {
      jobId,
      serviceStatus: initialStatus,
      requestSnapshot: apiRequest,
      responseSnapshot: postResponse,
      queuePosition: typeof created.queue_position === "number" ? created.queue_position : undefined,
      estimatedWaitSeconds: typeof created.estimated_wait_seconds === "number" ? created.estimated_wait_seconds : undefined
    });

    const startedAt = Date.now();
    let videoUrl = "";
    let lastPollSnapshot: Record<string, unknown> | undefined;
    let finalStatus: "ready" | "failed" | "cancelled" = "failed";
    while (Date.now() - startedAt < pollTimeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      const poll = await fetch(`${baseUrl}/videos/${encodeURIComponent(jobId)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
      const jobPayload = await poll.json().catch(() => ({})) as Record<string, unknown>;
      lastPollSnapshot = { httpStatus: poll.status, body: jobPayload };
      const getRequest = { endpoint: "GET /v1/videos/{job_id}", job_id: jobId };
      if (!poll.ok) return { ok: false, jobId, attachments: [], requestSnapshot: getRequest, responseSnapshot: lastPollSnapshot, error: errorFromStatus(poll.status) };
      const job = jobPayload as { status?: unknown; video_url?: unknown; queue_position?: unknown; estimated_wait_seconds?: unknown };
      const status = typeof job.status === "string" ? job.status : "";
      if (status === "ready") {
        notify("downloading", { jobId, serviceStatus: status, requestSnapshot: getRequest, responseSnapshot: lastPollSnapshot });
        finalStatus = "ready";
        videoUrl = typeof job.video_url === "string" ? job.video_url : "";
        break;
      }
      if (status === "failed" || status === "cancelled") {
        notify("generating", { jobId, serviceStatus: status, requestSnapshot: getRequest, responseSnapshot: lastPollSnapshot });
        finalStatus = status;
        break;
      }
      notify(["queued", "pending", "created"].includes(status.toLowerCase()) ? "queued" : "generating", {
        jobId,
        serviceStatus: status || undefined,
        requestSnapshot: getRequest,
        responseSnapshot: lastPollSnapshot,
        queuePosition: typeof job.queue_position === "number" ? job.queue_position : undefined,
        estimatedWaitSeconds: typeof job.estimated_wait_seconds === "number" ? job.estimated_wait_seconds : undefined
      });
    }
    if (finalStatus !== "ready" || !videoUrl) {
      return { ok: false, jobId, attachments: [], requestSnapshot: apiRequest, responseSnapshot: lastPollSnapshot, error: "generation-failed" };
    }
    const resultName = `viggle-remake-${jobId.slice(0, 8)}.mp4`;
    const temporaryResult = await downloadRemoteMediaToTemp(videoUrl, resultName, 500 * 1024 * 1024);
    let attachment: Attachment;
    try {
      [attachment] = await saveAttachments(request.projectPath, [{ name: resultName, mime: temporaryResult.mime || "video/mp4", source: "generated", path: temporaryResult.path }]);
    } finally {
      await temporaryResult.cleanup().catch(() => undefined);
    }
    if (!attachment) return { ok: false, jobId, attachments: [], requestSnapshot: apiRequest, responseSnapshot: lastPollSnapshot, error: "download-failed" };
    return { ok: true, jobId, costCredits: viggleCostCredits(enhanceMode, durationMs), attachments: [attachment], requestSnapshot: apiRequest, responseSnapshot: lastPollSnapshot };
  } catch (error) {
    return { ok: false, ...(jobId ? { jobId } : {}), attachments: [], ...(apiRequest ? { requestSnapshot: apiRequest } : {}), error: mapError(error) };
  } finally {
    await Promise.all(temporaryInputs.map((input) => input.cleanup().catch(() => undefined)));
  }
}
