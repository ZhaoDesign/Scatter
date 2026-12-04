import { contextBridge, ipcRenderer } from "electron";
import type {
  AccessibilityPermissionStatus,
  AchievementState,
  AppSettings,
  AudioExtractionRequest,
  AudioExtractionResult,
  AppUpdateState,
  AssistantRunInput,
  AssistantRunResult,
  Attachment,
  AttachmentInput,
  CanvasGroupToolboxSummary,
  CanvasGroupToolboxTemplate,
  DepthConversionResult,
  DepthConversionProgress,
  DepthConversionRequest,
  DepthModel,
  DepthModelStatus,
  VideoFrameExtractionRequest,
  VideoFrameExtractionResult,
  VideoFirstFrameReplaceRequest,
  VideoFirstFrameReplaceResult,
  VideoProcessingRequest,
  VideoProcessingResult,
  StripVideoAudioRequest,
  StripVideoAudioResult,
  TimelineExportProgress,
  TimelineExportRequest,
  TimelineExportResult,
  TimelineMediaInfo,
  TimelineMediaInfoRequest,
  EagleFolder,
  EagleBridgeStatus,
  EagleSaveRequest,
  GeminiApiKeyResult,
  GeminiApiKeyStatus,
  GeminiImageUnderstandingRequest,
  GeminiImageUnderstandingResult,
  GitHubCanvasImportResult,
  GitHubCanvasShareResult,
  OpenProjectResult,
  PromptOutputFile,
  PixverseAccountSwitchResult,
  PixverseAuthStatus,
  PixverseCapabilitiesResult,
  PixverseCreateMode,
  PixverseGenerationRequest,
  PixverseGenerationProgress,
  PixverseGenerationResult,
  ScatterDocument,
  ScatterProjectInfo,
  SaveCanvasGroupToolboxTemplateInput,
  HistoryVersion,
  HistoryVersionDetail,
  ViggleApiKeyResult,
  ViggleApiKeyStatus,
  ViggleCreditsResult,
  ViggleDurableRunRecord,
  VigglePreset,
  VigglePresetInput,
  ViggleRemakeRequest,
  ViggleRemakeProgress,
  ViggleRemakeResult,
  ViggleSwapDemoRequest,
  ViggleSwapDemoResult,
  ViggleSwapDemoProgress,
  ViggleSwapDemoStopRequest,
  ViggleImageGenerationRequest,
  ViggleImageGenerationResult,
  ViggleImageGenerationProgress,
  SkillCatalogItem,
  ModelCallApiProvider,
  ModelCallCatalogRequest,
  ModelCallCatalogResult,
  ModelCallRequest,
  ModelCallResult
} from "../shared/types";

const api = {
  getAchievements: (): Promise<AchievementState> => ipcRenderer.invoke("scatter:get-achievements"),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke("scatter:get-settings"),
  saveSettings: (settings: AppSettings): Promise<AppSettings> => ipcRenderer.invoke("scatter:save-settings", settings),
  getGitHubGistTokenStatus: (): Promise<GeminiApiKeyStatus> => ipcRenderer.invoke("scatter:github-token-status"),
  setGitHubGistToken: (token: string): Promise<GeminiApiKeyResult> => ipcRenderer.invoke("scatter:github-token-set", token),
  clearGitHubGistToken: (): Promise<GeminiApiKeyResult> => ipcRenderer.invoke("scatter:github-token-clear"),
  createGitHubCanvasShare: (document: ScatterDocument): Promise<GitHubCanvasShareResult> => ipcRenderer.invoke("scatter:github-canvas-share", document),
  importGitHubCanvas: (projectPath: string, link: string): Promise<GitHubCanvasImportResult> => ipcRenderer.invoke("scatter:github-canvas-import", projectPath, link),
  getPixverseAuthStatus: (): Promise<PixverseAuthStatus> => ipcRenderer.invoke("scatter:pixverse-auth-status"),
  getGeminiApiKeyStatus: (): Promise<GeminiApiKeyStatus> => ipcRenderer.invoke("scatter:gemini-key-status"),
  setGeminiApiKey: (key: string): Promise<GeminiApiKeyResult> =>
    ipcRenderer.invoke("scatter:gemini-key-set", key),
  clearGeminiApiKey: (): Promise<GeminiApiKeyResult> => ipcRenderer.invoke("scatter:gemini-key-clear"),
  analyzeGeminiImage: (request: GeminiImageUnderstandingRequest): Promise<GeminiImageUnderstandingResult> =>
    ipcRenderer.invoke("scatter:gemini-analyze-image", request),
  getModelProviderKeyStatus: (provider: ModelCallApiProvider): Promise<GeminiApiKeyStatus> => ipcRenderer.invoke("scatter:model-key-status", provider),
  setModelProviderApiKey: (provider: ModelCallApiProvider, key: string): Promise<GeminiApiKeyResult> => ipcRenderer.invoke("scatter:model-key-set", provider, key),
  clearModelProviderApiKey: (provider: ModelCallApiProvider): Promise<GeminiApiKeyResult> => ipcRenderer.invoke("scatter:model-key-clear", provider),
  getModelCallCatalog: (request: ModelCallCatalogRequest): Promise<ModelCallCatalogResult> => ipcRenderer.invoke("scatter:model-call-catalog", request),
  runModelCall: (request: ModelCallRequest): Promise<ModelCallResult> => ipcRenderer.invoke("scatter:model-call-run", request),
  switchPixverseAccount: (): Promise<PixverseAccountSwitchResult> => ipcRenderer.invoke("scatter:pixverse-switch-account"),
  getPixverseCapabilities: (mode: PixverseCreateMode): Promise<PixverseCapabilitiesResult> => ipcRenderer.invoke("scatter:pixverse-capabilities", mode),
  runPixverseGeneration: (request: PixverseGenerationRequest, onProgress?: (progress: PixverseGenerationProgress) => void): Promise<PixverseGenerationResult> => {
    const channel = "scatter:pixverse-progress";
    const wrappedListener = (_event: Electron.IpcRendererEvent, progress: PixverseGenerationProgress): void => {
      if (!request.nodeId || progress.nodeId === request.nodeId) onProgress?.(progress);
    };
    if (onProgress) ipcRenderer.on(channel, wrappedListener);
    return (ipcRenderer.invoke("scatter:pixverse-generate", request) as Promise<PixverseGenerationResult>)
      .finally(() => ipcRenderer.removeListener(channel, wrappedListener));
  },
  getViggleApiKeyStatus: (): Promise<ViggleApiKeyStatus> => ipcRenderer.invoke("scatter:viggle-key-status"),
  setViggleApiKey: (key: string): Promise<ViggleApiKeyResult> => ipcRenderer.invoke("scatter:viggle-key-set", key),
  clearViggleApiKey: (): Promise<ViggleApiKeyResult> => ipcRenderer.invoke("scatter:viggle-key-clear"),
  getViggleCredits: (): Promise<ViggleCreditsResult> => ipcRenderer.invoke("scatter:viggle-credits"),
  runViggleRemake: (request: ViggleRemakeRequest): Promise<ViggleRemakeResult> => ipcRenderer.invoke("scatter:viggle-remake-run", request),
  runViggleImageGeneration: (request: ViggleImageGenerationRequest): Promise<ViggleImageGenerationResult> => ipcRenderer.invoke("scatter:viggle-image-run", request),
  onViggleImageProgress: (listener: (progress: ViggleImageGenerationProgress) => void): (() => void) => {
    const channel = "scatter:viggle-image-progress";
    const wrappedListener = (_event: Electron.IpcRendererEvent, progress: ViggleImageGenerationProgress): void => listener(progress);
    ipcRenderer.on(channel, wrappedListener);
    return () => ipcRenderer.removeListener(channel, wrappedListener);
  },
  runViggleSwapDemoStage: (request: ViggleSwapDemoRequest): Promise<ViggleSwapDemoResult> => ipcRenderer.invoke("scatter:viggle-swap-demo-run", request),
  requestStopViggleSwapDemo: (request: ViggleSwapDemoStopRequest): Promise<void> => ipcRenderer.invoke("scatter:viggle-swap-demo-stop", request),
  onViggleSwapDemoProgress: (listener: (progress: ViggleSwapDemoProgress) => void): (() => void) => {
    const channel = "scatter:viggle-swap-demo-progress";
    const wrappedListener = (_event: Electron.IpcRendererEvent, progress: ViggleSwapDemoProgress): void => listener(progress);
    ipcRenderer.on(channel, wrappedListener);
    return () => ipcRenderer.removeListener(channel, wrappedListener);
  },
  onViggleProgress: (listener: (progress: ViggleRemakeProgress) => void): (() => void) => {
    const channel = "scatter:viggle-progress";
    const wrappedListener = (_event: Electron.IpcRendererEvent, progress: ViggleRemakeProgress): void => listener(progress);
    ipcRenderer.on(channel, wrappedListener);
    return () => ipcRenderer.removeListener(channel, wrappedListener);
  },
  onViggleRunRecoveryUpdate: (listener: (record: ViggleDurableRunRecord) => void): (() => void) => {
    const channel = "scatter:viggle-run-recovery-update";
    const wrappedListener = (_event: Electron.IpcRendererEvent, record: ViggleDurableRunRecord): void => listener(record);
    ipcRenderer.on(channel, wrappedListener);
    return () => ipcRenderer.removeListener(channel, wrappedListener);
  },
  listHistoryVersions: (projectPath: string, canvasId?: string): Promise<HistoryVersion[]> => ipcRenderer.invoke("scatter:history-list", projectPath, canvasId),
  getHistoryVersion: (projectPath: string, versionId: string, canvasId?: string): Promise<HistoryVersionDetail> => ipcRenderer.invoke("scatter:history-get", projectPath, versionId, canvasId),
  createAutosaveHistoryVersion: (projectPath: string, document: ScatterDocument): Promise<HistoryVersion | null> => ipcRenderer.invoke("scatter:history-autosave", projectPath, document),
  createNamedHistoryVersion: (projectPath: string, document: ScatterDocument, label: string): Promise<HistoryVersion> => ipcRenderer.invoke("scatter:history-create-named", projectPath, document, label),
  restoreHistoryVersion: (projectPath: string, versionId: string, canvasId?: string): Promise<ScatterDocument> => ipcRenderer.invoke("scatter:history-restore", projectPath, versionId, canvasId),
  deleteGenerationRunRecord: (projectPath: string, runId: string): Promise<void> => ipcRenderer.invoke("scatter:generation-run-delete", projectPath, runId),
  listCanvasGroupToolbox: (): Promise<CanvasGroupToolboxSummary[]> => ipcRenderer.invoke("scatter:canvas-group-toolbox-list"),
  saveCanvasGroupToolboxTemplate: (input: SaveCanvasGroupToolboxTemplateInput): Promise<CanvasGroupToolboxSummary[]> => ipcRenderer.invoke("scatter:canvas-group-toolbox-save", input),
  loadCanvasGroupToolboxTemplate: (projectPath: string, id: string): Promise<CanvasGroupToolboxTemplate | null> => ipcRenderer.invoke("scatter:canvas-group-toolbox-load", projectPath, id),
  renameCanvasGroupToolboxTemplate: (id: string, name: string): Promise<CanvasGroupToolboxSummary[]> => ipcRenderer.invoke("scatter:canvas-group-toolbox-rename", id, name),
  deleteCanvasGroupToolboxTemplate: (id: string): Promise<CanvasGroupToolboxSummary[]> => ipcRenderer.invoke("scatter:canvas-group-toolbox-delete", id),
  listVigglePresets: (): Promise<VigglePreset[]> => ipcRenderer.invoke("scatter:viggle-presets-list"),
  saveVigglePreset: (input: VigglePresetInput): Promise<VigglePreset[]> => ipcRenderer.invoke("scatter:viggle-presets-save", input),
  renameVigglePreset: (id: string, name: string): Promise<VigglePreset[]> => ipcRenderer.invoke("scatter:viggle-presets-rename", id, name),
  deleteVigglePreset: (id: string): Promise<VigglePreset[]> => ipcRenderer.invoke("scatter:viggle-presets-delete", id),
  updates: {
    getState: (): Promise<AppUpdateState> => ipcRenderer.invoke("scatter:updates:get-state"),
    check: (): Promise<AppUpdateState> => ipcRenderer.invoke("scatter:updates:check"),
    download: (): Promise<AppUpdateState> => ipcRenderer.invoke("scatter:updates:download"),
    install: (): Promise<AppUpdateState> => ipcRenderer.invoke("scatter:updates:install"),
    onStateChange: (listener: (state: AppUpdateState) => void): (() => void) => {
      const channel = "scatter:updates:state-changed";
      const wrappedListener = (_event: Electron.IpcRendererEvent, state: AppUpdateState): void => listener(state);
      ipcRenderer.on(channel, wrappedListener);
      return () => ipcRenderer.removeListener(channel, wrappedListener);
    }
  },
  accessibility: {
    getStatus: (): Promise<AccessibilityPermissionStatus> => ipcRenderer.invoke("scatter:accessibility:get-status"),
    request: (): Promise<AccessibilityPermissionStatus> => ipcRenderer.invoke("scatter:accessibility:request"),
    openSettings: (): Promise<void> => ipcRenderer.invoke("scatter:accessibility:open-settings"),
    openGuide: (): Promise<AccessibilityPermissionStatus> => ipcRenderer.invoke("scatter:accessibility:open-guide"),
    closeGuide: (): Promise<void> => ipcRenderer.invoke("scatter:accessibility:close-guide"),
    resetPermission: (): Promise<AccessibilityPermissionStatus> => ipcRenderer.invoke("scatter:accessibility:reset-permission")
  },
  getRecentProjects: (): Promise<ScatterProjectInfo[]> => ipcRenderer.invoke("scatter:get-recent-projects"),
  removeRecentProject: (projectPath: string): Promise<ScatterProjectInfo[]> =>
    ipcRenderer.invoke("scatter:remove-recent-project", projectPath),
  renameProject: (projectPath: string, name: string): Promise<ScatterProjectInfo[]> =>
    ipcRenderer.invoke("scatter:rename-project", projectPath, name),
  renameCanvas: (projectPath: string, canvasId: string, name: string): Promise<ScatterProjectInfo[]> =>
    ipcRenderer.invoke("scatter:rename-canvas", projectPath, canvasId, name),
  reorderCanvases: (projectPath: string, canvasIds: string[]): Promise<ScatterProjectInfo[]> =>
    ipcRenderer.invoke("scatter:reorder-canvases", projectPath, canvasIds),
  moveCanvas: (projectPath: string, canvasId: string, targetProjectPath: string): Promise<OpenProjectResult> =>
    ipcRenderer.invoke("scatter:move-canvas", projectPath, canvasId, targetProjectPath),
  deleteCanvas: (projectPath: string, canvasId: string): Promise<ScatterProjectInfo[]> =>
    ipcRenderer.invoke("scatter:delete-canvas", projectPath, canvasId),
  reorderRecentProjects: (projectPaths: string[]): Promise<ScatterProjectInfo[]> =>
    ipcRenderer.invoke("scatter:reorder-recent-projects", projectPaths),
  createProject: (): Promise<OpenProjectResult | null> => ipcRenderer.invoke("scatter:create-project"),
  openProject: (): Promise<OpenProjectResult | null> => ipcRenderer.invoke("scatter:open-project"),
  openKnownProject: (projectPath: string, canvasId?: string): Promise<OpenProjectResult> =>
    ipcRenderer.invoke("scatter:open-known-project", projectPath, canvasId),
  createCanvas: (projectPath: string): Promise<OpenProjectResult> =>
    ipcRenderer.invoke("scatter:create-canvas", projectPath),
  createStandaloneCanvas: (): Promise<OpenProjectResult> => ipcRenderer.invoke("scatter:create-standalone-canvas"),
  createRemoteMediaAttachment: (remoteUrl: string): Promise<Attachment | null> => ipcRenderer.invoke("scatter:create-remote-media-attachment", remoteUrl),
  chooseAttachments: (projectPath: string): Promise<Attachment[]> => ipcRenderer.invoke("scatter:choose-attachments", projectPath),
  saveDocument: (projectPath: string, document: ScatterDocument): Promise<ScatterDocument> =>
    ipcRenderer.invoke("scatter:save-document", projectPath, document),
  preparePromptOutput: (projectPath: string, nodeId: string): Promise<string> =>
    ipcRenderer.invoke("scatter:prepare-prompt-output", projectPath, nodeId),
  readPromptOutput: (projectPath: string, nodeId: string): Promise<PromptOutputFile | null> =>
    ipcRenderer.invoke("scatter:read-prompt-output", projectPath, nodeId),
  saveAttachments: (projectPath: string, inputs: AttachmentInput[]): Promise<Attachment[]> =>
    ipcRenderer.invoke("scatter:save-attachments", projectPath, inputs),
  copyAttachmentsToProject: (projectPath: string, attachments: Attachment[]): Promise<Attachment[]> =>
    ipcRenderer.invoke("scatter:copy-attachments-to-project", projectPath, attachments),
  exportProjectAttachment: (projectPath: string, relativePath: string, originalName: string, remoteUrl?: string, storedPath?: string, externalPath?: boolean): Promise<boolean> =>
    ipcRenderer.invoke("scatter:export-attachment", projectPath, relativePath, originalName, remoteUrl, storedPath, externalPath),
  openRemoteMediaUrl: (remoteUrl: string): Promise<void> => ipcRenderer.invoke("scatter:open-remote-media", remoteUrl),
  getEagleBridgeStatus: (): Promise<EagleBridgeStatus> => ipcRenderer.invoke("scatter:eagle-status"),
  getEagleFolders: (): Promise<EagleFolder[]> => ipcRenderer.invoke("scatter:eagle-folders"),
  createEagleFolder: (name: string, parentId?: string): Promise<EagleFolder> => ipcRenderer.invoke("scatter:eagle-create-folder", name, parentId),
  openEagleSelection: (): Promise<EagleBridgeStatus> => ipcRenderer.invoke("scatter:eagle-open"),
  importEagleSelectedAssets: (projectPath: string): Promise<Attachment[]> => ipcRenderer.invoke("scatter:eagle-import-selected", projectPath),
  saveMediaToEagle: (request: EagleSaveRequest): Promise<boolean> => ipcRenderer.invoke("scatter:eagle-save-media", request),
  saveClipboardImage: (projectPath: string): Promise<Attachment | null> =>
    ipcRenderer.invoke("scatter:save-clipboard-image", projectPath),
  copyImageToClipboard: (projectPath: string, relativePath: string, storedPath?: string, remoteUrl?: string): Promise<boolean> =>
    ipcRenderer.invoke("scatter:copy-image-to-clipboard", projectPath, relativePath, storedPath, remoteUrl),
  saveClipboardFiles: (projectPath: string): Promise<Attachment[]> =>
    ipcRenderer.invoke("scatter:save-clipboard-files", projectPath),
  showInFolder: (targetPath: string): Promise<void> => ipcRenderer.invoke("scatter:show-in-folder", targetPath),
  runAssistant: (input: AssistantRunInput): Promise<AssistantRunResult> => ipcRenderer.invoke("scatter:run-assistant", input),
  listSkills: (projectPath: string, forceRefresh = false): Promise<SkillCatalogItem[]> => ipcRenderer.invoke("scatter:list-skills", projectPath, forceRefresh),
  getDepthModelStatus: (projectPath: string, model?: DepthModel): Promise<DepthModelStatus> => ipcRenderer.invoke("scatter:get-depth-model-status", projectPath, model),
  runDepthConversion: (input: DepthConversionRequest): Promise<DepthConversionResult> => ipcRenderer.invoke("scatter:run-depth-conversion", input),
  extractVideoFirstFrame: (input: VideoFrameExtractionRequest): Promise<VideoFrameExtractionResult> => ipcRenderer.invoke("scatter:extract-video-first-frame", input),
  extractVideoAudio: (input: AudioExtractionRequest): Promise<AudioExtractionResult> => ipcRenderer.invoke("scatter:extract-video-audio", input),
  runVideoProcessing: (input: VideoProcessingRequest): Promise<VideoProcessingResult> => ipcRenderer.invoke("scatter:run-video-processing", input),
  stripVideoAudio: (input: StripVideoAudioRequest): Promise<StripVideoAudioResult> => ipcRenderer.invoke("scatter:strip-video-audio", input),
  replaceVideoFirstFrame: (input: VideoFirstFrameReplaceRequest): Promise<VideoFirstFrameReplaceResult> => ipcRenderer.invoke("scatter:replace-video-first-frame", input),
  getTimelineMediaInfo: (input: TimelineMediaInfoRequest): Promise<TimelineMediaInfo> => ipcRenderer.invoke("scatter:timeline-media-info", input),
  runTimelineExport: (input: TimelineExportRequest, onProgress?: (progress: TimelineExportProgress) => void): Promise<TimelineExportResult> => {
    const channel = "scatter:timeline-export-progress";
    const wrappedListener = (_event: Electron.IpcRendererEvent, progress: TimelineExportProgress): void => {
      if (progress.requestId === input.requestId) onProgress?.(progress);
    };
    if (onProgress) ipcRenderer.on(channel, wrappedListener);
    return (ipcRenderer.invoke("scatter:timeline-export", input) as Promise<TimelineExportResult>)
      .finally(() => ipcRenderer.removeListener(channel, wrappedListener));
  },
  cancelTimelineExport: (requestId: string): Promise<void> => ipcRenderer.invoke("scatter:timeline-export-cancel", requestId),
  onDepthProgress: (listener: (progress: DepthConversionProgress) => void): (() => void) => {
    const channel = "scatter:depth-progress";
    const wrappedListener = (_event: Electron.IpcRendererEvent, progress: DepthConversionProgress): void => listener(progress);
    ipcRenderer.on(channel, wrappedListener);
    return () => ipcRenderer.removeListener(channel, wrappedListener);
  }
};

contextBridge.exposeInMainWorld("scatter", api);

export type ScatterApi = typeof api;
