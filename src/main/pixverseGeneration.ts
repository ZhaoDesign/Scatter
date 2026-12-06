import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type {
  PixverseCapabilityValue,
  PixverseCreateCapabilities,
  PixverseCreateMode,
  PixverseGenerationError,
  PixverseGenerationParameter,
  PixverseGenerationProgress,
  PixverseGenerationRequest,
  PixverseGenerationResult,
  PixverseModelCapability,
  PixverseParameterCapability,
  PixverseRunRecord,
  PixverseTaskStatus
} from "../shared/types";
import { assertProjectExecutionAllowed, createRemoteGeneratedAttachment, isAllowedLinkedMediaPath, persistPixverseRunJournalToCanvas } from "./projectStore";
import { findPixverseCli, getPixverseAuthStatus } from "./pixverseAuth";
import { normalizeRemoteMediaUrl } from "./remoteMedia";
import { beginPixverseRun, updatePixverseRun } from "./pixverseRunJournal";

const execFileAsync = promisify(execFile);
const CLI_TIMEOUT_MS = 11 * 60 * 1000;
const CAPABILITIES_TIMEOUT_MS = 20_000;
const GENERATION_TIMEOUT_SECONDS = 60 * 60;
const TASK_STATUS_TIMEOUT_MS = 20_000;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
}

function parseJsonOutput(stdout: string): JsonRecord {
  const firstBrace = stdout.indexOf("{");
  const lastBrace = stdout.lastIndexOf("}");
  if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error("invalid-json-output");
  const parsed = asRecord(JSON.parse(stdout.slice(firstBrace, lastBrace + 1)));
  if (!parsed) throw new Error("invalid-json-output");
  return parsed;
}

function capabilityValue(value: unknown): PixverseCapabilityValue | undefined {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? value : undefined;
}

function normalizeParameterCapability(value: unknown): PixverseParameterCapability {
  const input = asRecord(value) || {};
  const enumValues = Array.isArray(input.enum)
    ? input.enum.map(capabilityValue).filter((item): item is PixverseCapabilityValue => item !== undefined)
    : undefined;
  const type = ["boolean", "integer", "string", "text", "media", "media_list"].includes(String(input.type))
    ? input.type as PixverseParameterCapability["type"]
    : undefined;
  return {
    ...(typeof input.supported === "boolean" ? { supported: input.supported } : {}),
    ...(typeof input.flag === "string" ? { flag: input.flag } : {}),
    ...(type ? { type } : {}),
    ...(typeof input.required === "boolean" ? { required: input.required } : {}),
    ...(enumValues ? { enum: enumValues } : {}),
    ...(capabilityValue(input.default) !== undefined ? { default: capabilityValue(input.default) } : {}),
    ...(typeof input.min === "number" ? { min: input.min } : {}),
    ...(typeof input.max === "number" ? { max: input.max } : {}),
    ...(typeof input.max_count === "number" ? { max_count: input.max_count } : {}),
    ...(typeof input.unit === "string" ? { unit: input.unit } : {}),
    ...(typeof input.description === "string" ? { description: input.description } : {})
  };
}

function normalizeParameterMap(value: unknown): Record<string, PixverseParameterCapability> {
  const input = asRecord(value) || {};
  return Object.fromEntries(Object.entries(input).map(([key, item]) => [key, normalizeParameterCapability(item)]));
}

function normalizeCapabilities(mode: PixverseCreateMode, value: unknown): PixverseCreateCapabilities {
  const envelope = asRecord(value);
  const raw = asRecord(envelope?.capability) || envelope;
  if (!raw || typeof raw.default_model !== "string") throw new Error("invalid-capabilities");

  const modelsRaw = Array.isArray(raw.models)
    ? raw.models
    : Object.values(asRecord(raw.models) || {});
  const models: PixverseModelCapability[] = modelsRaw.flatMap((item) => {
    const model = asRecord(item);
    if (!model || typeof model.id !== "string") return [];
    return [{
      id: model.id,
      displayName: typeof model.display_name === "string" ? model.display_name : model.id,
      ...(typeof model.default === "boolean" ? { default: model.default } : {}),
      ...(typeof model.description === "string" ? { description: model.description } : {}),
      parameters: normalizeParameterMap(model.parameters)
    }];
  });
  if (!models.length) throw new Error("empty-model-list");

  return {
    mode,
    defaultModel: raw.default_model,
    parameters: normalizeParameterMap(raw.parameters),
    models
  };
}

export async function getPixverseCreateCapabilities(mode: PixverseCreateMode): Promise<PixverseCreateCapabilities | null> {
  const cliPath = findPixverseCli();
  if (!cliPath) return null;
  const { stdout } = await execFileAsync(cliPath, ["capabilities", "create", mode, "--json"], {
    timeout: CAPABILITIES_TIMEOUT_MS,
    maxBuffer: 5 * 1024 * 1024,
    windowsHide: true
  });
  return normalizeCapabilities(mode, parseJsonOutput(stdout));
}

function effectiveParameters(capabilities: PixverseCreateCapabilities, modelId: string): Record<string, PixverseParameterCapability> {
  const model = capabilities.models.find((item) => item.id === modelId);
  const globalParameters = capabilities.parameters;
  const modelParameters = model?.parameters || {};
  return Object.fromEntries(
    Object.entries({ ...globalParameters, ...modelParameters }).map(([name, parameter]) => [
      name,
      { ...(globalParameters[name] || {}), ...parameter }
    ])
  );
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function validateAssetPaths(projectPath: string, paths: string[]): Promise<string[]> {
  const resolved: string[] = [];
  for (const inputPath of paths) {
    if (typeof inputPath !== "string" || !inputPath.trim()) throw new Error("invalid-request");
    const remoteUrl = normalizeRemoteMediaUrl(inputPath);
    if (remoteUrl) {
      resolved.push(remoteUrl);
      continue;
    }
    if (/^https?:/i.test(inputPath)) throw new Error("invalid-request");
    const assetRoot = await realpath(path.join(projectPath, ".scatter", "assets"));
    const absolutePath = await realpath(inputPath);
    if (!isInside(assetRoot, absolutePath) && !isAllowedLinkedMediaPath(inputPath)) throw new Error("invalid-request");
    const fileStat = await stat(absolutePath);
    if (!fileStat.isFile()) throw new Error("invalid-request");
    resolved.push(absolutePath);
  }
  return resolved;
}

function mergeParameters(request: PixverseGenerationRequest, capabilities: PixverseCreateCapabilities): Record<string, PixverseParameterCapability> {
  const merged = effectiveParameters(capabilities, request.model);
  for (const [name, value] of Object.entries(request.parameters || {})) {
    const spec = merged[name];
    if (!spec || spec.supported === false) continue;
    if (spec.enum && !spec.enum.some((item) => String(item) === String(value))) throw new Error("invalid-request");
    if (typeof value === "number" && ((spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max))) throw new Error("invalid-request");
  }
  return merged;
}

function appendParameter(args: string[], flagSpec: string, type: PixverseParameterCapability["type"], value: PixverseGenerationParameter): void {
  const flags = flagSpec.split("/").map((flag) => flag.replace(/\s+\[[^\]]+\]/g, "").trim()).filter(Boolean);
  if (type === "boolean" || typeof value === "boolean") {
    if (typeof value !== "boolean") throw new Error("invalid-request");
    if (flags.length > 1) {
      const selected = value ? flags[0] : flags[1];
      args.push(...selected.split(/\s+/));
    } else if (value) {
      args.push(...flags[0].split(/\s+/));
    }
    return;
  }
  const flag = flags[0];
  if (!flag) return;
  args.push(...flag.split(/\s+/), String(value));
}

function buildCreateArgs(
  request: PixverseGenerationRequest,
  capabilities: PixverseCreateCapabilities,
  imagePaths: string[],
  videoPaths: string[],
  audioPaths: string[]
): string[] {
  const merged = mergeParameters(request, capabilities);
  const model = capabilities.models.find((item) => item.id === request.model);
  if (!model) throw new Error("invalid-request");

  const parameters: Record<string, PixverseGenerationParameter> = { ...(request.parameters || {}) };
  const aspectRatioSpec = merged.aspect_ratio;
  if (parameters.aspect_ratio === undefined
    && aspectRatioSpec?.supported !== false
    && aspectRatioSpec?.flag
    && (!aspectRatioSpec.enum?.length || aspectRatioSpec.enum.some((option) => String(option) === "9:16"))) {
    parameters.aspect_ratio = "9:16";
  }
  const relaxModeEntry = Object.entries(merged).find(([name, spec]) =>
    name.toLowerCase().replaceAll("_", " ").replaceAll("-", " ").trim() === "relax mode"
      && spec.type === "boolean"
      && spec.supported !== false
      && Boolean(spec.flag));
  if (relaxModeEntry && parameters[relaxModeEntry[0]] === undefined) {
    parameters[relaxModeEntry[0]] = true;
  }

  const args = ["create", request.mode, "--prompt", request.prompt, "--model", request.model];
  if (request.mode === "image") {
    const imageSpec = merged.images;
    if (imagePaths.length && imageSpec?.supported === false) throw new Error("invalid-request");
    if (imageSpec?.max_count !== undefined && imagePaths.length > imageSpec.max_count) throw new Error("invalid-request");
    if (imagePaths.length) args.push("--images", ...imagePaths);
    if (videoPaths.length || audioPaths.length) throw new Error("invalid-request");
  } else if (request.mode === "video") {
    if (videoPaths.length || audioPaths.length || imagePaths.length > 1) throw new Error("invalid-request");
    if (imagePaths.length) {
      if (merged.image?.supported === false) throw new Error("invalid-request");
      args.push("--image", imagePaths[0]);
    }
  } else {
    if (!imagePaths.length && !videoPaths.length && !audioPaths.length) throw new Error("reference-required");
    if (imagePaths.length && merged.images?.supported === false) throw new Error("invalid-request");
    if (videoPaths.length && merged.videos?.supported === false) throw new Error("invalid-request");
    if (audioPaths.length && (!merged.audios || merged.audios.supported === false)) throw new Error("invalid-request");
    if (merged.images?.max_count !== undefined && imagePaths.length > merged.images.max_count) throw new Error("invalid-request");
    if (merged.videos?.max_count !== undefined && videoPaths.length > merged.videos.max_count) throw new Error("invalid-request");
    if (merged.audios?.max_count !== undefined && audioPaths.length > merged.audios.max_count) throw new Error("invalid-request");
    if (imagePaths.length) args.push("--images", ...imagePaths);
    if (videoPaths.length) args.push("--videos", ...videoPaths);
    if (audioPaths.length) args.push("--audios", ...audioPaths);
  }

  const reserved = new Set(["prompt", "model", "image", "images", "videos", "audios", "wait", "timeout", "json", "idempotency_key"]);
  for (const [name, value] of Object.entries(parameters)) {
    if (reserved.has(name)) continue;
    const spec = merged[name];
    if (!spec || spec.supported === false || !spec.flag) continue;
    appendParameter(args, spec.flag, spec.type, value);
  }
  args.push("--idempotency-key", request.runId || randomUUID(), "--no-wait", "--timeout", String(GENERATION_TIMEOUT_SECONDS), "--json");
  return args;
}

function collectAssetIds(value: unknown, mode: "image" | "video"): string[] {
  const preferred = new Set([`${mode}_id`, `${mode}_ids`, `${mode}Id`, `${mode}Ids`, "task_id", "taskId"]);
  const found: string[] = [];
  const seen = new Set<unknown>();
  const visit = (item: unknown, parentKey = ""): void => {
    if (!item || typeof item !== "object" || seen.has(item)) return;
    seen.add(item);
    if (Array.isArray(item)) {
      if (preferred.has(parentKey)) {
        for (const entry of item) if (typeof entry === "string" || typeof entry === "number") found.push(String(entry));
      }
      for (const entry of item) visit(entry, parentKey);
      return;
    }
    for (const [key, nested] of Object.entries(item as JsonRecord)) {
      if (preferred.has(key)) {
        if (typeof nested === "string" || typeof nested === "number") found.push(String(nested));
        else if (Array.isArray(nested)) for (const entry of nested) if (typeof entry === "string" || typeof entry === "number") found.push(String(entry));
      }
      visit(nested, key);
    }
  };
  visit(value);
  const rootId = asRecord(value)?.id;
  if (!found.length && (typeof rootId === "string" || typeof rootId === "number")) found.push(String(rootId));
  return [...new Set(found.filter(Boolean))];
}

function normalizeTaskState(value: unknown, statusCode?: number): PixverseTaskStatus["status"] {
  if (statusCode === 1) return "completed";
  if (statusCode === 5) return "generating";
  if (statusCode === 7 || statusCode === 8 || statusCode === 17) return "failed";
  const text = String(value ?? "").trim().toLowerCase();
  if (/complete|success|finished|done/.test(text)) return "completed";
  if (/fail|reject|moderation|error|cancel/.test(text)) return "failed";
  if (/queue|pending|submit|wait/.test(text)) return "queued";
  if (/generat|process|running|progress/.test(text)) return "generating";
  return "unknown";
}

function parseTaskStatuses(value: unknown, taskIds: string[]): PixverseTaskStatus[] {
  const found = new Map<string, PixverseTaskStatus>();
  const seen = new Set<unknown>();
  const visit = (item: unknown): void => {
    if (!item || typeof item !== "object" || seen.has(item)) return;
    seen.add(item);
    if (Array.isArray(item)) {
      for (const nested of item) visit(nested);
      return;
    }
    const record = item as JsonRecord;
    const rawId = record.video_id ?? record.image_id ?? record.task_id ?? record.taskId ?? record.id;
    const id = typeof rawId === "string" || typeof rawId === "number" ? String(rawId) : "";
    const rawCode = record.status_code ?? record.statusCode;
    const statusCode = typeof rawCode === "number" ? rawCode
      : typeof rawCode === "string" && /^\d+$/.test(rawCode) ? Number(rawCode)
        : typeof record.status === "number" ? record.status : undefined;
    const rawState = record.status ?? record.state ?? record.status_text ?? record.statusText ?? record.message;
    const rawProgress = record.progress ?? record.progress_percent ?? record.progressPercent ?? record.percentage ?? record.percent;
    const reportedProgress = typeof rawProgress === "number" && Number.isFinite(rawProgress) && rawProgress >= 0 && rawProgress <= 100
      ? rawProgress
      : typeof rawProgress === "string" && /^\d+(?:\.\d+)?%?$/.test(rawProgress.trim())
        ? Math.min(100, Math.max(0, Number(rawProgress.trim().replace("%", ""))))
        : undefined;
    if (id && taskIds.includes(id) && (rawState !== undefined || statusCode !== undefined)) {
      const status = normalizeTaskState(rawState, statusCode);
      found.set(id, {
        taskId: id,
        status,
        ...(statusCode !== undefined ? { statusCode } : {}),
        ...(reportedProgress !== undefined ? { progress: reportedProgress } : status === "completed" ? { progress: 100 } : {})
      });
    }
    for (const nested of Object.values(record)) visit(nested);
  };
  visit(value);

  if (taskIds.length === 1 && !found.has(taskIds[0])) {
    const record = asRecord(value) || {};
    const rawCode = record.status_code ?? record.statusCode;
    const statusCode = typeof rawCode === "number" ? rawCode
      : typeof rawCode === "string" && /^\d+$/.test(rawCode) ? Number(rawCode)
        : typeof record.status === "number" ? record.status : undefined;
    const rawState = record.status ?? record.state ?? record.status_text ?? record.statusText ?? record.message;
    if (rawState !== undefined || statusCode !== undefined) {
      const parsed = parseTaskStatuses({ ...record, id: taskIds[0] }, taskIds)[0];
      if (parsed) found.set(taskIds[0], parsed);
    }
  }
  return taskIds.map((taskId) => found.get(taskId) || { taskId, status: "unknown" });
}

async function pixverseTaskStatuses(cliPath: string, taskIds: string[], outputKind: "image" | "video"): Promise<PixverseTaskStatus[]> {
  const { stdout } = await execFileAsync(cliPath, ["task", "status", "--ids", taskIds.join(","), "--type", outputKind, "--json"], {
    timeout: TASK_STATUS_TIMEOUT_MS,
    maxBuffer: 5 * 1024 * 1024,
    windowsHide: true
  });
  return parseTaskStatuses(parseJsonOutput(stdout), taskIds);
}

function extractResultUrl(value: unknown, outputKind: "image" | "video"): string | null {
  const candidates: Array<{ rank: number; url: string }> = [];
  const seen = new Set<unknown>();
  const visit = (item: unknown): void => {
    if (!item || typeof item !== "object" || seen.has(item)) return;
    seen.add(item);
    if (Array.isArray(item)) {
      for (const nested of item) visit(nested);
      return;
    }
    for (const [key, nested] of Object.entries(item as JsonRecord)) {
      if (typeof nested === "string" && /(url|uri|link)$/i.test(key)) {
        const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replaceAll("-", "_");
        if (/(cover|thumbnail|preview|poster)/.test(normalizedKey)) continue;
        const url = normalizeRemoteMediaUrl(nested);
        if (url) {
          const extension = path.extname(new URL(url).pathname).toLowerCase();
          const knownImageExtension = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]).has(extension);
          const knownVideoExtension = new Set([".mp4", ".mov", ".webm", ".m4v"]).has(extension);
          if ((outputKind === "video" && knownImageExtension) || (outputKind === "image" && knownVideoExtension)) continue;
          const rank = normalizedKey === outputKind + "_url" ? 130
            : normalizedKey.startsWith(outputKind + "_") && /(url|uri|link)/.test(normalizedKey) ? 120
              : /result|generated|output/.test(normalizedKey) ? 100
                : normalizedKey === "download_url" ? 95
                  : normalizedKey === "url" ? 70
                    : 50;
          candidates.push({ rank, url });
        }
      }
      visit(nested);
    }
  };
  visit(value);
  candidates.sort((left, right) => right.rank - left.rank);
  return candidates[0]?.url || null;
}

async function getPixverseResultUrl(cliPath: string, id: string, outputKind: "image" | "video"): Promise<string> {
  const { stdout } = await execFileAsync(cliPath, ["asset", "info", id, "--type", outputKind, "--json"], {
    timeout: TASK_STATUS_TIMEOUT_MS,
    maxBuffer: 5 * 1024 * 1024,
    windowsHide: true
  });
  const details = parseJsonOutput(stdout);
  const url = extractResultUrl(details, outputKind);
  if (!url) throw new Error("result-link-missing");
  return url;
}

function diagnosticText(value: unknown, depth = 0): string {
  if (depth > 4 || value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map((item) => diagnosticText(item, depth + 1)).join(" ");
  const record = asRecord(value);
  if (!record) return "";
  return ["error", "message", "detail", "reason", "description", "msg", "status_text", "statusText", "code"]
    .map((key) => diagnosticText(record[key], depth + 1))
    .filter(Boolean)
    .join(" ");
}

function isReferenceVideoRejection(value: unknown): boolean {
  const text = diagnosticText(value);
  return /审核.{0,32}(?:未通过|不通过|失败|拒绝)|(?:违规|不合规|内容安全|违反.{0,12}(?:政策|规范))|(?:moderation|review|policy|safety|compliance).{0,100}(?:reject(?:ed|ion)?|fail(?:ed|ure)?|block(?:ed)?|violation|non[- ]?compliant|not allowed)|(?:reject(?:ed|ion)?|fail(?:ed|ure)?|block(?:ed)?|violation|non[- ]?compliant|not allowed).{0,100}(?:moderation|review|policy|safety|compliance)|reference.{0,50}video.{0,80}(?:reject(?:ed)?|non[- ]?compliant|not compliant|violation|not allowed)/i.test(text);
}

function mapGenerationError(error: unknown, request: PixverseGenerationRequest, referenceSubmitUnknown: boolean): PixverseGenerationError {
  if (error instanceof Error && error.message === "reference-video-rejected") return "reference-video-rejected";
  const record = asRecord(error);
  const diagnostic = [error instanceof Error ? error.message : String(error), record?.stderr, record?.stdout, record?.message]
    .filter((item): item is string => typeof item === "string")
    .join(" ");
  if (request.mode === "reference" && request.videoPaths.length > 0 && isReferenceVideoRejection(diagnostic)) {
    return "reference-video-rejected";
  }
  if (error instanceof Error && error.message === "invalid-request") return "invalid-request";
  if (error instanceof Error && error.message === "reference-required") return "reference-required";
  if (error instanceof Error && error.message === "download-failed") return "download-failed";
  if (error instanceof Error && error.message === "result-link-missing") return "result-link-missing";
  if (error instanceof Error && error.message === "generation-response-missing-id") {
    return referenceSubmitUnknown ? "reference-video-review-uncertain" : "generation-response-missing-id";
  }
  const code = typeof record?.code === "string" ? record.code : "";
  const stderr = typeof record?.stderr === "string" ? record.stderr : "";
  const message = `${error instanceof Error ? error.message : String(error)} ${stderr}`;
  if (code === "ETIMEDOUT" || /timed? ?out|timeout/i.test(message)) {
    return referenceSubmitUnknown ? "reference-video-review-uncertain" : "timeout";
  }
  if (/insufficient.{0,20}credits|not enough credits|credits?.{0,20}insufficient/i.test(message)) return "insufficient-credits";
  if (/not authenticated|unauthorized|please log in|login required/i.test(message)) return "not-authenticated";
  return "generation-failed";
}

function remoteResultDetails(url: string, outputKind: "image" | "video", id: string): { name: string; mime: string } {
  const rawExtension = path.extname(new URL(url).pathname).toLowerCase();
  const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);
  const videoExtensions = new Set([".mp4", ".mov", ".webm", ".m4v"]);
  const extension = (outputKind === "image" ? imageExtensions : videoExtensions).has(rawExtension)
    ? rawExtension
    : outputKind === "image" ? ".png" : ".mp4";
  const mime = extension === ".jpg" || extension === ".jpeg" ? "image/jpeg"
    : extension === ".webp" ? "image/webp"
      : extension === ".avif" ? "image/avif"
        : outputKind === "image" ? "image/png"
          : extension === ".mov" ? "video/quicktime"
            : extension === ".webm" ? "video/webm" : "video/mp4";
  return { name: "pixverse-" + id + extension, mime };
}

export async function runPixverseGeneration(
  request: PixverseGenerationRequest,
  onProgress?: (progress: PixverseGenerationProgress) => void
): Promise<PixverseGenerationResult> {
  const reportProgress = (progress: Omit<PixverseGenerationProgress, "nodeId">): void => {
    onProgress?.({ ...progress, ...(request.nodeId ? { nodeId: request.nodeId } : {}) });
  };
  reportProgress({ phase: "preparing" });
  const cliPath = findPixverseCli();
  if (!cliPath) return { ok: false, attachments: [], error: "cli-not-found" };
  const auth = await getPixverseAuthStatus();
  if (!auth.authenticated) return { ok: false, attachments: [], error: "not-authenticated" };

  let taskIds: string[] = [];
  let runRecord: PixverseRunRecord | undefined;
  let createCommandStarted = false;
  const reportRecord = (record: PixverseRunRecord): void => reportProgress({
    phase: record.phase || "preparing",
    taskIds: record.taskIds,
    completedCount: record.completedResults.length,
    totalCount: record.taskIds.length || undefined,
    taskStatuses: record.taskStatuses,
    runRecord: record
  });
  const saveRecord = async (patch: Partial<PixverseRunRecord>, persistCanvas = false): Promise<PixverseRunRecord | undefined> => {
    if (!runRecord) return undefined;
    const updated = await updatePixverseRun(request.projectPath, runRecord.runId, patch);
    if (!updated) return undefined;
    runRecord = updated;
    if (persistCanvas && request.canvasId) await persistPixverseRunJournalToCanvas(request.projectPath, request.canvasId);
    reportRecord(updated);
    return updated;
  };
  try {
    await assertProjectExecutionAllowed(request.projectPath);
    const outputKind = request.mode === "image" ? "image" : "video";
    const requestedRunId = request.runId || randomUUID();
    const resumeIds = request.resumeTaskIds?.length
      ? request.resumeTaskIds
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
      : [];
    if (request.resumeTaskIds?.length && resumeIds.length !== request.resumeTaskIds.length) throw new Error("invalid-request");

    if (request.nodeId && request.canvasId) {
      runRecord = await beginPixverseRun(request.projectPath, {
        runId: requestedRunId,
        nodeId: request.nodeId,
        canvasId: request.canvasId,
        mode: request.mode,
        runNumber: Math.max(1, request.runNumber || 1),
        outputTitle: request.outputTitle || (outputKind === "image" ? "图片素材" : "视频素材"),
        roundLabel: request.roundLabel || `第 ${Math.max(1, request.runNumber || 1)} 轮`,
        status: "running",
        phase: "preparing",
        taskIds: resumeIds,
        taskStatuses: [],
        completedResults: [],
        ...(request.generationSnapshot ? { generationSnapshot: request.generationSnapshot } : {}),
        createdAt: request.generationSnapshot?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      taskIds = runRecord.taskIds;
      await persistPixverseRunJournalToCanvas(request.projectPath, request.canvasId);
      reportRecord(runRecord);
    }

    if (!taskIds.length && runRecord?.taskIds.length) taskIds = runRecord.taskIds;
    if (!taskIds.length) {
      if (!request.prompt.trim()) throw new Error("prompt-required");
      reportProgress({ phase: "submitting" });
      await saveRecord({ phase: "submitting", error: undefined });
      const capabilities = await getPixverseCreateCapabilities(request.mode);
      if (!capabilities) throw new Error("cli-not-found");
      if (!capabilities.models.some((model) => model.id === request.model)) throw new Error("invalid-request");

      const imagePaths = await validateAssetPaths(request.projectPath, request.imagePaths || []);
      const videoPaths = await validateAssetPaths(request.projectPath, request.videoPaths || []);
      const audioPaths = await validateAssetPaths(request.projectPath, request.audioPaths || []);
      const createArgs = buildCreateArgs({ ...request, runId: requestedRunId }, capabilities, imagePaths, videoPaths, audioPaths);
      createCommandStarted = true;
      const { stdout } = await execFileAsync(cliPath, createArgs, { timeout: CLI_TIMEOUT_MS, maxBuffer: 5 * 1024 * 1024, windowsHide: true });
      const createOutput = parseJsonOutput(stdout);
      if (request.mode === "reference" && videoPaths.length > 0 && isReferenceVideoRejection(createOutput)) {
        throw new Error("reference-video-rejected");
      }
      taskIds = collectAssetIds(createOutput, outputKind);
      if (!taskIds.length) throw new Error("generation-response-missing-id");
      await saveRecord({ taskIds, phase: "waiting", error: undefined }, true);
    }

    if (runRecord && JSON.stringify(runRecord.taskIds) !== JSON.stringify(taskIds)) {
      await saveRecord({ taskIds, phase: "waiting", error: undefined }, true);
    }
    if (!runRecord) reportProgress({ phase: "waiting", taskIds, completedCount: 0, totalCount: taskIds.length });

    const startedAt = Date.now();
    while (true) {
      const savedResults = runRecord?.completedResults || [];
      const completedIds = new Set(savedResults.map((result) => result.taskId));
      const failedIds = new Set((runRecord?.taskStatuses || []).filter((status) => status.status === "failed").map((status) => status.taskId));
      const unresolvedIds = taskIds.filter((id) => !completedIds.has(id) && !failedIds.has(id));
      if (!unresolvedIds.length) break;
      if (Date.now() - startedAt >= GENERATION_TIMEOUT_SECONDS * 1000) throw new Error("generation-timeout");

      let latestStatuses: PixverseTaskStatus[];
      try {
        latestStatuses = await pixverseTaskStatuses(cliPath, unresolvedIds, outputKind);
      } catch {
        latestStatuses = unresolvedIds.map((taskId) => ({ taskId, status: "unknown" }));
      }
      const byId = new Map((runRecord?.taskStatuses || []).map((status) => [status.taskId, status]));
      latestStatuses.forEach((status) => byId.set(status.taskId, status));
      const orderedStatuses: PixverseTaskStatus[] = taskIds.map((id) => byId.get(id) || { taskId: id, status: "unknown" });
      await saveRecord({ phase: "waiting", taskStatuses: orderedStatuses, error: undefined });

      for (const status of latestStatuses) {
        if (status.status !== "completed" || completedIds.has(status.taskId)) continue;
        await saveRecord({ phase: "collecting-results", taskStatuses: orderedStatuses, error: undefined });
        let url: string;
        try {
          url = await getPixverseResultUrl(cliPath, status.taskId, outputKind);
        } catch {
          throw new Error("result-link-missing");
        }
        const details = remoteResultDetails(url, outputKind, status.taskId);
        const attachment = createRemoteGeneratedAttachment({
          url,
          name: details.name,
          kind: outputKind,
          mime: details.mime,
          provider: "pixverse",
          assetId: status.taskId
        });
        const index = taskIds.indexOf(status.taskId) + 1;
        const nextResults = [...(runRecord?.completedResults || []), { taskId: status.taskId, index, attachment }]
          .sort((a, b) => a.index - b.index);
        await saveRecord({ completedResults: nextResults, phase: "waiting", taskStatuses: orderedStatuses, error: undefined }, true);
        completedIds.add(status.taskId);
      }

      const terminalFailures = new Set((runRecord?.taskStatuses || []).filter((status) => status.status === "failed").map((status) => status.taskId));
      if (taskIds.every((id) => (runRecord?.completedResults || []).some((result) => result.taskId === id) || terminalFailures.has(id))) break;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    const hasFailedTasks = (runRecord?.taskStatuses || []).some((status) => status.status === "failed");
    const terminalRecord = await saveRecord({
      status: hasFailedTasks ? "failed" : "completed",
      phase: "collecting-results",
      error: hasFailedTasks ? "generation-failed" : undefined
    }, true) || runRecord;
    const completeResults = [...(terminalRecord?.completedResults || [])].sort((a, b) => a.index - b.index);
    return {
      ok: !hasFailedTasks,
      attachments: completeResults.map((result) => result.attachment),
      ...(hasFailedTasks ? { error: "generation-failed" as const } : {}),
      taskIds,
      ...(terminalRecord ? { runRecord: terminalRecord } : {})
    };
  } catch (error) {
    const mappedError = mapGenerationError(
      error,
      request,
      createCommandStarted && taskIds.length === 0 && request.mode === "reference" && request.videoPaths.length > 0
    );
    const uncertainSubmission = taskIds.length === 0 && (mappedError === "timeout"
      || mappedError === "generation-response-missing-id"
      || mappedError === "reference-video-review-uncertain");
    if (runRecord) {
      await saveRecord({
        status: uncertainSubmission ? "submission-unknown" : taskIds.length ? "running" : "failed",
        phase: taskIds.length ? "waiting" : "submitting",
        taskIds: taskIds.length ? taskIds : runRecord.taskIds,
        error: mappedError
      }, true);
    }
    const partialResults = [...(runRecord?.completedResults || [])].sort((a, b) => a.index - b.index);
    return {
      ok: false,
      attachments: partialResults.map((result) => result.attachment),
      error: mappedError,
      ...(taskIds.length ? { taskIds } : {}),
      ...(runRecord ? { runRecord } : {})
    };
  }
}
