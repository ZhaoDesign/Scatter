import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  GeminiApiKeyResult,
  GeminiApiKeyStatus,
  ModelCallApiProvider,
  ModelCallCatalogRequest,
  ModelCallCatalogResult,
  ModelCallModelOption,
  ModelCallProvider,
  ModelCallRequest,
  ModelCallResult
} from "../shared/types";
import { geminiMaxInlineImageBytes } from "../shared/types";
import { assertProjectExecutionAllowed, readGeminiImageAttachment } from "./projectStore";
import {
  clearAnthropicModelApiKey,
  clearCompatibleModelApiKey,
  clearGeminiApiKey,
  getAnthropicModelApiKeyStatus,
  getCompatibleModelApiKeyStatus,
  getGeminiApiKeyStatus,
  readAnthropicModelApiKey,
  readCompatibleModelApiKey,
  readGeminiApiKey,
  setAnthropicModelApiKey,
  setCompatibleModelApiKey,
  setGeminiApiKey
} from "./settingsStore";
import { listCodexModels, runCodexModelCall } from "./codexBridge";
import { readSkillInstructions } from "./skillCatalog";

const geminiApiBaseUrl = "https://generativelanguage.googleapis.com/v1beta";
const anthropicApiBaseUrl = "https://api.anthropic.com/v1";
const anthropicApiVersion = "2023-06-01";
const anthropicImageMimes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const requestTimeoutMs = 90_000;
const maximumPromptCharacters = 100_000;

function normalizeApiBaseUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function isLocalApiBaseUrl(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

function apiError(status: number): ModelCallResult["error"] {
  if (status === 401 || status === 403) return "auth-failed";
  if (status === 404) return "model-unavailable";
  if (status === 429) return "rate-limited";
  if (status >= 500) return "service-error";
  return "request-failed";
}

function sanitizeProviderDetail(value: string, key: string | null): string {
  const redacted = key ? value.split(key).join("[redacted]") : value;
  return redacted.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 600);
}

async function providerFailure(response: Response, key: string | null): Promise<ModelCallResult> {
  let body = "";
  try {
    body = await response.text();
  } catch {
    // Preserve the HTTP status even when the server did not return a readable body.
  }
  let providerMessage = body;
  try {
    const payload = JSON.parse(body) as { error?: unknown; message?: unknown };
    const error = payload.error;
    const errorMessage = error && typeof error === "object"
      ? (error as { message?: unknown }).message
      : error;
    if (typeof errorMessage === "string") providerMessage = errorMessage;
    else if (typeof payload.message === "string") providerMessage = payload.message;
  } catch {
    // Some compatible gateways return plain-text errors.
  }
  const detail = sanitizeProviderDetail(providerMessage, key);
  return {
    ok: false,
    error: apiError(response.status) || "request-failed",
    detail: `HTTP ${response.status}${detail ? `: ${detail}` : ""}`
  };
}

function normalizeModelRows(rows: unknown[], getId: (row: Record<string, unknown>) => unknown, getName: (row: Record<string, unknown>) => unknown): ModelCallModelOption[] {
  const unique = new Map<string, ModelCallModelOption>();
  for (const value of rows) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const rawId = getId(row);
    if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 200) continue;
    const id = rawId.trim();
    const rawName = getName(row);
    unique.set(id, { id, displayName: typeof rawName === "string" && rawName.trim() ? rawName.trim() : id });
  }
  return [...unique.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function getModelProviderKeyStatus(provider: ModelCallApiProvider): Promise<GeminiApiKeyStatus> {
  if (provider === "gemini") return getGeminiApiKeyStatus();
  if (provider === "anthropic") return getAnthropicModelApiKeyStatus();
  return getCompatibleModelApiKeyStatus();
}

export async function setModelProviderApiKey(provider: ModelCallApiProvider, key: string): Promise<GeminiApiKeyResult> {
  if (provider === "gemini") return setGeminiApiKey(key);
  if (provider === "anthropic") return setAnthropicModelApiKey(key);
  return setCompatibleModelApiKey(key);
}

export async function clearModelProviderApiKey(provider: ModelCallApiProvider): Promise<GeminiApiKeyResult> {
  if (provider === "gemini") return clearGeminiApiKey();
  if (provider === "anthropic") return clearAnthropicModelApiKey();
  return clearCompatibleModelApiKey();
}

export async function getModelCallCatalog(request: ModelCallCatalogRequest): Promise<ModelCallCatalogResult> {
  if (request.provider === "codex") {
    try {
      return { models: await listCodexModels() };
    } catch {
      return { models: [], error: "bridge-unavailable" };
    }
  }

  const isGemini = request.provider === "gemini";
  const isAnthropic = request.provider === "anthropic";
  const baseUrl = isGemini
    ? geminiApiBaseUrl
    : normalizeApiBaseUrl(request.baseUrl || (isAnthropic ? anthropicApiBaseUrl : ""));
  if (!baseUrl) return { models: [], error: "invalid-base-url" };

  let key: string | null;
  try {
    key = isGemini ? await readGeminiApiKey() : isAnthropic ? await readAnthropicModelApiKey() : await readCompatibleModelApiKey();
  } catch {
    return { models: [], error: "request-failed" };
  }
  if (!key && !(request.provider === "openai-compatible" && isLocalApiBaseUrl(baseUrl))) {
    return { models: [], error: "key-not-configured" };
  }

  try {
    const response = await fetch(`${baseUrl}/models${isAnthropic ? "?limit=1000&lifecycle=active" : ""}`, {
      headers: isGemini
        ? { "x-goog-api-key": key as string }
        : isAnthropic
          ? { "x-api-key": key as string, "anthropic-version": anthropicApiVersion }
          : key ? { authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) return { models: [], error: response.status === 401 || response.status === 403 ? "key-not-configured" : "request-failed" };
    const payload = await response.json() as { models?: unknown[]; data?: unknown[] };
    if (isGemini) {
      const rows = (payload.models || []).filter((value) => {
        if (!value || typeof value !== "object") return false;
        const methods = (value as { supportedGenerationMethods?: unknown }).supportedGenerationMethods;
        return Array.isArray(methods) && methods.includes("generateContent");
      });
      return { models: normalizeModelRows(rows, (row) => row.name, (row) => row.displayName).map((model) => ({ ...model, id: model.id.replace(/^models\//, "") })) };
    }
    return {
      models: normalizeModelRows(payload.data || [], (row) => row.id, (row) => isAnthropic ? row.display_name : row.name)
    };
  } catch {
    return { models: [], error: "request-failed" };
  }
}

function modelCallFailure(error: NonNullable<ModelCallResult["error"]>): ModelCallResult {
  return { ok: false, error };
}

function applySkills(prompt: string, skills: string[], instructions: string[]): string {
  const skillHeader = skills.length ? `Selected skills: ${skills.map((name) => `$${name.replace(/^\$+/, "")}`).join(", ")}. Apply their instructions where relevant.` : "";
  const skillText = instructions.length ? `## Selected skill instructions\n\n${instructions.join("\n\n")}` : "";
  return [skillHeader, skillText, "## User input", prompt].filter(Boolean).join("\n\n");
}

export async function runModelCall(request: ModelCallRequest): Promise<ModelCallResult> {
  if (!request || typeof request !== "object") return modelCallFailure("invalid-request");
  const projectPath = typeof request.projectPath === "string" ? request.projectPath.trim() : "";
  const model = typeof request.model === "string" ? request.model.trim() : "";
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!projectPath || !request.nodeId?.trim() || !model || model.length > 200 || !prompt || prompt.length > maximumPromptCharacters) {
    return modelCallFailure("invalid-request");
  }
  if (request.provider !== "codex" && request.provider !== "gemini" && request.provider !== "openai-compatible" && request.provider !== "anthropic") return modelCallFailure("invalid-request");
  await assertProjectExecutionAllowed(projectPath);

  const imageRefs = Array.isArray(request.images) ? request.images.slice(0, 10) : [];
  const images: Array<{ bytes: Buffer; mimeType: string }> = [];
  let totalImageBytes = 0;
  for (const ref of imageRefs) {
    if (!ref || typeof ref.nodeId !== "string" || typeof ref.attachmentId !== "string") return modelCallFailure("invalid-request");
    try {
      const image = await readGeminiImageAttachment(projectPath, ref.nodeId, ref.attachmentId);
      totalImageBytes += image.bytes.byteLength;
      if (totalImageBytes > geminiMaxInlineImageBytes) return modelCallFailure("invalid-request");
      if (request.provider === "anthropic" && !anthropicImageMimes.has(image.mimeType)) return modelCallFailure("invalid-request");
      images.push(image);
    } catch {
      return modelCallFailure("invalid-request");
    }
  }

  const skills = Array.isArray(request.skills) ? request.skills.slice(0, 20).filter((name) => typeof name === "string").map((name) => name.trim().replace(/^\$+/, "")).filter(Boolean) : [];
  const skillInstructions = await readSkillInstructions(projectPath, skills);
  const finalPrompt = applySkills(prompt, skills, skillInstructions);

  if (request.provider === "codex") {
    let tempImageDirectory: string | undefined;
    try {
      const imagePaths: string[] = [];
      if (images.length) {
        tempImageDirectory = await mkdtemp(path.join(tmpdir(), "scatter-model-input-"));
        for (const [index, image] of images.entries()) {
          const extension = image.mimeType === "image/jpeg" ? ".jpg" : image.mimeType === "image/webp" ? ".webp" : image.mimeType === "image/png" ? ".png" : ".img";
          const imagePath = path.join(tempImageDirectory, `reference-${index + 1}${extension}`);
          await writeFile(imagePath, image.bytes, { mode: 0o600 });
          imagePaths.push(imagePath);
        }
      }
      const result = await runCodexModelCall({ projectPath, model, effort: request.effort || "xhigh", planMode: Boolean(request.planMode), prompt: finalPrompt, imagePaths });
      return { ok: true, text: result.text, modelUsed: result.modelUsed };
    } catch {
      return modelCallFailure("bridge-unavailable");
    } finally {
      if (tempImageDirectory) await rm(tempImageDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  const isGemini = request.provider === "gemini";
  const isAnthropic = request.provider === "anthropic";
  const baseUrl = isGemini
    ? geminiApiBaseUrl
    : normalizeApiBaseUrl(request.baseUrl || (isAnthropic ? anthropicApiBaseUrl : ""));
  if (!baseUrl || (!isGemini && model.includes("\n"))) return modelCallFailure("invalid-request");

  let key: string | null;
  try {
    key = isGemini ? await readGeminiApiKey() : isAnthropic ? await readAnthropicModelApiKey() : await readCompatibleModelApiKey();
  } catch {
    return modelCallFailure("encryption-unavailable");
  }
  if (!key && !(request.provider === "openai-compatible" && isLocalApiBaseUrl(baseUrl))) return modelCallFailure("key-not-configured");

  try {
    const imageParts = images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.bytes.toString("base64") } }));
    const anthropicContent = [
      { type: "text", text: finalPrompt },
      ...images.map((image) => ({
        type: "image",
        source: { type: "base64", media_type: image.mimeType, data: image.bytes.toString("base64") }
      }))
    ];
    const response = await fetch(isGemini
      ? `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`
      : isAnthropic ? `${baseUrl}/messages` : `${baseUrl}/chat/completions`, {
      method: "POST",
      headers: isGemini
        ? { "content-type": "application/json", "x-goog-api-key": key as string }
        : isAnthropic
          ? { "content-type": "application/json", "x-api-key": key as string, "anthropic-version": anthropicApiVersion }
          : { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(isGemini
        ? { contents: [{ role: "user", parts: [{ text: finalPrompt }, ...imageParts] }] }
        : isAnthropic
          ? { model, max_tokens: 4096, messages: [{ role: "user", content: anthropicContent }] }
          : { model, messages: [{ role: "user", content: images.length
          ? [{ type: "text", text: finalPrompt }, ...images.map((image) => ({ type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.bytes.toString("base64")}` } }))]
          : finalPrompt }] }),
      signal: AbortSignal.timeout(requestTimeoutMs)
    });
    if (!response.ok) return await providerFailure(response, key);
    const payload = await response.json() as {
      model?: string;
      modelVersion?: string;
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      content?: Array<{ type?: string; text?: string }>;
    };
    const output = isGemini
      ? (payload.candidates?.[0]?.content?.parts || []).filter((part) => part.thought !== true).map((part) => part.text || "").join("")
      : isAnthropic
        ? (payload.content || []).filter((part) => part.type === "text").map((part) => part.text || "").join("")
      : (() => {
        const content = payload.choices?.[0]?.message?.content;
        return typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => part.text || "").join("") : "";
      })();
    if (!output.trim()) return modelCallFailure("empty-response");
    return { ok: true, text: output, modelUsed: payload.model || payload.modelVersion || model };
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    const detail = error instanceof Error ? sanitizeProviderDetail(error.message, key) : "";
    return {
      ok: false,
      error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "request-failed",
      ...(detail ? { detail } : {})
    };
  }
}
