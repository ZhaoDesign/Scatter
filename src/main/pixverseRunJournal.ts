import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PixverseRunRecord } from "../shared/types";

const writes = new Map<string, Promise<void>>();

function journalDirectory(projectPath: string): string {
  return path.join(projectPath, ".scatter", "pixverse-runs");
}

function recordPath(projectPath: string, runId: string): string {
  const safeId = runId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId || safeId !== runId) throw new Error("Invalid PixVerse run id.");
  return path.join(journalDirectory(projectPath), `${safeId}.json`);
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

async function readRecord(projectPath: string, runId: string): Promise<PixverseRunRecord | null> {
  try {
    return JSON.parse(await readFile(recordPath(projectPath, runId), "utf8")) as PixverseRunRecord;
  } catch {
    return null;
  }
}

async function writeRecord(projectPath: string, record: PixverseRunRecord): Promise<void> {
  const target = recordPath(projectPath, record.runId);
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

export async function beginPixverseRun(projectPath: string, record: PixverseRunRecord): Promise<PixverseRunRecord> {
  const previous = await readRecord(projectPath, record.runId);
  const next: PixverseRunRecord = previous ? {
    ...previous,
    ...record,
    status: "running",
    phase: "preparing",
    taskIds: previous.taskIds.length ? previous.taskIds : record.taskIds,
    taskStatuses: previous.taskStatuses,
    completedResults: previous.completedResults,
    error: undefined,
    createdAt: previous.createdAt,
    updatedAt: new Date().toISOString()
  } : record;
  await writeRecord(projectPath, next);
  return next;
}

export async function updatePixverseRun(
  projectPath: string,
  runId: string,
  patch: Partial<PixverseRunRecord>
): Promise<PixverseRunRecord | null> {
  const previous = await readRecord(projectPath, runId);
  if (!previous) return null;
  const next: PixverseRunRecord = { ...previous, ...patch, updatedAt: new Date().toISOString() };
  await writeRecord(projectPath, next);
  return next;
}

export async function removePixverseRun(projectPath: string, runId: string): Promise<void> {
  const target = recordPath(projectPath, runId);
  await serialize(target, async () => {
    await rm(target, { force: true });
  });
}

export async function listPixverseRunJournal(projectPath: string): Promise<PixverseRunRecord[]> {
  const directory = journalDirectory(projectPath);
  let names: string[];
  try { names = await readdir(directory); } catch { return []; }
  const records = await Promise.all(names.filter((name) => name.endsWith(".json")).map(async (name) => {
    try { return JSON.parse(await readFile(path.join(directory, name), "utf8")) as PixverseRunRecord; } catch { return null; }
  }));
  return records.filter((record): record is PixverseRunRecord => Boolean(record?.runId && record?.nodeId && record?.canvasId));
}
