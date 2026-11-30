import { app } from "electron";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { VigglePreset, VigglePresetInput, VigglePresetSettings } from "../shared/types";

const fileName = "viggle-presets.json";

function filePath(): string { return path.join(app.getPath("userData"), fileName); }

function normalizeSettings(input: unknown): VigglePresetSettings {
  const c = (input && typeof input === "object" ? input : {}) as Partial<VigglePresetSettings>;
  return {
    enhanceMode: c.enhanceMode === "normal" || c.enhanceMode === "agent" ? c.enhanceMode : "planner",
    prompt: typeof c.prompt === "string" ? c.prompt.slice(0, 4000) : "",
    watermark: typeof c.watermark === "boolean" ? c.watermark : false
  };
}

function normalize(input: unknown): VigglePreset[] {
  if (!Array.isArray(input)) return [];
  const out: VigglePreset[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const p = item as Partial<VigglePreset>;
    if (typeof p.id !== "string" || !p.id || typeof p.name !== "string" || !p.name.trim()) continue;
    out.push({
      id: p.id,
      name: p.name.trim().slice(0, 80),
      settings: normalizeSettings(p.settings),
      createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString()
    });
  }
  return out;
}

async function readPresets(): Promise<VigglePreset[]> {
  if (!existsSync(filePath())) return [];
  try { return normalize(JSON.parse(await readFile(filePath(), "utf8"))); } catch { return []; }
}

async function writePresets(presets: VigglePreset[]): Promise<VigglePreset[]> {
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(filePath(), JSON.stringify(presets, null, 2), "utf8");
  return presets;
}

export async function listVigglePresets(): Promise<VigglePreset[]> { return readPresets(); }

export async function saveVigglePreset(input: VigglePresetInput): Promise<VigglePreset[]> {
  const presets = await readPresets();
  const now = new Date().toISOString();
  presets.unshift({ id: randomUUID(), name: input.name.trim().slice(0, 80) || "Viggle Remake", settings: normalizeSettings(input.settings), createdAt: now, updatedAt: now });
  return writePresets(presets.slice(0, 100));
}

export async function renameVigglePreset(id: string, name: string): Promise<VigglePreset[]> {
  const presets = await readPresets();
  const next = presets.map((p) => p.id === id ? { ...p, name: name.trim().slice(0, 80) || p.name, updatedAt: new Date().toISOString() } : p);
  return writePresets(next);
}

export async function deleteVigglePreset(id: string): Promise<VigglePreset[]> {
  return writePresets((await readPresets()).filter((p) => p.id !== id));
}
