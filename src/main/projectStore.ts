import { app, clipboard, dialog, nativeImage, shell } from "electron";
import { mkdir, readFile, writeFile, copyFile, stat, lstat, realpath, rm, readdir, rename } from "node:fs/promises";
import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  Attachment,
  HistoryVersion,
  HistoryVersionDetail,
  AttachmentInput,
  GeminiSupportedImageMime,
  OpenProjectResult,
  PromptOutputFile,
  ScatterDocument,
  ScatterNode,
  ScatterCanvasInfo,
  ScatterProjectInfo
} from "../shared/types";
import { geminiMaxInlineImageBytes, geminiSupportedImageMimes } from "../shared/types";
import { recordProjectOpened, unlockAchievement } from "./achievementStore";
import { tMain } from "./i18n";
import { getSettings } from "./settingsStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl } from "./remoteMedia";
import { listViggleRunJournal } from "./viggleRunJournal";
import { reconcileViggleRunJournal } from "../shared/viggleRunReconcile";
import { listPixverseRunJournal, removePixverseRun } from "./pixverseRunJournal";
import { reconcilePixverseRunJournal } from "../shared/pixverseRunReconcile";

const scatterDirName = ".scatter";
const documentFileName = "scatter.json";
const projectIndexFileName = "project.json";
const canvasesDirName = "canvases";
const assetsDirName = "assets";
const assetProtocol = "scatter-asset";
const maxRecentProjects = 24;
const execFileAsync = promisify(execFile);
const linkedMediaPaths = new Set<string>();
// Autosave, manual history and restore can overlap from the renderer; preserve their request order per project.
const projectWriteQueues = new Map<string, Promise<void>>();

async function reconcileProjectRunJournals(projectPath: string, document: ScatterDocument, includeTerminalPixverse = true): Promise<ScatterDocument> {
  const [viggleRecords, pixverseRecords] = await Promise.all([
    listViggleRunJournal(projectPath),
    listPixverseRunJournal(projectPath)
  ]);
  const recoverablePixverseRecords = includeTerminalPixverse
    ? pixverseRecords
    : pixverseRecords.filter((record) => record.status === "running" || record.status === "submission-unknown");
  return reconcilePixverseRunJournal(reconcileViggleRunJournal(document, viggleRecords), recoverablePixverseRecords);
}

async function removePersistedTerminalPixverseRuns(projectPath: string, canvasId: string): Promise<void> {
  const records = await listPixverseRunJournal(projectPath);
  await Promise.all(records
    .filter((record) => record.canvasId === canvasId && (record.status === "completed" || record.status === "failed"))
    .map((record) => removePixverseRun(projectPath, record.runId)));
}

function enqueueProjectWrite<T>(projectPath: string, operation: () => Promise<T>): Promise<T> {
  const key = path.resolve(projectPath);
  const previous = projectWriteQueues.get(key) ?? Promise.resolve();
  const result = previous.then(operation, operation);
  const tail = result.then(() => undefined, () => undefined);
  projectWriteQueues.set(key, tail);
  void tail.then(() => {
    if (projectWriteQueues.get(key) === tail) projectWriteQueues.delete(key);
  });
  return result;
}

function isLegacyAnalysisNode(node: ScatterNode): boolean {
  const kind = String(node.data.nodeKind || "");
  const title = String(node.data.title || "");
  const hasAnalysisData = Object.keys(node.data).some((key) => key.startsWith("videoAnalysis") || key === "promptOutput");
  return kind === "analysis-review"
    || kind === "prompt-synthesis"
    || kind === "video-analysis"
    || ["Seedance 视频反推", "逐帧分析目标视频", "Seedance reverse prompt", "Frame-by-frame video analysis"].includes(title)
    || hasAnalysisData;
}

function now(): string {
  return new Date().toISOString();
}

/** Replace a JSON document atomically and retain the previous version as a recovery backup. */
async function writeFileAtomically(filePath: string, contents: string): Promise<void> {
  const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const backupPath = `${filePath}.bak`;
  await writeFile(temporaryPath, contents, "utf8");
  let movedPrevious = false;
  try {
    if (existsSync(filePath)) {
      await rm(backupPath, { force: true });
      await rename(filePath, backupPath);
      movedPrevious = true;
    }
    await rename(temporaryPath, filePath);
  } catch (error) {
    if (movedPrevious && !existsSync(filePath)) await rename(backupPath, filePath).catch(() => undefined);
    throw error;
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

function appDataPath(fileName: string): string {
  return path.join(app.getPath("userData"), fileName);
}

function standaloneCanvasRootPath(): string {
  return path.join(app.getPath("userData"), "standalone-canvases");
}

function isStandaloneCanvasPath(projectPath: string): boolean {
  return path.resolve(projectPath) === path.resolve(standaloneCanvasRootPath());
}

function scatterPath(projectPath: string): string {
  return path.join(projectPath, scatterDirName);
}

function documentPath(projectPath: string): string {
  return path.join(scatterPath(projectPath), documentFileName);
}

function projectIndexPath(projectPath: string): string {
  return path.join(scatterPath(projectPath), projectIndexFileName);
}

function canvasDocumentPath(projectPath: string, canvasId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(canvasId)) throw new Error("Invalid canvas id.");
  return path.join(scatterPath(projectPath), canvasesDirName, `${canvasId}.json`);
}

interface ProjectCanvasIndex {
  version: 1;
  name?: string;
  activeCanvasId: string;
  canvases: ScatterCanvasInfo[];
}

function assetsPath(projectPath: string): string {
  return path.join(scatterPath(projectPath), assetsDirName);
}

function promptOutputDirectory(projectPath: string): string {
  return path.join(scatterPath(projectPath), "prompt-runs");
}

function promptOutputFilePath(projectPath: string, nodeId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(nodeId)) throw new Error("Invalid prompt node id.");
  const directory = promptOutputDirectory(projectPath);
  const filePath = path.resolve(directory, `${nodeId}.md`);
  if (!filePath.startsWith(`${path.resolve(directory)}${path.sep}`)) throw new Error("Invalid prompt output path.");
  return filePath;
}

function isProjectRootAvailable(projectPath: string): boolean {
  try {
    return statSync(projectPath).isDirectory();
  } catch {
    return false;
  }
}

export function attachmentFileUrl(storedPath: string): string {
  return `${assetProtocol}://asset/${Buffer.from(storedPath, "utf8").toString("base64url")}`;
}

export function isAllowedLinkedMediaPath(filePath: string): boolean {
  if (!path.isAbsolute(filePath)) return false;
  try {
    const metadata = lstatSync(filePath);
    if (!metadata.isFile() || metadata.isSymbolicLink()) return false;
    const canonicalPath = realpathSync(filePath);
    return linkedMediaPaths.has(canonicalPath);
  } catch {
    return false;
  }
}

function registerLinkedMediaPath(filePath: string): string | null {
  if (!path.isAbsolute(filePath)) return null;
  try {
    const metadata = lstatSync(filePath);
    if (!metadata.isFile() || metadata.isSymbolicLink()) return null;
    const canonicalPath = realpathSync(filePath);
    linkedMediaPaths.add(canonicalPath);
    return canonicalPath;
  } catch {
    return null;
  }
}

export function createRemoteGeneratedAttachment(input: {
  url: string;
  name: string;
  kind: "image" | "video";
  mime: string;
  provider: "pixverse" | "viggle";
  assetId: string;
}): Attachment {
  const remoteUrl = normalizeRemoteMediaUrl(input.url);
  if (!remoteUrl) throw new Error("invalid-result-url");
  return {
    id: randomUUID(),
    kind: input.kind,
    source: "generated",
    originalName: input.name,
    storedPath: remoteUrl,
    relativePath: "",
    fileUrl: remoteUrl,
    remoteUrl,
    remoteProvider: input.provider,
    remoteAssetId: input.assetId,
    mime: input.mime,
    size: 0,
    createdAt: now()
  };
}

export function createRemoteMediaAttachment(value: string): Attachment | null {
  const remoteUrl = normalizeRemoteMediaUrl(value.trim());
  if (!remoteUrl) return null;
  const parsed = new URL(remoteUrl);
  const extension = path.extname(parsed.pathname).toLowerCase();
  const mimeFromQuery = ["mime", "type", "content-type", "format"]
    .map((key) => parsed.searchParams.get(key)?.toLowerCase() ?? "")
    .find((value) => value.startsWith("image/") || value.startsWith("video/") || value.startsWith("audio/"));
  const mimeByExtension: Record<string, string> = {
    ".avif": "image/avif", ".bmp": "image/bmp", ".gif": "image/gif", ".heic": "image/heic",
    ".jpeg": "image/jpeg", ".jpg": "image/jpeg", ".png": "image/png", ".tif": "image/tiff",
    ".tiff": "image/tiff", ".webp": "image/webp", ".svg": "image/svg+xml", ".m4v": "video/x-m4v", ".mov": "video/quicktime",
    ".mp4": "video/mp4", ".ogv": "video/ogg", ".webm": "video/webm",
    ".aac": "audio/aac", ".aiff": "audio/aiff", ".flac": "audio/flac", ".m4a": "audio/mp4",
    ".aif": "audio/aiff", ".wma": "audio/x-ms-wma",
    ".mp3": "audio/mpeg", ".oga": "audio/ogg", ".ogg": "audio/ogg", ".opus": "audio/opus", ".wav": "audio/wav"
  };
  const mime = mimeFromQuery || mimeByExtension[extension];
  if (!mime) return null;
  const kind = mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "image";
  let decodedPath = parsed.pathname;
  try { decodedPath = decodeURIComponent(decodedPath); } catch { /* Keep the encoded URL path as the display name. */ }
  const fallbackName = kind === "video" ? "远程视频" : kind === "audio" ? "远程音频" : "远程图片";
  let originalName = path.basename(decodedPath) || fallbackName;
  originalName = originalName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 180) || fallbackName;
  return {
    id: randomUUID(),
    kind,
    source: "paste",
    originalName,
    storedPath: remoteUrl,
    relativePath: "",
    fileUrl: remoteUrl,
    remoteUrl,
    mime,
    size: 0,
    createdAt: now()
  };
}

export async function openRemoteMediaUrl(value: string): Promise<void> {
  const url = normalizeRemoteMediaUrl(value);
  if (!url) throw new Error("invalid-result-url");
  await shell.openExternal(url);
}

function normalizeAttachment(attachment: Attachment): Attachment {
  const linkedPath = attachment.externalPath ? registerLinkedMediaPath(attachment.storedPath) : null;
  const storedPath = linkedPath || attachment.storedPath;
  const normalizedKind = attachment.kind === "file" && attachment.mime?.startsWith("video/")
    ? "video"
    : attachment.kind === "file" && attachment.mime?.startsWith("image/")
      ? "image"
      : attachment.kind === "file" && attachment.mime?.startsWith("audio/")
        ? "audio"
      : attachment.kind;
  return {
    ...attachment,
    storedPath,
    kind: normalizedKind,
    fileUrl: attachment.remoteUrl && normalizeRemoteMediaUrl(attachment.remoteUrl)
      ? attachment.remoteUrl
      : attachmentFileUrl(storedPath)
  };
}

async function findExecutable(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ["-version"], { maxBuffer: 1024 * 1024 });
      return candidate;
    } catch {
      // Try the next platform-specific location.
    }
  }
  return null;
}

async function prepareBrowserPlayableVideo(projectPath: string, attachment: Attachment): Promise<Attachment> {
  if (attachment.externalPath || attachment.kind !== "video" || !existsSync(attachment.storedPath)) return attachment;

  const ffprobe = await findExecutable(["ffprobe", "/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe"]);
  const ffmpeg = await findExecutable(["ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"]);
  if (!ffprobe || !ffmpeg) return attachment;

  let codec = "";
  try {
    const probe = await execFileAsync(ffprobe, [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=codec_name",
      "-of", "default=noprint_wrappers=1:nokey=1",
      attachment.storedPath
    ], { maxBuffer: 1024 * 1024 });
    codec = probe.stdout.trim().toLowerCase();
  } catch {
    return attachment;
  }

  if (!new Set(["hevc", "h265"]).has(codec)) return attachment;

  const baseName = path.basename(attachment.storedPath, path.extname(attachment.storedPath));
  const playableName = `${baseName}-playable.mp4`;
  const playablePath = path.join(path.dirname(attachment.storedPath), playableName);
  if (!existsSync(playablePath)) {
    try {
      await execFileAsync(ffmpeg, [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", attachment.storedPath,
        "-map", "0:v:0",
        "-map", "0:a?",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-movflags", "+faststart",
        playablePath
      ], { maxBuffer: 4 * 1024 * 1024 });
    } catch {
      return attachment;
    }
  }

  const fileStat = await stat(playablePath);
  const relativePath = path.relative(projectPath, playablePath).split(path.sep).join("/");
  return {
    ...attachment,
    storedPath: playablePath,
    relativePath,
    fileUrl: attachmentFileUrl(playablePath),
    mime: "video/mp4",
    size: fileStat.size
  };
}

async function prepareBrowserPlayableVideos(projectPath: string, document: ScatterDocument): Promise<ScatterDocument> {
  let changed = false;
  const nodes = [];
  for (const node of document.nodes || []) {
    const attachments = [];
    for (const attachment of node.data.attachments || []) {
      const prepared = await prepareBrowserPlayableVideo(projectPath, attachment);
      if (prepared.storedPath !== attachment.storedPath || prepared.kind !== attachment.kind) changed = true;
      attachments.push(prepared);
    }
    nodes.push({ ...node, data: { ...node.data, attachments } });
  }
  return changed ? { ...document, nodes } : document;
}

function normalizeDocument(document: ScatterDocument): ScatterDocument {
  const sourceNodes = document.nodes || [];
  const sourceEdges = document.edges || [];
  const nodesById = new Map(sourceNodes.map((node) => [node.id, node]));
  const legacyOutputNodeIds = new Set(
    sourceNodes
      .filter((node) => node.data.nodeKind === "depth-conversion" && node.data.depthOutputNodeId)
      .map((node) => node.data.depthOutputNodeId as string)
  );
  const migratedOutputIds = new Set<string>();
  const migratedDepthOutputIds = new Map<string, string>();
  const migratedAttachments = new Map<string, Attachment[]>();
  const legacyAnalysisNodeIds = new Set(sourceNodes.filter(isLegacyAnalysisNode).map((node) => node.id));

  for (const depthNode of sourceNodes.filter((node) => node.data.nodeKind === "depth-conversion")) {
    const storedOutputId = depthNode.data.depthOutputNodeId;
    if (!storedOutputId) continue;
    const storedOutput = nodesById.get(storedOutputId);
    if (!storedOutput || storedOutput.data.nodeKind !== "video-reference") continue;
    const manualOutput = sourceEdges
      .filter((edge) => edge.source === depthNode.id)
      .map((edge) => nodesById.get(edge.target))
      .find((node) => node && node.id !== storedOutputId && node.data.nodeKind === "video-reference");
    if (!manualOutput) continue;

    migratedDepthOutputIds.set(depthNode.id, manualOutput.id);
    migratedOutputIds.add(storedOutputId);
    if (!manualOutput.data.attachments?.length && storedOutput.data.attachments?.length) {
      migratedAttachments.set(manualOutput.id, storedOutput.data.attachments);
    }
  }

  // Earlier versions could persist depthOutputNodeId without persisting the
  // corresponding edge. Restore that connection when the referenced output
  // still exists and has not been superseded by a manually connected video.
  const restoredDepthEdges = [];
  for (const depthNode of sourceNodes.filter((node) => node.data.nodeKind === "depth-conversion")) {
    const outputId = depthNode.data.depthOutputNodeId;
    const outputNode = outputId ? nodesById.get(outputId) : undefined;
    if (!outputId || !outputNode || outputNode.data.nodeKind !== "video-reference" || migratedOutputIds.has(outputId)) continue;
    if (sourceEdges.some((edge) => edge.source === depthNode.id && edge.target === outputId)) continue;
    restoredDepthEdges.push({ id: randomUUID(), source: depthNode.id, target: outputId });
  }

  return {
    ...document,
    nodes: sourceNodes
      .filter((node) => !migratedOutputIds.has(node.id) && !legacyAnalysisNodeIds.has(node.id))
      .map((node) => {
        const normalizedData = { ...node.data };
        const wasTargetVideo = String(node.data.nodeKind) === "target-video" || node.data.targetVideo === true;
        if (["image-reference", "video-reference", "target-video"].includes(String(node.data.nodeKind)) || wasTargetVideo) {
          Reflect.deleteProperty(normalizedData, "token");
        }
        if (wasTargetVideo) {
          normalizedData.nodeKind = "video-reference";
          normalizedData.mediaKind = "video";
          Reflect.deleteProperty(normalizedData, "targetVideo");
        }
        const oldTargetTitle = String(node.data.title || "");
        const migratedTitle = wasTargetVideo && oldTargetTitle === "目标视频（复刻源）"
          ? "视频节点"
          : wasTargetVideo && oldTargetTitle === "Target video (recreation source)"
            ? "Video node"
            : oldTargetTitle;
        return {
          ...node,
          data: {
            ...normalizedData,
            body: node.data.body,
            title: wasTargetVideo ? migratedTitle : legacyOutputNodeIds.has(node.id) && node.data.title === "深度视频输出"
              ? "视频节点"
              : node.data.title,
            attachments: (migratedAttachments.get(node.id) || node.data.attachments || []).map(normalizeAttachment),
            effort: node.data.effort || "xhigh",
            nodeKind: node.data.nodeKind || "task",
            ...(migratedDepthOutputIds.has(node.id) ? { depthOutputNodeId: migratedDepthOutputIds.get(node.id) } : {})
          }
        };
      }),
    edges: sourceEdges
      .filter((edge) => !migratedOutputIds.has(edge.source) && !migratedOutputIds.has(edge.target) && !legacyAnalysisNodeIds.has(edge.source) && !legacyAnalysisNodeIds.has(edge.target))
      .concat(restoredDepthEdges)
  };
}

function projectNameFromPath(projectPath: string): string {
  return path.basename(projectPath) || "Untitled Scatter Project";
}

function defaultDocument(projectPath: string): ScatterDocument {
  return {
    version: 1,
    projectName: projectNameFromPath(projectPath),
    updatedAt: now(),
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    edges: []
  };
}

async function ensureProject(projectPath: string): Promise<ScatterDocument> {
  await mkdir(scatterPath(projectPath), { recursive: true });
  await mkdir(assetsPath(projectPath), { recursive: true });

  const docPath = documentPath(projectPath);
  if (!existsSync(docPath)) {
    const doc = defaultDocument(projectPath);
    await writeFile(docPath, JSON.stringify(doc, null, 2), "utf8");
    return doc;
  }

  const raw = await readFile(docPath, "utf8");
  const parsed = JSON.parse(raw) as ScatterDocument;
  const normalized = normalizeDocument({
    ...defaultDocument(projectPath),
    ...parsed,
    projectName: parsed.projectName || projectNameFromPath(projectPath),
    nodes: parsed.nodes || [],
    edges: parsed.edges || []
  });
  if (JSON.stringify(normalized) !== JSON.stringify(parsed)) {
    await writeFile(docPath, JSON.stringify(normalized, null, 2), "utf8");
  }
  return normalized;
}

function normalizeProjectCanvasIndex(value: unknown): ProjectCanvasIndex | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Partial<ProjectCanvasIndex>;
  if (!Array.isArray(input.canvases)) return null;
  const seen = new Set<string>();
  const canvases = input.canvases.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const canvas = entry as Partial<ScatterCanvasInfo>;
    if (typeof canvas.id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(canvas.id) || seen.has(canvas.id)) return [];
    seen.add(canvas.id);
    return [{
      id: canvas.id,
      name: typeof canvas.name === "string" && canvas.name.trim() ? canvas.name.trim() : "Canvas",
      updatedAt: typeof canvas.updatedAt === "string" && canvas.updatedAt ? canvas.updatedAt : now()
    }];
  });
  if (canvases.length === 0) return null;
  const activeCanvasId = typeof input.activeCanvasId === "string" && seen.has(input.activeCanvasId)
    ? input.activeCanvasId
    : canvases[0].id;
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim().slice(0, 80) : undefined;
  return { version: 1, ...(name ? { name } : {}), activeCanvasId, canvases };
}

async function writeProjectCanvasIndex(projectPath: string, index: ProjectCanvasIndex): Promise<void> {
  await writeFileAtomically(projectIndexPath(projectPath), JSON.stringify(index, null, 2));
}

async function ensureProjectCanvasIndex(projectPath: string): Promise<ProjectCanvasIndex> {
  await mkdir(path.join(scatterPath(projectPath), canvasesDirName), { recursive: true });
  await mkdir(assetsPath(projectPath), { recursive: true });
  const indexPath = projectIndexPath(projectPath);
  if (existsSync(indexPath)) {
    try {
      const normalized = normalizeProjectCanvasIndex(JSON.parse(await readFile(indexPath, "utf8")));
      const available = normalized?.canvases.filter((canvas) => existsSync(canvasDocumentPath(projectPath, canvas.id))) ?? [];
      if (normalized) {
        const indexedIds = new Set(available.map((canvas) => canvas.id));
        const indexedNames = new Set(available.map((canvas) => canvas.name));
        const recoverable = new Map<string, { canvas: ScatterCanvasInfo; signature: string }>();
        const canvasDirectory = path.join(scatterPath(projectPath), canvasesDirName);
        const files = await readdir(canvasDirectory, { withFileTypes: true });
        for (const file of files) {
          if (!file.isFile() || !file.name.endsWith(".json")) continue;
          const id = file.name.slice(0, -5);
          if (indexedIds.has(id) || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
          try {
            const document = JSON.parse(await readFile(path.join(canvasDirectory, file.name), "utf8")) as Partial<ScatterDocument>;
            const name = typeof document.projectName === "string" ? document.projectName.trim() : "";
            if (document.canvasId !== id || !name || name.length > 80
              || name === projectNameFromPath(projectPath) || indexedNames.has(name)) continue;
            const nodeIds = Array.isArray(document.nodes)
              ? document.nodes.map((node) => node.id).filter((nodeId): nodeId is string => typeof nodeId === "string").sort()
              : [];
            const edgeKeys = Array.isArray(document.edges)
              ? document.edges.map((edge) => `${edge.source}\u0000${edge.sourceHandle || ""}\u0000${edge.target}\u0000${edge.targetHandle || ""}`).sort()
              : [];
            const signature = JSON.stringify({ nodeIds, edgeKeys });
            const canvas = { id, name, updatedAt: document.updatedAt || now() };
            const key = `${name}\u0000${signature}`;
            const existing = recoverable.get(key);
            if (!existing || Date.parse(canvas.updatedAt) > Date.parse(existing.canvas.updatedAt)) recoverable.set(key, { canvas, signature });
          } catch {
            // Ignore incomplete or malformed canvas files during recovery.
          }
        }
        for (const { canvas } of recoverable.values()) {
          available.push(canvas);
          indexedIds.add(canvas.id);
          indexedNames.add(canvas.name);
        }
      }
      if (normalized && available.length > 0) {
        const index = {
          version: 1 as const,
          ...(normalized.name ? { name: normalized.name } : {}),
          canvases: available,
          activeCanvasId: available.some((canvas) => canvas.id === normalized.activeCanvasId) ? normalized.activeCanvasId : available[0].id
        };
        if (JSON.stringify(index) !== JSON.stringify(normalized)) await writeProjectCanvasIndex(projectPath, index);
        return index;
      }
    } catch {
      // Recover the current canvas from the legacy active document below.
    }
  }

  const legacyDocument = await ensureProject(projectPath);
  const id = randomUUID();
  const migrated: ScatterDocument = { ...legacyDocument, canvasId: id };
  const canvas: ScatterCanvasInfo = {
    id,
    name: legacyDocument.projectName || projectNameFromPath(projectPath),
    updatedAt: legacyDocument.updatedAt || now()
  };
  const index: ProjectCanvasIndex = { version: 1, name: projectNameFromPath(projectPath), activeCanvasId: id, canvases: [canvas] };
  await writeFileAtomically(canvasDocumentPath(projectPath, id), JSON.stringify(migrated, null, 2));
  await writeProjectCanvasIndex(projectPath, index);
  await writeFileAtomically(documentPath(projectPath), JSON.stringify(migrated, null, 2));
  return index;
}

function persistedRecentProject(project: ScatterProjectInfo): ScatterProjectInfo {
  const { missing: _missing, canvasId: _canvasId, canvasName: _canvasName, ...persisted } = project;
  return persisted;
}

function withProjectAvailability(project: ScatterProjectInfo): ScatterProjectInfo {
  const persisted = persistedRecentProject(project);
  const normalized = { ...persisted, isStandalone: isStandaloneCanvasPath(project.path) };
  return isProjectRootAvailable(project.path) ? normalized : { ...normalized, missing: true };
}

function normalizeRecentProjects(value: unknown): ScatterProjectInfo[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const projects: ScatterProjectInfo[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const project = item as Partial<ScatterProjectInfo>;
    if (typeof project.path !== "string" || !project.path) continue;
    if (seen.has(project.path)) continue;
    seen.add(project.path);
    projects.push({
      name: typeof project.name === "string" && project.name ? project.name : projectNameFromPath(project.path),
      path: project.path,
      updatedAt: typeof project.updatedAt === "string" && project.updatedAt ? project.updatedAt : now(),
      ...(isStandaloneCanvasPath(project.path) || project.isStandalone === true ? { isStandalone: true } : {}),
      ...(Array.isArray(project.canvases) ? { canvases: normalizeProjectCanvasIndex({ canvases: project.canvases, activeCanvasId: project.activeCanvasId })?.canvases ?? [] } : {}),
      ...(typeof project.activeCanvasId === "string" ? { activeCanvasId: project.activeCanvasId } : {})
    });
  }
  return projects.slice(0, maxRecentProjects);
}

async function readRecentProjects(): Promise<ScatterProjectInfo[]> {
  const filePath = appDataPath("recent-projects.json");
  if (!existsSync(filePath)) return [];
  try {
    const raw = await readFile(filePath, "utf8");
    return normalizeRecentProjects(JSON.parse(raw));
  } catch {
    return [];
  }
}

async function writeRecentProjects(projects: ScatterProjectInfo[]): Promise<ScatterProjectInfo[]> {
  const next = normalizeRecentProjects(projects.map(persistedRecentProject)).slice(0, maxRecentProjects);
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(appDataPath("recent-projects.json"), JSON.stringify(next, null, 2), "utf8");
  return Promise.all(next.map(enrichProjectInfo));
}

async function enrichProjectInfo(project: ScatterProjectInfo): Promise<ScatterProjectInfo> {
  const availableProject = withProjectAvailability(project);
  if (availableProject.missing) return availableProject;
  try {
    const index = await ensureProjectCanvasIndex(project.path);
    return {
      ...availableProject,
      name: index.name || projectNameFromPath(project.path),
      canvases: index.canvases,
      activeCanvasId: index.activeCanvasId
    };
  } catch {
    return availableProject;
  }
}

async function upsertRecentProject(project: ScatterProjectInfo): Promise<void> {
  const current = await readRecentProjects();
  const existingIndex = current.findIndex((item) => item.path === project.path);
  const next =
    existingIndex >= 0
      ? current.map((item, index) => (index === existingIndex ? persistedRecentProject(project) : item))
      : [persistedRecentProject(project), ...current];
  await writeRecentProjects(next);
}

export async function removeRecentProject(projectPath: string): Promise<ScatterProjectInfo[]> {
  const current = await readRecentProjects();
  const removed = current.some((item) => item.path === projectPath);
  const next = current.filter((item) => item.path !== projectPath);
  const projects = await writeRecentProjects(next);
  if (removed) {
    await unlockAchievement("gone-in-a-flash").catch(() => undefined);
  }
  return projects;
}

export async function getRecentProjects(): Promise<ScatterProjectInfo[]> {
  const projects = await readRecentProjects();
  return Promise.all(projects.map(enrichProjectInfo));
}

export async function reorderRecentProjects(projectPaths: string[]): Promise<ScatterProjectInfo[]> {
  const current = await readRecentProjects();
  const byPath = new Map(current.map((project) => [project.path, project]));
  const used = new Set<string>();
  const reordered: ScatterProjectInfo[] = [];

  for (const projectPath of projectPaths) {
    const project = byPath.get(projectPath);
    if (!project || used.has(project.path)) continue;
    used.add(project.path);
    reordered.push(project);
  }

  const next = [...reordered, ...current.filter((project) => !used.has(project.path))];
  return writeRecentProjects(next);
}

export async function chooseProject(kind: "create" | "open"): Promise<OpenProjectResult | null> {
  const settings = await getSettings();
  if (kind === "create") {
    const projectsDirectory = path.join(app.getPath("documents"), "Scatter", "Projects");
    await mkdir(projectsDirectory, { recursive: true });
    const baseName = settings.language === "zh" ? "新建项目" : "New Project";
    let projectPath = path.join(projectsDirectory, baseName);
    let suffix = 2;
    while (existsSync(projectPath)) projectPath = path.join(projectsDirectory, `${baseName} (${suffix++})`);
    await mkdir(projectPath, { recursive: false });
    return openKnownProject(projectPath);
  }

  const result = await dialog.showOpenDialog({
    title: tMain(settings.language, "chooseProjectOpenTitle"),
    properties: ["openDirectory"]
  });

  if (result.canceled || result.filePaths.length === 0) return null;
  return openKnownProject(result.filePaths[0]);
}

export async function createStandaloneCanvas(): Promise<OpenProjectResult> {
  const projectPath = standaloneCanvasRootPath();
  await mkdir(projectPath, { recursive: true });
  const hasCanvasStore = existsSync(projectIndexPath(projectPath))
    || existsSync(documentPath(projectPath))
    || existsSync(path.join(scatterPath(projectPath), canvasesDirName));
  return hasCanvasStore ? createCanvas(projectPath) : openKnownProject(projectPath);
}

export async function chooseAttachments(projectPath: string): Promise<Attachment[]> {
  const settings = await getSettings();
  const result = await dialog.showOpenDialog({
    title: tMain(settings.language, "chooseAttachmentsTitle"),
    properties: ["openFile", "multiSelections"],
    securityScopedBookmarks: true
  });

  if (result.canceled || result.filePaths.length === 0) return [];
  return saveAttachments(
    projectPath,
    result.filePaths.map((filePath, index) => ({
      name: path.basename(filePath),
      path: filePath,
      bookmark: result.bookmarks?.[index],
      source: "upload"
    }))
  );
}

export async function openKnownProject(projectPath: string, requestedCanvasId?: string): Promise<OpenProjectResult> {
  if (!isProjectRootAvailable(projectPath)) {
    const settings = await getSettings();
    throw new Error(tMain(settings.language, "projectMissingError"));
  }

  const index = await ensureProjectCanvasIndex(projectPath);
  const selectedCanvas = index.canvases.find((canvas) => canvas.id === requestedCanvasId)
    ?? index.canvases.find((canvas) => canvas.id === index.activeCanvasId)
    ?? index.canvases[0];
  const rawDocument = JSON.parse(await readFile(canvasDocumentPath(projectPath, selectedCanvas.id), "utf8")) as ScatterDocument;
  const normalizedDocument = normalizeDocument({
    ...defaultDocument(projectPath),
    ...rawDocument,
    canvasId: selectedCanvas.id,
    projectName: rawDocument.projectName || selectedCanvas.name,
    nodes: rawDocument.nodes || [],
    edges: rawDocument.edges || []
  });
  const recoveredDocument = await reconcileProjectRunJournals(projectPath, normalizedDocument);
  const document = await prepareBrowserPlayableVideos(projectPath, recoveredDocument);
  if (JSON.stringify(document) !== JSON.stringify(rawDocument)) {
    await writeFileAtomically(canvasDocumentPath(projectPath, selectedCanvas.id), JSON.stringify(document, null, 2));
  }
  await removePersistedTerminalPixverseRuns(projectPath, selectedCanvas.id);
  const updatedCanvas = { ...selectedCanvas, name: document.projectName, updatedAt: document.updatedAt || selectedCanvas.updatedAt };
  const nextIndex: ProjectCanvasIndex = {
    version: 1,
    ...(index.name ? { name: index.name } : {}),
    canvases: index.canvases.map((canvas) => canvas.id === selectedCanvas.id ? updatedCanvas : canvas),
    activeCanvasId: selectedCanvas.id
  };
  await writeProjectCanvasIndex(projectPath, nextIndex);
  await writeFileAtomically(documentPath(projectPath), JSON.stringify(document, null, 2));
  const project: ScatterProjectInfo = {
    name: index.name || projectNameFromPath(projectPath),
    path: projectPath,
    ...(isStandaloneCanvasPath(projectPath) ? { isStandalone: true } : {}),
    updatedAt: document.updatedAt || now(),
    canvases: nextIndex.canvases,
    activeCanvasId: selectedCanvas.id,
    canvasId: selectedCanvas.id,
    canvasName: document.projectName
  };
  await upsertRecentProject(project);
  if (!isStandaloneCanvasPath(projectPath)) await recordProjectOpened(projectPath).catch(() => undefined);
  return { project, document };
}

export async function createCanvas(projectPath: string): Promise<OpenProjectResult> {
  if (!isProjectRootAvailable(projectPath)) {
    const settings = await getSettings();
    throw new Error(tMain(settings.language, "projectMissingError"));
  }
  const settings = await getSettings();
  const index = await ensureProjectCanvasIndex(projectPath);
  const id = randomUUID();
  const name = tMain(settings.language, "newCanvasName", { index: index.canvases.length + 1 });
  const createdAt = now();
  const document: ScatterDocument = { ...defaultDocument(projectPath), projectName: name, canvasId: id, updatedAt: createdAt };
  const canvas: ScatterCanvasInfo = { id, name, updatedAt: createdAt };
  const nextIndex: ProjectCanvasIndex = {
    version: 1,
    ...(index.name ? { name: index.name } : {}),
    canvases: [...index.canvases, canvas],
    activeCanvasId: id
  };
  await writeFileAtomically(canvasDocumentPath(projectPath, id), JSON.stringify(document, null, 2));
  await writeProjectCanvasIndex(projectPath, nextIndex);
  await writeFileAtomically(documentPath(projectPath), JSON.stringify(document, null, 2));
  const project: ScatterProjectInfo = {
    name: index.name || projectNameFromPath(projectPath),
    path: projectPath,
    ...(isStandaloneCanvasPath(projectPath) ? { isStandalone: true } : {}),
    updatedAt: createdAt,
    canvases: nextIndex.canvases,
    activeCanvasId: id,
    canvasId: id,
    canvasName: name
  };
  await upsertRecentProject(project);
  return { project, document };
}

export async function renameProject(projectPath: string, name: string): Promise<ScatterProjectInfo[]> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  const normalizedName = name.trim().slice(0, 80);
  if (!normalizedName) throw new Error("Project name cannot be empty.");

  const index = await ensureProjectCanvasIndex(projectPath);
  const nextIndex: ProjectCanvasIndex = { ...index, name: normalizedName };
  await writeProjectCanvasIndex(projectPath, nextIndex);
  await upsertRecentProject({
    name: normalizedName,
    path: projectPath,
    updatedAt: now(),
    canvases: nextIndex.canvases,
    activeCanvasId: nextIndex.activeCanvasId
  });
  return getRecentProjects();
}

export async function renameCanvas(projectPath: string, canvasId: string, name: string): Promise<ScatterProjectInfo[]> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  const normalizedName = name.trim().slice(0, 80);
  if (!normalizedName) throw new Error("Canvas name cannot be empty.");

  const index = await ensureProjectCanvasIndex(projectPath);
  const canvas = index.canvases.find((item) => item.id === canvasId);
  if (!canvas) throw new Error("Canvas not found.");

  const updatedAt = now();
  const documentPathForCanvas = canvasDocumentPath(projectPath, canvasId);
  const document = JSON.parse(await readFile(documentPathForCanvas, "utf8")) as ScatterDocument;
  const renamedDocument = { ...document, projectName: normalizedName, updatedAt };
  await writeFileAtomically(documentPathForCanvas, JSON.stringify(renamedDocument, null, 2));

  const nextIndex: ProjectCanvasIndex = {
    ...index,
    canvases: index.canvases.map((item) => item.id === canvasId ? { ...item, name: normalizedName, updatedAt } : item)
  };
  await writeProjectCanvasIndex(projectPath, nextIndex);
  if (index.activeCanvasId === canvasId) {
    await writeFileAtomically(documentPath(projectPath), JSON.stringify(renamedDocument, null, 2));
  }
  await upsertRecentProject({
    name: index.name || projectNameFromPath(projectPath),
    path: projectPath,
    updatedAt,
    canvases: nextIndex.canvases,
    activeCanvasId: nextIndex.activeCanvasId
  });
  return getRecentProjects();
}

export async function reorderCanvases(projectPath: string, canvasIds: string[]): Promise<ScatterProjectInfo[]> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  return enqueueProjectWrite(projectPath, async () => {
    const index = await ensureProjectCanvasIndex(projectPath);
    const canvasesById = new Map(index.canvases.map((canvas) => [canvas.id, canvas]));
    const orderedIds = [...new Set(canvasIds)].filter((canvasId) => canvasesById.has(canvasId));
    for (const canvas of index.canvases) {
      if (!orderedIds.includes(canvas.id)) orderedIds.push(canvas.id);
    }
    const nextCanvases = orderedIds.map((canvasId) => canvasesById.get(canvasId)!);
    if (nextCanvases.some((canvas, position) => canvas.id !== index.canvases[position]?.id)) {
      await writeProjectCanvasIndex(projectPath, { ...index, canvases: nextCanvases });
    }
    const recentProjects = await readRecentProjects();
    if (recentProjects.some((project) => path.resolve(project.path) === path.resolve(projectPath))) {
      await writeRecentProjects(recentProjects.map((project) => path.resolve(project.path) === path.resolve(projectPath)
        ? { ...project, canvases: nextCanvases, activeCanvasId: index.activeCanvasId }
        : project));
    }
    return getRecentProjects();
  });
}

async function copyCanvasAttachments(document: ScatterDocument, sourceProjectPath: string, targetProjectPath: string): Promise<ScatterDocument> {
  const sourceAssets = path.resolve(assetsPath(sourceProjectPath));
  const targetAssets = assetsPath(targetProjectPath);
  await mkdir(targetAssets, { recursive: true });
  const copiedByPath = new Map<string, Attachment>();
  const createdPaths: string[] = [];

  try {
    const nodes = [];
    for (const node of document.nodes || []) {
      const attachments: Attachment[] = [];
      for (const attachment of node.data.attachments || []) {
        if (attachment.remoteUrl) {
          const remoteUrl = normalizeRemoteMediaUrl(attachment.remoteUrl);
          if (!remoteUrl) throw new Error(`Cannot move canvas media with an invalid result link: ${attachment.originalName}`);
          attachments.push({ ...attachment, storedPath: remoteUrl, relativePath: "", fileUrl: remoteUrl, remoteUrl });
          continue;
        }
        if (attachment.externalPath) {
          const linkedPath = registerLinkedMediaPath(attachment.storedPath);
          if (!linkedPath) throw new Error(`Cannot move missing or unsafe linked media: ${attachment.originalName}`);
          attachments.push({ ...attachment, storedPath: linkedPath, relativePath: "", fileUrl: attachmentFileUrl(linkedPath), externalPath: true });
          continue;
        }
        const sourcePath = path.resolve(attachment.storedPath || path.join(sourceProjectPath, attachment.relativePath));
        if (path.dirname(sourcePath) !== sourceAssets) throw new Error(`Cannot move canvas asset outside the project: ${attachment.originalName}`);
        const existing = copiedByPath.get(sourcePath);
        if (existing) {
          attachments.push({ ...existing, id: attachment.id, originalName: attachment.originalName, source: attachment.source });
          continue;
        }

        const metadata = await lstat(sourcePath);
        if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error(`Cannot move missing or unsafe canvas asset: ${attachment.originalName}`);
        const extension = path.extname(attachment.originalName) || path.extname(sourcePath);
        const baseName = sanitizeBaseName(path.basename(attachment.originalName, path.extname(attachment.originalName)));
        const fileName = `${randomUUID()}-${baseName}${extension}`;
        const targetPath = path.join(targetAssets, fileName);
        await copyFile(sourcePath, targetPath);
        createdPaths.push(targetPath);
        const relativePath = path.join(scatterDirName, assetsDirName, fileName).split(path.sep).join("/");
        const copied: Attachment = await prepareBrowserPlayableVideo(targetProjectPath, {
          ...attachment,
          storedPath: targetPath,
          relativePath,
          fileUrl: attachmentFileUrl(targetPath),
          size: metadata.size
        });
        copiedByPath.set(sourcePath, copied);
        attachments.push(copied);
      }
      nodes.push({ ...node, data: { ...node.data, attachments } });
    }
    return { ...document, nodes };
  } catch (error) {
    await Promise.all(createdPaths.map((filePath) => rm(filePath, { force: true }).catch(() => undefined)));
    throw error;
  }
}

export async function moveCanvas(projectPath: string, canvasId: string, targetProjectPath: string): Promise<OpenProjectResult> {
  if (!isProjectRootAvailable(projectPath) || !isProjectRootAvailable(targetProjectPath)) throw new Error("A project folder is unavailable.");
  if (path.resolve(projectPath) === path.resolve(targetProjectPath)) throw new Error("Choose a different project to move this canvas.");

  const sourceIndex = await ensureProjectCanvasIndex(projectPath);
  const targetIndex = await ensureProjectCanvasIndex(targetProjectPath);
  const sourceCanvas = sourceIndex.canvases.find((canvas) => canvas.id === canvasId);
  if (!sourceCanvas) throw new Error("Canvas not found.");

  const sourceCanvasPath = canvasDocumentPath(projectPath, canvasId);
  const sourceDocument = JSON.parse(await readFile(sourceCanvasPath, "utf8")) as ScatterDocument;
  const movedCanvasId = randomUUID();
  const movedAt = now();
  const transferredDocument = await copyCanvasAttachments(sourceDocument, projectPath, targetProjectPath);
  const movedDocument: ScatterDocument = {
    ...transferredDocument,
    projectName: sourceCanvas.name,
    canvasId: movedCanvasId,
    updatedAt: movedAt
  };
  const targetCanvas = { id: movedCanvasId, name: sourceCanvas.name, updatedAt: movedAt };
  const nextTargetIndex: ProjectCanvasIndex = {
    ...targetIndex,
    canvases: [...targetIndex.canvases, targetCanvas],
    activeCanvasId: movedCanvasId
  };

  const remainingCanvases = sourceIndex.canvases.filter((canvas) => canvas.id !== canvasId);
  let nextSourceIndex: ProjectCanvasIndex;
  let sourceFallbackDocument: ScatterDocument | null = null;
  if (remainingCanvases.length) {
    nextSourceIndex = {
      ...sourceIndex,
      canvases: remainingCanvases,
      activeCanvasId: sourceIndex.activeCanvasId === canvasId ? remainingCanvases[0].id : sourceIndex.activeCanvasId
    };
  } else {
    const settings = await getSettings();
    const replacementId = randomUUID();
    const replacementName = tMain(settings.language, "newCanvasName", { index: 1 });
    const replacementAt = now();
    sourceFallbackDocument = {
      ...defaultDocument(projectPath),
      projectName: replacementName,
      canvasId: replacementId,
      updatedAt: replacementAt
    };
    nextSourceIndex = {
      ...sourceIndex,
      canvases: [{ id: replacementId, name: replacementName, updatedAt: replacementAt }],
      activeCanvasId: replacementId
    };
    await writeFileAtomically(canvasDocumentPath(projectPath, replacementId), JSON.stringify(sourceFallbackDocument, null, 2));
  }

  await writeFileAtomically(canvasDocumentPath(targetProjectPath, movedCanvasId), JSON.stringify(movedDocument, null, 2));
  await writeProjectCanvasIndex(targetProjectPath, nextTargetIndex);
  await writeFileAtomically(documentPath(targetProjectPath), JSON.stringify(movedDocument, null, 2));
  await writeProjectCanvasIndex(projectPath, nextSourceIndex);
  if (sourceIndex.activeCanvasId === canvasId && remainingCanvases.length) {
    const replacementSourcePath = canvasDocumentPath(projectPath, nextSourceIndex.activeCanvasId);
    await writeFileAtomically(documentPath(projectPath), await readFile(replacementSourcePath, "utf8"));
  } else if (sourceFallbackDocument) {
    await writeFileAtomically(documentPath(projectPath), JSON.stringify(sourceFallbackDocument, null, 2));
  }
  await shell.trashItem(sourceCanvasPath);

  await upsertRecentProject({ name: sourceIndex.name || projectNameFromPath(projectPath), path: projectPath, updatedAt: movedAt, canvases: nextSourceIndex.canvases, activeCanvasId: nextSourceIndex.activeCanvasId });
  await upsertRecentProject({ name: targetIndex.name || projectNameFromPath(targetProjectPath), path: targetProjectPath, updatedAt: movedAt, canvases: nextTargetIndex.canvases, activeCanvasId: movedCanvasId });
  return openKnownProject(targetProjectPath, movedCanvasId);
}

export async function deleteCanvas(projectPath: string, canvasId: string): Promise<ScatterProjectInfo[]> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  const index = await ensureProjectCanvasIndex(projectPath);
  if (index.canvases.length <= 1) throw new Error("A project must keep at least one canvas.");
  const canvasIndex = index.canvases.findIndex((canvas) => canvas.id === canvasId);
  if (canvasIndex < 0) throw new Error("Canvas not found.");

  await shell.trashItem(canvasDocumentPath(projectPath, canvasId));
  const canvases = index.canvases.filter((canvas) => canvas.id !== canvasId);
  const nextActiveCanvasId = index.activeCanvasId === canvasId
    ? canvases[Math.min(canvasIndex, canvases.length - 1)].id
    : index.activeCanvasId;
  const nextIndex: ProjectCanvasIndex = { ...index, canvases, activeCanvasId: nextActiveCanvasId };
  await writeProjectCanvasIndex(projectPath, nextIndex);
  if (index.activeCanvasId === canvasId) {
    const nextDocument = JSON.parse(await readFile(canvasDocumentPath(projectPath, nextActiveCanvasId), "utf8")) as ScatterDocument;
    await writeFileAtomically(documentPath(projectPath), JSON.stringify(nextDocument, null, 2));
  }
  await upsertRecentProject({
    name: index.name || projectNameFromPath(projectPath),
    path: projectPath,
    updatedAt: now(),
    canvases,
    activeCanvasId: nextActiveCanvasId
  });
  return getRecentProjects();
}


const historyDirName = "history";
const maxHistoryVersions = 20;
const autosaveHistoryIntervalMs = 15 * 60 * 1000;
function historyDirectory(projectPath: string): string { return path.join(scatterPath(projectPath), historyDirName); }
function historyFileName(version: HistoryVersion): string { return `${version.createdAt.replace(/[:.]/g, "-")}-${version.id}.json`; }
function documentFingerprint(document: ScatterDocument): string {
  return JSON.stringify({
    nodes: document.nodes,
    edges: document.edges,
    groups: document.groups ?? [],
    executionMode: document.executionMode,
    modelLibrary: document.modelLibrary ?? []
  });
}
export async function listHistoryVersions(projectPath: string, canvasId?: string): Promise<HistoryVersion[]> {
  if (!isProjectRootAvailable(projectPath)) return [];
  const ordered = await readHistoryVersions(projectPath);
  let scoped = ordered;
  if (canvasId) {
    const index = await ensureProjectCanvasIndex(projectPath);
    const legacyCanvasId = index.canvases[0]?.id;
    scoped = ordered.filter((version) => version.canvasId === canvasId || (!version.canvasId && canvasId === legacyCanvasId));
  }
  const manualVersions = scoped.filter((version) => version.kind === "manual");
  const autosaves = scoped.filter((version) => version.kind !== "manual").slice(0, maxHistoryVersions);
  return [...manualVersions, ...autosaves].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getHistoryVersion(projectPath: string, versionId: string, canvasId?: string): Promise<HistoryVersionDetail> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(versionId)) throw new Error("Invalid history version.");
  if (!isProjectRootAvailable(projectPath)) throw new Error("Project is unavailable.");
  const version = (await listHistoryVersions(projectPath, canvasId)).find((item) => item.id === versionId);
  if (!version) throw new Error("History version not found.");
  const fileName = historyFileName(version);
  if (path.basename(fileName) !== fileName) throw new Error("Invalid history version path.");
  const filePath = path.join(historyDirectory(projectPath), fileName);
  const parsed = JSON.parse(await readFile(filePath, "utf8")) as { document?: ScatterDocument };
  if (!parsed?.document || !Array.isArray(parsed.document.nodes) || !Array.isArray(parsed.document.edges)) {
    throw new Error("History version is corrupt.");
  }
  const viewport = parsed.document.viewport;
  const safeViewport = viewport
    && Number.isFinite(viewport.x)
    && Number.isFinite(viewport.y)
    && Number.isFinite(viewport.zoom)
    && viewport.zoom > 0
    ? viewport
    : { x: 0, y: 0, zoom: 1 };
  return { ...version, document: { ...parsed.document, viewport: safeViewport } };
}

async function readHistoryVersions(projectPath: string): Promise<HistoryVersion[]> {
  const dir = historyDirectory(projectPath);
  if (!existsSync(dir)) return [];
  const versions: HistoryVersion[] = [];
  for (const name of await readdir(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const raw = await readFile(path.join(dir, name), "utf8");
      const parsed = JSON.parse(raw) as { version: HistoryVersion; document: ScatterDocument };
      if (
        parsed?.version
        && typeof parsed.version.id === "string"
        && /^[a-zA-Z0-9_-]{1,128}$/.test(parsed.version.id)
        && typeof parsed.version.createdAt === "string"
        && !/[\\/]/.test(parsed.version.createdAt)
        && Number.isFinite(Date.parse(parsed.version.createdAt))
      ) versions.push(parsed.version);
    } catch { /* skip corrupt snapshot */ }
  }
  return versions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createNamedHistoryVersion(projectPath: string, document: ScatterDocument, label: string): Promise<HistoryVersion> {
  return enqueueProjectWrite(projectPath, async () => {
    if (!isProjectRootAvailable(projectPath)) throw new Error("Project is unavailable.");
    const index = await ensureProjectCanvasIndex(projectPath);
    const selectedCanvasId = document.canvasId && index.canvases.some((canvas) => canvas.id === document.canvasId)
      ? document.canvasId
      : index.activeCanvasId;
    const snapshot = { ...document, canvasId: selectedCanvasId };
    const version: HistoryVersion = {
      id: randomUUID(),
      label: label.trim().slice(0, 120) || snapshot.projectName || projectNameFromPath(projectPath),
      kind: "manual",
      canvasId: selectedCanvasId,
      createdAt: now(),
      nodeCount: (snapshot.nodes || []).length,
      edgeCount: (snapshot.edges || []).length,
      nodeTitles: (snapshot.nodes || []).map((node) => node.data.title || "").filter(Boolean).slice(0, 20)
    };
    const dir = historyDirectory(projectPath);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, historyFileName(version)), JSON.stringify({ version, document: snapshot }, null, 2), "utf8");
    return version;
  });
}

export async function restoreHistoryVersion(projectPath: string, versionId: string, canvasId?: string): Promise<ScatterDocument> {
  // Restoring writes the snapshot as the new current document; saveDocument
  // snapshots the pre-restore document first, so rollback is itself undoable.
  const version = await getHistoryVersion(projectPath, versionId, canvasId);
  return saveDocument(projectPath, version.document);
}
async function writeAutosaveHistoryVersion(projectPath: string, document: ScatterDocument): Promise<HistoryVersion | null> {
  if (!isProjectRootAvailable(projectPath)) return null;
  const index = await ensureProjectCanvasIndex(projectPath);
  const canvasId = document.canvasId && index.canvases.some((canvas) => canvas.id === document.canvasId)
    ? document.canvasId
    : index.activeCanvasId;
  const snapshot: ScatterDocument = { ...document, canvasId };
  const versions = (await readHistoryVersions(projectPath))
    .filter((version) => version.kind !== "manual" && (version.canvasId || "legacy") === (canvasId || "legacy"))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = versions[0];
  if (latest && Date.now() - Date.parse(latest.createdAt) < autosaveHistoryIntervalMs) return null;
  if (latest) {
    try {
      const previous = JSON.parse(await readFile(path.join(historyDirectory(projectPath), historyFileName(latest)), "utf8")) as { document?: ScatterDocument };
      if (previous.document && documentFingerprint(previous.document) === documentFingerprint(snapshot)) return null;
    } catch { /* A corrupt old snapshot should not prevent a new checkpoint. */ }
  }

  const version: HistoryVersion = {
    id: randomUUID(),
    label: snapshot.projectName || projectNameFromPath(projectPath),
    kind: "autosave",
    canvasId,
    createdAt: now(),
    nodeCount: (snapshot.nodes || []).length,
    edgeCount: (snapshot.edges || []).length,
    nodeTitles: (snapshot.nodes || []).map((node) => node.data.title || "").filter(Boolean).slice(0, 20)
  };
  const dir = historyDirectory(projectPath);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, historyFileName(version)), JSON.stringify({ version, document: snapshot }, null, 2), "utf8");
  for (const old of versions.slice(maxHistoryVersions - 1)) {
    await rm(path.join(dir, historyFileName(old)), { force: true }).catch(() => undefined);
  }
  return version;
}

/** Periodic renderer checkpoint; the main process enforces the per-canvas 15-minute interval. */
export function createAutosaveHistoryVersion(projectPath: string, document: ScatterDocument): Promise<HistoryVersion | null> {
  return enqueueProjectWrite(projectPath, async () => {
    try {
      return await writeAutosaveHistoryVersion(projectPath, document);
    } catch {
      return null;
    }
  });
}

async function snapshotHistoryIfChanged(projectPath: string, next: ScatterDocument, currentDocumentPath = documentPath(projectPath)): Promise<void> {
  try {
    if (!existsSync(currentDocumentPath)) return;
    const previous = JSON.parse(await readFile(currentDocumentPath, "utf8")) as ScatterDocument;
    if (documentFingerprint(previous) === documentFingerprint(next)) return;
    await writeAutosaveHistoryVersion(projectPath, previous);
  } catch { /* History is best-effort; never block saving. */ }
}

async function saveDocumentNow(projectPath: string, document: ScatterDocument): Promise<ScatterDocument> {
  if (!isProjectRootAvailable(projectPath)) {
    const settings = await getSettings();
    throw new Error(tMain(settings.language, "projectMissingError"));
  }

  const index = await ensureProjectCanvasIndex(projectPath);
  const selectedCanvasId = document.canvasId && index.canvases.some((canvas) => canvas.id === document.canvasId)
    ? document.canvasId
    : index.activeCanvasId;
  const targetDocumentPath = canvasDocumentPath(projectPath, selectedCanvasId);
  const recoveredDocument = await reconcileProjectRunJournals(projectPath, { ...document, canvasId: selectedCanvasId }, false);
  const next: ScatterDocument = {
    ...recoveredDocument,
    canvasId: selectedCanvasId,
    updatedAt: now(),
    projectName: document.projectName || index.canvases.find((canvas) => canvas.id === selectedCanvasId)?.name || projectNameFromPath(projectPath)
  };
  await mkdir(scatterPath(projectPath), { recursive: true });
  await snapshotHistoryIfChanged(projectPath, next, targetDocumentPath);
  await writeFileAtomically(targetDocumentPath, JSON.stringify(next, null, 2));
  const updatedCanvas = { id: selectedCanvasId, name: next.projectName, updatedAt: next.updatedAt };
  const nextIndex: ProjectCanvasIndex = {
    version: 1,
    ...(index.name ? { name: index.name } : {}),
    canvases: index.canvases.map((canvas) => canvas.id === selectedCanvasId ? updatedCanvas : canvas),
    activeCanvasId: index.activeCanvasId
  };
  await writeProjectCanvasIndex(projectPath, nextIndex);
  if (index.activeCanvasId === selectedCanvasId) {
    await writeFileAtomically(documentPath(projectPath), JSON.stringify(next, null, 2));
  }
  await upsertRecentProject({
    name: index.name || projectNameFromPath(projectPath),
    path: projectPath,
    updatedAt: next.updatedAt,
    canvases: nextIndex.canvases,
    activeCanvasId: nextIndex.activeCanvasId
  });
  return next;
}

export function saveDocument(projectPath: string, document: ScatterDocument): Promise<ScatterDocument> {
  return enqueueProjectWrite(projectPath, () => saveDocumentNow(projectPath, document));
}

/** Merge durable Viggle run results into their original canvas without changing the project's active canvas. */
export function persistViggleRunJournalToCanvas(projectPath: string, canvasId: string): Promise<ScatterDocument> {
  return enqueueProjectWrite(projectPath, async () => {
    const index = await ensureProjectCanvasIndex(projectPath);
    if (!index.canvases.some((canvas) => canvas.id === canvasId)) throw new Error("Canvas not found.");
    const raw = JSON.parse(await readFile(canvasDocumentPath(projectPath, canvasId), "utf8")) as ScatterDocument;
    const document = normalizeDocument({
      ...defaultDocument(projectPath),
      ...raw,
      canvasId,
      nodes: raw.nodes || [],
      edges: raw.edges || []
    });
    return saveDocumentNow(projectPath, { ...document, canvasId });
  });
}

/** Merge durable PixVerse task IDs and partial results into their original canvas. */
export function persistPixverseRunJournalToCanvas(projectPath: string, canvasId: string): Promise<ScatterDocument> {
  return enqueueProjectWrite(projectPath, async () => {
    const index = await ensureProjectCanvasIndex(projectPath);
    if (!index.canvases.some((canvas) => canvas.id === canvasId)) throw new Error("Canvas not found.");
    const raw = JSON.parse(await readFile(canvasDocumentPath(projectPath, canvasId), "utf8")) as ScatterDocument;
    const document = normalizeDocument({
      ...defaultDocument(projectPath),
      ...raw,
      canvasId,
      nodes: raw.nodes || [],
      edges: raw.edges || []
    });
    const records = await listPixverseRunJournal(projectPath);
    const reconciled = reconcilePixverseRunJournal(document, records);
    const saved = await saveDocumentNow(projectPath, { ...reconciled, canvasId });
    await removePersistedTerminalPixverseRuns(projectPath, canvasId);
    return saved;
  });
}

/** Enforce the persisted project-level execution boundary at the main-process IPC edge. */
export async function assertProjectExecutionAllowed(projectPath: string): Promise<void> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  const raw = await readFile(documentPath(projectPath), "utf8");
  const document = JSON.parse(raw) as Partial<ScatterDocument>;
  if (document.executionMode === "preview-only") {
    throw new Error("This Scatter project is preview-only. Running, generation, and conversion are disabled.");
  }
}

/**
 * Resolve a Gemini image input from the persisted project graph in the main
 * process. Renderer supplied paths and image bytes are deliberately ignored:
 * only an image attachment already owned by the requested node can be read.
 */
export async function readGeminiImageAttachment(
  projectPath: string,
  nodeId: string,
  attachmentId: string
): Promise<{ bytes: Buffer; mimeType: GeminiSupportedImageMime }> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(nodeId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(attachmentId)) {
    throw new Error("Invalid image attachment reference.");
  }

  const document = JSON.parse(await readFile(documentPath(projectPath), "utf8")) as Partial<ScatterDocument>;
  const node = document.nodes?.find((candidate) => candidate.id === nodeId && candidate.data.nodeKind === "image-reference");
  const attachment = node?.data.attachments?.find((candidate) => candidate.id === attachmentId && candidate.kind === "image");
  if (!attachment) throw new Error("The selected image is not attached to this project node.");

  let mimeType = attachment.mime as GeminiSupportedImageMime;
  if (!geminiSupportedImageMimes.includes(mimeType)) throw new Error("The selected image format is not supported by Gemini.");

  if (attachment.remoteUrl) {
    const temporary = await downloadRemoteMediaToTemp(attachment.remoteUrl, attachment.originalName, geminiMaxInlineImageBytes);
    try {
      if (temporary.mime) mimeType = temporary.mime as GeminiSupportedImageMime;
      if (!geminiSupportedImageMimes.includes(mimeType)) throw new Error("The selected image format is not supported by Gemini.");
      const bytes = await readFile(temporary.path);
      if (bytes.length === 0 || bytes.length > geminiMaxInlineImageBytes) throw new Error("The selected image exceeds the Gemini size limit.");
      return { bytes, mimeType };
    } finally {
      await temporary.cleanup().catch(() => undefined);
    }
  }

  const projectRoot = path.resolve(projectPath);
  if (attachment.externalPath) {
    if (!isAllowedLinkedMediaPath(attachment.storedPath)) throw new Error("The linked image file is unavailable or unsafe.");
    const linkedMetadata = await lstat(attachment.storedPath);
    if (linkedMetadata.isSymbolicLink() || !linkedMetadata.isFile()) throw new Error("The selected image must be a regular file.");
    if (linkedMetadata.size <= 0 || linkedMetadata.size > geminiMaxInlineImageBytes) {
      throw new Error("The selected image exceeds the Gemini size limit.");
    }
    return { bytes: await readFile(attachment.storedPath), mimeType };
  }
  const scatterRoot = path.resolve(scatterPath(projectRoot));
  const assetsRoot = path.resolve(assetsPath(projectRoot));
  const expectedAssetsRoot = path.join(scatterRoot, assetsDirName);
  if (assetsRoot !== expectedAssetsRoot) throw new Error("Invalid project asset directory.");

  // `.scatter/assets` is intentionally flat. Requiring a direct child blocks
  // traversal and avoids following an intermediate symlink supplied by a
  // hand-edited project document.
  const imagePath = path.resolve(projectRoot, attachment.relativePath);
  if (path.dirname(imagePath) !== assetsRoot || !imagePath.startsWith(`${assetsRoot}${path.sep}`)) {
    throw new Error("The selected image path is outside project assets.");
  }

  const scatterMetadata = await lstat(scatterRoot);
  const assetsMetadata = await lstat(assetsRoot);
  const imageMetadata = await lstat(imagePath);
  if (scatterMetadata.isSymbolicLink() || !scatterMetadata.isDirectory()
    || assetsMetadata.isSymbolicLink() || !assetsMetadata.isDirectory()
    || imageMetadata.isSymbolicLink() || !imageMetadata.isFile()) {
    throw new Error("The selected image must be a regular file in project assets.");
  }
  if (imageMetadata.size <= 0 || imageMetadata.size > geminiMaxInlineImageBytes) {
    throw new Error("The selected image exceeds the Gemini size limit.");
  }

  return { bytes: await readFile(imagePath), mimeType };
}

export async function preparePromptOutputFile(projectPath: string, nodeId: string): Promise<string> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  const directory = promptOutputDirectory(projectPath);
  const filePath = promptOutputFilePath(projectPath, nodeId);
  await mkdir(directory, { recursive: true });
  await rm(filePath, { force: true });
  return filePath;
}

export async function readPromptOutputFile(projectPath: string, nodeId: string): Promise<PromptOutputFile | null> {
  if (!isProjectRootAvailable(projectPath)) throw new Error("The Scatter project folder is unavailable.");
  const filePath = promptOutputFilePath(projectPath, nodeId);
  try {
    const metadata = await lstat(filePath);
    if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error("Prompt output must be a regular file.");
    if (metadata.size > 1024 * 1024) throw new Error("Prompt output is larger than the 1 MB limit.");
    return {
      content: await readFile(filePath, "utf8"),
      modifiedAt: metadata.mtimeMs
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function sanitizeBaseName(name: string): string {
  return name
    .replace(/[^\w.\- ()\u4e00-\u9fa5]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "attachment";
}

function extensionFor(input: AttachmentInput): string {
  const fromName = path.extname(input.name);
  if (fromName) return fromName;
  if (input.mime?.includes("png")) return ".png";
  if (input.mime?.includes("jpeg") || input.mime?.includes("jpg")) return ".jpg";
  if (input.mime?.includes("webp")) return ".webp";
  if (input.mime?.includes("gif")) return ".gif";
  if (input.mime?.includes("pdf")) return ".pdf";
  if (input.mime?.includes("markdown")) return ".md";
  if (input.mime?.includes("text")) return ".txt";
  if (input.mime?.includes("mpeg")) return ".mp3";
  if (input.mime?.includes("wav")) return ".wav";
  if (input.mime?.includes("flac")) return ".flac";
  if (input.mime?.includes("ogg")) return ".ogg";
  if (input.mime?.includes("opus")) return ".opus";
  if (input.mime?.includes("aac")) return ".aac";
  if (input.mime?.includes("aiff")) return ".aiff";
  if (input.mime?.includes("x-ms-wma")) return ".wma";
  if (input.mime?.includes("audio/mp4")) return ".m4a";
  return ".bin";
}

function kindFor(input: AttachmentInput): "image" | "video" | "audio" | "file" {
  if (input.mime?.startsWith("image/")) return "image";
  const ext = extensionFor(input).toLowerCase();
  if (input.mime?.startsWith("video/") || [".mp4", ".mov", ".m4v", ".webm", ".avi", ".mkv"].includes(ext)) return "video";
  if (input.mime?.startsWith("audio/") || [".aac", ".aif", ".aiff", ".flac", ".m4a", ".mp3", ".oga", ".ogg", ".opus", ".wav", ".wma"].includes(ext)) return "audio";
  return [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"].includes(ext) ? "image" : "file";
}

async function withSecurityScopedAccess<T>(bookmark: string | undefined, action: () => Promise<T>): Promise<T> {
  let stopAccessing: (() => void) | undefined;
  if (bookmark && process.platform === "darwin" && process.mas) {
    const releaseSecurityScopedAccess = app.startAccessingSecurityScopedResource(bookmark);
    stopAccessing = () => releaseSecurityScopedAccess();
  }

  try {
    return await action();
  } finally {
    stopAccessing?.();
  }
}

async function saveAttachment(projectPath: string, input: AttachmentInput): Promise<Attachment> {
  if (input.path && input.linkToSource) {
    const storedPath = registerLinkedMediaPath(input.path);
    if (!storedPath) throw new Error("Dropped media must be a readable local file, not a symbolic link.");
    const kind = kindFor(input);
    if (kind !== "image" && kind !== "video" && kind !== "audio") throw new Error("Only image, video, and audio files can be linked from their original location.");
    const fileStat = await stat(storedPath);
    const attachment: Attachment = {
      id: randomUUID(),
      kind,
      source: input.source,
      originalName: input.name,
      storedPath,
      relativePath: "",
      fileUrl: attachmentFileUrl(storedPath),
      externalPath: true,
      mime: input.mime || "application/octet-stream",
      size: fileStat.size,
      createdAt: now()
    };
    return prepareBrowserPlayableVideo(projectPath, attachment);
  }

  await mkdir(assetsPath(projectPath), { recursive: true });
  const id = randomUUID();
  const ext = extensionFor(input);
  const base = sanitizeBaseName(path.basename(input.name, path.extname(input.name)));
  const fileName = `${id}-${base}${ext}`;
  const storedPath = path.join(assetsPath(projectPath), fileName);

  if (input.path) {
    const sourcePath = input.path;
    await withSecurityScopedAccess(input.bookmark, () => copyFile(sourcePath, storedPath));
  } else if (input.bytes) {
    await writeFile(storedPath, Buffer.from(input.bytes));
  } else {
    throw new Error("Attachment input must include a file path or bytes.");
  }

  const fileStat = await stat(storedPath);
  const relativePath = path.join(scatterDirName, assetsDirName, fileName);

  const attachment: Attachment = {
    id,
    kind: kindFor(input),
    source: input.source,
    originalName: input.name,
    storedPath,
    relativePath,
    fileUrl: attachmentFileUrl(storedPath),
    mime: input.mime || "application/octet-stream",
    size: fileStat.size,
    ...(input.eagleItemId ? { eagleItemId: input.eagleItemId } : {}),
    ...(input.eagleLibraryName ? { eagleLibraryName: input.eagleLibraryName } : {}),
    ...(input.eagleTags?.length ? { eagleTags: [...input.eagleTags] } : {}),
    ...(input.eagleFolderIds?.length ? { eagleFolderIds: [...input.eagleFolderIds] } : {}),
    ...(input.eagleFolderNames?.length ? { eagleFolderNames: [...input.eagleFolderNames] } : {}),
    ...(input.eagleAnnotation ? { eagleAnnotation: input.eagleAnnotation } : {}),
    createdAt: now()
  };
  return prepareBrowserPlayableVideo(projectPath, attachment);
}

export async function saveAttachments(projectPath: string, inputs: AttachmentInput[]): Promise<Attachment[]> {
  const saved: Attachment[] = [];
  for (const input of inputs) {
    saved.push(await saveAttachment(projectPath, input));
  }
  return saved;
}

export async function copyAttachmentsToProject(projectPath: string, attachments: Attachment[]): Promise<Attachment[]> {
  const copied: Attachment[] = [];
  for (const attachment of attachments) {
    if (attachment.remoteUrl) {
      const remoteUrl = normalizeRemoteMediaUrl(attachment.remoteUrl);
      if (!remoteUrl) throw new Error(`Cannot paste invalid remote media: ${attachment.originalName}`);
      copied.push({ ...attachment, storedPath: remoteUrl, relativePath: "", fileUrl: remoteUrl, remoteUrl });
      continue;
    }
    if (attachment.externalPath) {
      const storedPath = registerLinkedMediaPath(attachment.storedPath);
      if (!storedPath) throw new Error(`Cannot paste missing linked media: ${attachment.originalName}`);
      copied.push({ ...attachment, storedPath, relativePath: "", fileUrl: attachmentFileUrl(storedPath), externalPath: true });
      continue;
    }
    copied.push(await saveAttachment(projectPath, {
      name: attachment.originalName,
      mime: attachment.mime,
      source: attachment.source,
      path: attachment.storedPath,
      eagleItemId: attachment.eagleItemId,
      eagleLibraryName: attachment.eagleLibraryName,
      eagleTags: attachment.eagleTags,
      eagleFolderIds: attachment.eagleFolderIds,
      eagleFolderNames: attachment.eagleFolderNames,
      eagleAnnotation: attachment.eagleAnnotation
    }));
  }
  return copied;
}

export async function exportProjectAttachment(projectPath: string, relativePath: string, originalName: string, remoteUrl?: string, storedPath?: string, externalPath = false): Promise<boolean> {
  const safeName = path.basename(originalName)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim() || "media";
  let sourcePath = "";
  let temporary: Awaited<ReturnType<typeof downloadRemoteMediaToTemp>> | null = null;
  if (remoteUrl) {
    temporary = await downloadRemoteMediaToTemp(remoteUrl, safeName);
    sourcePath = temporary.path;
  } else if (externalPath && storedPath && isAllowedLinkedMediaPath(storedPath)) {
    const metadata = await lstat(storedPath);
    if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error("素材文件不可用。");
    sourcePath = realpathSync(storedPath);
  } else {
    const projectRoot = await realpath(path.resolve(projectPath));
    const assetsRoot = await realpath(path.join(projectRoot, scatterDirName, assetsDirName));
    const requestedPath = path.resolve(projectRoot, relativePath);
    const metadata = await lstat(requestedPath);
    if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error("素材文件不可用。");
    sourcePath = await realpath(requestedPath);
    const relativeSource = path.relative(assetsRoot, sourcePath);
    if (!relativeSource || relativeSource === ".." || relativeSource.startsWith(`..${path.sep}`) || path.isAbsolute(relativeSource)) {
      throw new Error("只能导出当前 Scatter 项目资产库中的素材。");
    }
  }
  const extension = path.extname(sourcePath).replace(/^\./, "").toLowerCase();
  const defaultName = path.extname(safeName) ? safeName : `${safeName}.${extension || "bin"}`;
  try {
    const result = await dialog.showSaveDialog({
      title: "保存媒体文件",
      defaultPath: path.join(app.getPath("downloads"), defaultName),
      ...(extension ? { filters: [{ name: extension.toUpperCase(), extensions: [extension] }] } : {})
    });
    if (result.canceled || !result.filePath) return false;
    await copyFile(sourcePath, result.filePath);
    return true;
  } finally {
    await temporary?.cleanup().catch(() => undefined);
  }
}

export async function saveClipboardImage(projectPath: string): Promise<Attachment | null> {
  const image = clipboard.readImage();
  if (image.isEmpty()) return null;
  const png = image.toPNG();
  if (png.length === 0) return null;
  const bytes = new ArrayBuffer(png.byteLength);
  new Uint8Array(bytes).set(png);
  return saveAttachment(projectPath, {
    name: `clipboard-image-${Date.now()}.png`,
    mime: "image/png",
    source: "clipboard",
    bytes
  });
}

export async function copyImageToClipboard(projectPath: string, relativePath: string, storedPath?: string, remoteUrl?: string): Promise<boolean> {
  if (remoteUrl) {
    const safeUrl = normalizeRemoteMediaUrl(remoteUrl);
    if (!safeUrl) return false;
    try {
      const response = await fetch(safeUrl, { signal: AbortSignal.timeout(60_000), redirect: "follow" });
      if (!response.ok || !response.body || !normalizeRemoteMediaUrl(response.url || safeUrl)) return false;
      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > 50 * 1024 * 1024) return false;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length === 0 || bytes.length > 50 * 1024 * 1024) return false;
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return false;
      clipboard.writeImage(image);
      return true;
    } catch {
      return false;
    }
  }
  const projectRoot = path.resolve(projectPath);
  const assetsRoot = path.resolve(projectRoot, scatterDirName, assetsDirName);
  const candidates = [
    relativePath ? path.resolve(projectRoot, relativePath) : "",
    storedPath && path.isAbsolute(storedPath) ? path.resolve(storedPath) : ""
  ];

  for (const imagePath of candidates) {
    if (!imagePath || !existsSync(imagePath)) continue;
    try {
      const metadata = lstatSync(imagePath);
      if (!metadata.isFile() || metadata.isSymbolicLink()) continue;
      const inProjectAssets = path.dirname(imagePath) === assetsRoot;
      if (!inProjectAssets && !isAllowedLinkedMediaPath(imagePath)) continue;
      const image = nativeImage.createFromPath(imagePath);
      if (image.isEmpty()) continue;
      clipboard.writeImage(image);
      return true;
    } catch {
      // Try the other known project-asset path if this one is unavailable.
    }
  }
  return false;
}

export async function getClipboardFilePaths(): Promise<string[]> {
  const candidates = new Set<string>();
  const formats = clipboard.availableFormats();

  for (const format of ["public.file-url", "text/uri-list"]) {
    if (!formats.includes(format)) continue;
    const raw = clipboard.read(format);
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      if (trimmed.startsWith("file://")) {
        try {
          candidates.add(decodeURIComponent(new URL(trimmed).pathname));
        } catch {
          // Ignore malformed clipboard URL entries.
        }
      }
    }
  }

  return [...candidates].filter((filePath) => existsSync(filePath));
}

export async function saveClipboardFiles(projectPath: string): Promise<Attachment[]> {
  const paths = await getClipboardFilePaths();
  return saveAttachments(
    projectPath,
    paths.map((filePath) => ({
      name: path.basename(filePath),
      path: filePath,
      source: "paste"
    }))
  );
}

export function createEmptyNativeImage(): Electron.NativeImage {
  return nativeImage.createEmpty();
}
