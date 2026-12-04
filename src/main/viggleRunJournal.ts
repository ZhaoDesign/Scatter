import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  ViggleDurableRunRecord,
  ViggleRemakeProgress,
  ViggleRemakeRequest,
  ViggleRemakeResult,
  ViggleImageGenerationProgress,
  ViggleImageGenerationResult,
  ViggleRunTracking,
  ViggleSwapDemoProgress,
  ViggleSwapDemoRequest,
  ViggleSwapDemoResult
} from "../shared/types";

const writes = new Map<string, Promise<void>>();
const activeRuns = new Set<string>();
const maxRecordedExchanges = 5_000;

function journalDirectory(projectPath: string): string {
  return path.join(projectPath, ".scatter", "viggle-runs");
}

function filePath(projectPath: string, runId: string): string {
  const safeId = runId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId || safeId !== runId) throw new Error("Invalid Viggle run id.");
  return path.join(journalDirectory(projectPath), `${safeId}.json`);
}

export function redactViggleSnapshot<T>(value: T): T {
  return safeSnapshot(value) as T;
}

function safeSnapshot(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(safeSnapshot);
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (/authorization|api.?key|access.?token|secret/i.test(key)) {
      output[key] = "[redacted]";
    } else if (typeof child === "string" && /^(?:https?):\/\//i.test(child)) {
      try {
        const url = new URL(child);
        url.search = "";
        url.hash = "";
        output[key] = url.toString();
      } catch {
        output[key] = child.split(/[?#]/, 1)[0];
      }
    } else {
      output[key] = safeSnapshot(child);
    }
  }
  return output;
}

function responseHttpStatus(response: Record<string, unknown>): number | undefined {
  if (typeof response.httpStatus === "number") return response.httpStatus;
  const body = response.body;
  if (body && typeof body === "object" && !Array.isArray(body) && typeof (body as Record<string, unknown>).httpStatus === "number") {
    return (body as Record<string, unknown>).httpStatus as number;
  }
  return undefined;
}

async function serialize<T>(target: string, operation: () => Promise<T>): Promise<T> {
  const previous = writes.get(target) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const queued = previous.then(() => current, () => current);
  writes.set(target, queued);
  await previous.catch(() => undefined);
  try {
    return await operation();
  } finally {
    release();
    if (writes.get(target) === queued) writes.delete(target);
  }
}

async function readRecord(projectPath: string, runId: string): Promise<ViggleDurableRunRecord | null> {
  try {
    return JSON.parse(await readFile(filePath(projectPath, runId), "utf8")) as ViggleDurableRunRecord;
  } catch {
    return null;
  }
}

async function writeRecord(projectPath: string, record: ViggleDurableRunRecord): Promise<void> {
  const target = filePath(projectPath, record.tracking.runId);
  await serialize(target, async () => {
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(record, null, 2), "utf8");
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  });
}

export async function beginViggleRun(
  projectPath: string,
  tracking: ViggleRunTracking,
  stage?: ViggleDurableRunRecord["stage"]
): Promise<ViggleDurableRunRecord> {
  const now = new Date().toISOString();
  const record: ViggleDurableRunRecord = {
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: "running",
    createdAt: now,
    updatedAt: now,
    phase: "preparing",
    responses: []
  };
  await writeRecord(projectPath, record);
  activeRuns.add(`${path.resolve(projectPath)}::${tracking.runId}`);
  return record;
}

export function isViggleRunActive(projectPath: string, runId: string): boolean {
  return activeRuns.has(`${path.resolve(projectPath)}::${runId}`);
}

export async function removeViggleRun(projectPath: string, runId: string): Promise<void> {
  if (isViggleRunActive(projectPath, runId)) throw new Error("A running Viggle task cannot be deleted from history.");
  const target = filePath(projectPath, runId);
  await serialize(target, async () => { await rm(target, { force: true }); });
}

export async function updateViggleRunProgress(
  projectPath: string,
  tracking: ViggleRunTracking,
  progress: ViggleRemakeProgress | ViggleSwapDemoProgress | ViggleImageGenerationProgress,
  stage?: ViggleDurableRunRecord["stage"]
): Promise<ViggleDurableRunRecord> {
  const previous = await readRecord(projectPath, tracking.runId) || {
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: "running" as const,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    responses: []
  };
  const request = progress.requestSnapshot ? safeSnapshot(progress.requestSnapshot) as Record<string, unknown> : previous.request;
  const response = progress.responseSnapshot ? safeSnapshot(progress.responseSnapshot) as Record<string, unknown> : undefined;
  const responses = [...previous.responses];
  if (response) {
    const httpStatus = responseHttpStatus(response);
    responses.push({ at: new Date().toISOString(), ...(request?.endpoint ? { endpoint: String(request.endpoint) } : {}), ...(request ? { request } : {}), ...(httpStatus !== undefined ? { httpStatus } : {}), response });
    if (responses.length > maxRecordedExchanges) responses.splice(0, responses.length - maxRecordedExchanges);
  }
  const next: ViggleDurableRunRecord = {
    ...previous,
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: "running",
    updatedAt: new Date().toISOString(),
    phase: progress.phase,
    serviceStatus: progress.serviceStatus,
    ...(typeof progress.progress === "number" ? { progress: progress.progress } : {}),
    ...(typeof progress.queuePosition === "number" ? { queuePosition: progress.queuePosition } : { queuePosition: undefined }),
    ...(typeof progress.estimatedWaitSeconds === "number" ? { estimatedWaitSeconds: progress.estimatedWaitSeconds } : { estimatedWaitSeconds: undefined }),
    ...(progress.jobId ? { jobId: progress.jobId } : {}),
    ...(request ? { request } : {}),
    responses
  };
  if (next.responses.length > maxRecordedExchanges) next.responses.splice(0, next.responses.length - maxRecordedExchanges);
  await writeRecord(projectPath, next);
  return next;
}

export async function finishViggleRun(
  projectPath: string,
  tracking: ViggleRunTracking,
  result: ViggleRemakeResult | ViggleSwapDemoResult | ViggleImageGenerationResult,
  stage?: ViggleDurableRunRecord["stage"]
): Promise<ViggleDurableRunRecord> {
  const previous = await readRecord(projectPath, tracking.runId) || {
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: "running" as const,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    responses: []
  };
  const requestSnapshot = "requestSnapshot" in result ? result.requestSnapshot : undefined;
  const responseSnapshot = "responseSnapshot" in result ? result.responseSnapshot : undefined;
  const request = requestSnapshot ? safeSnapshot(requestSnapshot) as Record<string, unknown> : previous.request;
  const response = responseSnapshot ? safeSnapshot(responseSnapshot) as Record<string, unknown> : undefined;
  const responses = [...previous.responses];
  if (response && JSON.stringify(responses[responses.length - 1]?.response) !== JSON.stringify(response)) {
    const httpStatus = responseHttpStatus(response);
    responses.push({ at: new Date().toISOString(), ...(request?.endpoint ? { endpoint: String(request.endpoint) } : {}), ...(request ? { request } : {}), ...(httpStatus !== undefined ? { httpStatus } : {}), response });
  }
  const attachment = "attachments" in result ? result.attachments[0] : result.attachment;
  const ok = result.ok && Boolean(attachment);
  const explicitlyStopped = result.error === "workflow-stopped";
  const hasSubmissionResponse = Boolean(response) || previous.responses.some((exchange) => typeof exchange.httpStatus === "number" || Boolean(exchange.response));
  const ambiguousSubmission = !result.jobId && previous.phase === "uploading" && !ok && !hasSubmissionResponse && !explicitlyStopped;
  const record: ViggleDurableRunRecord = {
    ...previous,
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: ok
      ? tracking.kind === "swap-demo" && stage !== "animate" ? "review" : "completed"
      : explicitlyStopped ? "stopped" : ambiguousSubmission ? "submission-unknown" : "failed",
    updatedAt: new Date().toISOString(),
    phase: ok ? "saving" : undefined,
    ...(result.jobId ? { jobId: result.jobId } : {}),
    ...(request ? { request } : {}),
    responses,
    ...(attachment ? { attachment } : {}),
    ...(typeof result.costCredits === "number" ? { costCredits: result.costCredits } : {}),
    ...(result.error ? { error: result.error } : {}),
    ...("width" in result && typeof result.width === "number" ? { width: result.width } : {}),
    ...("height" in result && typeof result.height === "number" ? { height: result.height } : {})
  };
  if (record.responses.length > maxRecordedExchanges) record.responses.splice(0, record.responses.length - maxRecordedExchanges);
  await writeRecord(projectPath, record);
  activeRuns.delete(`${path.resolve(projectPath)}::${previous.tracking.runId}`);
  return record;
}

export async function failViggleRunBeforeDispatch(
  projectPath: string,
  tracking: ViggleRunTracking,
  message: string,
  stage?: ViggleDurableRunRecord["stage"]
): Promise<ViggleDurableRunRecord> {
  const previous = await readRecord(projectPath, tracking.runId) || {
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: "running" as const,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    responses: []
  };
  const record = {
    ...previous,
    tracking: safeSnapshot(tracking) as ViggleRunTracking,
    ...(stage ? { stage } : {}),
    status: "failed" as const,
    updatedAt: new Date().toISOString(),
    error: message as ViggleDurableRunRecord["error"]
  };
  await writeRecord(projectPath, record);
  activeRuns.delete(`${path.resolve(projectPath)}::${previous.tracking.runId}`);
  return record;
}

export async function listViggleRunJournal(projectPath: string): Promise<ViggleDurableRunRecord[]> {
  const directory = journalDirectory(projectPath);
  let names: string[];
  try { names = await readdir(directory); } catch { return []; }
  const records = await Promise.all(names.filter((name) => name.endsWith(".json")).map(async (name) => {
    try { return JSON.parse(await readFile(path.join(directory, name), "utf8")) as ViggleDurableRunRecord; } catch { return null; }
  }));
  return records.filter((record): record is ViggleDurableRunRecord => Boolean(record?.tracking?.runId && record?.tracking?.canvasId));
}

export async function updateRecoveredViggleRun(
  projectPath: string,
  previous: ViggleDurableRunRecord,
  patch: Partial<ViggleDurableRunRecord>
): Promise<ViggleDurableRunRecord> {
  const current = await readRecord(projectPath, previous.tracking.runId) || previous;
  const record = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await writeRecord(projectPath, record);
  activeRuns.delete(`${path.resolve(projectPath)}::${previous.tracking.runId}`);
  return record;
}

/** Adopt an already-submitted legacy job without marking it as a live renderer submission. */
export async function adoptLegacyViggleRun(
  projectPath: string,
  record: ViggleDurableRunRecord
): Promise<ViggleDurableRunRecord> {
  const existing = await readRecord(projectPath, record.tracking.runId);
  if (existing) return existing;
  await writeRecord(projectPath, record);
  return record;
}
