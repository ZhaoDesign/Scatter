import type { GenerationRunRecord } from "../../../shared/types";

export function appendGenerationRun(history: GenerationRunRecord[] = [], record: GenerationRunRecord): GenerationRunRecord[] {
  return [...history, record];
}

export function updateGenerationRun(
  history: GenerationRunRecord[] = [],
  runId: string,
  patch: Partial<GenerationRunRecord>
): GenerationRunRecord[] {
  if (!history.some((record) => record.runId === runId)) return history;
  return history.map((record) => record.runId === runId ? { ...record, ...patch, runId: record.runId } : record);
}
