import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type {
  Attachment,
  ViggleCreditsResult,
  ViggleGenerationError,
  ViggleRemakeRequest,
  ViggleRemakeResult
} from "../shared/types";
import { assertProjectExecutionAllowed, saveAttachments } from "./projectStore";
import { readViggleApiKey } from "./settingsStore";

const baseUrl = "https://apis.viggle.ai/v1";
const pollIntervalMs = 5000;
const pollTimeoutMs = 60 * 60 * 1000;
const requestTimeoutMs = 60_000;

export const viggleEnhanceRates: Record<string, number> = { normal: 1, planner: 5, agent: 10 };
export function viggleCostCredits(enhanceMode: string, durationMs: number | undefined): number {
  const rate = viggleEnhanceRates[enhanceMode] ?? 5;
  const seconds = Math.max(1, Math.ceil((durationMs ?? 5000) / 1000));
  return seconds * rate;
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function validateAssetPath(projectPath: string, inputPath: string): Promise<string> {
  const assetRoot = await realpath(path.join(projectPath, ".scatter", "assets"));
  const absolutePath = await realpath(inputPath);
  if (!isInside(assetRoot, absolutePath)) throw new Error("invalid-request");
  const fileStat = await stat(absolutePath);
  if (!fileStat.isFile()) throw new Error("invalid-request");
  return absolutePath;
}

function mapError(error: unknown): ViggleGenerationError {
  if (error instanceof Error) {
    if (error.message === "invalid-request") return "invalid-request";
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

export async function runViggleRemake(request: ViggleRemakeRequest): Promise<ViggleRemakeResult> {
  try {
    await assertProjectExecutionAllowed(request.projectPath);
    const enhanceMode = request.enhanceMode === "normal" || request.enhanceMode === "agent" ? request.enhanceMode : "planner";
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
    const drivingPath = await validateAssetPath(request.projectPath, request.drivingVideoPath);
    const drivingStat = await stat(drivingPath);
    if (drivingStat.size > 100 * 1024 * 1024) throw new Error("file-too-large");
    const characterPaths: string[] = [];
    for (const p of request.characterImagePaths) {
      const resolved = await validateAssetPath(request.projectPath, p);
      const s = await stat(resolved);
      if (s.size > 20 * 1024 * 1024) throw new Error("file-too-large");
      characterPaths.push(resolved);
    }
    let apiKey: string | null;
    try { apiKey = await readViggleApiKey(); } catch { return { ok: false, attachments: [], error: "encryption-unavailable" }; }
    if (!apiKey) return { ok: false, attachments: [], error: "key-not-configured" };

    const form = new FormData();
    const drivingBuffer = await readFile(drivingPath);
    form.append("driving_video", new Blob([drivingBuffer], { type: "video/mp4" }), path.basename(drivingPath));
    for (const p of characterPaths) {
      const buf = await readFile(p);
      const ext = path.extname(p).toLowerCase();
      const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
      form.append("character_image", new Blob([buf], { type: mime }), path.basename(p));
    }
    if (request.prompt.trim()) form.append("prompt", request.prompt.trim());
    form.append("enhance_mode", enhanceMode);
    form.append("watermark", request.watermark ? "true" : "false");

    const submit = await fetch(`${baseUrl}/videos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(requestTimeoutMs)
    });
    if (!submit.ok) return { ok: false, attachments: [], error: errorFromStatus(submit.status) };
    const created = (await submit.json()) as { id?: unknown; status?: unknown };
    const jobId = typeof created.id === "string" ? created.id : "";
    if (!jobId) return { ok: false, attachments: [], error: "generation-failed" };

    const startedAt = Date.now();
    let videoUrl = "";
    let finalStatus: "ready" | "failed" | "cancelled" = "failed";
    while (Date.now() - startedAt < pollTimeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      const poll = await fetch(`${baseUrl}/videos/${encodeURIComponent(jobId)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
      if (!poll.ok) return { ok: false, jobId, attachments: [], error: errorFromStatus(poll.status) };
      const job = (await poll.json()) as { status?: unknown; video_url?: unknown };
      const status = typeof job.status === "string" ? job.status : "";
      if (status === "ready") {
        finalStatus = "ready";
        videoUrl = typeof job.video_url === "string" ? job.video_url : "";
        break;
      }
      if (status === "failed" || status === "cancelled") { finalStatus = status; break; }
    }
    if (finalStatus !== "ready" || !videoUrl) {
      return { ok: false, jobId, attachments: [], error: finalStatus === "cancelled" ? "generation-failed" : "generation-failed" };
    }
    const download = await fetch(videoUrl, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!download.ok || !download.body) return { ok: false, jobId, attachments: [], error: "download-failed" };
    const bytes = Buffer.from(await download.arrayBuffer());
    const attachments: Attachment[] = await saveAttachments(request.projectPath, [
      { name: `viggle-remake-${jobId.slice(0, 8)}.mp4`, mime: "video/mp4", source: "generated", bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
    ]);
    return { ok: true, jobId, costCredits: viggleCostCredits(enhanceMode, durationMs), attachments };
  } catch (error) {
    return { ok: false, attachments: [], error: mapError(error) };
  }
}
