import type { ViggleEnhanceMode } from "./types";

export const viggleEnhanceRates: Record<ViggleEnhanceMode, number> = {
  normal: 1,
  planner: 5,
  agent: 10
};

export function viggleCostCredits(enhanceMode: ViggleEnhanceMode | string, durationMs: number | undefined): number {
  const rate = viggleEnhanceRates[enhanceMode as ViggleEnhanceMode] ?? viggleEnhanceRates.planner;
  const seconds = Math.max(1, Math.ceil((durationMs ?? 5000) / 1000));
  return seconds * rate;
}

export function viggleImageCostCredits(resolution: "1K" | "2K" | undefined): number {
  return resolution === "2K" ? 2 : 1;
}

export function viggleProgressPercent(progress: number | undefined): number | undefined {
  if (typeof progress !== "number" || !Number.isFinite(progress)) return undefined;
  return Math.round(Math.max(0, Math.min(100, progress <= 1 ? progress * 100 : progress)));
}
