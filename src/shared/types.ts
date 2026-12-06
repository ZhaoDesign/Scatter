export type AttachmentKind = "image" | "video" | "audio" | "file";
export type AttachmentSource = "upload" | "drop" | "paste" | "clipboard" | "generated" | "eagle";
export type RunMode = "flow" | "node";
export type EffortLevel = "low" | "medium" | "high" | "xhigh";
export type LanguagePreference = "zh" | "en";
export type ThemePreference = "system" | "light" | "dark";
export type AssistantProvider = "codex" | "claude-cli";
export type ModelCallProvider = "codex" | "gemini" | "openai-compatible" | "anthropic";
export type ModelCallApiProvider = Exclude<ModelCallProvider, "codex">;
export type ModelCallReasoningEffort = "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
export type PixverseAuthAvailability = "available" | "missing" | "error";

export interface PixverseAuthStatus {
  availability: PixverseAuthAvailability;
  authenticated: boolean;
  /** Nickname only; tokens, email, and billing details are never exposed to the renderer. */
  accountLabel?: string;
}

export type PixverseAccountSwitchError =
  | "cli-not-found"
  | "status-failed"
  | "logout-failed"
  | "login-failed"
  | "login-incomplete";

export interface PixverseAccountSwitchResult {
  ok: boolean;
  status: PixverseAuthStatus;
  error?: PixverseAccountSwitchError;
}

export type PixverseCreateMode = "image" | "video" | "reference";
export type PixverseCapabilityValue = string | number | boolean;

export interface PixverseParameterCapability {
  supported?: boolean;
  flag?: string;
  type?: "boolean" | "integer" | "string" | "text" | "media" | "media_list";
  required?: boolean;
  enum?: PixverseCapabilityValue[];
  default?: PixverseCapabilityValue;
  min?: number;
  max?: number;
  max_count?: number;
  unit?: string;
  description?: string;
}

export interface PixverseModelCapability {
  id: string;
  displayName: string;
  default?: boolean;
  /** CLI 提供的模型说明（有才显示；没有不编）。 */
  description?: string;
  parameters: Record<string, PixverseParameterCapability>;
}

export interface PixverseCreateCapabilities {
  mode: PixverseCreateMode;
  defaultModel: string;
  parameters: Record<string, PixverseParameterCapability>;
  models: PixverseModelCapability[];
}

export interface PixverseCapabilitiesResult {
  capabilities?: PixverseCreateCapabilities;
  error?: "cli-not-found" | "capabilities-failed";
}

export type PixverseGenerationParameter = PixverseCapabilityValue;

export type VideoGenerationReferenceRole = "reference-image" | "reference-video" | "reference-audio" | "driving-video" | "character-image";

export interface VideoGenerationReferenceSnapshot {
  role: VideoGenerationReferenceRole;
  alias?: string;
  purpose?: string;
  order?: number;
  /** Stable graph reference used to restore this exact asset into the source node. */
  sourceNodeId?: string;
  sourceTitle: string;
  /** Full attachment metadata keeps the original project asset address for retry. */
  attachment: Attachment;
}

export interface VideoGenerationSnapshot {
  provider: "pixverse-cli" | "viggle-remake" | "viggle-image";
  model?: string;
  mode: string;
  prompt: string;
  parameters: Record<string, PixverseCapabilityValue>;
  promptSourceNodeId?: string;
  promptSourceField?: "body" | "genericPromptText" | "modelOutputText" | "vigglePrompt" | "viggleImagePrompt";
  /** Materials passed to this exact run; undefined marks snapshots saved before material tracking existed. */
  references?: VideoGenerationReferenceSnapshot[];
  createdAt: string;
}

export interface PixverseGenerationRequest {
  projectPath: string;
  /** Used to route live progress back to the node that started this run. */
  nodeId?: string;
  /** Stable run key, also used as the PixVerse idempotency key across recovery. */
  runId?: string;
  canvasId?: string;
  runNumber?: number;
  outputTitle?: string;
  roundLabel?: string;
  generationSnapshot?: VideoGenerationSnapshot;
  mode: PixverseCreateMode;
  model: string;
  prompt: string;
  imagePaths: string[];
  videoPaths: string[];
  audioPaths?: string[];
  parameters: Record<string, PixverseGenerationParameter>;
  /** Re-fetch a submitted PixVerse task without creating a second paid task. */
  resumeTaskIds?: string[];
}

export type PixverseGenerationPhase = "preparing" | "submitting" | "waiting" | "collecting-results";

export interface PixverseTaskStatus {
  taskId: string;
  status: "queued" | "generating" | "completed" | "failed" | "unknown";
  statusCode?: number;
  /** Only populated when the PixVerse status response supplies a numeric percentage. */
  progress?: number;
}

export interface PixverseCompletedResult {
  taskId: string;
  index: number;
  attachment: Attachment;
}

/** Project-local durable state used to restore an in-flight PixVerse CLI run after a crash. */
export interface PixverseRunRecord {
  runId: string;
  nodeId: string;
  canvasId: string;
  mode: PixverseCreateMode;
  runNumber: number;
  outputTitle: string;
  roundLabel: string;
  status: "running" | "completed" | "failed" | "submission-unknown";
  phase?: PixverseGenerationPhase;
  taskIds: string[];
  taskStatuses: PixverseTaskStatus[];
  completedResults: PixverseCompletedResult[];
  generationSnapshot?: VideoGenerationSnapshot;
  error?: PixverseGenerationError;
  createdAt: string;
  updatedAt: string;
}

export interface PixverseGenerationProgress {
  nodeId?: string;
  phase: PixverseGenerationPhase;
  taskIds?: string[];
  completedCount?: number;
  totalCount?: number;
  taskStatuses?: PixverseTaskStatus[];
  runRecord?: PixverseRunRecord;
}

export type PixverseGenerationError =
  | "cli-not-found"
  | "capabilities-failed"
  | "not-authenticated"
  | "insufficient-credits"
  | "timeout"
  | "invalid-request"
  | "prompt-required"
  | "reference-required"
  | "generation-failed"
  | "download-failed"
  | "result-link-missing"
  | "generation-response-missing-id"
  | "reference-video-review-uncertain"
  | "reference-video-rejected";

export interface PixverseGenerationResult {
  ok: boolean;
  attachments: Attachment[];
  runRecord?: PixverseRunRecord;
  error?: PixverseGenerationError;
  /** IDs are returned on both success and post-submit failure for safe recovery. */
  taskIds?: string[];
}

/**
 * Gemini API surface. The API key is encrypted with Electron `safeStorage`
 * before it is persisted, and is never part of `AppSettings` / `settings.json`
 * or log output. The settings form holds the pasted value only transiently and
 * sends it once over the dedicated key-save IPC call; status and analysis
 * responses never expose it. The types below describe the renderer's controlled
 * view: key-presence metadata plus a one-shot image-understanding request/response.
 */
export type GeminiSupportedImageMime =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/heic"
  | "image/heif";

export const geminiSupportedImageMimes: readonly GeminiSupportedImageMime[] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif"
];

/**
 * Default model for image understanding. Gemini model names churn quickly and
 * get deprecated on a published schedule, so this stays a shared constant rather
 * than a persisted setting; each request may still override it.
 */
export const geminiDefaultVisionModel = "gemini-3.5-flash-lite";

/**
 * Inline requests are capped at 20 MB in total (prompt + media). Base64 inflates
 * bytes by roughly a third, so raw image bytes are limited below that ceiling.
 */
export const geminiMaxInlineImageBytes = 14 * 1024 * 1024;

/** Guard against accidental multi-megabyte prompts. */
export const geminiMaxPromptChars = 32_000;

/** Presence metadata only. The key itself is never exposed to the renderer. */
export interface GeminiApiKeyStatus {
  configured: boolean;
  /** False when the OS keystore is unavailable; storing a key then is refused. */
  encryptionAvailable: boolean;
  /** mtime of the encrypted file in ISO 8601. Absent when nothing is configured. */
  updatedAt?: string;
}

export type GeminiApiKeyErrorCode =
  | "encryption-unavailable"
  | "invalid-key"
  | "storage-failed"
  | "removal-failed";

export interface GeminiApiKeyResult {
  ok: boolean;
  status: GeminiApiKeyStatus;
  error?: GeminiApiKeyErrorCode;
}

/**
 * The renderer only ever names an attachment. Raw image bytes are read inside
 * the main process and are never sent to or returned from the renderer.
 */
export interface GeminiImageUnderstandingRequest {
  projectPath: string;
  /** The `image-reference` node that owns the attachment. */
  nodeId: string;
  /** Identifies the image within that node; the main process resolves the file. */
  attachmentId: string;
  prompt: string;
  /** Optional override; defaults to `geminiDefaultVisionModel`. */
  model?: string;
}

/** Error codes only: the main process never forwards response bodies or the key. */
export type GeminiImageUnderstandingErrorCode =
  | "key-not-configured"
  | "encryption-unavailable"
  | "invalid-request"
  | "model-unavailable"
  | "auth-failed"
  | "rate-limited"
  | "service-error"
  | "timeout"
  | "empty-response"
  | "request-failed";

export interface GeminiImageUnderstandingResult {
  ok: boolean;
  text?: string;
  modelUsed?: string;
  error?: GeminiImageUnderstandingErrorCode;
}

export interface ModelCallModelOption {
  id: string;
  displayName: string;
  reasoningEfforts?: ModelCallReasoningEffort[];
}

export interface ModelCallCatalogRequest {
  provider: ModelCallProvider;
  baseUrl?: string;
}

export interface ModelCallCatalogResult {
  models: ModelCallModelOption[];
  error?: "key-not-configured" | "bridge-unavailable" | "invalid-base-url" | "request-failed";
}

export interface ModelCallRequest {
  projectPath: string;
  nodeId: string;
  provider: ModelCallProvider;
  model: string;
  effort?: ModelCallReasoningEffort;
  planMode?: boolean;
  baseUrl?: string;
  prompt: string;
  skills?: string[];
  images?: Array<{ nodeId: string; attachmentId: string }>;
}

export interface ModelCallResult {
  ok: boolean;
  text?: string;
  modelUsed?: string;
  error?: "key-not-configured" | "encryption-unavailable" | "invalid-request" | "auth-failed" | "rate-limited" | "model-unavailable" | "timeout" | "service-error" | "empty-response" | "request-failed" | "bridge-unavailable";
  /** Safe, key-redacted provider detail for diagnosing a failed call. */
  detail?: string;
}

export type WorkflowNodeKind =
  | "task"
  | "model-call"
  | "text-output"
  | "generic-prompt"
  | "replication-analysis"
  | "replication-section"
  | "replication-scope"
  | "replication-comparison"
  | "seedance-generation"
  | "media-reference"
  | "image-reference"
  | "video-reference"
  | "audio-reference"
  | "reference-binding"
  | "role-binding"
  | "depth-conversion"
  | "video-frame-extract"
  | "audio-extract"
  | "video-processing"
  | "video-first-frame-replace"
  | "pixverse-generation"
  | "pixverse-image-generation"
  | "pixverse-video-generation"
  | "viggle-remake"
  | "viggle-image-generation"
  | "viggle-swap-demo"
  | "viggle-swap-demo2"
  | "multitrack-editor"
  | "image-generation"
  | "video-generation"
  | "audio-generation"
  | "text-note"
  | "director-desk";

export type TimelineTrackKind = "video" | "audio" | "text";

export interface TimelineTextStyle {
  fontSize: number;
  color: string;
  position: "bottom" | "center" | "top";
}

export interface TimelineClip {
  id: string;
  attachmentId?: string;
  startFrame: number;
  inFrame: number;
  durationFrames: number;
  volume?: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
  speed?: 0.5 | 1 | 2;
  text?: string;
  style?: TimelineTextStyle;
  processing?: boolean;
  error?: string;
}

export interface TimelineTrack {
  id: string;
  kind: TimelineTrackKind;
  name: string;
  locked?: boolean;
  muted?: boolean;
  hidden?: boolean;
  clips: TimelineClip[];
}

export interface TimelineTransition {
  id: string;
  type: "dissolve";
  trackId: string;
  fromClipId: string;
  toClipId: string;
  durationFrames: number;
  /** Clip IDs shifted by the transition's ripple edit so removal can restore their positions. */
  rippleShiftedClipIds?: string[];
  rippleShiftedMarkerIds?: string[];
}

export interface TimelineMarker {
  id: string;
  frame: number;
  label: string;
}

export interface TimelineComposition {
  version: 1;
  fps: number;
  width: number;
  height: number;
  tracks: TimelineTrack[];
  transitions?: TimelineTransition[];
  markers?: TimelineMarker[];
}

export interface TimelineMediaInfo {
  attachmentId: string;
  kind: "video" | "audio";
  durationFrames: number;
  fps: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  codec?: string;
  filmstripDataUrl?: string;
  waveform?: number[];
  error?: string;
}

export interface TimelineMediaInfoRequest {
  projectPath: string;
  attachment: Attachment;
}

export interface TimelineExportRequest {
  requestId: string;
  projectPath: string;
  composition: TimelineComposition;
  attachments: Attachment[];
  fileName: string;
  resolution: "source" | "720p" | "1080p";
}

export interface TimelineExportProgress {
  requestId: string;
  progress: number;
  status: "preparing" | "exporting" | "completed" | "error" | "cancelled";
  message?: string;
}

export interface TimelineExportResult {
  attachment: Attachment;
  durationFrames: number;
}

export type ViggleEnhanceMode = "normal" | "planner" | "agent";
export type ViggleStatus = "idle" | "running" | "completed" | "error";
export type ViggleProgressPhase = "preparing" | "uploading" | "queued" | "generating" | "downloading" | "saving";
export type ViggleGenerationError =
  | "key-not-configured"
  | "encryption-unavailable"
  | "invalid-request"
  | "prompt-required"
  | "driving-video-required"
  | "character-required"
  | "driving-video-too-long"
  | "driving-video-too-short"
  | "too-many-characters"
  | "file-too-large"
  | "auth-failed"
  | "insufficient-credits"
  | "rate-limited"
  | "timeout"
  | "service-error"
  | "generation-failed"
  | "download-failed"
  | "request-failed"
  | "workflow-stopped";

export interface ViggleRunRecord {
  runId?: string;
  jobId?: string;
  enhanceMode: ViggleEnhanceMode;
  costCredits: number;
  estimatedCostCredits?: number;
  status: "running" | "ready" | "failed" | "cancelled";
  createdAt: string;
  updatedAt?: string;
  phase?: ViggleProgressPhase;
  progress?: number;
  serviceStatus?: string;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  request?: Record<string, unknown>;
  responses?: ViggleApiExchange[];
  error?: ViggleGenerationError;
  outputNodeId?: string;
  generationSnapshot?: VideoGenerationSnapshot;
}

export interface ViggleImageRunRecord {
  runId: string;
  jobId?: string;
  status: "running" | "ready" | "failed" | "cancelled";
  createdAt: string;
  updatedAt?: string;
  phase?: ViggleProgressPhase;
  serviceStatus?: string;
  progress?: number;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  estimatedCostCredits?: number;
  costCredits?: number;
  request?: Record<string, unknown>;
  responses?: ViggleApiExchange[];
  error?: string;
  outputNodeId?: string;
  generationSnapshot?: VideoGenerationSnapshot;
}

export type ViggleRunKind = "remake" | "swap-demo" | "swap-demo2" | "image-generation";

export interface ViggleApiExchange {
  at: string;
  endpoint?: string;
  request?: Record<string, unknown>;
  response?: Record<string, unknown>;
  httpStatus?: number;
}

/** Passed to the main process before dispatch so the result can be written back after a renderer crash. */
export interface ViggleRunTracking {
  runId: string;
  nodeId: string;
  projectPath: string;
  canvasId: string;
  kind: ViggleRunKind;
  outputNodeId: string;
  outputNodeSeed: ScatterNode;
  estimatedCostCredits?: number;
  generationSnapshot?: VideoGenerationSnapshot;
}

/** Durable, project-local journal entry. It contains no API key or signed result URL. */
export interface ViggleDurableRunRecord {
  tracking: ViggleRunTracking;
  stage?: ViggleSwapDemoStage;
  /** True when Scatter adopted a job id from a canvas saved before durable run tracking existed. */
  legacyRecovery?: boolean;
  status: "running" | "review" | "completed" | "failed" | "stopped" | "submission-unknown";
  createdAt: string;
  updatedAt: string;
  phase?: ViggleProgressPhase;
  serviceStatus?: string;
  progress?: number;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  jobId?: string;
  request?: Record<string, unknown>;
  responses: ViggleApiExchange[];
  attachment?: Attachment;
  costCredits?: number;
  error?: ViggleGenerationError | ViggleSwapDemoError;
  width?: number;
  height?: number;
}

/** Trace copied onto generated media so provenance survives node moves and canvas edits. */
export interface ViggleGenerationTrace {
  runId: string;
  kind: ViggleRunKind;
  stage?: ViggleSwapDemoStage;
  jobId?: string;
  status: "completed" | "failed" | "stopped" | "unknown";
  createdAt: string;
  completedAt?: string;
  request?: Record<string, unknown>;
  responses?: ViggleApiExchange[];
  error?: string;
  costCredits?: number;
  width?: number;
  height?: number;
}

export interface ViggleRemakeRequest {
  projectPath: string;
  nodeId: string;
  tracking?: ViggleRunTracking;
  drivingVideoPath: string;
  drivingVideoDurationMs?: number;
  characterImagePaths: string[];
  /** Scatter aliases aligned with characterImagePaths, used to map @图N to Viggle's ordered CharacterN tags. */
  characterImageAliases?: string[];
  prompt: string;
  enhanceMode: ViggleEnhanceMode;
  watermark: boolean;
}

export interface ViggleRemakeResult {
  ok: boolean;
  jobId?: string;
  costCredits?: number;
  attachments: Attachment[];
  requestSnapshot?: Record<string, unknown>;
  responseSnapshot?: Record<string, unknown>;
  runRecord?: ViggleDurableRunRecord;
  error?: ViggleGenerationError;
}

export interface ViggleRemakeProgress {
  nodeId: string;
  phase: ViggleProgressPhase;
  runId?: string;
  jobId?: string;
  serviceStatus?: string;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  progress?: number;
  requestSnapshot?: Record<string, unknown>;
  responseSnapshot?: Record<string, unknown>;
}

export type ViggleImageAspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "3:2" | "2:3";

export interface ViggleImageGenerationRequest {
  projectPath: string;
  nodeId: string;
  tracking?: ViggleRunTracking;
  prompt: string;
  referenceImagePaths: string[];
  aspectRatio: ViggleImageAspectRatio;
  resolution: "1K" | "2K";
}

export interface ViggleImageGenerationResult {
  ok: boolean;
  jobId?: string;
  costCredits?: number;
  attachment?: Attachment;
  width?: number;
  height?: number;
  requestSnapshot?: Record<string, unknown>;
  responseSnapshot?: Record<string, unknown>;
  runRecord?: ViggleDurableRunRecord;
  error?: ViggleSwapDemoError;
}

export interface ViggleImageGenerationProgress {
  nodeId: string;
  phase: ViggleProgressPhase;
  runId?: string;
  jobId?: string;
  serviceStatus?: string;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  progress?: number;
  requestSnapshot?: Record<string, unknown>;
  responseSnapshot?: Record<string, unknown>;
}

export interface ViggleCreditsResult {
  ok: boolean;
  balance?: number;
  error?: ViggleGenerationError;
}

export type ViggleSwapDemoStage = "three-view" | "source-frame" | "replaced-frame" | "animate";
export type ViggleSwapDemoStatus = "idle" | "running" | "review" | "stopped" | "completed" | "error";
export type ViggleSwapDemoPhase = "preparing" | "uploading" | "queued" | "generating" | "downloading" | "saving";
export type ViggleSwapDemoError =
  | "key-not-configured"
  | "encryption-unavailable"
  | "invalid-request"
  | "prompt-required"
  | "image-required"
  | "too-many-images"
  | "video-required"
  | "file-too-large"
  | "auth-failed"
  | "insufficient-credits"
  | "rate-limited"
  | "timeout"
  | "service-error"
  | "generation-failed"
  | "download-failed"
  | "request-failed"
  | "workflow-stopped";

export interface ViggleSwapDemoRequest {
  projectPath: string;
  nodeId: string;
  stage: ViggleSwapDemoStage;
  tracking?: ViggleRunTracking;
  runKind?: "swap-demo" | "swap-demo2";
  prompt?: string;
  personImagePath?: string;
  sourceVideoPath?: string;
  threeViewImagePath?: string;
  sourceFramePath?: string;
  replacedFramePath?: string;
  sourceVideoDurationMs?: number;
  sourceFrameWidth?: number;
  sourceFrameHeight?: number;
  enhanceMode?: ViggleEnhanceMode;
  watermark?: boolean;
}

export interface ViggleSwapDemoStopRequest {
  projectPath: string;
  nodeId: string;
}

export interface ViggleSwapDemoResult {
  ok: boolean;
  stage: ViggleSwapDemoStage;
  attachment?: Attachment;
  jobId?: string;
  costCredits?: number;
  width?: number;
  height?: number;
  requestSnapshot?: Record<string, unknown>;
  responseSnapshot?: Record<string, unknown>;
  runRecord?: ViggleDurableRunRecord;
  error?: ViggleSwapDemoError;
}

export interface ViggleSwapDemoProgress {
  nodeId: string;
  stage: ViggleSwapDemoStage;
  phase: ViggleSwapDemoPhase;
  runId?: string;
  jobId?: string;
  serviceStatus?: string;
  progress?: number;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  requestSnapshot?: Record<string, unknown>;
  responseSnapshot?: Record<string, unknown>;
}

export interface ViggleSwapDemoStageRecord {
  runId?: string;
  stage: ViggleSwapDemoStage;
  status: "running" | "ready" | "failed";
  phase?: ViggleSwapDemoPhase;
  serviceStatus?: string;
  progress?: number;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  prompt?: string;
  jobId?: string;
  costCredits?: number;
  request?: Record<string, unknown>;
  response?: Record<string, unknown>;
  responses?: ViggleApiExchange[];
  outputNodeId?: string;
  createdAt: string;
  error?: ViggleSwapDemoError;
}

/** Presence metadata only. The key itself is never exposed to the renderer. */
export type ViggleApiKeyStatus = GeminiApiKeyStatus;
export type ViggleApiKeyErrorCode = GeminiApiKeyErrorCode;
export type ViggleApiKeyResult = GeminiApiKeyResult;

export interface VigglePresetSettings {
  enhanceMode: ViggleEnhanceMode;
  prompt: string;
  watermark: boolean;
}

export interface VigglePreset {
  id: string;
  name: string;
  settings: VigglePresetSettings;
  createdAt: string;
  updatedAt: string;
}

export interface VigglePresetInput {
  name: string;
  settings: VigglePresetSettings;
}

export type PixversePresetSettings = {
  mode: "image" | "video";
  model: string;
  settings: Record<string, PixverseGenerationParameter>;
};

export interface HistoryVersion {
  id: string;
  label: string;
  kind?: "autosave" | "manual";
  canvasId?: string;
  createdAt: string;
  nodeCount: number;
  edgeCount: number;
  nodeTitles: string[];
}

export interface HistoryVersionDetail extends HistoryVersion {
  document: ScatterDocument;
}

export type ModelLibrarySource = "upload" | "generated" | "result";

export interface ModelLibraryItem {
  id: string;
  name: string;
  tags: string[];
  source: ModelLibrarySource;
  attachmentId: string;
  storedPath: string;
  relativePath: string;
  fileUrl: string;
  remoteUrl?: string;
  remoteProvider?: "pixverse" | "viggle";
  remoteAssetId?: string;
  originalName: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface GeneratedResultItem {
  id: string;
  kind: "image" | "video" | "audio";
  attachment: Attachment;
  nodeId: string;
  nodeTitle: string;
  source: "pixverse" | "viggle" | "other";
  runNumber?: number;
  resultIndex?: number;
  createdAt: string;
  generationNodeId?: string;
}

export type ReplicationMode = "photo" | "video";

export type ReferenceFieldId =
  | "appearance"
  | "outfit"
  | "scene"
  | "lighting"
  | "props"
  | "target-video"
  | "depth-video";

export type DepthProcessingMode = "quality" | "speed";
export type DepthResolution = "original" | "480p" | "720p" | "1080p";
export type DepthModel = "small" | "base" | "large";
export type DepthModelPrecision = "fp16" | "q8";
export type DepthConversionStatus = "idle" | "preparing" | "converting" | "cpu-fallback" | "completed" | "error";
export type VideoFrameExtractionStatus = "idle" | "extracting" | "completed" | "error";
export type AudioExtractionStatus = "idle" | "extracting" | "completed" | "error";

/**
 * Per-task allocation of a connected image/video material node. Keyed by the
 * connected material node id inside the owning task node's
 * `referenceAssignments`. Two tasks may reference the same material node with
 * different aliases; values here are stable and never renumbered automatically.
 */
export interface TaskReferenceAssignment {
  /** The media kind this assignment points to (`image` / `video`). */
  kind: "image" | "video";
  /** Stable alias token, e.g. `@图1` or `@视频2`. Empty when analysisOnly. */
  alias: string;
  /** User-editable purpose / usage note shown in the runner context. */
  purpose: string;
  /** Sort order within this task; lower numbers render first. */
  order: number;
  /**
   * Task-local role for connected media: when true this material is only an
   * analysis source for this task and gets no @图N/@视频N alias. This is a
   * manual role for images and videos, separate from topology-derived video
   * analysis roles.
   */
  analysisOnly?: boolean;
  /**
   * True when the user explicitly chose this role via the per-task selector.
   * Undefined means the role follows graph topology (depth-conversion input).
   * Manual choice always wins over topology; clearing topology later does not
   * flip a manually chosen role back.
   */
  analysisOnlyManual?: boolean;
}
export type AppUpdateStatus = "idle" | "checking" | "available" | "downloading" | "downloaded" | "installing" | "not-available" | "error";
export type AppUpdateErrorCode = "development-mode" | "check-failed" | "install-failed";
export const achievementIds = [
  "oneshot",
  "gunslinger",
  "three-musketeers",
  "codex-rookie",
  "double-take",
  "idea-overlord",
  "master-builder",
  "gone-in-a-flash"
] as const;
export type AchievementId = (typeof achievementIds)[number];

export interface AppSettings {
  themePreference: ThemePreference;
  language: LanguagePreference;
  translucentBackground: boolean;
  assistantProvider: AssistantProvider;
  assistantProviderOnboardingCompleted: boolean;
  modelCallDefaultProvider: ModelCallProvider;
  modelCallDefaultModel: string;
  modelCallDefaultBaseUrl: string;
  pixverseImageDefaultModel: string;
  /** PixVerse CLI model IDs omitted from node model selectors. */
  pixverseHiddenModels: string[];
}

export const defaultAppSettings = {
  themePreference: "system",
  language: "zh",
  translucentBackground: true,
  assistantProvider: "codex",
  assistantProviderOnboardingCompleted: false,
  modelCallDefaultProvider: "codex",
  modelCallDefaultModel: "",
  modelCallDefaultBaseUrl: "",
  pixverseImageDefaultModel: "gemini-nano-banana-2.1",
  pixverseHiddenModels: []
} satisfies AppSettings;

export interface AchievementState {
  unlockedAt: Partial<Record<AchievementId, string>>;
  projectPaths: string[];
  usageDates: string[];
}

export const defaultAchievementState = {
  unlockedAt: {},
  projectPaths: [],
  usageDates: []
} satisfies AchievementState;

export interface ScatterProjectInfo {
  missing?: boolean;
  /** Canvases stored in Scatter's private workspace, without a user project folder. */
  isStandalone?: boolean;
  name: string;
  path: string;
  updatedAt: string;
  /** Project folder may contain many independent infinite canvases. */
  canvases?: ScatterCanvasInfo[];
  activeCanvasId?: string;
  /** Present only for the canvas currently open in the workspace. */
  canvasId?: string;
  canvasName?: string;
}

export interface ScatterCanvasInfo {
  id: string;
  name: string;
  updatedAt: string;
}

export interface Attachment {
  id: string;
  kind: AttachmentKind;
  source: AttachmentSource;
  originalName: string;
  storedPath: string;
  relativePath: string;
  fileUrl: string;
  /** The file remains at its original local path instead of being copied into project assets. */
  externalPath?: boolean;
  remoteUrl?: string;
  remoteProvider?: "pixverse" | "viggle";
  remoteAssetId?: string;
  mime: string;
  size: number;
  /** Duration read from the local video metadata after the preview loads. */
  durationMs?: number;
  /** Original Eagle metadata retained when the asset is imported from Eagle. */
  eagleItemId?: string;
  eagleLibraryName?: string;
  eagleTags?: string[];
  eagleFolderIds?: string[];
  eagleFolderNames?: string[];
  eagleAnnotation?: string;
  createdAt: string;
}

export interface AttachmentInput {
  name: string;
  mime?: string;
  source: AttachmentSource;
  path?: string;
  /** Keep a dropped local file at its original path and reference it in place. */
  linkToSource?: boolean;
  bookmark?: string;
  bytes?: ArrayBuffer;
  eagleItemId?: string;
  eagleLibraryName?: string;
  eagleTags?: string[];
  eagleFolderIds?: string[];
  eagleFolderNames?: string[];
  eagleAnnotation?: string;
}

export interface GenerationRunOutput {
  outputNodeId?: string;
  index: number;
  attachment: Attachment;
}

/** Per-attempt provenance retained on the source node, including failed runs. */
export interface GenerationRunRecord {
  runId: string;
  nodeId: string;
  nodeKind: WorkflowNodeKind;
  nodeTitle: string;
  runNumber: number;
  status: "running" | "completed" | "failed" | "cancelled";
  startedAt: string;
  completedAt?: string;
  prompt?: string;
  model?: string;
  parameters: Record<string, unknown>;
  /** Exact provider request snapshot used to restore or replay this attempt. */
  generationSnapshot?: VideoGenerationSnapshot;
  taskIds: string[];
  outputs: GenerationRunOutput[];
  progress?: number;
  progressLabel?: string;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  outputText?: string;
  error?: string;
}

export interface EagleBridgeStatus {
  installed: boolean;
  connected: boolean;
  apiConnected?: boolean;
  restartRequired: boolean;
  selectedCount: number;
  libraryName?: string;
}

export interface EagleFolder {
  id: string;
  name: string;
  parent?: string;
  children?: EagleFolder[];
}

export interface EagleSaveRequest {
  projectPath: string;
  storedPath?: string;
  externalPath?: boolean;
  remoteUrl?: string;
  originalName: string;
  mime?: string;
  folderId?: string;
  tags?: string[];
  annotation?: string;
}

export interface DepthConversionRequest {
  requestId?: string;
  projectPath: string;
  inputPath: string;
  inputName?: string;
  /** Omitted by older clients; inferred from the filename when absent. */
  inputKind?: "image" | "video";
  model: DepthModel;
  modelPrecision?: DepthModelPrecision;
  processingMode: DepthProcessingMode;
  resolution: DepthResolution;
  temporalSmoothing: number;
  invert: boolean;
}

export interface DepthConversionProgress {
  requestId?: string;
  phase?: "model-download" | "conversion" | "cpu-fallback";
  frameIndex: number;
  totalFrames: number;
  progress: number;
}

export interface DepthModelStatus {
  model: DepthModel;
  directory: string;
  ready: boolean;
}

export interface DepthConversionResult {
  attachment: Attachment;
  sourceFps: number;
  outputFps: number;
  analysisFps: number;
  backend: "coreml" | "cpu";
}

export interface VideoFrameExtractionRequest {
  projectPath: string;
  inputPath: string;
  inputName?: string;
}

export interface VideoFrameExtractionResult {
  attachment: Attachment;
  width: number;
  height: number;
}

export interface AudioExtractionRequest {
  projectPath: string;
  inputPath: string;
  inputName?: string;
}

export interface AudioExtractionResult {
  attachment: Attachment;
  durationMs?: number;
}

export type VideoCompressionQuality = "high" | "medium" | "small";
export type VideoProcessingStatus = "idle" | "processing" | "completed" | "error";

export type VideoFirstFrameReplaceStatus = "idle" | "replacing" | "completed" | "error";

export interface VideoFirstFrameReplaceRequest {
  projectPath: string;
  imagePath: string;
  imageName?: string;
  endImagePath?: string;
  endImageName?: string;
  videoPath: string;
  videoName?: string;
  replaceAtSeconds?: number;
  replaceEndFrame?: boolean;
}

export interface VideoFirstFrameReplaceResult {
  video: Attachment;
}

export interface VideoProcessingRequest {
  projectPath: string;
  inputPath: string;
  inputName?: string;
  outputVideo: boolean;
  outputCover: boolean;
  compressCover: boolean;
  width: number;
  height: number;
  quality: VideoCompressionQuality;
}

export interface VideoProcessingResult {
  video?: Attachment;
  cover?: Attachment;
  coverWidth?: number;
  coverHeight?: number;
}

export interface StripVideoAudioRequest {
  projectPath: string;
  inputPath: string;
  inputName?: string;
}

export interface StripVideoAudioResult {
  attachment: Attachment;
}

/**
 * 3D 导演台场景数据（DirectorSceneData，version: 1）。
 *
 * 来源：storyai-3d-director-desk 的 DirectorProject v1，按 Scatter 风格重命名并收敛——
 * 只保留第 0/1 步地基需要的字段：角色 / 几何体道具 / 机位 / 分镜帧 / 当前机位。
 * 全部字段均为新增可选字段（节点 data 上的 `directorScene` 本身也是可选的），
 * 旧项目缺失时按 `createDefaultDirectorScene()` 补齐，向后兼容。
 * 注意：分镜帧缩略图以 dataUrl 直接存进节点 data（与 storyai 相同做法），
 * 不要再写进 localStorage；截图过大时由导演台在拍摄端先降采样。
 */
export type DirectorVector3 = [number, number, number];

/** 程序化素体人偶的 8 档体型（与 storyai 的 8 体型对应，比例参数见 rig.ts）。 */
export type DirectorBodyType =
  | "mannequin"
  | "female"
  | "broad"
  | "muscular"
  | "slim"
  | "teen"
  | "child"
  | "chibi";

/** 静态姿势预设 id。地基先实现 6 个，其余 14 个（t-pose / run / kneel 等）留接口，见 rig.ts。 */
export type DirectorPosePresetId = "stand" | "walk" | "sit" | "crouch" | "wave" | "point";

export type DirectorPropGeometry = "box" | "sphere" | "cylinder" | "imported";

export type DirectorModelFormat = "fbx" | "obj" | "glb" | "gltf";

/** 角色动作的循环方式：loop 循环播放，oneshot 播一次后回到静态姿势。 */
export type DirectorMotionClipKind = "loop" | "oneshot";

/** 角色动作的来源：preset 为内置预设，imported 为用户导入的文件。 */
export type DirectorMotionClipSource = "preset" | "imported";

/**
 * 角色动作引用（只存元数据 + 文件引用，不存动画 clip 本身）。
 * 取舍：AnimationClip 含逐帧关键帧数据（一个 2.5s 动作约 195 轨 × 76 帧），
 * 塞进节点 data 会让工程文件爆炸；内置预设的 clip 由 motionPresets.ts 按 id
 * 现场加载 + 重定向，用户导入的动作文件复制进项目 `.scatter/assets` 后按
 * assetRelativePath 引用，打开工程时再读文件重建 clip（见 motionPlayer.ts）。
 */
export interface DirectorMotionClipRef {
  id: string;
  name: string;
  source: DirectorMotionClipSource;
  /** source === "preset" 时为预设 id（见 motionPresets.ts 的 MOTION_PRESETS）。 */
  presetId?: string;
  /** source === "imported" 时为用户导入的文件格式。 */
  format?: "fbx" | "glb" | "bvh";
  fileName?: string;
  /** 用户导入的动作文件在 `.scatter/assets` 下的相对路径（见 motionPlayer.persistImportedMotionFile）。 */
  assetRelativePath?: string;
  durationSeconds: number;
  kind: DirectorMotionClipKind;
  /** 源文件里的动作名（如 `Walk_Loop`；导入文件可能含多个动作时以此为准）。 */
  sourceClipName?: string;
  /** 走/跑类动作的根运动速度（米/秒，0 表示原地）；源文件本身不含位移时由播放层合成。 */
  rootMotionSpeedMps?: number;
}

export interface DirectorCharacterData {
  id: string;
  name: string;
  bodyType: DirectorBodyType;
  position: DirectorVector3;
  rotation: DirectorVector3;
  scale: DirectorVector3;
  /** 当前静态姿势预设；手动改关节角时仍保留上次预设名（与 storyai 一致的小不一致，见调研 §7.6）。 */
  pose: DirectorPosePresetId;
  /** 逐关节角度覆盖（度），key 形如 `mixamorig:LeftArm.x`，见 rig.ts 的 applyPoseAngles。 */
  poseAngles?: Record<string, number>;
  color?: string;
  visible?: boolean;
  /** 群演阵列 id：同组群演共享一个 crowdId；null/缺失表示独立角色。 */
  crowdId?: string | null;
  /** 该角色可用的动作（内置预设只记 presetId，用户导入的记文件引用）；播放态只存在运行时，不持久化。 */
  motionClips?: DirectorMotionClipRef[];
  /** 当前选中的动作 id（motionClips 里的 id；null 表示无动作/静态姿势）。 */
  activeMotionId?: string | null;
}

export interface DirectorPropData {
  id: string;
  name: string;
  geometry: DirectorPropGeometry;
  position: DirectorVector3;
  rotation: DirectorVector3;
  scale: DirectorVector3;
  color?: string;
  visible?: boolean;
  /** 用户导入的模型（FBX / OBJ / GLB）：以 data URL 存进节点 data，随工程一起保存。 */
  modelUrl?: string;
  modelFileName?: string;
  modelFormat?: DirectorModelFormat;
}

export interface DirectorCameraData {
  id: string;
  name: string;
  position: DirectorVector3;
  target: DirectorVector3;
  fov: number;
  visible?: boolean;
}

export interface DirectorStoryboardFrame {
  id: string;
  cameraId: string;
  /** 视口截图（JPEG dataUrl，拍摄端已降采样到 480px 宽，注意体积）。 */
  thumbnail: string;
  /** 拍摄时机位参数快照，改机位后可据此同步分镜帧（联动层在后续步骤做）。 */
  cameraSnapshot: {
    position: DirectorVector3;
    target: DirectorVector3;
    fov: number;
  };
  /**
   * 机位参数被改后快照已同步、缩略图还是旧机位拍的，需要重拍。
   * updateCamera 改 position/target/fov 时置 true；重拍成功后清掉。
   * 旧帧缺失时按 false（不待重拍）处理，向后兼容。
   */
  staleThumbnail?: boolean;
  createdAt: number;
}

export interface DirectorSceneData {
  version: 1;
  characters: DirectorCharacterData[];
  props: DirectorPropData[];
  cameras: DirectorCameraData[];
  storyboardFrames: DirectorStoryboardFrame[];
  activeCameraId: string | null;
  /** 全景背景：已降采样的 JPEG dataUrl（最长边 2048、质量 0.8，见 directorDeskStore.processPanoramaFile），不要存原图。 */
  panoramaImage?: string | null;
  /** 全景图原文件名（只做展示用）。 */
  panoramaFileName?: string | null;
  /** 全景图降采样后的宽高（展示用）。 */
  panoramaWidth?: number | null;
  panoramaHeight?: number | null;
  /** 群演“整体移动”开关：打开后视口里拖动任一群演，整组按同一位移跟随。 */
  crowdMoveTogether?: boolean;
}

export function createDefaultDirectorScene(): DirectorSceneData {
  return {
    version: 1,
    characters: [
      {
        id: "director-character-1",
        name: "角色 1",
        bodyType: "mannequin",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        pose: "stand",
        color: "#8dadec",
        visible: true
      }
    ],
    props: [],
    cameras: [
      {
        id: "director-camera-1",
        name: "机位 1",
        position: [0, 1.55, 5.4],
        target: [0, 1.05, 0],
        fov: 50,
        visible: true
      }
    ],
    storyboardFrames: [],
    activeCameraId: "director-camera-1",
    panoramaImage: null,
    panoramaFileName: null,
    panoramaWidth: null,
    panoramaHeight: null,
    crowdMoveTogether: false
  };
}

function isDirectorVector3(value: unknown): value is DirectorVector3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

/** 导入工程 JSON 时的形状校验（storyai 的 importProjectJson 无校验会直接炸掉，见调研 §7.2）。 */
export function isDirectorSceneData(value: unknown): value is DirectorSceneData {
  if (typeof value !== "object" || value === null) return false;
  const scene = value as Record<string, unknown>;
  if (scene.version !== 1) return false;
  if (!Array.isArray(scene.characters) || !Array.isArray(scene.props)) return false;
  if (!Array.isArray(scene.cameras) || !Array.isArray(scene.storyboardFrames)) return false;
  if (scene.activeCameraId !== null && typeof scene.activeCameraId !== "string") return false;
  if (
    scene.panoramaImage !== undefined &&
    scene.panoramaImage !== null &&
    typeof scene.panoramaImage !== "string"
  ) {
    return false;
  }
  if (
    scene.panoramaFileName !== undefined &&
    scene.panoramaFileName !== null &&
    typeof scene.panoramaFileName !== "string"
  ) {
    return false;
  }
  if (scene.crowdMoveTogether !== undefined && typeof scene.crowdMoveTogether !== "boolean") {
    return false;
  }
  return scene.characters.every((character) => {
    if (
      typeof character !== "object" ||
      character === null ||
      typeof (character as Record<string, unknown>).id !== "string" ||
      !isDirectorVector3((character as Record<string, unknown>).position)
    ) {
      return false;
    }
    const motionClips = (character as Record<string, unknown>).motionClips;
    if (motionClips !== undefined && !Array.isArray(motionClips)) return false;
    const crowdId = (character as Record<string, unknown>).crowdId;
    if (crowdId !== undefined && crowdId !== null && typeof crowdId !== "string") return false;
    const activeMotionId = (character as Record<string, unknown>).activeMotionId;
    if (
      activeMotionId !== undefined &&
      activeMotionId !== null &&
      typeof activeMotionId !== "string"
    ) {
      return false;
    }
    return true;
  });
}

export interface ScatterNodeData extends Record<string, unknown> {
  /** `task` keeps the original Scatter node schema; other values are workflow cards. */
  nodeKind?: WorkflowNodeKind;
  title: string;
  body: string;
  attachments: Attachment[];
  effort: EffortLevel;
  planMode: boolean;
  runMode: RunMode;
  lastRunAt?: string;
  /** Unified per-execution provenance, independent from the node's current output slot. */
  generationRunHistory?: GenerationRunRecord[];
  /** Codex Skill names applied to this task node. */
  skills?: string[];
  /** Model call configuration and result; secret keys stay in the main process. */
  modelProvider?: ModelCallProvider;
  modelName?: string;
  modelEffort?: ModelCallReasoningEffort;
  modelApiBaseUrl?: string;
  modelStatus?: "idle" | "running" | "completed" | "error";
  modelOutputText?: string;
  /** Canvas node that displays this model call's persisted result. */
  modelOutputNodeId?: string;
  /** Source model-call node for a dedicated text output node. */
  textOutputSourceNodeId?: string;
  modelError?: string;
  modelErrorDetail?: string;
  /** Editable reusable Seedance prompt generated by a generic-prompt node. */
  genericPromptText?: string;
  genericPromptStatus?: "idle" | "generating" | "ready" | "error";
  genericPromptError?: string;
  /** Reusable photo/video replication analysis or comparison output. */
  replicationStatus?: "idle" | "running" | "ready" | "error";
  replicationOutputText?: string;
  /** Editable photo-analysis categories displayed within one node frame. */
  replicationCategoryFields?: ReplicationCategoryField[];
  replicationError?: string;
  replicationMode?: ReplicationMode;
  replicationSectionId?: string;
  replicationSectionEdited?: boolean;
  replicationAnalysisNodeId?: string;
  replicationScopeId?: string;
  replicationScopeKind?: "photo" | "video" | "role" | "segment";
  replicationScopeName?: string;
  replicationScopeKey?: string;
  replicationScopeNameEdited?: boolean;
  replicationTimeRangeEdited?: boolean;
  replicationTimeRange?: string;
  replicationTimeRangeValid?: boolean;
  /** A scope/section was not present in the latest analysis and is excluded from prompt assembly. */
  replicationScopeStale?: boolean;
  replicationDifferences?: ReplicationDifference[];
  replicationSupplement?: string;
  /** Media nodes accept only the declared media kind. */
  mediaKind?: "image" | "video" | "audio";
  /** Shared media nodes can be marked as a target asset or a generation reference. */
  mediaRole?: "target" | "reference";
  referenceFields?: Partial<Record<ReferenceFieldId, string>>;
  referenceFieldSources?: Partial<Record<ReferenceFieldId, string[]>>;
  depthProcessingMode?: DepthProcessingMode;
  depthModel?: DepthModel;
  depthResolution?: DepthResolution;
  temporalSmoothing?: number;
  invertDepth?: boolean;
  depthStatus?: DepthConversionStatus;
  depthProgress?: number;
  depthError?: string;
  depthOutputNodeId?: string;
  depthOutputKind?: "image" | "video";
  videoFrameExtractionStatus?: VideoFrameExtractionStatus;
  videoFrameExtractionError?: string;
  videoFrameExtractionOutputNodeId?: string;
  audioExtractionStatus?: AudioExtractionStatus;
  audioExtractionError?: string;
  audioExtractionOutputNodeId?: string;
  videoProcessingStatus?: VideoProcessingStatus;
  videoProcessingError?: string;
  videoProcessingOutputVideo?: boolean;
  videoProcessingOutputCover?: boolean;
  videoProcessingCompressCover?: boolean;
  videoProcessingWidth?: number;
  videoProcessingHeight?: number;
  videoProcessingQuality?: VideoCompressionQuality;
  videoProcessingVideoOutputNodeId?: string;
  videoProcessingCoverOutputNodeId?: string;
  /** Video media nodes can swap to a silent derivative while retaining the original. */
  videoAudioEnabled?: boolean;
  videoAudioOriginalAttachments?: Attachment[];
  videoAudioMutedAttachmentIds?: string[];
  videoFirstFrameReplaceStatus?: VideoFirstFrameReplaceStatus;
  videoFirstFrameReplaceError?: string;
  videoFirstFrameReplaceOutputNodeId?: string;
  videoFirstFrameReplaceAtSeconds?: number;
  videoFirstFrameReplaceEndFrame?: boolean;
  videoFirstFrameReplaceImageOrder?: string[];
  /** Frame-accurate local multitrack composition stored with its editor node. */
  timelineComposition?: TimelineComposition;
  /** 3D 导演台场景（仅 `director-desk` 节点使用；缺失时按默认场景补齐）。 */
  directorScene?: DirectorSceneData;
  timelineStatus?: "idle" | "exporting" | "completed" | "error";
  timelineProgress?: number;
  timelineError?: string;
  timelineOutputNodeId?: string;
  pixverseMode?: "image" | "video";
  pixverseVideoMethod?: "create" | "reference";
  /** 小云雀式生成节点（image-generation / video-generation）：风格选择，仅作记录，暂未映射到 PixVerse 调用参数。 */
  genStyle?: string;
  /** 音频生成节点（audio-generation）：目标模型 ID，仅作记录——音频生成尚未接入执行路径。 */
  genAudioModel?: string;
  /** 音频生成节点（audio-generation）：目标时长（秒），默认 15。 */
  genAudioDuration?: number;
  pixverseModel?: string;
  pixverseModelSource?: "default" | "custom";
  pixverseSettings?: Record<string, PixverseGenerationParameter>;
  pixverseStatus?: "idle" | "running" | "completed" | "error";
  pixverseError?: PixverseGenerationError;
  pixverseProgress?: PixverseGenerationPhase;
  pixverseRunStartedAt?: number;
  pixverseCompletedCount?: number;
  pixverseTotalCount?: number;
  pixverseTaskIds?: string[];
  pixverseTaskStatuses?: PixverseTaskStatus[];
  pixverseActiveRunId?: string;
  pixversePendingRunNumber?: number;
  pixverseRecoveryMode?: PixverseCreateMode;
  pixverseRecoverySnapshot?: VideoGenerationSnapshot;
  pixverseOutputNodeId?: string;
  /** Number of successful PixVerse runs retained by this generation node. */
  pixverseRunCount?: number;
  /** Result media nodes keep their originating generation and iteration for comparison history. */
  pixverseGenerationNodeId?: string;
  pixverseRunNumber?: number;
  pixverseResultIndex?: number;
  /** Immutable prompt, settings, and reference materials submitted for this media result. */
  generationSnapshot?: VideoGenerationSnapshot;
  /** Viggle Remake generation node state. */
  viggleEnhanceMode?: ViggleEnhanceMode;
  vigglePrompt?: string;
  viggleWatermark?: boolean;
  viggleStatus?: ViggleStatus;
  viggleProgressPhase?: ViggleProgressPhase;
  viggleProgressPercent?: number;
  viggleRunStartedAt?: number;
  viggleEstimatedCostCredits?: number;
  viggleServiceStatus?: string;
  viggleQueuePosition?: number;
  viggleEstimatedWaitSeconds?: number;
  viggleError?: ViggleGenerationError;
  viggleJobId?: string;
  viggleOutputNodeId?: string;
  viggleRunCount?: number;
  viggleCostCredits?: number;
  viggleRunHistory?: ViggleRunRecord[];
  /** Standalone Viggle Image node configuration and durable per-run history. */
  viggleImagePrompt?: string;
  viggleImageAspectRatio?: ViggleImageAspectRatio;
  viggleImageResolution?: "1K" | "2K";
  viggleImageStatus?: ViggleStatus;
  viggleImageProgressPhase?: ViggleProgressPhase;
  viggleImageProgressPercent?: number;
  viggleImageRunStartedAt?: number;
  viggleImageServiceStatus?: string;
  viggleImageQueuePosition?: number;
  viggleImageEstimatedWaitSeconds?: number;
  viggleImageEstimatedCostCredits?: number;
  viggleImageError?: ViggleSwapDemoError;
  viggleImageJobId?: string;
  viggleImageOutputNodeId?: string;
  viggleImageRunCount?: number;
  viggleImageActiveRunId?: string;
  viggleImageRunHistory?: ViggleImageRunRecord[];
  viggleSwapDemoStatus?: ViggleSwapDemoStatus;
  viggleSwapDemoStage?: ViggleSwapDemoStage;
  viggleSwapDemoPhase?: ViggleSwapDemoPhase;
  viggleSwapDemoPercent?: number;
  viggleSwapDemoJobId?: string;
  viggleSwapDemoError?: ViggleSwapDemoError;
  viggleSwapDemoEnhanceMode?: ViggleEnhanceMode;
  viggleSwapDemoAnimatePrompt?: string;
  viggleSwapDemoWatermark?: boolean;
  viggleSwapDemoStopRequested?: boolean;
  viggleSwapDemoFrameWidth?: number;
  viggleSwapDemoFrameHeight?: number;
  viggleSwapDemoArtifacts?: Partial<Record<ViggleSwapDemoStage, { outputNodeId: string; attachmentId: string; storedPath: string; jobId?: string; costCredits?: number }>>;
  viggleSwapDemoRecords?: ViggleSwapDemoStageRecord[];
  /** Direct character swap from a prepared replacement frame and driving video. */
  viggleSwapDemo2Status?: ViggleStatus;
  viggleSwapDemo2Phase?: ViggleSwapDemoPhase;
  viggleSwapDemo2Percent?: number;
  viggleSwapDemo2Prompt?: string;
  viggleSwapDemo2JobId?: string;
  viggleSwapDemo2Error?: ViggleSwapDemoError;
  viggleSwapDemo2EnhanceMode?: ViggleEnhanceMode;
  viggleSwapDemo2Watermark?: boolean;
  viggleSwapDemo2OutputNodeId?: string;
  viggleSwapDemo2RequestSnapshot?: Record<string, unknown>;
  viggleSwapDemo2ResponseSnapshot?: Record<string, unknown>;
  viggleSwapDemo2Record?: ViggleSwapDemoStageRecord;
  /** Result media nodes keep their originating Viggle generation and iteration. */
  viggleGenerationNodeId?: string;
  viggleRunNumber?: number;
  viggleResultIndex?: number;
  viggleTrace?: ViggleGenerationTrace;
  viggleActiveRunId?: string;
  /**
   * Task-node-only: reference material allocations keyed by the connected
   * image/video node id. Each task owns its own aliases, order and purpose.
   */
  referenceAssignments?: Record<string, TaskReferenceAssignment>;
}

export interface ReplicationDifference {
  id: string;
  timeRange: string;
  category: string;
  target: string;
  generated: string;
  correction: string;
  manual?: boolean;
}

/** One editable category inside a composite photo-analysis node. */
export interface ReplicationCategoryField {
  /** Stable per-scope id used for the category's individual output handle. */
  id: string;
  groupId: string;
  groupTitle: string;
  title: string;
  body: string;
  edited?: boolean;
}

export interface SkillCatalogItem {
  name: string;
  description: string;
  source: "project" | "codex" | "plugin";
}

export interface ScatterNode {
  id: string;
  type: "task";
  position: { x: number; y: number };
  width?: number;
  height?: number;
  selected?: boolean;
  data: ScatterNodeData;
}

export interface ScatterEdge {
  id: string;
  source: string;
  sourceHandle?: string;
  target: string;
  targetHandle?: string;
  label?: string;
  /** User-placed route points, stored in canvas coordinates. */
  routePoints?: Array<{ x: number; y: number }>;
}

/**
 * Figma-style visual grouping container. PURE CANVAS METADATA: it lives
 * next to `nodes`/`edges` in the document and never becomes a workflow node,
 * never creates a workflow edge, and never enters AI Markdown, the run graph
 * or the @图N/@视频N reference numbering. Sections nest via `childGroupIds`.
 * Their independent canvas-space bounds are persisted so users can draw, resize,
 * and move sections without changing their screen-sized title and handles.
 */
export type CanvasGroupLayoutAxis = "horizontal" | "vertical" | "grid";
export type CanvasGroupCrossAlignment = "start" | "center" | "end";
export type CanvasGroupSizing = "fixed" | "hug";

/** Four-way padding around the auto-layout content block, in canvas px. */
export interface CanvasGroupPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Real Auto Layout container state. PERSISTED on the group and actually used
 * on every re-flow and on document reload: direction, main-axis gap, four-way
 * padding, cross-axis alignment and a stable child order along the main axis.
 * This is a continuous container property — distinct from the one-shot Align /
 * Distribute / Tidy up commands, which only rewrite positions and never mark
 * the group as a container.
 */
export interface CanvasGroupLayout {
  axis: CanvasGroupLayoutAxis;
  /** Gap between children along the main axis, in canvas px. */
  gap: number;
  /** Independent horizontal and vertical spacing; gap remains the legacy fallback. */
  gapX?: number;
  gapY?: number;
  /** Number of columns in grid flow; rows are derived from the child count. */
  gridColumns?: number;
  widthSizing?: CanvasGroupSizing;
  heightSizing?: CanvasGroupSizing;
  /** Four-way padding between the frame edge and the content block. */
  padding: CanvasGroupPadding;
  /** Cross-axis alignment of the content block. */
  alignment: CanvasGroupCrossAlignment;
  /** Figma-style two-axis alignment, with alignment retained for old canvases. */
  alignX?: CanvasGroupCrossAlignment;
  alignY?: CanvasGroupCrossAlignment;
  /**
   * Stable order of direct member node ids along the main axis. Recomputed
   * predictably on child drag; survives save/reload.
   */
  childOrder: string[];
}

export interface CanvasGroup {
  id: string;
  name: string;
  /** Direct member node ids (top-level members at this section's level). */
  nodeIds: string[];
  /** Nested child sections directly contained by this section. */
  childGroupIds: string[];
  /** Collapse the group's visible frame while retaining its full saved geometry. */
  collapsed?: boolean;
  /** Persistent canvas-space section rectangle. */
  bounds?: { x: number; y: number; width: number; height: number };
  parentGroupId?: string;
  /**
   * Auto Layout container state. Undefined means a plain Figma-style group
   * with no live layout. Distinct from one-shot Align / Distribute / Tidy up.
   */
  layout?: CanvasGroupLayout;
  /** Optional Figma-like visual styling. Older canvases use the defaults. */
  appearance?: CanvasGroupAppearance;
}

export interface CanvasGroupAppearance {
  opacity: number;
  radius: number;
  cornerRadii?: { topLeft: number; topRight: number; bottomRight: number; bottomLeft: number };
  fill: string;
  fillOpacity: number;
  fillVisible?: boolean;
  stroke: string;
  strokeWidth: number;
  strokeVisible?: boolean;
  clipContent?: boolean;
}

export interface CanvasGroupToolboxSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  nodeCount: number;
  groupCount: number;
}

export interface CanvasGroupToolboxTemplate extends CanvasGroupToolboxSummary {
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
}

export interface SaveCanvasGroupToolboxTemplateInput {
  projectPath: string;
  name: string;
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
}

export interface ScatterDocument {
  version: 1;
  projectName: string;
  /** Stable identifier for this canvas within its project folder. */
  canvasId?: string;
  updatedAt: string;
  viewport: { x: number; y: number; zoom: number };
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  /** Optional: Figma-style visual groups. Older files simply omit this. */
  groups?: CanvasGroup[];
  /** Optional project-wide execution boundary; preview-only documents cannot dispatch runs. */
  executionMode?: "preview-only" | "enabled";
  /** Model library entries. Files live in `.scatter/assets`; only metadata is here. */
  modelLibrary?: ModelLibraryItem[];
}

export interface OpenProjectResult {
  project: ScatterProjectInfo;
  document: ScatterDocument;
}

export type GitHubCanvasError =
  | "key-not-configured"
  | "encryption-unavailable"
  | "invalid-key"
  | "invalid-link"
  | "not-found"
  | "permission-denied"
  | "rate-limited"
  | "too-large"
  | "invalid-canvas"
  | "request-failed";

export interface GitHubCanvasShareResult {
  ok: boolean;
  url?: string;
  omittedLocalMedia: number;
  error?: GitHubCanvasError;
}

export interface GitHubCanvasImportResult {
  ok: boolean;
  opened?: OpenProjectResult;
  omittedLocalMedia: number;
  error?: GitHubCanvasError;
}

export interface AssistantRunInput {
  provider: AssistantProvider;
  projectPath: string;
  threadName: string;
  markdown: string;
  imagePaths: string[];
  effort: EffortLevel;
  planMode: boolean;
}

export interface AssistantRunResult {
  provider: AssistantProvider;
  threadId: string;
  turnId?: string;
  cwd: string;
}

export interface PromptOutputFile {
  content: string;
  modifiedAt: number;
}

export interface AccessibilityPermissionStatus {
  trusted: boolean;
}

export interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  availableVersion?: string;
  downloadedVersion?: string;
  progressPercent?: number;
  errorCode?: AppUpdateErrorCode;
  errorMessage?: string;
  isPackaged: boolean;
  canCheck: boolean;
  canInstall: boolean;
}

export type CodexRunInput = Omit<AssistantRunInput, "provider">;
export type CodexRunResult = Omit<AssistantRunResult, "provider">;
