import { app, safeStorage } from "electron";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  Attachment,
  GeminiApiKeyResult,
  GeminiApiKeyStatus,
  GitHubCanvasError,
  GitHubCanvasShareResult,
  ScatterDocument,
  ScatterNode,
  VideoGenerationReferenceSnapshot,
  VideoGenerationSnapshot
} from "../shared/types";

const tokenFileName = "github-gist.token";
const temporaryTokenFileName = "github-gist.token.tmp";
const maxGistBytes = 900_000;
const gistFileName = "scatter-canvas.json";
const manifestFileName = "scatter-share-info.json";

function tokenPath(): string {
  return path.join(app.getPath("userData"), tokenFileName);
}

function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

export async function getGitHubGistTokenStatus(): Promise<GeminiApiKeyStatus> {
  const file = tokenPath();
  if (!existsSync(file)) return { configured: false, encryptionAvailable: encryptionAvailable() };
  try {
    const info = await stat(file);
    return { configured: true, encryptionAvailable: encryptionAvailable(), updatedAt: info.mtime.toISOString() };
  } catch {
    return { configured: false, encryptionAvailable: encryptionAvailable() };
  }
}

export async function setGitHubGistToken(rawToken: string): Promise<GeminiApiKeyResult> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token || token.length < 8 || token.length > 512 || /[\s\u0000-\u001f]/.test(token)) {
    return { ok: false, status: { configured: false, encryptionAvailable: encryptionAvailable() }, error: "invalid-key" };
  }
  if (!encryptionAvailable()) {
    return { ok: false, status: { configured: false, encryptionAvailable: false }, error: "encryption-unavailable" };
  }
  const directory = app.getPath("userData");
  const file = tokenPath();
  const temporary = path.join(directory, temporaryTokenFileName);
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, safeStorage.encryptString(token), { mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, file);
    return { ok: true, status: await getGitHubGistTokenStatus() };
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
    return { ok: false, status: await getGitHubGistTokenStatus(), error: "storage-failed" };
  }
}

export async function clearGitHubGistToken(): Promise<GeminiApiKeyResult> {
  try {
    await rm(tokenPath(), { force: true });
    await rm(path.join(app.getPath("userData"), temporaryTokenFileName), { force: true }).catch(() => undefined);
    return { ok: true, status: await getGitHubGistTokenStatus() };
  } catch {
    return { ok: false, status: await getGitHubGistTokenStatus(), error: "removal-failed" };
  }
}

async function readToken(): Promise<string | null> {
  if (!existsSync(tokenPath())) return null;
  if (!encryptionAvailable()) throw new Error("encryption-unavailable");
  try {
    return safeStorage.decryptString(await readFile(tokenPath()));
  } catch {
    throw new Error("encryption-unavailable");
  }
}

function safeRemoteUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!hostname.includes(".") || hostname === "localhost" || /\.(localhost|local|internal|test)$/.test(hostname)) return null;
    if (isIP(hostname) === 4) {
      const octets = hostname.split(".").map(Number);
      if (octets[0] === 0 || octets[0] === 10 || octets[0] === 127 || octets[0] >= 224
        || (octets[0] === 169 && octets[1] === 254)
        || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
        || (octets[0] === 192 && octets[1] === 168)) return null;
    } else if (isIP(hostname) === 6) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function portableAttachment(value: Attachment | null | undefined): Attachment | null {
  if (!value || typeof value !== "object") return null;
  if (!["image", "video", "file"].includes(value.kind)
    || typeof value.id !== "string" || !value.id || value.id.length > 200
    || typeof value.originalName !== "string" || typeof value.mime !== "string"
    || !Number.isFinite(value.size) || value.size < 0) return null;
  const remoteUrl = safeRemoteUrl(value.remoteUrl);
  if (!remoteUrl) return null;
  const allowedSources = new Set(["upload", "drop", "paste", "clipboard", "generated", "eagle"]);
  return {
    id: value.id,
    kind: value.kind,
    source: allowedSources.has(value.source) ? value.source : "generated",
    originalName: value.originalName.slice(0, 500),
    storedPath: remoteUrl,
    relativePath: "",
    fileUrl: remoteUrl,
    remoteUrl,
    ...(value.remoteProvider ? { remoteProvider: value.remoteProvider } : {}),
    ...(value.remoteAssetId ? { remoteAssetId: value.remoteAssetId } : {}),
    mime: value.mime.slice(0, 200),
    size: value.size,
    ...(typeof value.durationMs === "number" && Number.isFinite(value.durationMs) && value.durationMs >= 0 ? { durationMs: value.durationMs } : {}),
    createdAt: typeof value.createdAt === "string" && value.createdAt.length <= 80 ? value.createdAt : new Date(0).toISOString()
  };
}

interface SanitizedCanvas {
  document: ScatterDocument;
  omittedLocalMedia: number;
}

function sanitizeCanvas(document: ScatterDocument): SanitizedCanvas {
  let omittedLocalMedia = document.modelLibrary?.length ?? 0;
  const nodes: ScatterNode[] = document.nodes.map((node) => {
    const attachments = Array.isArray(node.data.attachments) ? node.data.attachments as Array<Attachment | null> : [];
    const portableAttachments = attachments.flatMap((attachment) => {
      const portable = portableAttachment(attachment);
      if (!portable) omittedLocalMedia += 1;
      return portable ? [portable] : [];
    });
    const snapshotValue = node.data.generationSnapshot;
    const generationSnapshot = snapshotValue && typeof snapshotValue === "object"
      ? snapshotValue as VideoGenerationSnapshot
      : undefined;
    let portableSnapshot = generationSnapshot;
    if (generationSnapshot && Array.isArray(generationSnapshot.references)) {
      const references = generationSnapshot.references.flatMap((candidate) => {
        if (!candidate || typeof candidate !== "object") {
          omittedLocalMedia += 1;
          return [];
        }
        const reference = candidate as VideoGenerationReferenceSnapshot;
        const attachment = portableAttachment(reference.attachment);
        if (!attachment || !["reference-image", "reference-video", "driving-video", "character-image"].includes(reference.role)) {
          omittedLocalMedia += 1;
          return [];
        }
        return [{
          role: reference.role,
          ...(typeof reference.alias === "string" ? { alias: reference.alias.slice(0, 200) } : {}),
          ...(typeof reference.purpose === "string" ? { purpose: reference.purpose.slice(0, 2000) } : {}),
          ...(typeof reference.order === "number" && Number.isFinite(reference.order) ? { order: Math.max(0, Math.floor(reference.order)) } : {}),
          ...(typeof reference.sourceNodeId === "string" ? { sourceNodeId: reference.sourceNodeId.slice(0, 200) } : {}),
          sourceTitle: typeof reference.sourceTitle === "string" ? reference.sourceTitle.slice(0, 500) : "",
          attachment
        }];
      });
      portableSnapshot = { ...stripLocalPathFields(generationSnapshot), references };
    } else if (generationSnapshot) {
      portableSnapshot = stripLocalPathFields(generationSnapshot);
    }
    return {
      ...node,
      data: {
        ...stripLocalPathFields(node.data),
        attachments: portableAttachments,
        ...(portableSnapshot ? { generationSnapshot: portableSnapshot } : {})
      }
    };
  });
  const { modelLibrary: _localModelLibrary, ...portableDocument } = document;
  return {
    document: {
      ...portableDocument,
      nodes,
      groups: document.groups?.map(sanitizeGroup)
    },
    omittedLocalMedia
  };
}

function stripLocalPathFields<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripLocalPathFields(item)) as T;
  if (!value || typeof value !== "object") return value;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[-_]/g, "");
    const isLocalPath = normalized.endsWith("path") || ["fileurl", "workingdirectory", "directory"].includes(normalized);
    const isSecret = /(?:token|apikey|secret|password|authorization|credential)$/.test(normalized);
    if (isLocalPath || isSecret) continue;
    result[key] = stripLocalPathFields(item);
  }
  return result as T;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function safeColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function sanitizeGroup(group: NonNullable<ScatterDocument["groups"]>[number]): NonNullable<ScatterDocument["groups"]>[number] {
  const uniqueStrings = (values: string[], limit: number): string[] => [...new Set(
    values.filter((value) => typeof value === "string" && value.length <= 200)
  )].slice(0, limit);
  const nodeIds = uniqueStrings(group.nodeIds, 5000);
  const childGroupIds = uniqueStrings(group.childGroupIds, 1000);
  const bounds = group.bounds && [group.bounds.x, group.bounds.y, group.bounds.width, group.bounds.height].every((value) => typeof value === "number" && Number.isFinite(value))
    ? {
      x: Math.max(-10_000_000, Math.min(10_000_000, group.bounds.x)),
      y: Math.max(-10_000_000, Math.min(10_000_000, group.bounds.y)),
      width: clampNumber(group.bounds.width, 80, 1_000_000, 320),
      height: clampNumber(group.bounds.height, 60, 1_000_000, 180)
    }
    : undefined;
  const layout = group.layout && (group.layout.axis === "horizontal" || group.layout.axis === "vertical")
    && (group.layout.alignment === "start" || group.layout.alignment === "center" || group.layout.alignment === "end")
    && group.layout.padding && [group.layout.padding.top, group.layout.padding.right, group.layout.padding.bottom, group.layout.padding.left].every((value) => typeof value === "number" && Number.isFinite(value))
    ? {
      axis: group.layout.axis,
      gap: clampNumber(group.layout.gap, 0, 10_000, 0),
      padding: {
        top: clampNumber(group.layout.padding.top, 0, 10_000, 0),
        right: clampNumber(group.layout.padding.right, 0, 10_000, 0),
        bottom: clampNumber(group.layout.padding.bottom, 0, 10_000, 0),
        left: clampNumber(group.layout.padding.left, 0, 10_000, 0)
      },
      alignment: group.layout.alignment,
      childOrder: Array.isArray(group.layout.childOrder)
        ? uniqueStrings(group.layout.childOrder, 5000).filter((id) => nodeIds.includes(id))
        : nodeIds
    }
    : undefined;
  return {
    id: group.id.slice(0, 200),
    name: group.name.slice(0, 500),
    nodeIds,
    childGroupIds,
    ...(bounds ? { bounds } : {}),
    ...(typeof group.parentGroupId === "string" && group.parentGroupId.length <= 200 ? { parentGroupId: group.parentGroupId } : {}),
    ...(layout ? { layout } : {}),
    ...(group.appearance ? { appearance: {
      opacity: clampNumber(group.appearance.opacity, 0, 100, 100),
      radius: clampNumber(group.appearance.radius, 0, 120, 16),
      fill: safeColor(group.appearance.fill, "#d9d9d9"),
      fillOpacity: clampNumber(group.appearance.fillOpacity, 0, 100, 8),
      stroke: safeColor(group.appearance.stroke, "#818181"),
      strokeWidth: clampNumber(group.appearance.strokeWidth, 0, 12, 1)
    } } : {})
  };
}

function errorForResponse(status: number, headers: Headers): GitHubCanvasError {
  if (status === 401) return "invalid-key";
  if (status === 403) return headers.get("x-ratelimit-remaining") === "0" ? "rate-limited" : "permission-denied";
  if (status === 404) return "not-found";
  if (status === 413) return "too-large";
  return "request-failed";
}

async function requestGitHub(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function createGitHubCanvasShare(document: ScatterDocument): Promise<GitHubCanvasShareResult> {
  let token: string | null;
  try {
    token = await readToken();
  } catch {
    return { ok: false, omittedLocalMedia: 0, error: "encryption-unavailable" };
  }
  if (!token) return { ok: false, omittedLocalMedia: 0, error: "key-not-configured" };

  const sanitized = sanitizeCanvas(document);
  const content = JSON.stringify(sanitized.document, null, 2);
  const manifest = JSON.stringify({ format: "scatter-canvas-share", version: 1, omittedLocalMedia: sanitized.omittedLocalMedia });
  if (Buffer.byteLength(content, "utf8") + Buffer.byteLength(manifest, "utf8") > maxGistBytes) {
    return { ok: false, omittedLocalMedia: sanitized.omittedLocalMedia, error: "too-large" };
  }
  try {
    const response = await requestGitHub("https://api.github.com/gists", {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        description: `Scatter canvas: ${document.projectName || "Untitled"}`,
        public: false,
        files: {
          [gistFileName]: { content },
          [manifestFileName]: { content: manifest }
        }
      })
    });
    if (!response.ok) {
      return { ok: false, omittedLocalMedia: sanitized.omittedLocalMedia, error: errorForResponse(response.status, response.headers) };
    }
    const gist = await response.json() as { html_url?: unknown; public?: unknown };
    if (typeof gist.html_url !== "string" || gist.public !== false) {
      return { ok: false, omittedLocalMedia: sanitized.omittedLocalMedia, error: "request-failed" };
    }
    return { ok: true, url: gist.html_url, omittedLocalMedia: sanitized.omittedLocalMedia };
  } catch {
    return { ok: false, omittedLocalMedia: sanitized.omittedLocalMedia, error: "request-failed" };
  }
}

function gistIdFromLink(value: string): string | null {
  const input = value.trim();
  if (/^[a-f\d]{20,40}$/i.test(input)) return input;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "gist.github.com" || url.username || url.password) return null;
    const segments = url.pathname.split("/").filter(Boolean);
    const id = segments[segments.length - 1];
    return id && /^[a-f\d]{20,40}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

function isScatterDocument(value: unknown): value is ScatterDocument {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ScatterDocument>;
  return candidate.version === 1
    && typeof candidate.projectName === "string"
    && candidate.projectName.length <= 200
    && !!candidate.viewport && Number.isFinite(candidate.viewport.x)
    && Number.isFinite(candidate.viewport.y) && Number.isFinite(candidate.viewport.zoom)
    && candidate.viewport.zoom > 0 && candidate.viewport.zoom <= 10
    && Array.isArray(candidate.nodes) && candidate.nodes.length <= 5000
    && candidate.nodes.every((node) => !!node && typeof node.id === "string" && node.id.length <= 200
      && typeof node.type === "string" && !!node.position && Number.isFinite(node.position.x) && Number.isFinite(node.position.y)
      && !!node.data && typeof node.data.title === "string" && typeof node.data.body === "string"
      && Array.isArray(node.data.attachments))
    && Array.isArray(candidate.edges) && candidate.edges.length <= 10000
    && candidate.edges.every((edge) => !!edge && typeof edge.id === "string" && typeof edge.source === "string" && typeof edge.target === "string")
    && (candidate.groups === undefined || (Array.isArray(candidate.groups) && candidate.groups.length <= 1000
      && candidate.groups.every((group) => !!group && typeof group.id === "string" && typeof group.name === "string"
        && Array.isArray(group.nodeIds) && Array.isArray(group.childGroupIds))));
}

export async function fetchSharedCanvas(link: string): Promise<{ document: ScatterDocument; omittedLocalMedia: number }> {
  const id = gistIdFromLink(link);
  if (!id) throw new Error("invalid-link");
  const response = await requestGitHub(`https://api.github.com/gists/${id}`, {
    headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }
  });
  if (!response.ok) throw new Error(errorForResponse(response.status, response.headers));
  const payload = await response.json() as { files?: Record<string, { content?: string; truncated?: boolean }> };
  const file = payload.files?.[gistFileName];
  if (!file?.content || file.truncated || Buffer.byteLength(file.content, "utf8") > maxGistBytes) throw new Error("too-large");
  let parsed: unknown;
  let manifest: { format?: unknown; version?: unknown; omittedLocalMedia?: unknown } = {};
  try {
    parsed = JSON.parse(file.content);
    const manifestFile = payload.files?.[manifestFileName];
    if (manifestFile?.content && !manifestFile.truncated) manifest = JSON.parse(manifestFile.content) as typeof manifest;
  } catch {
    throw new Error("invalid-canvas");
  }
  if (!isScatterDocument(parsed)) throw new Error("invalid-canvas");
  const sanitized = sanitizeCanvas(parsed);
  const sharedOmittedCount = manifest.format === "scatter-canvas-share" && manifest.version === 1 && typeof manifest.omittedLocalMedia === "number"
    ? Math.max(0, Math.floor(manifest.omittedLocalMedia))
    : 0;
  return {
    document: sanitized.document,
    omittedLocalMedia: Math.max(sharedOmittedCount, sanitized.omittedLocalMedia)
  };
}
