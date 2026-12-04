import { app, BrowserWindow, ipcMain, nativeImage, nativeTheme, protocol, shell, type BrowserWindowConstructorOptions } from "electron";
import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import { stat as statFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  chooseAttachments,
  chooseProject,
  assertProjectExecutionAllowed,
  getRecentProjects,
  openKnownProject,
  createCanvas,
  createStandaloneCanvas,
  reorderRecentProjects,
  reorderCanvases,
  removeRecentProject,
  renameProject,
  renameCanvas,
  moveCanvas,
  deleteCanvas,
  preparePromptOutputFile,
  readGeminiImageAttachment,
  readPromptOutputFile,
  saveAttachments,
  copyAttachmentsToProject,
  saveClipboardFiles,
  saveClipboardImage,
  copyImageToClipboard,
  exportProjectAttachment,
  openRemoteMediaUrl,
  createRemoteMediaAttachment,
  saveDocument,
  persistViggleRunJournalToCanvas,
  listHistoryVersions,
  getHistoryVersion,
  createAutosaveHistoryVersion,
  createNamedHistoryVersion,
  restoreHistoryVersion,
  isAllowedLinkedMediaPath
} from "./projectStore";
import { getAchievements, recordUsageToday, unlockAchievement } from "./achievementStore";
import { createEagleFolder, getEagleBridgeStatus, getEagleFolders, importEagleSelectedAssets, openEagleSelection, saveMediaToEagle } from "./eagleBridge";
import {
  closeAccessibilityPermissionGuide,
  type AccessibilityGuideAppearance,
  getAccessibilityPermissionStatus,
  openAccessibilityPermissionGuide,
  openAccessibilitySettings,
  requestAccessibilityPermission,
  resetAccessibilityPermission
} from "./accessibilityPermission";
import { runAssistant } from "./assistantBridge";
import { getDepthModelStatus, runDepthConversion } from "./depthConversion";
import { extractVideoFirstFrame } from "./videoFrameExtraction";
import { extractVideoAudio } from "./audioExtraction";
import { runVideoProcessing, stripVideoAudio } from "./videoProcessing";
import { cancelTimelineExport, getTimelineMediaInfo, runTimelineExport } from "./timelineMedia";
import {
  clearGeminiApiKey,
  getGeminiApiKeyStatus,
  getSettings,
  readGeminiApiKey,
  saveSettings,
  setGeminiApiKey,
  clearViggleApiKey,
  getViggleApiKeyStatus,
  setViggleApiKey
} from "./settingsStore";
import {
  geminiDefaultVisionModel,
  geminiMaxPromptChars,
  type GeminiImageUnderstandingErrorCode,
  type GeminiImageUnderstandingRequest,
  type GeminiImageUnderstandingResult,
  type GeminiSupportedImageMime
} from "../shared/types";
import { getPixverseAuthStatus, switchPixverseAccount } from "./pixverseAuth";
import { getPixverseCreateCapabilities, runPixverseGeneration } from "./pixverseGeneration";
import { listSkills } from "./skillCatalog";
import { clearModelProviderApiKey, getModelCallCatalog, getModelProviderKeyStatus, runModelCall, setModelProviderApiKey } from "./modelCall";
import { getViggleCredits, runViggleRemake } from "./viggleRemake";
import { requestStopViggleSwapDemo, runViggleImageGeneration, runViggleSwapDemoStage } from "./viggleSwapDemo";
import { deleteVigglePreset, listVigglePresets, renameVigglePreset, saveVigglePreset } from "./vigglePresets";
import { registerUpdateIpc, startAutomaticUpdateCheck } from "./updateService";
import { clearGitHubGistToken, createGitHubCanvasShare, fetchSharedCanvas, getGitHubGistTokenStatus, setGitHubGistToken } from "./githubCanvasShare";
import { replaceVideoFirstFrame } from "./videoFirstFrameReplace";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl } from "./remoteMedia";
import { deleteCanvasGroupToolboxTemplate, listCanvasGroupToolbox, loadCanvasGroupToolboxTemplate, renameCanvasGroupToolboxTemplate, saveCanvasGroupToolboxTemplate } from "./canvasGroupToolbox";
import type { AppSettings, AssistantRunInput, Attachment, AttachmentInput, AudioExtractionRequest, DepthConversionRequest, LanguagePreference, PixverseCreateMode, PixverseGenerationRequest, ScatterDocument, StripVideoAudioRequest, TimelineExportRequest, TimelineMediaInfoRequest, VideoFirstFrameReplaceRequest, VideoFrameExtractionRequest, VideoProcessingRequest, ViggleDurableRunRecord, VigglePresetInput, ViggleRemakeRequest, ViggleSwapDemoRequest, ViggleSwapDemoStopRequest, ViggleImageGenerationRequest } from "../shared/types";
import { beginViggleRun, failViggleRunBeforeDispatch, finishViggleRun, redactViggleSnapshot, removeViggleRun, updateViggleRunProgress } from "./viggleRunJournal";
import { removePixverseRun } from "./pixverseRunJournal";
import { adoptLegacyViggleRuns, resumePendingViggleRuns } from "./viggleRecovery";

const SPLASH_MIN_DURATION_MS = 5000;

protocol.registerSchemesAsPrivileged([
  {
    scheme: "scatter-asset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true
    }
  }
]);

if (process.env.SCATTER_USER_DATA_DIR) {
  app.setPath("userData", process.env.SCATTER_USER_DATA_DIR);
} else if (!app.isPackaged) {
  // Keep the development client isolated from the installed Scatter client.
  // Both otherwise resolve to the same userData directory and can appear as duplicate windows.
  app.setPath("userData", path.join(app.getPath("userData"), "dev"));
}

if (process.platform === "win32") {
  app.setAppUserModelId("com.scatter.desktop");
}

function isScatterAssetPath(filePath: string): boolean {
  return filePath.includes(`${path.sep}.scatter${path.sep}assets${path.sep}`);
}

function registerAssetProtocol(): void {
  protocol.handle("scatter-asset", async (request) => {
    const url = new URL(request.url);
    const token = url.pathname.slice(1);
    const filePath = Buffer.from(token, "base64url").toString("utf8");

    if (!isScatterAssetPath(filePath) && !isAllowedLinkedMediaPath(filePath)) {
      return new Response("Forbidden", { status: 403 });
    }

    try {
      const fileStat = await statFile(filePath);
      const range = request.headers.get("range");
      let start = 0;
      let end = fileStat.size - 1;
      let status = 200;
      const headers = new Headers({
        "Accept-Ranges": "bytes",
        "Content-Length": String(fileStat.size),
        "Content-Type": mimeTypeForPath(filePath)
      });

      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
        if (match) {
          if (match[1]) start = Number(match[1]);
          if (match[2]) end = Number(match[2]);
          if (!match[1] && match[2]) {
            const suffixLength = Number(match[2]);
            start = Math.max(0, fileStat.size - suffixLength);
          }
          if (start <= end && start >= 0 && end < fileStat.size) {
            status = 206;
            headers.set("Content-Length", String(end - start + 1));
            headers.set("Content-Range", `bytes ${start}-${end}/${fileStat.size}`);
          } else {
            return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${fileStat.size}` } });
          }
        }
      }

      const stream = createReadStream(filePath, { start, end });
      return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

function mimeTypeForPath(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  return ({
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".avi": "video/x-msvideo",
    ".mkv": "video/x-matroska",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml"
  } as Record<string, string>)[extension] || "application/octet-stream";
}

function rendererUrl(query?: Record<string, string>): string | null {
  if (!process.env.ELECTRON_RENDERER_URL) return null;

  const url = new URL(process.env.ELECTRON_RENDERER_URL);
  Object.entries(query ?? {}).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });
  return url.toString();
}

function loadRenderer(window: BrowserWindow, query?: Record<string, string>): void {
  const rendererQuery = { platform: process.platform, ...(query ?? {}) };
  const devUrl = rendererUrl(rendererQuery);
  if (devUrl) {
    void window.loadURL(devUrl);
    return;
  }

  void window.loadFile(path.join(__dirname, "../renderer/index.html"), { query: rendererQuery });
}

function appIconPath(): string {
  const candidates = [
    path.join(process.cwd(), "resources", "app-icon.png"),
    path.join(app.getAppPath(), "resources", "app-icon.png"),
    path.join(process.resourcesPath, "app-icon.png"),
    path.join(process.resourcesPath, "resources", "app-icon.png")
  ];

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0];
}

function setAppIcon(iconPath: string): void {
  if (process.platform !== "darwin" || !existsSync(iconPath)) return;
  app.dock?.setIcon(nativeImage.createFromPath(iconPath));
}

async function accessibilityGuideOptions(): Promise<{
  appearance: AccessibilityGuideAppearance;
  language: LanguagePreference;
}> {
  const settings = await getSettings();
  return {
    appearance: settings.themePreference,
    language: settings.language
  };
}

function preloadScriptPath(): string {
  const candidates = [
    path.join(__dirname, "../preload/index.mjs"),
    path.join(__dirname, "../preload/index.js")
  ];

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0];
}

function solidWindowBackgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? "#151515" : "#FFFFFF";
}

function windowVisualOptions(): Pick<
  BrowserWindowConstructorOptions,
  "backgroundColor" | "transparent" | "vibrancy" | "visualEffectState"
> {
  if (process.platform === "win32") {
    return {
      transparent: false,
      backgroundColor: solidWindowBackgroundColor()
    };
  }

  return {
    transparent: true,
    backgroundColor: "#00000000",
    vibrancy: "fullscreen-ui",
    visualEffectState: "active"
  };
}

function createSplashWindow(iconPath: string): BrowserWindow {
  const splashWindow = new BrowserWindow({
    width: 936,
    height: 528,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    ...windowVisualOptions(),
    icon: iconPath,
    title: "Scatter",
    webPreferences: {
      preload: preloadScriptPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  splashWindow.once("ready-to-show", () => {
    if (!splashWindow.isDestroyed()) {
      splashWindow.show();
    }
  });

  loadRenderer(splashWindow, { window: "splash", version: app.getVersion() });
  return splashWindow;
}

function createWindow(showWhenReady = false, iconPath = appIconPath()): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    show: false,
    minWidth: 1040,
    minHeight: 720,
    title: "Scatter",
    ...windowVisualOptions(),
    icon: iconPath,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 20, y: 16 },
    webPreferences: {
      preload: preloadScriptPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (showWhenReady) {
    mainWindow.once("ready-to-show", () => {
      if (!mainWindow.isDestroyed()) {
        mainWindow.show();
      }
    });
  }

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;

    const isMacDevtoolsShortcut = process.platform === "darwin" && input.meta && input.alt && input.key.toLowerCase() === "i";
    const isWindowsDevtoolsShortcut =
      process.platform !== "darwin" && input.control && input.shift && input.key.toLowerCase() === "i";
    const isF12 = input.key === "F12";

    if (!isMacDevtoolsShortcut && !isWindowsDevtoolsShortcut && !isF12) return;

    event.preventDefault();
    if (mainWindow.webContents.isDevToolsOpened()) {
      mainWindow.webContents.closeDevTools();
    } else {
      mainWindow.webContents.openDevTools({ mode: "detach" });
    }
  });

  loadRenderer(mainWindow);
  return mainWindow;
}

function publishViggleRunRecord(record: ViggleDurableRunRecord): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send("scatter:viggle-run-recovery-update", record);
    }
  }
}

function startViggleRecovery(projectPath: string, canvasId?: string, document?: ScatterDocument): void {
  if (!canvasId) return;
  void (async () => {
    const adopted: ViggleDurableRunRecord[] = [];
    if (document) {
      await adoptLegacyViggleRuns(projectPath, document, canvasId, (record) => adopted.push(record));
      if (adopted.length) {
        await persistViggleRunJournalToCanvas(projectPath, canvasId).catch(() => undefined);
        adopted.forEach(publishViggleRunRecord);
      }
    }
    await resumePendingViggleRuns(projectPath, canvasId, (record) => {
      publishViggleRunRecord(record);
      void persistViggleRunJournalToCanvas(projectPath, canvasId).catch(() => undefined);
    });
  })().catch(() => undefined);
}

async function runTrackedViggleRemake(event: Electron.IpcMainInvokeEvent, request: ViggleRemakeRequest) {
  const tracking = request.tracking;
  if (tracking) await beginViggleRun(request.projectPath, tracking);
  let journalWrites = Promise.resolve();
  const result = await runViggleRemake(request, (progress) => {
    const enriched = tracking ? { ...progress, runId: tracking.runId } : progress;
    if (tracking) journalWrites = journalWrites.then(() => updateViggleRunProgress(request.projectPath, tracking, enriched)).then(() => undefined).catch(() => undefined);
    if (!event.sender.isDestroyed()) event.sender.send("scatter:viggle-progress", redactViggleSnapshot(enriched));
  });
  await journalWrites;
  let runRecord: ViggleDurableRunRecord | undefined;
  if (tracking) {
    try {
      runRecord = await finishViggleRun(request.projectPath, tracking, result);
      await persistViggleRunJournalToCanvas(request.projectPath, tracking.canvasId).catch(() => undefined);
      publishViggleRunRecord(runRecord);
    } catch {
      // The running entry and job id remain on disk so a later canvas open can re-query Viggle.
    }
  }
  return redactViggleSnapshot({ ...result, ...(runRecord ? { runRecord } : {}) });
}

async function runTrackedViggleSwapDemo(event: Electron.IpcMainInvokeEvent, request: ViggleSwapDemoRequest) {
  const tracking = request.tracking;
  if (tracking) await beginViggleRun(request.projectPath, tracking, request.stage);
  let journalWrites = Promise.resolve();
  const result = await runViggleSwapDemoStage(request, (progress) => {
    const enriched = tracking ? { ...progress, runId: tracking.runId } : progress;
    if (tracking) journalWrites = journalWrites.then(() => updateViggleRunProgress(request.projectPath, tracking, enriched, request.stage)).then(() => undefined).catch(() => undefined);
    if (!event.sender.isDestroyed()) event.sender.send("scatter:viggle-swap-demo-progress", redactViggleSnapshot(enriched));
  });
  await journalWrites;
  let runRecord: ViggleDurableRunRecord | undefined;
  if (tracking) {
    try {
      runRecord = await finishViggleRun(request.projectPath, tracking, result, request.stage);
      await persistViggleRunJournalToCanvas(request.projectPath, tracking.canvasId).catch(() => undefined);
      publishViggleRunRecord(runRecord);
    } catch {
      // Keep the last durable job status for the next launch-time recovery pass.
    }
  }
  return redactViggleSnapshot({ ...result, ...(runRecord ? { runRecord } : {}) });
}

async function runTrackedViggleImage(event: Electron.IpcMainInvokeEvent, request: ViggleImageGenerationRequest) {
  const tracking = request.tracking;
  if (tracking) await beginViggleRun(request.projectPath, tracking);
  let journalWrites = Promise.resolve();
  const result = await runViggleImageGeneration(request, (progress) => {
    const enriched = tracking ? { ...progress, runId: tracking.runId } : progress;
    if (tracking) journalWrites = journalWrites.then(() => updateViggleRunProgress(request.projectPath, tracking, enriched)).then(() => undefined).catch(() => undefined);
    if (!event.sender.isDestroyed()) event.sender.send("scatter:viggle-image-progress", redactViggleSnapshot(enriched));
  });
  await journalWrites;
  let runRecord: ViggleDurableRunRecord | undefined;
  if (tracking) {
    try {
      runRecord = await finishViggleRun(request.projectPath, tracking, result);
      await persistViggleRunJournalToCanvas(request.projectPath, tracking.canvasId).catch(() => undefined);
      publishViggleRunRecord(runRecord);
    } catch {
      // Keep the last durable job status for the next launch-time recovery pass.
    }
  }
  return redactViggleSnapshot({ ...result, ...(runRecord ? { runRecord } : {}) });
}

const geminiApiBaseUrl = "https://generativelanguage.googleapis.com/v1beta";
const geminiRequestTimeoutMs = 60_000;
/**
 * The model name is interpolated into the request path, so it is restricted to
 * the documented Gemini shape instead of accepting an arbitrary string.
 */
const geminiModelNamePattern = /^gemini-[a-zA-Z0-9._-]{1,64}$/;

function geminiFailure(error: GeminiImageUnderstandingErrorCode): GeminiImageUnderstandingResult {
  return { ok: false, error };
}

function geminiErrorFromStatus(status: number): GeminiImageUnderstandingErrorCode {
  if (status === 401 || status === 403) return "auth-failed";
  if (status === 404) return "model-unavailable";
  if (status === 429) return "rate-limited";
  if (status >= 500) return "service-error";
  return "request-failed";
}

const geminiRefIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Single-shot image understanding: a project attachment reference + prompt in,
 * text out.
 *
 * The renderer never sends or receives image bytes. `readGeminiImageAttachment`
 * resolves the file inside `.scatter/assets` in this process — validating the
 * owning node, the MIME type, the size ceiling and the path containment — and
 * the returned buffer is encoded to base64 here and handed straight to Gemini.
 * The API key is decrypted here and travels only in a request header, so it
 * cannot leak through a URL, an error message or a log line. Response bodies are
 * not read on failure because they can echo fragments of the request.
 */
async function analyzeImageWithGemini(
  request: GeminiImageUnderstandingRequest
): Promise<GeminiImageUnderstandingResult> {
  if (!request || typeof request !== "object") return geminiFailure("invalid-request");

  const projectPath = typeof request.projectPath === "string" ? request.projectPath.trim() : "";
  const nodeId = typeof request.nodeId === "string" ? request.nodeId.trim() : "";
  const attachmentId = typeof request.attachmentId === "string" ? request.attachmentId.trim() : "";
  if (!projectPath || !geminiRefIdPattern.test(nodeId) || !geminiRefIdPattern.test(attachmentId)) {
    return geminiFailure("invalid-request");
  }

  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt || prompt.length > geminiMaxPromptChars) return geminiFailure("invalid-request");

  const model =
    typeof request.model === "string" && request.model.trim()
      ? request.model.trim()
      : geminiDefaultVisionModel;
  if (!geminiModelNamePattern.test(model)) return geminiFailure("invalid-request");

  // Preview-only projects cannot dispatch any execution, same gate as runs.
  await assertProjectExecutionAllowed(projectPath);

  let image: { bytes: Buffer; mimeType: GeminiSupportedImageMime };
  try {
    image = await readGeminiImageAttachment(projectPath, nodeId, attachmentId);
  } catch {
    return geminiFailure("invalid-request");
  }

  let apiKey: string | null;
  try {
    apiKey = await readGeminiApiKey();
  } catch {
    return geminiFailure("encryption-unavailable");
  }
  if (!apiKey) return geminiFailure("key-not-configured");

  let base64Image = image.bytes.toString("base64");
  try {
    const response = await fetch(`${geminiApiBaseUrl}/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            // The official guidance is to place text before image parts.
            parts: [{ text: prompt }, { inlineData: { mimeType: image.mimeType, data: base64Image } }]
          }
        ]
      }),
      signal: AbortSignal.timeout(geminiRequestTimeoutMs)
    });

    if (!response.ok) return geminiFailure(geminiErrorFromStatus(response.status));

    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      modelVersion?: string;
    };

    const textParts: string[] = [];
    for (const part of payload.candidates?.[0]?.content?.parts ?? []) {
      // Reasoning traces are not part of the answer the caller asked for.
      if (typeof part.text === "string" && part.thought !== true) textParts.push(part.text);
    }

    const text = textParts.join("");
    if (!text.trim()) return geminiFailure("empty-response");
    return { ok: true, text, modelUsed: payload.modelVersion ?? model };
  } catch (error) {
    const errorName = (error as { name?: unknown } | null | undefined)?.name;
    if (errorName === "TimeoutError" || errorName === "AbortError") return geminiFailure("timeout");
    return geminiFailure("request-failed");
  } finally {
    // Drops the only in-memory copy of the encoded image; the underlying buffers
    // become garbage-collectable once this frame returns. Nothing is written to
    // disk and nothing is sent back to the renderer.
    base64Image = "";
  }
}

app.whenReady().then(async () => {
  const iconPath = appIconPath();
  setAppIcon(iconPath);
  await recordUsageToday().catch(() => undefined);
  registerAssetProtocol();
  ipcMain.handle("scatter:get-achievements", () => getAchievements());
  ipcMain.handle("scatter:get-settings", () => getSettings());
  ipcMain.handle("scatter:save-settings", (_event, settings: AppSettings) => saveSettings(settings));
  ipcMain.handle("scatter:github-token-status", () => getGitHubGistTokenStatus());
  ipcMain.handle("scatter:github-token-set", (_event, token: string) => setGitHubGistToken(token));
  ipcMain.handle("scatter:github-token-clear", () => clearGitHubGistToken());
  ipcMain.handle("scatter:github-canvas-share", (_event, document: ScatterDocument) => createGitHubCanvasShare(document));
  ipcMain.handle("scatter:github-canvas-import", async (_event, projectPath: string, link: string) => {
    try {
      const shared = await fetchSharedCanvas(link);
      const created = await createCanvas(projectPath);
      const importedDocument = {
        ...shared.document,
        canvasId: created.project.canvasId,
        updatedAt: new Date().toISOString()
      };
      const saved = await saveDocument(projectPath, importedDocument);
      const opened = await openKnownProject(projectPath, saved.canvasId);
      startViggleRecovery(projectPath, opened.project.canvasId, opened.document);
      return { ok: true, opened, omittedLocalMedia: shared.omittedLocalMedia };
    } catch (error) {
      const allowedErrors = new Set([
        "invalid-link", "not-found", "permission-denied", "rate-limited", "too-large", "invalid-canvas", "request-failed"
      ]);
      const message = error instanceof Error ? error.message : "request-failed";
      return { ok: false, omittedLocalMedia: 0, error: allowedErrors.has(message) ? message : "request-failed" };
    }
  });
  ipcMain.handle("scatter:pixverse-auth-status", () => getPixverseAuthStatus());
  ipcMain.handle("scatter:pixverse-switch-account", () => switchPixverseAccount());
  ipcMain.handle("scatter:pixverse-capabilities", async (_event, mode: PixverseCreateMode) => {
    if (mode !== "image" && mode !== "video" && mode !== "reference") return { error: "capabilities-failed" as const };
    try {
      const capabilities = await getPixverseCreateCapabilities(mode);
      return capabilities ? { capabilities } : { error: "cli-not-found" as const };
    } catch {
      return { error: "capabilities-failed" as const };
    }
  });
  ipcMain.handle("scatter:pixverse-generate", (event, request: PixverseGenerationRequest) => runPixverseGeneration(request, (progress) => {
    if (!event.sender.isDestroyed()) event.sender.send("scatter:pixverse-progress", progress);
  }));
  ipcMain.handle("scatter:viggle-key-status", () => getViggleApiKeyStatus());
  ipcMain.handle("scatter:viggle-key-set", (_event, key: string) => setViggleApiKey(key));
  ipcMain.handle("scatter:viggle-key-clear", () => clearViggleApiKey());
  ipcMain.handle("scatter:viggle-credits", () => getViggleCredits());
  ipcMain.handle("scatter:viggle-remake-run", (event, request: ViggleRemakeRequest) => runTrackedViggleRemake(event, request));
  ipcMain.handle("scatter:viggle-swap-demo-run", (event, request: ViggleSwapDemoRequest) => runTrackedViggleSwapDemo(event, request));
  ipcMain.handle("scatter:viggle-image-run", (event, request: ViggleImageGenerationRequest) => runTrackedViggleImage(event, request));
  ipcMain.handle("scatter:viggle-swap-demo-stop", (_event, request: ViggleSwapDemoStopRequest) => {
    requestStopViggleSwapDemo(request.projectPath, request.nodeId);
  });
  ipcMain.handle("scatter:history-list", (_event, projectPath: string, canvasId?: string) => listHistoryVersions(projectPath, canvasId));
  ipcMain.handle("scatter:history-get", (_event, projectPath: string, versionId: string, canvasId?: string) => getHistoryVersion(projectPath, versionId, canvasId));
  ipcMain.handle("scatter:history-autosave", (_event, projectPath: string, document: ScatterDocument) => createAutosaveHistoryVersion(projectPath, document));
  ipcMain.handle("scatter:history-create-named", (_event, projectPath: string, document: ScatterDocument, label: string) => createNamedHistoryVersion(projectPath, document, label));
  ipcMain.handle("scatter:history-restore", (_event, projectPath: string, versionId: string, canvasId?: string) => restoreHistoryVersion(projectPath, versionId, canvasId));
  ipcMain.handle("scatter:generation-run-delete", async (_event, projectPath: string, runId: string) => {
    await removeViggleRun(projectPath, runId);
    await removePixverseRun(projectPath, runId);
  });
  ipcMain.handle("scatter:canvas-group-toolbox-list", () => listCanvasGroupToolbox());
  ipcMain.handle("scatter:canvas-group-toolbox-save", (_event, input) => saveCanvasGroupToolboxTemplate(input));
  ipcMain.handle("scatter:canvas-group-toolbox-load", (_event, projectPath: string, id: string) => loadCanvasGroupToolboxTemplate(projectPath, id));
  ipcMain.handle("scatter:canvas-group-toolbox-rename", (_event, id: string, name: string) => renameCanvasGroupToolboxTemplate(id, name));
  ipcMain.handle("scatter:canvas-group-toolbox-delete", (_event, id: string) => deleteCanvasGroupToolboxTemplate(id));
  ipcMain.handle("scatter:viggle-presets-list", () => listVigglePresets());
  ipcMain.handle("scatter:viggle-presets-save", (_event, input: VigglePresetInput) => saveVigglePreset(input));
  ipcMain.handle("scatter:viggle-presets-rename", (_event, id: string, name: string) => renameVigglePreset(id, name));
  ipcMain.handle("scatter:viggle-presets-delete", (_event, id: string) => deleteVigglePreset(id));
  registerUpdateIpc();
  ipcMain.handle("scatter:accessibility:get-status", () => getAccessibilityPermissionStatus());
  ipcMain.handle("scatter:accessibility:request", () => requestAccessibilityPermission());
  ipcMain.handle("scatter:accessibility:open-settings", () => openAccessibilitySettings());
  ipcMain.handle("scatter:accessibility:open-guide", async () => {
    const options = await accessibilityGuideOptions();
    return openAccessibilityPermissionGuide(iconPath, options.appearance, options.language);
  });
  ipcMain.handle("scatter:accessibility:close-guide", () => closeAccessibilityPermissionGuide());
  ipcMain.handle("scatter:accessibility:reset-permission", () => resetAccessibilityPermission());
  ipcMain.handle("scatter:get-recent-projects", () => getRecentProjects());
  ipcMain.handle("scatter:remove-recent-project", (_event, projectPath: string) => removeRecentProject(projectPath));
  ipcMain.handle("scatter:reorder-recent-projects", (_event, projectPaths: string[]) => reorderRecentProjects(projectPaths));
  ipcMain.handle("scatter:rename-project", (_event, projectPath: string, name: string) => renameProject(projectPath, name));
  ipcMain.handle("scatter:rename-canvas", (_event, projectPath: string, canvasId: string, name: string) => renameCanvas(projectPath, canvasId, name));
  ipcMain.handle("scatter:reorder-canvases", (_event, projectPath: string, canvasIds: string[]) => reorderCanvases(projectPath, canvasIds));
  ipcMain.handle("scatter:move-canvas", (_event, projectPath: string, canvasId: string, targetProjectPath: string) => moveCanvas(projectPath, canvasId, targetProjectPath));
  ipcMain.handle("scatter:delete-canvas", (_event, projectPath: string, canvasId: string) => deleteCanvas(projectPath, canvasId));
  ipcMain.handle("scatter:create-project", () => chooseProject("create"));
  ipcMain.handle("scatter:open-project", async () => {
    const opened = await chooseProject("open");
    if (opened) startViggleRecovery(opened.project.path, opened.project.canvasId, opened.document);
    return opened;
  });
  ipcMain.handle("scatter:open-known-project", async (_event, projectPath: string, canvasId?: string) => {
    const opened = await openKnownProject(projectPath, canvasId);
    startViggleRecovery(projectPath, opened.project.canvasId, opened.document);
    return opened;
  });
  ipcMain.handle("scatter:create-canvas", (_event, projectPath: string) => createCanvas(projectPath));
  ipcMain.handle("scatter:create-standalone-canvas", () => createStandaloneCanvas());
  ipcMain.handle("scatter:list-skills", (_event, projectPath: string, forceRefresh?: boolean) => listSkills(projectPath, forceRefresh));
  ipcMain.handle("scatter:choose-attachments", (_event, projectPath: string) => chooseAttachments(projectPath));
  ipcMain.handle("scatter:save-document", (_event, projectPath: string, document: ScatterDocument) =>
    saveDocument(projectPath, document)
  );
  ipcMain.handle("scatter:prepare-prompt-output", (_event, projectPath: string, nodeId: string) =>
    preparePromptOutputFile(projectPath, nodeId)
  );
  ipcMain.handle("scatter:read-prompt-output", (_event, projectPath: string, nodeId: string) =>
    readPromptOutputFile(projectPath, nodeId)
  );
  ipcMain.handle("scatter:save-attachments", (_event, projectPath: string, inputs: AttachmentInput[]) =>
    saveAttachments(projectPath, inputs)
  );
  ipcMain.handle("scatter:copy-attachments-to-project", (_event, projectPath: string, attachments: Attachment[]) =>
    copyAttachmentsToProject(projectPath, attachments)
  );
  ipcMain.handle("scatter:export-attachment", (_event, projectPath: string, relativePath: string, originalName: string, remoteUrl?: string, storedPath?: string, externalPath = false) =>
    exportProjectAttachment(projectPath, relativePath, originalName, remoteUrl, storedPath, externalPath)
  );
  ipcMain.handle("scatter:open-remote-media", (_event, remoteUrl: string) => openRemoteMediaUrl(remoteUrl));
  ipcMain.handle("scatter:create-remote-media-attachment", (_event, remoteUrl: string) => createRemoteMediaAttachment(remoteUrl));
  ipcMain.handle("scatter:eagle-status", () => getEagleBridgeStatus());
  ipcMain.handle("scatter:eagle-folders", () => getEagleFolders());
  ipcMain.handle("scatter:eagle-create-folder", (_event, name: string, parentId?: string) => createEagleFolder(name, parentId));
  ipcMain.handle("scatter:eagle-open", () => openEagleSelection());
  ipcMain.handle("scatter:eagle-import-selected", (_event, projectPath: string) => importEagleSelectedAssets(projectPath));
  ipcMain.handle("scatter:eagle-save-media", (_event, request) => saveMediaToEagle(request));
  ipcMain.handle("scatter:save-clipboard-image", (_event, projectPath: string) => saveClipboardImage(projectPath));
  ipcMain.handle("scatter:save-clipboard-files", (_event, projectPath: string) => saveClipboardFiles(projectPath));
  ipcMain.handle("scatter:copy-image-to-clipboard", (_event, projectPath: string, relativePath: string, storedPath?: string, remoteUrl?: string) =>
    copyImageToClipboard(projectPath, relativePath, storedPath, remoteUrl)
  );
  ipcMain.handle("scatter:show-in-folder", (_event, targetPath: string) => shell.showItemInFolder(targetPath));
  ipcMain.handle("scatter:run-assistant", async (_event, input: AssistantRunInput) => {
    await assertProjectExecutionAllowed(input.projectPath);
    const result = await runAssistant(input);
    if (input.provider === "codex") {
      await unlockAchievement("codex-rookie").catch(() => undefined);
    }
    return result;
  });
  ipcMain.handle("scatter:get-depth-model-status", (_event, projectPath: string, model?: "small" | "base" | "large") => getDepthModelStatus(projectPath, model));
  ipcMain.handle("scatter:run-depth-conversion", async (event, input: DepthConversionRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return runDepthConversion(input, (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send("scatter:depth-progress", progress);
    });
  });
  ipcMain.handle("scatter:extract-video-first-frame", async (_event, input: VideoFrameExtractionRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return extractVideoFirstFrame(input);
  });
  ipcMain.handle("scatter:extract-video-audio", async (_event, input: AudioExtractionRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return extractVideoAudio(input);
  });
  ipcMain.handle("scatter:run-video-processing", async (_event, input: VideoProcessingRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return runVideoProcessing(input);
  });
  ipcMain.handle("scatter:strip-video-audio", async (_event, input: StripVideoAudioRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return stripVideoAudio(input);
  });
  ipcMain.handle("scatter:replace-video-first-frame", async (_event, input: VideoFirstFrameReplaceRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return replaceVideoFirstFrame(input);
  });
  ipcMain.handle("scatter:timeline-media-info", async (_event, input: TimelineMediaInfoRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return getTimelineMediaInfo(input.projectPath, input.attachment);
  });
  ipcMain.handle("scatter:timeline-export", async (event, input: TimelineExportRequest) => {
    await assertProjectExecutionAllowed(input.projectPath);
    return runTimelineExport(input, (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send("scatter:timeline-export-progress", progress);
    });
  });
  ipcMain.handle("scatter:timeline-export-cancel", (_event, requestId: string) => cancelTimelineExport(requestId));
  // The key never travels back down these channels: status carries presence
  // metadata only, and image understanding returns text plus an error code.
  ipcMain.handle("scatter:gemini-key-status", () => getGeminiApiKeyStatus());
  ipcMain.handle("scatter:gemini-key-set", (_event, key: string) => setGeminiApiKey(key));
  ipcMain.handle("scatter:gemini-key-clear", () => clearGeminiApiKey());
  ipcMain.handle("scatter:gemini-analyze-image", (_event, request: GeminiImageUnderstandingRequest) =>
    analyzeImageWithGemini(request)
  );
  ipcMain.handle("scatter:model-key-status", (_event, provider: "gemini" | "openai-compatible" | "anthropic") => getModelProviderKeyStatus(provider));
  ipcMain.handle("scatter:model-key-set", (_event, provider: "gemini" | "openai-compatible" | "anthropic", key: string) => setModelProviderApiKey(provider, key));
  ipcMain.handle("scatter:model-key-clear", (_event, provider: "gemini" | "openai-compatible" | "anthropic") => clearModelProviderApiKey(provider));
  ipcMain.handle("scatter:model-call-catalog", (_event, request) => getModelCallCatalog(request));
  ipcMain.handle("scatter:model-call-run", (_event, request) => runModelCall(request));

  const splashWindow = createSplashWindow(iconPath);
  const mainWindow = createWindow(false, iconPath);
  const splashDelay = new Promise((resolve) => {
    setTimeout(resolve, SPLASH_MIN_DURATION_MS);
  });
  const mainWindowReady = new Promise<void>((resolve) => {
    mainWindow.once("ready-to-show", () => resolve());
  });

  Promise.all([splashDelay, mainWindowReady]).then(() => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
      startAutomaticUpdateCheck();
    }
    if (!splashWindow.isDestroyed()) {
      splashWindow.close();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(true, iconPath);
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  closeAccessibilityPermissionGuide();
});
