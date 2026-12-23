import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type HandleType,
  type Node,
  type NodeChange,
  type EdgeChange,
  type OnNodeDrag,
  type OnConnectEnd,
  type OnConnectStart,
  type OnMoveEnd,
  type OnReconnect,
  type OnMove,
  PanOnScrollMode,
  type ReactFlowInstance,
  applyNodeChanges,
  applyEdgeChanges,
  type EdgeTypes,
  type NodeTypes,
  SelectionMode,
  getBezierPath,
  Position,
  type ConnectionLineComponentProps
} from "@xyflow/react";
import { nanoid } from "nanoid";
import { useShallow } from "zustand/react/shallow";
import type {
  AchievementState,
  AppUpdateState,
  AssistantProvider,
  Attachment,
  AttachmentInput,
  CanvasGroup,
  CanvasGroupToolboxSummary,
  CanvasGroupAppearance,
  CanvasGroupLayout,
  LanguagePreference,
  ModelLibraryItem,
  ModelCallProvider,
  ModelCallRequest,
  OpenProjectResult,
  PixverseCreateMode,
  PixverseGenerationParameter,
  PixverseGenerationProgress,
  ReplicationCategoryField,
  ReplicationDifference,
  ReplicationMode,
  RunMode,
  ScatterDocument,
  ScatterEdge,
  ScatterNode,
  ScatterNodeData,
  ScatterProjectInfo,
  TimelineComposition,
  ThemePreference,
  HistoryVersionDetail,
  GenerationRunRecord,
  VideoGenerationReferenceRole,
  VideoGenerationReferenceSnapshot,
  VideoGenerationSnapshot,
  ViggleDurableRunRecord,
  ViggleGenerationTrace,
  ViggleImageRunRecord,
  VigglePresetSettings,
  ViggleRunRecord,
  ViggleRunTracking,
  ViggleSwapDemoStage,
  ViggleSwapDemoStageRecord,
  WorkflowNodeKind
} from "../../shared/types";
import { defaultAchievementState, defaultAppSettings } from "../../shared/types";
import { reconcileViggleRunJournal } from "../../shared/viggleRunReconcile";
import { viggleCostCredits, viggleImageCostCredits } from "../../shared/vigglePricing";
import { reconcilePixverseRunJournal } from "../../shared/pixverseRunReconcile";
import { buildMarkdown } from "./lib/markdown";
import { I18nProvider } from "./lib/i18n";
import { shortcuts } from "./lib/shortcuts";
import { createTranslator } from "./lib/translations";
import {
  applyGroupLayoutPositions,
  applyPositionPatch,
  collectGroupMemberIds,
  collectGroupTreeIds,
  defaultGroupLayout,
  groupFrameBox,
  groupNodes,
  planGroupAfterDrag,
  pruneGroupsAfterNodeRemoval,
  renderedGroupFrames,
  unionBox,
  ungroupGroups,
  syncNodeGroupsToSections,
  type CanvasBox,
} from "./domain/canvasGrouping";
import { achievements, type AchievementDefinition } from "./lib/achievements";
import { AchievementToast } from "./components/AchievementToast";
import { HistoryDialog } from "./components/HistoryDialog";
import { VigglePresetsDialog } from "./components/VigglePresetsDialog";
import { XyqToolbar } from "./components/XyqToolbar";
import { generationNodeConfig } from "./lib/generatedResults";
import { AccessibilityPermissionDialog } from "./components/AccessibilityPermissionDialog";
import { AssistantProviderPreferenceDialog } from "./components/AssistantProviderPreferenceDialog";
import { Sidebar } from "./components/Sidebar";
import { ScatterEdge as ScatterFlowEdge } from "./components/ScatterEdge";
import { SearchDialog } from "./components/SearchDialog";
import { SettingsDialog, type SettingsValues } from "./components/SettingsDialog";
import { KeyboardShortcutsDialog } from "./components/KeyboardShortcutsDialog";
import { GitHubCanvasDialog } from "./components/GitHubCanvasDialog";
import { Topbar } from "./components/Topbar";
import { RightDrawer } from "./components/RightDrawer";
import { MediaPicker } from "./components/MediaPicker";
import { useDirectorDeskStore } from "./lib/directorDeskStore";
import { TaskNode, setTaskNodeActions } from "./components/TaskNode";
import { DropdownMenu, DropdownMenuItem } from "./components/ui/dropdown-menu";
import { Icon } from "./components/ui/icon";
import { IconButton } from "./components/ui/icon-button";
import { TooltipAnchor } from "./components/ui/tooltip";
import { Toast, ToastViewport } from "./components/ui/toast";
import { CanvasGroupLayoutControls } from "./components/CanvasGroupLayoutControls";
import { CanvasGroupInspector } from "./components/CanvasGroupInspector";
import { CanvasGroupToolboxDialog } from "./components/CanvasGroupToolboxDialog";
import { CanvasToolboxDialog } from "./components/CanvasToolboxDialog";
import { useScatterStore } from "./store/scatterStore";
import { createWorkflowNode, isPixverseGenerationKind } from "./domain/seedanceWorkflow";
import { suggestBatchPositions, suggestNodePosition } from "./domain/nodePlacement";
import { planCanvasGroupRun } from "./domain/canvasGroupRun";
import { instantiateCanvasGroupTemplate, resetCanvasGroupNodeRuntime } from "./domain/canvasGroupToolbox";
import { appendGenerationRun, updateGenerationRun } from "./domain/generationRunHistory";
import { hasContinuousVideoSegmentCoverage, normalizeReplicationScopes, parseReplicationSections, replicationSectionSpecs, replicationScopeSectionSpecs, type ReplicationScopeKind } from "./domain/replicationSections";
import { geminiPhotoReversePrompt, parseGeminiPhotoAnalysis } from "./domain/geminiPhotoAnalysis";
import {
  depthOutputVideoIds,
  isMediaNode,
  isImageMediaNode,
  isVideoMediaNode,
  mediaKindOf,
  isTargetMediaNode,
  canUseGenerationMedia,
  normalizeTaskAssignments,
  isValidAlias,
  defaultAliasFor,
  mediaKindOfAttachment,
  replaceAliasInBody,
  updateTaskReferenceRole,
  isReplicationPipelineCompatible,
  isReplicationPromptCompatible
} from "./domain/referenceAssignments";
import { filterMediaFiles, type MediaAccept } from "./components/nodeRuntimeActions";
import startupBulbImage from "./assets/startup-bulb.jpg";
import "@xyflow/react/dist/style.css";
import "./styles/app.css";

const AchievementsWall = lazy(() => import("./components/AchievementsWall").then((module) => ({ default: module.AchievementsWall })));
const ResultsLibrary = lazy(() => import("./components/ResultsLibrary").then((module) => ({ default: module.ResultsLibrary })));
const MultitrackEditor = lazy(() => import("./components/timeline/MultitrackEditor").then((module) => ({ default: module.MultitrackEditor })));
const DirectorDesk = lazy(() => import("./components/directorDesk/DirectorDesk").then((module) => ({ default: module.DirectorDesk })));

const nodeTypes = { task: TaskNode } satisfies NodeTypes;
const edgeTypes = { scatter: ScatterFlowEdge } satisfies EdgeTypes;
const defaultEdgeOptions = { type: "scatter", reconnectable: true };
const proOptions = { hideAttribution: true };
const TASK_NODE_WIDTH = 400;
const TASK_NODE_HEIGHT = 220;
const TASK_NODE_HORIZONTAL_GAP = 180;
const TASK_NODE_VERTICAL_GAP = 72;
const MEDIA_OUTPUT_ESTIMATED_HEIGHT = 920;
const NODE_CONNECT_BUTTON_SIZE = 20;
function snapshotGenerationReference(
  source: ScatterNode,
  attachment: Attachment,
  role: VideoGenerationReferenceRole,
  alias?: string,
  purpose?: string,
  order?: number
): VideoGenerationReferenceSnapshot {
  return {
    role,
    alias: alias?.trim() || undefined,
    purpose: purpose?.trim() || undefined,
    order,
    sourceNodeId: source.id,
    sourceTitle: source.data.title,
    attachment: { ...attachment }
  };
}
const zoomOptions = [
  { label: "50%", value: 0.5 },
  { label: "75%", value: 0.75 },
  { label: "100%", value: 1 },
  { label: "150%", value: 1.5 },
  { label: "200%", value: 2 }
];
const CANVAS_AUTOSAVE_DEBOUNCE_MS = 800;
const CANVAS_AUTOSAVE_MAX_WAIT_MS = 3000;

const initialUpdateState = {
  status: "idle",
  currentVersion: "0.0.0",
  isPackaged: false,
  canCheck: false,
  canInstall: false
} satisfies AppUpdateState;

type FlowPosition = { x: number; y: number };
type MeasuredScatterNode = ScatterNode & { measured?: { width?: number; height?: number } };
type AppView = "canvas" | "achievements" | "results";
type QuickCreateKind = WorkflowNodeKind;
type CanvasTool = "select" | "pan" | "section";

interface CanvasToolPreferences {
  hideEdges: boolean;
  showRoleScene: boolean;
  showMinimap: boolean;
  snapToGrid: boolean;
  touchpadMode: boolean;
}

const DEFAULT_CANVAS_TOOL_PREFERENCES: CanvasToolPreferences = {
  hideEdges: false,
  showRoleScene: false,
  showMinimap: false,
  snapToGrid: true,
  touchpadMode: true
};

function readCanvasToolPreferences(): CanvasToolPreferences {
  try {
    const saved = localStorage.getItem("scatter.canvas-tool-preferences");
    return saved ? { ...DEFAULT_CANVAS_TOOL_PREFERENCES, ...JSON.parse(saved) } : DEFAULT_CANVAS_TOOL_PREFERENCES;
  } catch {
    return DEFAULT_CANVAS_TOOL_PREFERENCES;
  }
}
type GroupResizeHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
type ConnectedNodeSide = "left" | "right";
type CanvasGroupExecutionState = {
  status: "running" | "completed" | "partial-failure" | "cancelled";
  completedNodeIds: string[];
  totalNodeCount: number;
  currentNodeIds?: string[];
  failedNodeId?: string;
};
interface GenerationRunCapture {
  record: GenerationRunRecord;
  initialAttachmentIds: Set<string>;
}
interface ConnectionStart {
  nodeId: string;
  handleType: "source" | "target";
  handleId?: string;
}
interface ConnectionNodePickerState {
  start: ConnectionStart;
  flowPosition: FlowPosition;
  left: number;
  top: number;
}
interface ConnectionNodeOption {
  kind: WorkflowNodeKind;
  label: string;
  icon: string;
}
interface ConnectionHoverTarget {
  sourceId: string;
  targetId: string;
  hoveredNodeId: string;
}
interface CanvasNodesClipboard {
  projectPath: string;
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
}
interface OptionDuplicateDrag {
  sourceId: string;
  duplicateId: string;
  originalNodes: ScatterNode[];
  lastPosition: FlowPosition;
  hasPreview: boolean;
}

const CONNECTION_PREVIEW_EDGE_ID = "__scatter-connection-preview__";

function connectionLineStartX(x: number, position: Position): number {
  const offset = NODE_CONNECT_BUTTON_SIZE / 2;
  if (position === Position.Left) return x - offset;
  if (position === Position.Right) return x + offset;
  return x;
}

function ScatterConnectionLine({
  connectionLineStyle,
  fromPosition,
  fromX,
  fromY,
  toPosition,
  toX,
  toY
}: ConnectionLineComponentProps): ReactElement {
  const [path] = getBezierPath({
    sourceX: connectionLineStartX(fromX, fromPosition),
    sourceY: fromY,
    sourcePosition: fromPosition,
    targetX: toX,
    targetY: toY,
    targetPosition: toPosition,
    curvature: 0.45
  });

  return <path className="scatter-connection-path" d={path} style={connectionLineStyle} />;
}

function systemColorTheme(): "light" | "dark" {
  if (!window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function roundPosition(position: FlowPosition): FlowPosition {
  return {
    x: Math.round(position.x),
    y: Math.round(position.y)
  };
}

function sanitizeRunParameter(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeRunParameter(item, depth + 1));
  if (!value || typeof value !== "object") return undefined;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !/(?:api.?key|token|secret|password|authorization)/i.test(key))
    .map(([key, child]) => [key, sanitizeRunParameter(child, depth + 1)])
    .filter(([, child]) => child !== undefined));
}

function generationRunTaskIds(data: ScatterNodeData): string[] {
  const ids = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === "string" && value.trim()) ids.add(value.trim());
    else if (Array.isArray(value)) value.forEach(add);
  };
  add(data.pixverseTaskIds);
  (data.pixverseTaskStatuses || []).forEach((status) => add(status.taskId));
  add(data.viggleJobId);
  add(data.viggleImageJobId);
  add(data.viggleSwapDemoJobId);
  add(data.viggleSwapDemo2JobId);
  const latest = [
    data.viggleRunHistory?.at(-1),
    data.viggleImageRunHistory?.at(-1),
    data.viggleSwapDemo2Record
  ];
  latest.forEach((run) => add(run?.jobId));
  (data.viggleSwapDemoRecords || []).forEach((run) => add(run.jobId));
  return [...ids];
}

function generationRunStatus(data: ScatterNodeData): string | undefined {
  const kind = data.nodeKind;
  if (!kind) return undefined;
  if (kind === "generic-prompt") return data.genericPromptStatus;
  if (kind === "model-call") return data.modelStatus;
  if (kind === "replication-analysis" || kind === "replication-comparison") return data.replicationStatus;
  if (kind === "depth-conversion") return data.depthStatus;
  if (kind === "video-frame-extract") return data.videoFrameExtractionStatus;
  if (kind === "audio-extract") return data.audioExtractionStatus;
  if (kind === "video-processing") return data.videoProcessingStatus;
  if (kind === "video-first-frame-replace") return data.videoFirstFrameReplaceStatus;
  if (isPixverseGenerationKind(kind)) return data.pixverseStatus;
  if (kind === "viggle-remake") return data.viggleStatus;
  if (kind === "viggle-image-generation") return data.viggleImageStatus;
  if (kind === "viggle-swap-demo") return data.viggleSwapDemoStatus;
  if (kind === "viggle-swap-demo2") return data.viggleSwapDemo2Status;
  if (kind === "multitrack-editor") return data.timelineStatus;
  return undefined;
}

function generationRunError(data: ScatterNodeData): string | undefined {
  const kind = data.nodeKind;
  const error = kind === "generic-prompt" ? data.genericPromptError
    : kind === "model-call" ? data.modelErrorDetail || data.modelError
      : kind === "replication-analysis" || kind === "replication-comparison" ? data.replicationError
        : kind === "depth-conversion" ? data.depthError
          : kind === "video-frame-extract" ? data.videoFrameExtractionError
            : kind === "audio-extract" ? data.audioExtractionError
              : kind === "video-processing" ? data.videoProcessingError
                : kind === "video-first-frame-replace" ? data.videoFirstFrameReplaceError
                  : isPixverseGenerationKind(kind) ? data.pixverseError
                    : kind === "viggle-remake" ? data.viggleError
                      : kind === "viggle-image-generation" ? data.viggleImageError
                        : kind === "viggle-swap-demo" ? data.viggleSwapDemoError
                          : kind === "viggle-swap-demo2" ? data.viggleSwapDemo2Error
                            : kind === "multitrack-editor" ? data.timelineError
                              : undefined;
  return typeof error === "string" ? error : undefined;
}

function stringArraysEqual(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

function scatterEdgesEqual(left: ScatterEdge[], right: ScatterEdge[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((edge, index) => {
    const other = right[index];
    return edge.id === other.id
      && edge.source === other.source
      && edge.sourceHandle === other.sourceHandle
      && edge.target === other.target
      && edge.targetHandle === other.targetHandle
      && edge.label === other.label
      && JSON.stringify(edge.routePoints || []) === JSON.stringify(other.routePoints || []);
  });
}

function scatterNodesEqualForLive(left: ScatterNode[], right: ScatterNode[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((node, index) => {
    const other = right[index];
    return (
      node.id === other.id &&
      node.type === other.type &&
      node.position.x === other.position.x &&
      node.position.y === other.position.y &&
      node.width === other.width &&
      node.height === other.height &&
      node.selected === other.selected &&
      node.data === other.data
    );
  });
}

function eventClientPosition(event: MouseEvent | TouchEvent): FlowPosition | null {
  if ("changedTouches" in event) {
    const touch = event.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  return { x: event.clientX, y: event.clientY };
}

function nodeIdFromConnectionEvent(event: MouseEvent | TouchEvent): string | null {
  const clientPosition = eventClientPosition(event);
  const pointTarget = clientPosition ? document.elementFromPoint(clientPosition.x, clientPosition.y) : null;
  const eventTarget = event.target instanceof Element ? event.target : null;

  for (const target of [pointTarget, eventTarget]) {
    const nodeElement = target?.closest(".react-flow__node[data-id]");
    const nodeId = nodeElement?.getAttribute("data-id");
    if (nodeId) return nodeId;
  }

  return null;
}

function nodeIdNearConnectionEvent(event: MouseEvent | TouchEvent, radius = 32): string | null {
  const directNodeId = nodeIdFromConnectionEvent(event);
  if (directNodeId) return directNodeId;
  const point = eventClientPosition(event);
  if (!point) return null;
  const nodeElements = Array.from(document.querySelectorAll<HTMLElement>(".react-flow__node[data-id]"));
  let nearest: { id: string; distance: number } | null = null;
  for (const element of nodeElements) {
    const id = element.getAttribute("data-id");
    if (!id) continue;
    const rect = element.getBoundingClientRect();
    const dx = Math.max(rect.left - point.x, 0, point.x - rect.right);
    const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom);
    const distance = Math.hypot(dx, dy);
    if (distance <= radius && (!nearest || distance < nearest.distance)) nearest = { id, distance };
  }
  return nearest?.id ?? null;
}

function nearestHandleIdsOnNode(nodeId: string, handleType: "source" | "target", clientPosition: FlowPosition): Array<string | undefined> {
  if (typeof CSS === "undefined") return [undefined];
  const nodeElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`);
  if (!nodeElement) return [undefined];
  const handles = Array.from(nodeElement.querySelectorAll<HTMLElement>(`.react-flow__handle.${handleType}`));
  handles.sort((left, right) => {
    const leftRect = left.getBoundingClientRect();
    const rightRect = right.getBoundingClientRect();
    const leftDistance = Math.hypot(leftRect.x + leftRect.width / 2 - clientPosition.x, leftRect.y + leftRect.height / 2 - clientPosition.y);
    const rightDistance = Math.hypot(rightRect.x + rightRect.width / 2 - clientPosition.x, rightRect.y + rightRect.height / 2 - clientPosition.y);
    return leftDistance - rightDistance;
  });
  return handles.length ? handles.map((handle) => handle.getAttribute("data-handleid") || undefined) : [undefined];
}

function pruneSavedMediaForRemovedAttachments(
  savedMedia: ModelLibraryItem[],
  removedAttachments: Attachment[],
  remainingNodes: ScatterNode[]
): ModelLibraryItem[] {
  const removedMedia = removedAttachments.filter((attachment) => attachment.kind === "image" || attachment.kind === "video");
  if (!removedMedia.length || !savedMedia.length) return savedMedia;

  return savedMedia.filter((item) => {
    const matchesRemoved = removedMedia.some((attachment) =>
      item.attachmentId === attachment.id
      || Boolean(item.storedPath && attachment.storedPath && item.storedPath === attachment.storedPath)
    );
    if (!matchesRemoved) return true;

    return remainingNodes.some((node) => node.data.attachments.some((attachment) =>
      attachment.id === item.attachmentId
      || Boolean(item.storedPath && attachment.storedPath && item.storedPath === attachment.storedPath)
    ));
  });
}

function nodeBounds(node: ScatterNode): { width: number; height: number } {
  const measured = (node as MeasuredScatterNode).measured;
  const renderedNode = typeof document === "undefined" || typeof CSS === "undefined"
    ? null
    : document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(node.id)}"]`);

  return {
    width: renderedNode?.offsetWidth || measured?.width || node.width || TASK_NODE_WIDTH,
    height: renderedNode?.offsetHeight || measured?.height || node.height || TASK_NODE_HEIGHT
  };
}

function positionIntersectsNode(position: FlowPosition, node: ScatterNode): boolean {
  const bounds = nodeBounds(node);
  const left = position.x;
  const right = position.x + TASK_NODE_WIDTH;
  const top = position.y;
  const bottom = position.y + TASK_NODE_HEIGHT;
  const nodeLeft = node.position.x;
  const nodeRight = node.position.x + bounds.width;
  const nodeTop = node.position.y;
  const nodeBottom = node.position.y + bounds.height;

  return left < nodeRight && right > nodeLeft && top < nodeBottom && bottom > nodeTop;
}

function isConnectionDropPositionOpen(position: FlowPosition, nodes: ScatterNode[]): boolean {
  return nodes.every((node) => !positionIntersectsNode(position, node));
}

function findConnectionDropPosition(dropPosition: FlowPosition, handleType: ConnectionStart["handleType"], sourceNode: ScatterNode, nodes: ScatterNode[]): FlowPosition {
  const sourceBounds = nodeBounds(sourceNode);
  const directionalGap = 16;
  const base = roundPosition({
    x: handleType === "source" ? dropPosition.x : dropPosition.x - TASK_NODE_WIDTH,
    y: dropPosition.y - TASK_NODE_HEIGHT / 2
  });

  const directionAdjusted = positionIntersectsNode(base, sourceNode)
    ? roundPosition({
        ...base,
        x: handleType === "source" ? sourceNode.position.x + sourceBounds.width + directionalGap : sourceNode.position.x - TASK_NODE_WIDTH - directionalGap
      })
    : base;
  if (isConnectionDropPositionOpen(directionAdjusted, nodes)) return directionAdjusted;

  const offsets = [0, 48, -48, 96, -96, 144, -144, 192, -192, 240, -240, 288, -288];
  for (const yOffset of offsets) {
    const candidate = roundPosition({
      x: directionAdjusted.x,
      y: directionAdjusted.y + yOffset
    });
    if (isConnectionDropPositionOpen(candidate, nodes)) return candidate;
  }

  for (const xOffset of offsets.slice(1)) {
    for (const yOffset of offsets) {
      const candidate = roundPosition({
        x: directionAdjusted.x + xOffset,
        y: directionAdjusted.y + yOffset
      });
      if (isConnectionDropPositionOpen(candidate, nodes)) return candidate;
    }
  }

  return directionAdjusted;
}

function findOpenPositionNear(
  preferred: FlowPosition,
  nodes: ScatterNode[],
  candidateBounds = { width: TASK_NODE_WIDTH, height: TASK_NODE_HEIGHT }
): FlowPosition {
  return suggestNodePosition(
    roundPosition(preferred),
    candidateBounds,
    nodes.map((node) => ({ ...node.position, ...nodeBounds(node) })),
    "near",
    TASK_NODE_VERTICAL_GAP
  );
}

function findOpenPositionToRight(
  preferred: FlowPosition,
  nodes: ScatterNode[],
  candidateBounds = { width: TASK_NODE_WIDTH, height: TASK_NODE_HEIGHT }
): FlowPosition {
  return suggestNodePosition(
    roundPosition(preferred),
    candidateBounds,
    nodes.map((node) => ({ ...node.position, ...nodeBounds(node) })),
    "right",
    TASK_NODE_VERTICAL_GAP
  );
}

function findOpenMediaOutputPositionToRight(preferred: FlowPosition, nodes: ScatterNode[]): FlowPosition {
  return findOpenPositionToRight(preferred, nodes, {
    width: TASK_NODE_WIDTH,
    height: MEDIA_OUTPUT_ESTIMATED_HEIGHT
  });
}

function canReceiveMediaOutput(node: ScatterNode | undefined, kind: "image" | "video"): node is ScatterNode {
  if (!node || !isMediaNode(node)) return false;
  const currentKind = mediaKindOf(node);
  return currentKind === kind || (node.data.nodeKind === "media-reference" && currentKind === null);
}

function canReceiveAudioOutput(node: ScatterNode | undefined): node is ScatterNode {
  if (!node || (node.data.nodeKind !== "audio-reference" && node.data.nodeKind !== "media-reference")) return false;
  const currentKind = mediaKindOf(node);
  return currentKind === "audio";
}

function hasUnfilledConnectedMediaInput(nodeId: string, nodes: ScatterNode[], edges: ScatterEdge[]): boolean {
  return edges.some((edge) => {
    if (edge.target !== nodeId) return false;
    const source = nodes.find((node) => node.id === edge.source);
    return Boolean(source && isMediaNode(source) && source.data.attachments.length === 0);
  });
}

function findOpenPositionToLeft(
  preferred: FlowPosition,
  nodes: ScatterNode[],
  candidateBounds = { width: TASK_NODE_WIDTH, height: TASK_NODE_HEIGHT }
): FlowPosition {
  return suggestNodePosition(
    roundPosition(preferred),
    candidateBounds,
    nodes.map((node) => ({ ...node.position, ...nodeBounds(node) })),
    "left",
    TASK_NODE_VERTICAL_GAP
  );
}

function connectionFromStart(connectionStart: ConnectionStart, targetNodeId: string): Pick<ScatterEdge, "source" | "sourceHandle" | "target" | "targetHandle"> | null {
  if (connectionStart.nodeId === targetNodeId) return null;

  return connectionStart.handleType === "source"
    ? { source: connectionStart.nodeId, sourceHandle: connectionStart.handleId, target: targetNodeId }
    : { source: targetNodeId, target: connectionStart.nodeId, targetHandle: connectionStart.handleId };
}

function isConnectionAllowed(connection: Pick<ScatterEdge, "source" | "sourceHandle" | "target" | "targetHandle">, edges: ScatterEdge[], nodes: ScatterNode[]): boolean {
  if (!connection.source || !connection.target || connection.source === connection.target) return false;
  if (edges.some((edge) => edge.source === connection.source && edge.target === connection.target && (!connection.sourceHandle || edge.sourceHandle === connection.sourceHandle) && (!connection.targetHandle || edge.targetHandle === connection.targetHandle))) return false;
  const sourceNode = nodes.find((node) => node.id === connection.source);
  const targetNode = nodes.find((node) => node.id === connection.target);
  if (sourceNode?.data.nodeKind === "audio-extract" && !connection.sourceHandle) {
    return canReceiveAudioOutput(targetNode)
      && !edges.some((edge) => edge.source === sourceNode.id && !edge.sourceHandle);
  }
  if (sourceNode && isMediaNode(sourceNode) && mediaKindOf(sourceNode) === "audio") {
    return Boolean(isPixverseGenerationKind(targetNode?.data.nodeKind) || targetNode?.data.nodeKind === "multitrack-editor");
  }
  if (targetNode?.data.nodeKind === "multitrack-editor") {
    const sourceKind = sourceNode ? mediaKindOf(sourceNode) : null;
    return Boolean(!connection.targetHandle && sourceNode && isMediaNode(sourceNode) && (sourceKind === "video" || sourceKind === "audio"));
  }
  if (!connection.targetHandle && targetNode?.data.nodeKind === "audio-extract") {
    const validVideo = Boolean(sourceNode && (mediaKindOf(sourceNode) === "video"
      || sourceNode.data.nodeKind === "media-reference" && mediaKindOf(sourceNode) === null && sourceNode.data.attachments.length === 0));
    return validVideo && !edges.some((edge) => edge.target === targetNode.id && !edge.targetHandle);
  }
  if (targetNode?.data.nodeKind === "video-first-frame-replace") {
    if (connection.targetHandle || !sourceNode || !isMediaNode(sourceNode)) return false;
    const sourceKind = mediaKindOf(sourceNode);
    if (!sourceKind && (sourceNode.data.nodeKind !== "media-reference" || sourceNode.data.attachments.length > 0)) return false;
    const incoming = edges.filter((edge) => edge.target === targetNode.id);
    const incomingKinds = incoming
      .map((edge) => mediaKindOf(nodes.find((node) => node.id === edge.source)))
      .filter((kind): kind is "image" | "video" => kind === "image" || kind === "video");
    const imageCount = incomingKinds.filter((kind) => kind === "image").length;
    const videoCount = incomingKinds.filter((kind) => kind === "video").length;
    if (incoming.length >= 3) return false;
    if (sourceKind === "image") return imageCount < 2;
    if (sourceKind === "video") return videoCount < 1;
    return incoming.length < 3;
  }
  if (targetNode?.data.nodeKind === "viggle-swap-demo") {
    const handle = connection.targetHandle;
    const sourceKind = sourceNode?.data.nodeKind;
    const promptInput = handle === "tri-view-prompt" || handle === "keyframe-prompt";
    const expectedMediaKind = handle === "person-photo" ? "image" : handle === "source-video" ? "video" : null;
    const validPromptSource = sourceKind === "task" || sourceKind === "generic-prompt" || sourceKind === "model-call" || sourceKind === "text-output" || !sourceKind;
    const mediaInputReadyToClassify = Boolean(sourceNode && isMediaNode(sourceNode)
      && (mediaKindOf(sourceNode) === expectedMediaKind
        || mediaKindOf(sourceNode) === null && sourceNode.data.attachments.length === 0));
    return Boolean(sourceNode && (promptInput ? validPromptSource : expectedMediaKind && mediaInputReadyToClassify))
      && !edges.some((edge) => edge.source === sourceNode?.id && edge.target === targetNode.id)
      && !edges.some((edge) => edge.target === targetNode.id && edge.targetHandle === handle);
  }
  if (targetNode?.data.nodeKind === "viggle-swap-demo2") {
    const handle = connection.targetHandle;
    const expectedKind = handle === "replaced-frame" ? "image" : handle === "source-video" ? "video" : null;
    const connectedKind = sourceNode && isMediaNode(sourceNode) ? mediaKindOf(sourceNode) : null;
    const emptyUnclassifiedMedia = Boolean(sourceNode?.data.nodeKind === "media-reference" && sourceNode.data.attachments.length === 0);
    return Boolean(expectedKind && sourceNode && isMediaNode(sourceNode)
      && (connectedKind === expectedKind || emptyUnclassifiedMedia))
      && !edges.some((edge) => edge.source === sourceNode?.id && edge.target === targetNode.id)
      && !edges.some((edge) => edge.target === targetNode.id && edge.targetHandle === handle);
  }
  if (targetNode?.data.nodeKind === "viggle-image-generation") {
    const handle = connection.targetHandle;
    if (handle === "prompt") {
      const promptKind = sourceNode?.data.nodeKind;
      return Boolean(sourceNode && (promptKind === "task" || promptKind === "generic-prompt" || promptKind === "model-call" || promptKind === "text-output" || !promptKind))
        && !edges.some((edge) => edge.target === targetNode.id && edge.targetHandle === "prompt");
    }
    if (handle !== "reference-image" || !sourceNode || !isMediaNode(sourceNode)) return false;
    const sourceKind = mediaKindOf(sourceNode);
    const emptyUnclassifiedMedia = sourceNode.data.nodeKind === "media-reference" && sourceNode.data.attachments.length === 0;
    if (sourceKind !== "image" && !emptyUnclassifiedMedia) return false;
    const connectedImageCount = edges
      .filter((edge) => edge.target === targetNode.id && edge.targetHandle === "reference-image")
      .flatMap((edge) => nodes.find((node) => node.id === edge.source)?.data.attachments || [])
      .filter((attachment) => mediaKindOfAttachment(attachment) === "image").length;
    const candidateImageCount = sourceNode.data.attachments
      .filter((attachment) => mediaKindOfAttachment(attachment) === "image").length;
    return connectedImageCount + candidateImageCount <= 8
      && !edges.some((edge) => edge.source === sourceNode.id && edge.target === targetNode.id && edge.targetHandle === handle);
  }
  if (!connection.targetHandle && targetNode?.data.nodeKind === "depth-conversion") {
    return Boolean(sourceNode && isMediaNode(sourceNode))
      && !edges.some((edge) => edge.target === targetNode.id && !edge.targetHandle);
  }
  if (!connection.sourceHandle && sourceNode?.data.nodeKind === "depth-conversion") {
    const outputKind = sourceNode.data.depthOutputKind;
    return Boolean(targetNode && isMediaNode(targetNode)
      && (!outputKind || canReceiveMediaOutput(targetNode, outputKind)))
      && !edges.some((edge) => edge.source === sourceNode.id && !edge.sourceHandle);
  }
  if (!connection.sourceHandle && sourceNode?.data.nodeKind === "viggle-swap-demo2") {
    return Boolean(targetNode && isMediaNode(targetNode) && canReceiveMediaOutput(targetNode, "video"))
      && !edges.some((edge) => edge.source === sourceNode.id && !edge.sourceHandle);
  }
  if (!connection.targetHandle && targetNode?.data.nodeKind === "video-frame-extract") {
    const hasVideoInput = Boolean(sourceNode && (mediaKindOf(sourceNode) === "video"
      || sourceNode.data.nodeKind === "media-reference" && mediaKindOf(sourceNode) === null));
    return hasVideoInput && !edges.some((edge) => edge.target === targetNode.id && !edge.targetHandle);
  }
  if (!connection.targetHandle && targetNode?.data.nodeKind === "video-processing") {
    const hasVideoInput = Boolean(sourceNode && (mediaKindOf(sourceNode) === "video"
      || sourceNode.data.nodeKind === "media-reference" && mediaKindOf(sourceNode) === null));
    return hasVideoInput && !edges.some((edge) => edge.target === targetNode.id && !edge.targetHandle);
  }
  if (!connection.targetHandle && (!targetNode?.data.nodeKind || targetNode.data.nodeKind === "task")) {
    if (sourceNode?.data.nodeKind === "model-call") {
      return !edges.some((edge) => edge.target === targetNode?.id && !edge.targetHandle);
    }
    return false;
  }
  if (!connection.targetHandle && sourceNode?.data.nodeKind === "video-frame-extract") {
    return Boolean(targetNode && (targetNode.data.nodeKind === "image-reference" || targetNode.data.nodeKind === "media-reference"))
      && !edges.some((edge) => edge.source === sourceNode.id && !edge.sourceHandle);
  }
  const pendingEdges = [...edges, { ...connection, id: "pending-replication-connection" }];
  const replicationModeOf = (node: ScatterNode | undefined): ReplicationMode | undefined => node?.data.replicationMode
    || (node?.data.pixverseMode === "image" ? "photo" : node?.data.pixverseMode === "video" ? "video" : undefined)
    || (node ? inferReplicationMode(node, nodes, pendingEdges) : undefined);

  if (targetNode?.data.nodeKind === "generic-prompt"
    && (sourceNode?.data.nodeKind === "replication-analysis"
      || sourceNode?.data.nodeKind === "replication-section"
      || sourceNode?.data.nodeKind === "replication-comparison")) {
    const sourceMode = replicationModeOf(sourceNode);
    const targetMode = replicationModeOf(targetNode);
    const sourceAnalysisId = sourceNode.data.nodeKind === "replication-analysis"
      ? sourceNode.id
      : sourceNode.data.replicationAnalysisNodeId;
    if (!isReplicationPromptCompatible(sourceMode, targetMode, sourceAnalysisId, targetNode.data.replicationAnalysisNodeId)) return false;
  }

  if (connection.targetHandle) {
    if (edges.some((edge) => edge.target === connection.target && edge.targetHandle === connection.targetHandle)) return false;
  } else {
    if (targetNode?.data.nodeKind === "text-output") {
      return sourceNode?.data.nodeKind === "model-call"
        && !edges.some((edge) => edge.target === targetNode.id && !edge.targetHandle);
    }
    if (targetNode?.data.nodeKind === "viggle-remake") {
      const sourceKind = sourceNode?.data.nodeKind;
      const sourceMediaKind = mediaKindOf(sourceNode);
      if (sourceNode && isMediaNode(sourceNode)) {
        if (!sourceNode || isTargetMediaNode(sourceNode, nodes, edges)) return false;
        const incomingMediaKinds = edges
          .filter((edge) => edge.target === targetNode.id && !edge.targetHandle)
          .map((edge) => mediaKindOf(nodes.find((node) => node.id === edge.source)));
        if (sourceMediaKind === "video") return !incomingMediaKinds.includes("video");
        if (sourceMediaKind === "image") return incomingMediaKinds.filter((kind) => kind === "image").length < 10;
        return incomingMediaKinds.filter((kind) => kind === null).length < 1;
      }
      return sourceKind === "generic-prompt" || sourceKind === "task" || sourceKind === "model-call" || sourceKind === "text-output" || !sourceKind;
    }
    if (targetNode?.data.nodeKind === "model-call") {
      return Boolean(sourceNode && (isMediaNode(sourceNode)
        || sourceNode.data.nodeKind === "task"
        || sourceNode.data.nodeKind === "generic-prompt"
        || sourceNode.data.nodeKind === "model-call"
        || sourceNode.data.nodeKind === "text-output"
        || sourceNode.data.nodeKind === "replication-analysis"
        || sourceNode.data.nodeKind === "replication-section"
        || sourceNode.data.nodeKind === "replication-comparison"));
    }
    if (isPixverseGenerationKind(targetNode?.data.nodeKind)) {
      const sourceKind = sourceNode?.data.nodeKind;
      const sourceMediaKind = mediaKindOf(sourceNode);
      const isTypedMediaSource = Boolean(sourceNode && isMediaNode(sourceNode) && sourceMediaKind);
      const targetMode = replicationModeOf(targetNode);
      const sourceMode = sourceKind === "generic-prompt" ? replicationModeOf(sourceNode) : undefined;
      if (sourceKind === "generic-prompt" && targetNode && !isReplicationPromptCompatible(sourceMode, targetMode,
        sourceNode?.data.replicationAnalysisNodeId, targetNode.data.replicationAnalysisNodeId)) return false;
      // An explicit wire into PixVerse is an explicit choice of generation input.
      if (isTypedMediaSource) return true;
      return !sourceKind || sourceKind === "media-reference" || sourceKind === "image-reference" || sourceKind === "video-reference" || sourceKind === "task" || sourceKind === "generic-prompt" || sourceKind === "model-call" || sourceKind === "text-output" || sourceKind === "seedance-generation";
    }
    if (targetNode?.data.nodeKind === "replication-comparison") {
      const expectedMediaKind = targetNode.data.replicationMode === "photo" ? "image" : "video";
      const incomingCount = edges.filter((edge) => edge.target === targetNode.id && !edge.targetHandle).length;
      const sourceMediaKind = sourceNode?.data.mediaKind
        || (sourceNode?.data.nodeKind === "image-reference" ? "image" : sourceNode?.data.nodeKind === "video-reference" ? "video" : undefined);
      return incomingCount < 2
        && (sourceNode?.data.nodeKind === "image-reference" || sourceNode?.data.nodeKind === "video-reference")
        && sourceMediaKind === expectedMediaKind;
    }
    if (targetNode?.data.nodeKind === "generic-prompt"
      && (sourceNode?.data.nodeKind === "replication-analysis"
        || sourceNode?.data.nodeKind === "replication-section"
        || sourceNode?.data.nodeKind === "replication-comparison")) return true;
    if (targetNode?.data.nodeKind === "text-note") {
      // Text notes take multiple media references via edges; mirror the
      // source filter in useLocalReferenceMedia so an accepted edge always
      // shows up as a reference row.
      return Boolean(sourceNode && (
        sourceNode.data.nodeKind === "image-reference"
        || sourceNode.data.nodeKind === "video-reference"
        || (sourceNode.data.nodeKind === "media-reference" && (mediaKindOf(sourceNode) === "image" || mediaKindOf(sourceNode) === "video"))
      ));
    }
    const incomingEdges = edges.filter((edge) => edge.target === connection.target);
    const isTaskTarget = targetNode?.data.nodeKind === "generic-prompt" || targetNode?.data.nodeKind === "seedance-generation";
    const isMediaReferenceSource = Boolean(sourceNode && isMediaNode(sourceNode));

    if (isTaskTarget && isMediaReferenceSource) return true;
    if (incomingEdges.some((edge) => {
      const parent = nodes.find((node) => node.id === edge.source);
      return !isMediaNode(parent);
    })) return false;
    if (incomingEdges.length && !isTaskTarget) return false;
  }
  return true;
}

function inferReplicationMode(node: ScatterNode, nodes: ScatterNode[], edges: ScatterEdge[]): ReplicationMode | undefined {
  if (node.data.replicationMode) return node.data.replicationMode;
  const parentModes = new Set(edges
    .filter((edge) => edge.target === node.id && !edge.targetHandle)
    .map((edge) => nodes.find((parent) => parent.id === edge.source))
    .map((parent) => parent?.data.replicationMode
      || (parent?.data.mediaKind === "image" ? "photo" : parent?.data.mediaKind === "video" ? "video" : undefined))
    .filter((mode): mode is ReplicationMode => mode === "photo" || mode === "video"));
  return parentModes.size === 1 ? [...parentModes][0] : undefined;
}

function promptForReplicationAnalysis(
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  analysisNodeId: string,
  mode: ReplicationMode
): ScatterNode | undefined {
  const analysisSectionIds = new Set(nodes
    .filter((node) => node.data.nodeKind === "replication-section" && node.data.replicationAnalysisNodeId === analysisNodeId)
    .map((node) => node.id));
  const linkedPromptIds = new Set(edges
    .filter((edge) => analysisSectionIds.has(edge.source))
    .map((edge) => nodes.find((node) => node.id === edge.target))
    .filter((node): node is ScatterNode => node?.data.nodeKind === "generic-prompt")
    .map((node) => node.id));
  for (const edge of edges) {
    const source = nodes.find((node) => node.id === edge.source);
    if (source?.data.nodeKind !== "replication-analysis"
      && !(source?.data.nodeKind === "replication-comparison" && source.data.replicationAnalysisNodeId === analysisNodeId)) continue;
    if (edge.source !== analysisNodeId && source?.data.replicationAnalysisNodeId !== analysisNodeId) continue;
    const target = nodes.find((node) => node.id === edge.target);
    if (target?.data.nodeKind === "generic-prompt") linkedPromptIds.add(target.id);
  }
  return nodes
    .filter((node) => {
      if (node.data.nodeKind !== "generic-prompt"
        || (node.data.replicationAnalysisNodeId !== analysisNodeId && !linkedPromptIds.has(node.id))
        || (node.data.replicationAnalysisNodeId && node.data.replicationAnalysisNodeId !== analysisNodeId)) return false;
      const hasForeignSectionInputs = edges.some((edge) => {
        if (edge.target !== node.id) return false;
        const source = nodes.find((candidate) => candidate.id === edge.source);
        return source?.data.nodeKind === "replication-section"
          && (source.data.replicationAnalysisNodeId !== analysisNodeId || (source.data.replicationMode && source.data.replicationMode !== mode));
      });
      if (hasForeignSectionInputs) return false;
      const inferredMode = node.data.replicationMode || inferReplicationMode(node, nodes, edges);
      return inferredMode === mode || (!inferredMode && node.data.replicationAnalysisNodeId === analysisNodeId);
    })
    .sort((a, b) => Number(b.data.replicationAnalysisNodeId === analysisNodeId) - Number(a.data.replicationAnalysisNodeId === analysisNodeId))[0];
}

function edgesForExistingNodes(edges: ScatterEdge[], nodes: ScatterNode[]): ScatterEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));
  return edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
}

function nextSectionName(groups: CanvasGroup[], formatName: (index: number) => string): string {
  const existingNames = new Set(groups.map((group) => group.name));
  let index = 1;
  while (existingNames.has(formatName(index))) index += 1;
  return formatName(index);
}

function defaultTaskTitle(nodes: ScatterNode[], t: ReturnType<typeof createTranslator>): string {
  const nextNumber =
    nodes.reduce((max, node) => {
    const match = /^(?:新建任务|文本输入|New task|Text input)\s+(\d+)$/.exec(node.data.title.trim());
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
  return t("task.defaultTitle", { count: nextNumber });
}

function emptyNode(position: { x: number; y: number }, existingNodes: ScatterNode[], t: ReturnType<typeof createTranslator>): ScatterNode {
  return {
    id: nanoid(),
    type: "task",
    position,
    data: {
      nodeKind: "task",
      title: defaultTaskTitle(existingNodes, t),
      body: "",
      attachments: [],
      effort: "xhigh",
      planMode: false,
      runMode: "flow"
    }
  };
}

function cloneCanvasNode(node: ScatterNode): ScatterNode {
  return {
    ...node,
    position: { ...node.position },
    data: {
      ...node.data,
      attachments: node.data.attachments.map((attachment) => ({ ...attachment }))
    }
  };
}

function resetViggleSwapDemoRuntime(data: ScatterNodeData): ScatterNodeData {
  if (data.nodeKind === "viggle-swap-demo2") return {
    ...data,
    viggleSwapDemo2Status: "idle",
    viggleSwapDemo2Phase: undefined,
    viggleSwapDemo2Percent: undefined,
    viggleSwapDemo2JobId: undefined,
    viggleSwapDemo2Error: undefined,
    viggleSwapDemo2OutputNodeId: undefined,
    viggleSwapDemo2RequestSnapshot: undefined,
    viggleSwapDemo2ResponseSnapshot: undefined
  };
  if (data.nodeKind !== "viggle-swap-demo") return data;
  return {
    ...data,
    viggleSwapDemoStatus: "idle",
    viggleSwapDemoStage: "three-view",
    viggleSwapDemoPhase: undefined,
    viggleSwapDemoPercent: undefined,
    viggleSwapDemoJobId: undefined,
    viggleSwapDemoError: undefined,
    viggleSwapDemoStopRequested: false,
    viggleSwapDemoFrameWidth: undefined,
    viggleSwapDemoFrameHeight: undefined,
    viggleSwapDemoArtifacts: undefined,
    viggleSwapDemoRecords: undefined
  };
}

function duplicateNodeAt(source: ScatterNode, position: FlowPosition, id = nanoid()): ScatterNode {
  const cloned = cloneCanvasNode(source);
  return {
    ...cloned,
    id,
    selected: true,
    position: roundPosition(position),
    data: resetViggleSwapDemoRuntime(cloned.data)
  };
}

function optionDuplicatePreviewNodes(drag: OptionDuplicateDrag, position: FlowPosition): ScatterNode[] {
  const source = drag.originalNodes.find((node) => node.id === drag.sourceId);
  if (!source) return drag.originalNodes.map(cloneCanvasNode);

  const restoredNodes = drag.originalNodes.map((node) => ({
    ...cloneCanvasNode(node),
    selected: false
  }));
  return [...restoredNodes, duplicateNodeAt(source, position, drag.duplicateId)];
}

function nodeForDocument(node: ScatterNode): ScatterNode {
  const { attachments, ...dataRest } = node.data;
  const documentNode: ScatterNode = {
    id: node.id,
    type: "task",
    position: { ...node.position },
    data: {
      ...dataRest,
      attachments: attachments.map((attachment) => ({ ...attachment }))
    } as ScatterNodeData
  };

  if (typeof node.width === "number") documentNode.width = node.width;
  if (typeof node.height === "number") documentNode.height = node.height;
  return documentNode;
}

function edgeForDocument(edge: ScatterEdge): ScatterEdge {
  return {
    id: edge.id,
    source: edge.source,
    sourceHandle: edge.sourceHandle,
    target: edge.target,
    targetHandle: edge.targetHandle,
    label: edge.label,
    ...(edge.routePoints?.length ? { routePoints: edge.routePoints.map((point) => ({ ...point })) } : {})
  };
}

function groupForDocument(group: CanvasGroup): CanvasGroup {
  const doc: CanvasGroup = {
    id: group.id,
    name: group.name,
    nodeIds: [...group.nodeIds],
    childGroupIds: [...group.childGroupIds],
    ...(group.collapsed ? { collapsed: true } : {})
  };
  if (group.bounds) doc.bounds = { ...group.bounds };
  if (group.parentGroupId) doc.parentGroupId = group.parentGroupId;
  if (group.layout) doc.layout = group.layout;
  if (group.appearance) doc.appearance = { ...group.appearance };
  return doc;
}

function projectCanvasIdentity(project: ScatterProjectInfo): string {
  return `${project.path}\u0000${project.canvasId ?? ""}`;
}

type CanvasDocumentSnapshot = {
  identity: string;
  project: ScatterProjectInfo;
  projectName: string;
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
  executionMode?: ScatterDocument["executionMode"];
  modelLibrary: ModelLibraryItem[];
  viewport: ScatterDocument["viewport"];
};

function toDocument(
  projectName: string,
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  groups: CanvasGroup[] = [],
  executionMode?: ScatterDocument["executionMode"],
  modelLibrary?: ModelLibraryItem[],
  canvasId?: string,
  viewport?: ScatterDocument["viewport"]
): ScatterDocument {
  return {
    version: 1,
    projectName,
    ...(canvasId ? { canvasId } : {}),
    updatedAt: new Date().toISOString(),
    viewport: viewport ?? { x: 0, y: 0, zoom: 1 },
    nodes: nodes.map(nodeForDocument),
    edges: edges.map(edgeForDocument),
    ...(groups.length ? { groups: groups.map(groupForDocument) } : {}),
    ...(executionMode ? { executionMode } : {}),
    ...(modelLibrary?.length ? { modelLibrary } : {})
  };
}

function documentContentKey(
  projectName: string,
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  groups: CanvasGroup[] = [],
  executionMode?: ScatterDocument["executionMode"],
  modelLibrary?: ModelLibraryItem[],
  canvasId?: string,
  viewport?: ScatterDocument["viewport"]
): string {
  const document = toDocument(projectName, nodes, edges, groups, executionMode, modelLibrary, canvasId, viewport);
  return documentContentKeyFromDocument(document);
}

function documentContentKeyFromDocument(document: ScatterDocument): string {
  return JSON.stringify({
    projectName: document.projectName,
    canvasId: document.canvasId,
    viewport: document.viewport,
    nodes: document.nodes,
    edges: document.edges,
    groups: document.groups ?? [],
    modelLibrary: document.modelLibrary ?? [],
    executionMode: document.executionMode
  });
}

async function filesToInputs(files: FileList | File[], source: "upload" | "drop" | "paste"): Promise<AttachmentInput[]> {
  const inputs: AttachmentInput[] = [];
  for (const file of Array.from(files)) {
    const maybePath = (file as File & { path?: string }).path;
    if (maybePath) {
      inputs.push({
        name: file.name,
        mime: file.type,
        source,
        path: maybePath,
        linkToSource: source === "drop" && (file.type.startsWith("image/") || file.type.startsWith("video/") || /\.(png|jpe?g|webp|gif|avif|bmp|tiff?|heic|heif|mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name))
      });
      continue;
    }

    const bytes = await file.arrayBuffer();
    inputs.push({
      name: file.name || `pasted-${Date.now()}`,
      mime: file.type,
      source,
      bytes
    });
  }
  return inputs;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

function isClipboardImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif|svg|bmp|tiff?)$/i.test(file.name);
}

function isDroppedVideoFile(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name);
}

function isDroppedAudioFile(file: File): boolean {
  return file.type.startsWith("audio/") || /\.(aac|aiff?|flac|m4a|mp3|oga|ogg|opus|wav|wma)$/i.test(file.name);
}

function App(): ReactElement {
  const {
    project,
    document: scatterDocument,
    nodes,
    edges,
    groups,
    selectedNodeId,
    drawer,
    theme,
    canUndo,
    canRedo,
    isSaving,
    setProjectDocument,
    renameProjectName,
    renameCanvasName,
    clearProject,
    replaceCanvasLive,
    commitCanvasChange,
    beginHistoryTransaction,
    commitHistoryTransaction,
    cancelHistoryTransaction,
    undo,
    redo,
    updateNodeData,
    appendAttachments,
    setSelectedNodeId,
    setDrawer,
    setTheme,
    setStatus,
    setPixverseImageDefaultModel: setCommittedPixverseImageDefaultModel,
    pixverseHiddenModels,
    setPixverseHiddenModels: setCommittedPixverseHiddenModels,
    setRunningNodeId,
    setSaving,
    removeAttachment: removeAttachmentFromStore,
    markNodeRun
  } = useScatterStore(useShallow((state) => ({
    project: state.project,
    document: state.document,
    nodes: state.nodes,
    edges: state.edges,
    groups: state.groups,
    selectedNodeId: state.selectedNodeId,
    drawer: state.drawer,
    theme: state.theme,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    isSaving: state.isSaving,
    setProjectDocument: state.setProjectDocument,
    renameProjectName: state.renameProjectName,
    renameCanvasName: state.renameCanvasName,
    clearProject: state.clearProject,
    replaceCanvasLive: state.replaceCanvasLive,
    commitCanvasChange: state.commitCanvasChange,
    beginHistoryTransaction: state.beginHistoryTransaction,
    commitHistoryTransaction: state.commitHistoryTransaction,
    cancelHistoryTransaction: state.cancelHistoryTransaction,
    undo: state.undo,
    redo: state.redo,
    updateNodeData: state.updateNodeData,
    appendAttachments: state.appendAttachments,
    setSelectedNodeId: state.setSelectedNodeId,
    setDrawer: state.setDrawer,
    setTheme: state.setTheme,
    setStatus: state.setStatus,
    setPixverseImageDefaultModel: state.setPixverseImageDefaultModel,
    pixverseHiddenModels: state.pixverseHiddenModels,
    setPixverseHiddenModels: state.setPixverseHiddenModels,
    setRunningNodeId: state.setRunningNodeId,
    setSaving: state.setSaving,
    removeAttachment: state.removeAttachment,
    markNodeRun: state.markNodeRun
  })));

  // Recover legacy depth outputs in the currently open canvas as well as when
  // a project is loaded. Some saved graphs contain the output node reference
  // but are missing the corresponding edge.
  // Return node data with per-task reference allocations normalized (seed a
  // stable alias for newly connected media, prune dangling records). This is
  // applied to the SAME commit as edge/node structural changes so an alias is
  // never written as a separate history entry that undo could fight.
  const normalizeReferenceNodes = useCallback(
    (baseNodes: ScatterNode[], baseEdges: ScatterEdge[]): ScatterNode[] => {
      const depthOutputIds = depthOutputVideoIds(baseNodes, baseEdges);
      return baseNodes.map((node) => {
        const kind = node.data.nodeKind;
        if (kind && !["task", "generic-prompt", "seedance-generation", "pixverse-generation", "pixverse-image-generation", "pixverse-video-generation", "viggle-remake"].includes(kind)) return node;
        const { assignments, body } = normalizeTaskAssignments(node, baseNodes, baseEdges, depthOutputIds);
        if (assignments === node.data.referenceAssignments && body === undefined) return node;
        return {
          ...node,
          data: {
            ...node.data,
            referenceAssignments: assignments,
            ...(body !== undefined ? { body } : {})
          }
        };
      });
    },
    []
  );

  const depthOutputNodeKey = useMemo(() => nodes
    .filter((node) => node.data.nodeKind === "depth-conversion"
      || node.data.nodeKind === "image-reference"
      || node.data.nodeKind === "video-reference")
    .map((node) => `${node.id}\u0000${node.data.nodeKind}\u0000${node.data.depthOutputNodeId || ""}`)
    .join("\u0001"), [nodes]);
  const depthOutputEdgeKey = useMemo(() => edges
    .map((edge) => `${edge.source}\u0000${edge.target}`)
    .join("\u0001"), [edges]);

  useEffect(() => {
    const current = useScatterStore.getState();
    const currentNodes = current.nodes;
    const currentEdges = current.edges;
    const nodesById = new Map(currentNodes.map((node) => [node.id, node]));
    const mediaOutputIds = new Set(currentNodes
      .filter((node) => node.data.nodeKind === "image-reference" || node.data.nodeKind === "video-reference")
      .map((node) => node.id));
    const outgoingTargetsByNode = new Map<string, string[]>();
    const existingPairs = new Set<string>();
    for (const edge of currentEdges) {
      existingPairs.add(`${edge.source}\u0000${edge.target}`);
      const targets = outgoingTargetsByNode.get(edge.source);
      if (targets) targets.push(edge.target);
      else outgoingTargetsByNode.set(edge.source, [edge.target]);
    }

    const restoredEdges = currentNodes.flatMap((node) => {
      if (node.data.nodeKind !== "depth-conversion" || !node.data.depthOutputNodeId) return [];
      const outputId = node.data.depthOutputNodeId;
      const outputNode = nodesById.get(outputId);
      if (!outputNode || (outputNode.data.nodeKind !== "image-reference" && outputNode.data.nodeKind !== "video-reference")) return [];
      const hasOtherOutput = (outgoingTargetsByNode.get(node.id) || []).some((targetId) => targetId !== outputId && mediaOutputIds.has(targetId));
      const pair = `${node.id}\u0000${outputId}`;
      if (hasOtherOutput || existingPairs.has(pair)) return [];
      existingPairs.add(pair);
      return [{ id: nanoid(), source: node.id, target: outputId }];
    });
    if (restoredEdges.length) {
      const nextEdges = [...currentEdges, ...restoredEdges];
      commitCanvasChange({ nodes: normalizeReferenceNodes(currentNodes, nextEdges), edges: nextEdges });
    }
  }, [commitCanvasChange, depthOutputEdgeKey, depthOutputNodeKey, normalizeReferenceNodes]);

  const [recentProjects, setRecentProjects] = useState<ScatterProjectInfo[]>([]);
  const [achievementState, setAchievementState] = useState<AchievementState>(() => ({
    ...defaultAchievementState,
    unlockedAt: {},
    projectPaths: [],
    usageDates: []
  }));
  const [achievementToastQueue, setAchievementToastQueue] = useState<AchievementDefinition[]>([]);
  const [activeView, setActiveView] = useState<AppView>("canvas");
  const [modelLibrary, setModelLibrary] = useState<ModelLibraryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [historyPreview, setHistoryPreview] = useState<HistoryVersionDetail | null>(null);
  const [historyPreviewViewport, setHistoryPreviewViewport] = useState<ScatterDocument["viewport"] | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetsNodeId, setPresetsNodeId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mediaPickerTargetNodeId, setMediaPickerTargetNodeId] = useState<string | null>(null);
  const [timelineEditorNodeId, setTimelineEditorNodeId] = useState<string | null>(null);
  const [canvasNodeReturnId, setCanvasNodeReturnId] = useState<string | null>(null);
  const [viggleRunFeedback, setViggleRunFeedback] = useState<{ tone: "loading" | "positive" | "negative"; message: string } | null>(null);
  const [canvasTitleEditing, setCanvasTitleEditing] = useState(false);
  const [canvasTitleDraft, setCanvasTitleDraft] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [githubCanvasDialogOpen, setGithubCanvasDialogOpen] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [themePreference, setThemePreference] = useState<ThemePreference>(defaultAppSettings.themePreference);
  const [systemTheme, setSystemTheme] = useState<"light" | "dark">(() => systemColorTheme());
  const [language, setLanguage] = useState<LanguagePreference>(defaultAppSettings.language);
  const [translucentBackground, setTranslucentBackground] = useState<boolean>(defaultAppSettings.translucentBackground);
  const [assistantProvider, setAssistantProvider] = useState<AssistantProvider>(defaultAppSettings.assistantProvider);
  const [modelCallDefaultProvider, setModelCallDefaultProvider] = useState<ModelCallProvider>(defaultAppSettings.modelCallDefaultProvider);
  const [modelCallDefaultModel, setModelCallDefaultModel] = useState(defaultAppSettings.modelCallDefaultModel);
  const [modelCallDefaultBaseUrl, setModelCallDefaultBaseUrl] = useState(defaultAppSettings.modelCallDefaultBaseUrl);
  const [pixverseImageDefaultModel, setPixverseImageDefaultModel] = useState(defaultAppSettings.pixverseImageDefaultModel);
  const [assistantProviderOnboardingCompleted, setAssistantProviderOnboardingCompleted] = useState<boolean>(
    defaultAppSettings.assistantProviderOnboardingCompleted
  );
  const [assistantProviderPreferenceOpen, setAssistantProviderPreferenceOpen] = useState(false);
  const [accessibilityPermissionOpen, setAccessibilityPermissionOpen] = useState(false);
  const [accessibilityTrusted, setAccessibilityTrusted] = useState<boolean | null>(null);
  const [updateState, setUpdateState] = useState<AppUpdateState>(initialUpdateState);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionPreview, setConnectionPreview] = useState<ConnectionHoverTarget | null>(null);
  const [connectionNodePicker, setConnectionNodePicker] = useState<ConnectionNodePickerState | null>(null);
  const [canvasTool, setCanvasTool] = useState<CanvasTool>("select");
  const [canvasToolPreferences, setCanvasToolPreferences] = useState<CanvasToolPreferences>(readCanvasToolPreferences);
  const [canvasListView, setCanvasListView] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupExecutionStates, setGroupExecutionStates] = useState<Record<string, CanvasGroupExecutionState>>({});
  const [groupToolboxOpen, setGroupToolboxOpen] = useState(false);
  const [canvasToolboxOpen, setCanvasToolboxOpen] = useState(false);
  const [groupToolboxTargetId, setGroupToolboxTargetId] = useState<string | null>(null);
  const groupCancelRequestedRef = useRef(new Set<string>());
  const groupActiveNodeIds = useMemo(() => new Set(Object.values(groupExecutionStates)
    .filter((state) => state.status === "running")
    .flatMap((state) => state.currentNodeIds ?? [])), [groupExecutionStates]);
  const selectionStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectedGroupId = selectedGroupIds[selectedGroupIds.length - 1] ?? null;
  const setSelectedGroupId = useCallback((groupId: string | null): void => {
    setSelectedGroupIds(groupId ? [groupId] : []);
  }, []);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renamingGroupName, setRenamingGroupName] = useState("");
  const [sectionDraft, setSectionDraft] = useState<CanvasBox | null>(null);
  const [spacePanActive, setSpacePanActive] = useState(false);
  const [shiftSelectionActive, setShiftSelectionActive] = useState(false);
  const [pendingQuickNodeKind, setPendingQuickNodeKind] = useState<QuickCreateKind | null>(null);
  const [viewportZoom, setViewportZoom] = useState(1);
  const [canvasViewport, setCanvasViewportState] = useState<{ x: number; y: number; zoom: number }>({ x: 0, y: 0, zoom: 1 });
  const canvasViewportRef = useRef(canvasViewport);
  const canvasShellRef = useRef<HTMLDivElement | null>(null);
  const zoomPercentLabelRef = useRef<HTMLSpanElement | null>(null);
  const selectionToolbarRef = useRef<HTMLDivElement | null>(null);
  const viewportMoveActiveRef = useRef(false);
  const syncCanvasViewportStyle = useCallback((viewport: { x: number; y: number; zoom: number }): void => {
    const element = canvasShellRef.current;
    if (!element) return;
    element.style.setProperty("--canvas-viewport-x", `${viewport.x}px`);
    element.style.setProperty("--canvas-viewport-y", `${viewport.y}px`);
    element.style.setProperty("--canvas-viewport-zoom", String(viewport.zoom));
    element.style.setProperty("--canvas-viewport-inverse-zoom", String(1 / Math.max(viewport.zoom, 0.01)));
  }, []);
  const setCanvasViewport = useCallback((viewport: { x: number; y: number; zoom: number }): void => {
    canvasViewportRef.current = viewport;
    setCanvasViewportState(viewport);
    syncCanvasViewportStyle(viewport);
  }, [syncCanvasViewportStyle]);
  const [canvasRevealActive, setCanvasRevealActive] = useState(false);
  const windowSearchParams = new URLSearchParams(window.location.search);
  const isSplashWindow = windowSearchParams.get("window") === "splash";
  const appVersion = windowSearchParams.get("version")?.trim() || "0.0.0";
  const appPlatform = windowSearchParams.get("platform")?.trim() || "darwin";
  const isWindows = appPlatform === "win32";
  const supportsMacAutomation = appPlatform === "darwin";
  const saveTimerRef = useRef<number | null>(null);
  const saveFirstChangeAtRef = useRef<number | null>(null);
  const historyPreviewRequestRef = useRef(0);
  const historyPreviewActiveRef = useRef(false);
  const latestDocumentSnapshotRef = useRef<CanvasDocumentSnapshot | null>(null);
  latestDocumentSnapshotRef.current = project ? {
    identity: projectCanvasIdentity(project),
    project,
    projectName: project.canvasName || project.name,
    nodes,
    edges,
    groups,
    executionMode: scatterDocument?.executionMode,
    modelLibrary,
    viewport: canvasViewportRef.current
  } : null;
  const loadedProjectIdentityRef = useRef<string | null>(null);
  const skipNextAutosaveIdentityRef = useRef<string | null>(null);
  const lastSavedDocumentKeyRef = useRef<string | null>(null);
  const latestMouseRef = useRef({ x: 360, y: 240 });
  const canvasNodesClipboardRef = useRef<CanvasNodesClipboard | null>(null);
  const canvasClipboardPasteCountRef = useRef(0);
  const flowInstanceRef = useRef<ReactFlowInstance | null>(null);
  const flowNodeCacheRef = useRef(new Map<string, { source: ScatterNode; signature: string; output: Node<ScatterNodeData> }>());
  const historyPreviewCanvasIdentityRef = useRef<string | null>(null);
  const focusedReplicationDemoPathsRef = useRef(new Set<string>());
  const focusingReplicationDemoInstancesRef = useRef(new Map<string, ReactFlowInstance>());
  const replicationDemoViewportsRef = useRef(new Map<string, { x: number; y: number; zoom: number }>());
  const [canvasOverlayHost, setCanvasOverlayHost] = useState<HTMLDivElement | null>(null);
  const setCanvasShellElement = useCallback((element: HTMLDivElement | null) => {
    canvasShellRef.current = element;
    setCanvasOverlayHost(element);
  }, []);
  const nodeDragActiveRef = useRef(false);
  const nodeDragHistoryOpenRef = useRef(false);
  const optionDuplicateDragRef = useRef<OptionDuplicateDrag | null>(null);
  const optionDuplicateSettledSourceRef = useRef<string | null>(null);
  const sectionDrawRef = useRef<{ startFlow: FlowPosition; startClient: FlowPosition } | null>(null);
  const groupResizeRef = useRef<{ groupId: string; handle: GroupResizeHandle; startFlow: FlowPosition; startBounds: CanvasBox; moved: boolean } | null>(null);
  const connectionStartRef = useRef<ConnectionStart | null>(null);
  const connectionSucceededRef = useRef(false);
  const reconnectingEdgeIdRef = useRef<string | null>(null);
  const reconnectSucceededRef = useRef(false);
  const connectionHoverTargetRef = useRef<ConnectionHoverTarget | null>(null);
  const achievementStateRef = useRef<AchievementState>(achievementState);
  const achievementsLoadedRef = useRef(false);
  const settingsSnapshotRef = useRef<SettingsValues | null>(null);
  const settingsSaveRequestedRef = useRef(false);
  const assistantRunInFlightRef = useRef(false);
  const runWithGenerationHistoryRef = useRef<(nodeId: string, operation: () => Promise<unknown>) => Promise<unknown>>((_, operation) => operation());
  const promptOutputRunInFlightRef = useRef(new Set<string>());
  const modelCallRunInFlightRef = useRef(new Set<string>());
  const generationRunInFlightRef = useRef(new Set<string>());
  const depthRunInFlightRef = useRef(new Set<string>());
  const accessibilityStartupPromptShownRef = useRef(false);
  const accessibilityPromptDismissedRef = useRef(false);
  const [taskRunModeOverride, setTaskRunModeOverride] = useState<{ nodeId: string; mode: RunMode } | null>(null);
  const t = useMemo(() => createTranslator(language), [language]);

  useEffect(() => {
    try {
      localStorage.setItem("scatter.canvas-tool-preferences", JSON.stringify(canvasToolPreferences));
    } catch {
      // Canvas controls remain usable when browser storage is unavailable.
    }
  }, [canvasToolPreferences]);

  useEffect(() => {
    if (!project || !scatterDocument) return;
    const canvasId = project.canvasId || scatterDocument.canvasId || "";
    const currentNodes = useScatterStore.getState().nodes;
    for (const node of currentNodes) {
      if (node.data.nodeKind !== "depth-conversion"
        || !["preparing", "converting", "cpu-fallback"].includes(node.data.depthStatus || "")
        || depthRunInFlightRef.current.has(`${project.path}\u0000${canvasId}\u0000${node.id}`)) continue;
      updateNodeData(node.id, {
        depthStatus: "error",
        depthProgress: undefined,
        depthError: t("workflow.depthInterrupted")
      });
    }
  }, [nodes, project, scatterDocument, t, updateNodeData]);

  useEffect(() => {
    setCanvasTitleDraft(project?.canvasName || project?.name || "");
    setCanvasTitleEditing(false);
  }, [project?.path, project?.canvasId]);

  useEffect(() => {
    // Keep failures visible until dismissed; a short-lived toast made pre-submit
    // errors easy to miss, especially when no remote job ID was ever created.
    if (!viggleRunFeedback || viggleRunFeedback.tone !== "positive") return undefined;
    const timer = window.setTimeout(() => setViggleRunFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [viggleRunFeedback]);

  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );
  const timelineEditorNode = useMemo(
    () => timelineEditorNodeId ? nodes.find((node) => node.id === timelineEditorNodeId && node.data.nodeKind === "multitrack-editor") || null : null,
    [nodes, timelineEditorNodeId]
  );
  const directorDeskOpenNodeId = useDirectorDeskStore((state) => state.openNodeId);
  const directorDeskNode = useMemo(
    () => directorDeskOpenNodeId ? nodes.find((node) => node.id === directorDeskOpenNodeId && node.data.nodeKind === "director-desk") || null : null,
    [nodes, directorDeskOpenNodeId]
  );
  const timelineConnectedAttachments = useMemo(() => {
    if (!timelineEditorNodeId) return [] as Attachment[];
    return edges.filter((edge) => edge.target === timelineEditorNodeId)
      .flatMap((edge) => nodes.find((node) => node.id === edge.source)?.data.attachments || [])
      .filter((attachment) => attachment.kind === "video" || attachment.kind === "audio");
  }, [edges, nodes, timelineEditorNodeId]);

  const selectedRunModeOverride = taskRunModeOverride && taskRunModeOverride.nodeId === selectedNode?.id ? taskRunModeOverride.mode : null;
  const selectedRunMode = selectedRunModeOverride ?? selectedNode?.data.runMode ?? "flow";
  const previewOnly = scatterDocument?.executionMode === "preview-only";
  const isReplicationDemo = previewOnly && scatterDocument?.projectName === "照片与视频模板复刻闭环演示";
  const replicationDemoProjectPath = project?.path ?? null;
  const replicationDemoPhotoEntryNodeIds = useMemo(() => {
    if (!isReplicationDemo) return [] as string[];
    const photoAnalysisIds = new Set(nodes
      .filter((node) => node.data.nodeKind === "replication-analysis" && node.data.replicationMode === "photo")
      .map((node) => node.id));
    const ids = new Set(photoAnalysisIds);
    for (const edge of edges) {
      if (!photoAnalysisIds.has(edge.target)) continue;
      const source = nodes.find((node) => node.id === edge.source);
      if (source?.data.nodeKind === "image-reference") ids.add(source.id);
    }
    return [...ids];
  }, [edges, isReplicationDemo, nodes]);
  const isCanvasView = activeView === "canvas";
  const isAchievementsView = activeView === "achievements";
  const isResultsView = activeView === "results";
  const panModeActive = canvasTool === "pan" || spacePanActive;
  const effectiveTranslucentBackground = !isWindows && translucentBackground;

  const focusReplicationDemo = useCallback((instance: ReactFlowInstance | null = flowInstanceRef.current): void => {
    if (!replicationDemoProjectPath || !isReplicationDemo || !instance) return;
    if (!focusedReplicationDemoPathsRef.current.has(replicationDemoProjectPath)) {
      if (focusingReplicationDemoInstancesRef.current.get(replicationDemoProjectPath) === instance) return;
      focusingReplicationDemoInstancesRef.current.set(replicationDemoProjectPath, instance);
      void instance.fitView({
        nodes: replicationDemoPhotoEntryNodeIds.map((id) => ({ id })),
        padding: 0.16,
        minZoom: 0.6,
        maxZoom: 1,
        duration: 240
      }).then(() => {
        if (focusingReplicationDemoInstancesRef.current.get(replicationDemoProjectPath) !== instance) return;
        const viewport = instance.getViewport();
        focusedReplicationDemoPathsRef.current.add(replicationDemoProjectPath);
        focusingReplicationDemoInstancesRef.current.delete(replicationDemoProjectPath);
        replicationDemoViewportsRef.current.set(replicationDemoProjectPath, viewport);
        setCanvasViewport(viewport);
        setViewportZoom(viewport.zoom);
      }).catch(() => {
        if (focusingReplicationDemoInstancesRef.current.get(replicationDemoProjectPath) === instance) {
          focusingReplicationDemoInstancesRef.current.delete(replicationDemoProjectPath);
        }
      });
      return;
    }
    const viewport = replicationDemoViewportsRef.current.get(replicationDemoProjectPath) || { x: 36, y: 24, zoom: 0.32 };
    void instance.setViewport(viewport, { duration: 0 });
    setCanvasViewport(viewport);
    setViewportZoom(viewport.zoom);
  }, [isReplicationDemo, replicationDemoPhotoEntryNodeIds, replicationDemoProjectPath]);

  useEffect(() => {
    if (!replicationDemoProjectPath || !isReplicationDemo
      || focusedReplicationDemoPathsRef.current.has(replicationDemoProjectPath)) return;
    const frame = window.requestAnimationFrame(() => {
      focusReplicationDemo();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusReplicationDemo, isReplicationDemo, replicationDemoProjectPath]);

  const updateConnectionHoverTarget = useCallback((target: ConnectionHoverTarget | null) => {
    const current = connectionHoverTargetRef.current;
    const unchanged =
      current?.sourceId === target?.sourceId &&
      current?.targetId === target?.targetId &&
      current?.hoveredNodeId === target?.hoveredNodeId;
    if (unchanged) return;

    connectionHoverTargetRef.current = target;
    setConnectionPreview(target);
  }, []);

  const clearConnectionHoverTarget = useCallback(() => {
    updateConnectionHoverTarget(null);
  }, [updateConnectionHoverTarget]);

  useEffect(() => {
    setSelectedEdgeIds((current) => {
      const next = current.filter((id) => edges.some((edge) => edge.id === id));
      return stringArraysEqual(current, next) ? current : next;
    });
  }, [edges]);

  useEffect(() => {
    if (hoveredEdgeId && !edges.some((edge) => edge.id === hoveredEdgeId)) setHoveredEdgeId(null);
  }, [edges, hoveredEdgeId]);

  useEffect(() => {
    if (!connectionPreview) return;
    const nodeIds = new Set(nodes.map((node) => node.id));
    if (!nodeIds.has(connectionPreview.sourceId) || !nodeIds.has(connectionPreview.targetId)) {
      clearConnectionHoverTarget();
    }
  }, [clearConnectionHoverTarget, connectionPreview, nodes]);

  const zoomPercent = Math.round(viewportZoom * 100);
  const markdownResult = useMemo(
    () =>
      project && selectedNode
        ? buildMarkdown(nodes, edges, selectedNode.id, "flow", project.canvasName || project.name, project.path, language)
        : {
            markdown: "",
            nodes: [],
            attachments: [],
            imagePaths: [],
            planMode: false,
            hasCycle: false
          },
    [edges, language, nodes, project, selectedNode]
  );

  const historyPreviewActive = historyPreview !== null;
  historyPreviewActiveRef.current = historyPreviewActive;
  const displayNodes = historyPreview?.document.nodes ?? nodes;
  const displayEdges = historyPreview?.document.edges ?? edges;
  const displayGroups = historyPreview?.document.groups ?? groups;
  const displayViewport = historyPreviewViewport ?? historyPreview?.document.viewport ?? canvasViewport;
  const clippingSections = useMemo(() => displayGroups
    .filter((group) => group.appearance?.clipContent)
    .map((group) => ({
      memberIds: new Set(collectGroupMemberIds(group.id, displayGroups)),
      bounds: groupFrameBox(group, displayNodes, displayGroups, (node) => nodeBounds(node))
    }))
    .filter((section): section is { memberIds: Set<string>; bounds: NonNullable<typeof section.bounds> } => Boolean(section.bounds)),
  [displayGroups, displayNodes]);
  const flowNodeIdsKey = useMemo(() => displayNodes.map((node) => node.id).join("\u0000"), [displayNodes]);
  const flowNodeIds = useMemo(() => new Set(flowNodeIdsKey ? flowNodeIdsKey.split("\u0000") : []), [flowNodeIdsKey]);
  const collapsedNodeIds = useMemo(() => new Set(displayGroups
    .filter((group) => group.collapsed)
    .flatMap((group) => collectGroupMemberIds(group.id, displayGroups))), [displayGroups]);
  const traceEdgeId = historyPreviewActive ? null : hoveredEdgeId || selectedEdgeIds[selectedEdgeIds.length - 1] || null;
  const tracedEndpointIds = useMemo(() => {
    const edge = traceEdgeId ? displayEdges.find((candidate) => candidate.id === traceEdgeId) : undefined;
    return new Set(edge ? [edge.source, edge.target] : []);
  }, [displayEdges, traceEdgeId]);
  const flowNodes = useMemo(
    () => {
      const previousCache = flowNodeCacheRef.current;
      const nextCache = new Map<string, { source: ScatterNode; signature: string; output: Node<ScatterNodeData> }>();
      const clipBoundsByNodeId = new Map<string, CanvasBox[]>();
      for (const section of clippingSections) {
        for (const memberId of section.memberIds) {
          const bounds = clipBoundsByNodeId.get(memberId) || [];
          bounds.push(section.bounds);
          clipBoundsByNodeId.set(memberId, bounds);
        }
      }
      const result = displayNodes.map((node) => {
      const baseNode = node as Node<ScatterNodeData>;
      const clips = clipBoundsByNodeId.get(node.id) || [];
      let style: CSSProperties | undefined;
      if (clips.length) {
        const size = nodeBounds(node);
        const left = Math.max(node.position.x, ...clips.map((box) => box.x));
        const top = Math.max(node.position.y, ...clips.map((box) => box.y));
        const right = Math.min(node.position.x + size.width, ...clips.map((box) => box.x + box.width));
        const bottom = Math.min(node.position.y + size.height, ...clips.map((box) => box.y + box.height));
        const insetTop = Math.max(0, Math.min(size.height, top - node.position.y));
        const insetRight = Math.max(0, Math.min(size.width, node.position.x + size.width - right));
        const insetBottom = Math.max(0, Math.min(size.height, node.position.y + size.height - bottom));
        const insetLeft = Math.max(0, Math.min(size.width, left - node.position.x));
        style = { ...baseNode.style, clipPath: `inset(${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px)` };
      }
      const roleSceneAsset = node.data.canvasAssetCategory === "role" || node.data.canvasAssetCategory === "scene";
      const hidden = collapsedNodeIds.has(node.id) || (roleSceneAsset && !canvasToolPreferences.showRoleScene);
      const selected = historyPreviewActive || hidden ? false : node.selected;
      const className = [(node as ScatterNode & { className?: string }).className, tracedEndpointIds.has(node.id) ? "is-link-trace-endpoint" : "", groupActiveNodeIds.has(node.id) ? "is-group-run-current" : ""].filter(Boolean).join(" ");
      const signature = JSON.stringify([selected, hidden, className, style ?? baseNode.style ?? null]);
      const cached = previousCache.get(node.id);
      const output = cached?.source === node && cached.signature === signature
        ? cached.output
        : { ...node, ...(style ? { style } : {}), hidden, selected, className } as Node<ScatterNodeData>;
      nextCache.set(node.id, { source: node, signature, output });
      return output;
    });
      flowNodeCacheRef.current = nextCache;
      return result as Node[];
    },
    [canvasToolPreferences.showRoleScene, clippingSections, collapsedNodeIds, displayNodes, groupActiveNodeIds, historyPreviewActive, tracedEndpointIds]
  );

  const updateEdgeRoutePoints = useCallback((edgeId: string, routePoints: Array<{ x: number; y: number }>) => {
    const nextEdges = edges.map((edge) => edge.id === edgeId ? { ...edge, routePoints } : edge);
    if (scatterEdgesEqual(edges, nextEdges)) return;
    commitCanvasChange({ edges: nextEdges });
  }, [commitCanvasChange, edges]);

  const handleEdgeDoubleClick = useCallback((event: React.MouseEvent, edge: Edge) => {
    if (edge.id === CONNECTION_PREVIEW_EDGE_ID) return;
    const position = flowInstanceRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    if (!position) return;
    const sourceEdge = edges.find((candidate) => candidate.id === edge.id);
    if (!sourceEdge) return;
    const sourceNode = nodes.find((node) => node.id === sourceEdge.source);
    const targetNode = nodes.find((node) => node.id === sourceEdge.target);
    const routePoints = sourceEdge.routePoints || [];
    if (!sourceNode || !targetNode) {
      updateEdgeRoutePoints(edge.id, [...routePoints, position]);
      return;
    }
    const sourceBounds = nodeBounds(sourceNode);
    const targetBounds = nodeBounds(targetNode);
    const renderedPath = typeof CSS !== "undefined"
      ? document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${CSS.escape(edge.id)}"] .react-flow__edge-path`)
      : null;
    const renderedPathLength = renderedPath?.getTotalLength() || 0;
    const renderedStart = renderedPathLength ? renderedPath?.getPointAtLength(0) : undefined;
    const renderedEnd = renderedPathLength ? renderedPath?.getPointAtLength(renderedPathLength) : undefined;
    const pathPoints = [
      renderedStart
        ? { x: renderedStart.x, y: renderedStart.y }
        : { x: sourceNode.position.x + sourceBounds.width, y: sourceNode.position.y + sourceBounds.height / 2 },
      ...routePoints,
      renderedEnd
        ? { x: renderedEnd.x, y: renderedEnd.y }
        : { x: targetNode.position.x, y: targetNode.position.y + targetBounds.height / 2 }
    ];
    let nearestSegment = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < pathPoints.length - 1; index += 1) {
      const start = pathPoints[index];
      const end = pathPoints[index + 1];
      const deltaX = end.x - start.x;
      const deltaY = end.y - start.y;
      const lengthSquared = deltaX * deltaX + deltaY * deltaY || 1;
      const amount = Math.max(0, Math.min(1, ((position.x - start.x) * deltaX + (position.y - start.y) * deltaY) / lengthSquared));
      const distance = Math.hypot(position.x - (start.x + deltaX * amount), position.y - (start.y + deltaY * amount));
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestSegment = index;
      }
    }
    const nextRoutePoints = [...routePoints];
    nextRoutePoints.splice(nearestSegment, 0, position);
    updateEdgeRoutePoints(edge.id, nextRoutePoints);
  }, [edges, nodes, updateEdgeRoutePoints]);

  const flowEdges = useMemo(() => {
    const activeNodeIds = new Set(
      (historyPreviewActive ? [] : [selectedNodeId, hoveredNodeId, connectionPreview?.sourceId, connectionPreview?.targetId]).filter(Boolean) as string[]
    );
    const hasFocusedConnection = Boolean(traceEdgeId || activeNodeIds.size);
    const validEdges = displayEdges.filter((edge) => flowNodeIds.has(edge.source) && flowNodeIds.has(edge.target)
      && !collapsedNodeIds.has(edge.source) && !collapsedNodeIds.has(edge.target));
    const canSelectEdges = !historyPreviewActive && !shiftSelectionActive;
    const renderedEdges = validEdges.map((edge) => ({
      ...edge,
      type: "scatter",
      hidden: canvasToolPreferences.hideEdges,
      reconnectable: !historyPreviewActive,
      selectable: canSelectEdges,
      selected: canSelectEdges && selectedEdgeIds.includes(edge.id),
      data: (() => {
        const isTracedEdge = traceEdgeId === edge.id;
        const isConnectedToFocus = !traceEdgeId && (activeNodeIds.has(edge.source) || activeNodeIds.has(edge.target));

        return {
          active: !historyPreviewActive && (selectedEdgeIds.includes(edge.id) || isTracedEdge || isConnectedToFocus),
          dimmed: !historyPreviewActive && hasFocusedConnection && !isTracedEdge && !isConnectedToFocus && !selectedEdgeIds.includes(edge.id),
          routePointLabel: t("canvas.routePointLabel"),
          routePoints: edge.routePoints,
          onRoutePointsChange: (points: Array<{ x: number; y: number }>) => updateEdgeRoutePoints(edge.id, points)
        };
      })()
    })) as Edge[];

    if (!historyPreviewActive && connectionPreview && flowNodeIds.has(connectionPreview.sourceId) && flowNodeIds.has(connectionPreview.targetId)) {
      renderedEdges.push({
        id: CONNECTION_PREVIEW_EDGE_ID,
        source: connectionPreview.sourceId,
        target: connectionPreview.targetId,
        type: "scatter",
        hidden: canvasToolPreferences.hideEdges,
        selectable: false,
        data: {
          active: true
        }
      } as Edge);
    }

    return renderedEdges;
  }, [canvasToolPreferences.hideEdges, collapsedNodeIds, connectionPreview, displayEdges, flowNodeIds, historyPreviewActive, hoveredNodeId, selectedEdgeIds, selectedNodeId, shiftSelectionActive, t, traceEdgeId, updateEdgeRoutePoints]);

  useEffect(() => {
    if ((drawer === "markdown" || drawer === "node") && !selectedNode) {
      setDrawer(null);
    }
  }, [drawer, selectedNode, setDrawer]);

  useEffect(() => {
    if (!canvasRevealActive) return;
    const timer = window.setTimeout(() => setCanvasRevealActive(false), 520);
    return () => window.clearTimeout(timer);
  }, [canvasRevealActive]);

  const refreshRecentProjects = useCallback(async () => {
    setRecentProjects(await window.scatter.getRecentProjects());
  }, []);

  const refreshAchievements = useCallback(async (options: { notify?: boolean } = {}) => {
    const previousState = achievementStateRef.current;
    const nextState = await window.scatter.getAchievements();
    achievementStateRef.current = nextState;
    setAchievementState(nextState);

    if (options.notify && achievementsLoadedRef.current) {
      const newlyUnlocked = achievements.filter((achievement) => !previousState.unlockedAt[achievement.id] && nextState.unlockedAt[achievement.id]);
      if (newlyUnlocked.length) {
        setAchievementToastQueue((queue) => [...queue, ...newlyUnlocked]);
      }
    }

    achievementsLoadedRef.current = true;
    return nextState;
  }, []);

  const closeAchievementToast = useCallback((): void => {
    setAchievementToastQueue((queue) => queue.slice(1));
  }, []);

  useEffect(() => {
    if (!achievementToastQueue[0]) return undefined;
    const timer = window.setTimeout(closeAchievementToast, 4800);
    return () => window.clearTimeout(timer);
  }, [achievementToastQueue, closeAchievementToast]);

  const removeRecentProject = useCallback(
    async (projectPath: string) => {
      const removesCurrentProject = project?.path === projectPath;
      const currentDocumentKey =
        removesCurrentProject && project ? documentContentKey(project.canvasName || project.name, nodes, edges, groups, scatterDocument?.executionMode, modelLibrary, project.canvasId, canvasViewport) : lastSavedDocumentKeyRef.current;
      if (removesCurrentProject && saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (removesCurrentProject) {
        loadedProjectIdentityRef.current = null;
        skipNextAutosaveIdentityRef.current = null;
        lastSavedDocumentKeyRef.current = null;
      }

      try {
        setRecentProjects(await window.scatter.removeRecentProject(projectPath));
        await refreshAchievements({ notify: true });
        if (removesCurrentProject) {
          clearProject();
          setCanvasRevealActive(false);
        }
        setStatus(t("status.removedRecent"));
      } catch (error) {
        if (removesCurrentProject && useScatterStore.getState().project?.path === projectPath) {
          loadedProjectIdentityRef.current = project ? projectCanvasIdentity(project) : null;
          lastSavedDocumentKeyRef.current = currentDocumentKey;
        }
        setStatus(error instanceof Error ? error.message : t("status.removeRecentFailed"));
      }
    },
    [canvasViewport, clearProject, edges, groups, modelLibrary, nodes, project, refreshAchievements, scatterDocument?.executionMode, setStatus, t]
  );

  const reorderRecentProjects = useCallback(
    async (projectPaths: string[]) => {
      const previousProjects = recentProjects;
      const byPath = new Map(recentProjects.map((recentProject) => [recentProject.path, recentProject]));
      const orderedProjects = projectPaths
        .map((projectPath) => byPath.get(projectPath))
        .filter((recentProject): recentProject is ScatterProjectInfo => Boolean(recentProject));
      const orderedPathSet = new Set(orderedProjects.map((recentProject) => recentProject.path));
      const optimisticProjects = [
        ...orderedProjects,
        ...recentProjects.filter((recentProject) => !orderedPathSet.has(recentProject.path))
      ];

      setRecentProjects(optimisticProjects);
      try {
        setRecentProjects(await window.scatter.reorderRecentProjects(projectPaths));
        setStatus(t("status.projectOrderSaved"));
      } catch {
        setRecentProjects(previousProjects);
        setStatus(t("status.projectOrderSaveFailed"));
      }
    },
    [recentProjects, setStatus, t]
  );

  const applySettingsValues = useCallback((values: SettingsValues): void => {
    setThemePreference(values.themePreference);
    setLanguage(values.language);
    setTranslucentBackground(values.translucentBackground);
    setAssistantProvider(values.assistantProvider);
    setAssistantProviderOnboardingCompleted(values.assistantProviderOnboardingCompleted);
    setModelCallDefaultProvider(values.modelCallDefaultProvider);
    setModelCallDefaultModel(values.modelCallDefaultModel);
    setModelCallDefaultBaseUrl(values.modelCallDefaultBaseUrl);
    setPixverseImageDefaultModel(values.pixverseImageDefaultModel);
    setCommittedPixverseHiddenModels(values.pixverseHiddenModels);
    setCommittedPixverseImageDefaultModel(values.pixverseImageDefaultModel);
  }, [setCommittedPixverseHiddenModels, setCommittedPixverseImageDefaultModel]);

  const previewSettingsValues = useCallback((values: SettingsValues): void => {
    setThemePreference(values.themePreference);
    setLanguage(values.language);
    setTranslucentBackground(values.translucentBackground);
    setAssistantProvider(values.assistantProvider);
    setAssistantProviderOnboardingCompleted(values.assistantProviderOnboardingCompleted);
    setModelCallDefaultProvider(values.modelCallDefaultProvider);
    setModelCallDefaultModel(values.modelCallDefaultModel);
    setModelCallDefaultBaseUrl(values.modelCallDefaultBaseUrl);
    setCommittedPixverseHiddenModels(values.pixverseHiddenModels);
  }, [setCommittedPixverseHiddenModels]);

  useEffect(() => {
    let cancelled = false;

    window.scatter
      .getSettings()
      .then((settings) => {
        if (!cancelled) {
          applySettingsValues(settings);
          setSettingsLoaded(true);
          if (!isSplashWindow && !settings.assistantProviderOnboardingCompleted) {
            setAssistantProviderPreferenceOpen(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          applySettingsValues(defaultAppSettings);
          setSettingsLoaded(true);
          if (!isSplashWindow) {
            setAssistantProviderPreferenceOpen(true);
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [applySettingsValues, isSplashWindow]);

  const openSettingsDialog = useCallback((): void => {
    settingsSaveRequestedRef.current = false;
    settingsSnapshotRef.current = {
      themePreference,
      language,
      translucentBackground,
      assistantProvider,
      assistantProviderOnboardingCompleted,
      modelCallDefaultProvider,
      modelCallDefaultModel,
      modelCallDefaultBaseUrl,
      pixverseImageDefaultModel,
      pixverseHiddenModels
    };
    setSettingsOpen(true);
  }, [assistantProvider, assistantProviderOnboardingCompleted, language, modelCallDefaultBaseUrl, modelCallDefaultModel, modelCallDefaultProvider, pixverseHiddenModels, pixverseImageDefaultModel, themePreference, translucentBackground]);

  const handleSettingsOpenChange = useCallback(
    (open: boolean): void => {
      if (open) {
        openSettingsDialog();
        return;
      }

      setSettingsOpen(false);
      if (settingsSaveRequestedRef.current) {
        settingsSaveRequestedRef.current = false;
        settingsSnapshotRef.current = null;
        return;
      }

      const snapshot = settingsSnapshotRef.current;
      if (snapshot) {
        applySettingsValues(snapshot);
      }
      settingsSnapshotRef.current = null;
    },
    [applySettingsValues, openSettingsDialog]
  );

  const handleSaveSettings = useCallback(
    async (values: SettingsValues): Promise<void> => {
      try {
        const savedSettings = await window.scatter.saveSettings(values);
        settingsSaveRequestedRef.current = true;
        settingsSnapshotRef.current = null;
        applySettingsValues(savedSettings);
        setStatus(createTranslator(savedSettings.language)("settings.saved"));
      } catch (error) {
        const message = error instanceof Error ? error.message : t("settings.saveFailed");
        setStatus(message);
        throw new Error(message);
      }
    },
    [applySettingsValues, setStatus, t]
  );

  const saveAssistantProviderPreference = useCallback(
    async (nextAssistantProvider: AssistantProvider): Promise<void> => {
      const savedSettings = await window.scatter.saveSettings({
        themePreference,
        language,
        translucentBackground,
        assistantProvider: nextAssistantProvider,
        assistantProviderOnboardingCompleted: true,
        modelCallDefaultProvider,
        modelCallDefaultModel,
        modelCallDefaultBaseUrl,
        pixverseImageDefaultModel,
        pixverseHiddenModels
      });
      applySettingsValues(savedSettings);
      setAssistantProviderPreferenceOpen(false);
    },
    [applySettingsValues, language, modelCallDefaultBaseUrl, modelCallDefaultModel, modelCallDefaultProvider, pixverseHiddenModels, pixverseImageDefaultModel, themePreference, translucentBackground]
  );

  const dismissAssistantProviderPreference = useCallback(async (): Promise<void> => {
    const savedSettings = await window.scatter.saveSettings({
      themePreference,
      language,
      translucentBackground,
      assistantProvider,
      assistantProviderOnboardingCompleted: true,
      modelCallDefaultProvider,
      modelCallDefaultModel,
      modelCallDefaultBaseUrl,
      pixverseImageDefaultModel,
      pixverseHiddenModels
    });
    applySettingsValues(savedSettings);
    setAssistantProviderPreferenceOpen(false);
  }, [applySettingsValues, assistantProvider, language, modelCallDefaultBaseUrl, modelCallDefaultModel, modelCallDefaultProvider, pixverseHiddenModels, pixverseImageDefaultModel, themePreference, translucentBackground]);

  const refreshAccessibilityPermission = useCallback(async (): Promise<boolean> => {
    if (!supportsMacAutomation) {
      setAccessibilityTrusted(true);
      setAccessibilityPermissionOpen(false);
      return true;
    }

    const status = await window.scatter.accessibility.getStatus();
    setAccessibilityTrusted(status.trusted);
    if (status.trusted) {
      setAccessibilityPermissionOpen(false);
      void window.scatter.accessibility.closeGuide().catch(() => undefined);
    }
    return status.trusted;
  }, [supportsMacAutomation]);

  const openAccessibilityGuide = useCallback(async (): Promise<void> => {
    if (!supportsMacAutomation) return;

    const resetStatus = await window.scatter.accessibility.resetPermission();
    setAccessibilityTrusted(resetStatus.trusted);
    const guideStatus = await window.scatter.accessibility.openGuide();
    setAccessibilityTrusted(guideStatus.trusted);
    if (guideStatus.trusted) {
      setAccessibilityPermissionOpen(false);
      void window.scatter.accessibility.closeGuide().catch(() => undefined);
      return;
    }
  }, [supportsMacAutomation]);

  const dismissAccessibilityPermission = useCallback((): void => {
    accessibilityPromptDismissedRef.current = true;
    setAccessibilityPermissionOpen(false);
    void window.scatter.accessibility.closeGuide().catch(() => undefined);
  }, []);

  const ensureAccessibilityPermission = useCallback(async (): Promise<boolean> => {
    if (!supportsMacAutomation) return true;

    try {
      const trusted = await refreshAccessibilityPermission();
      if (trusted) return true;
      accessibilityPromptDismissedRef.current = false;
      setAccessibilityPermissionOpen(true);
      setStatus(t("status.accessibilityPermissionRequired"));
      return false;
    } catch {
      setAccessibilityPermissionOpen(true);
      setStatus(t("status.accessibilityPermissionRequired"));
      return false;
    }
  }, [refreshAccessibilityPermission, setStatus, supportsMacAutomation, t]);

  useEffect(() => {
    if (
      !supportsMacAutomation ||
      isSplashWindow ||
      !settingsLoaded ||
      assistantProviderPreferenceOpen ||
      accessibilityStartupPromptShownRef.current
    ) {
      return;
    }
    accessibilityStartupPromptShownRef.current = true;
    let cancelled = false;

    window.scatter.accessibility
      .getStatus()
      .then((status) => {
        if (cancelled) return;
        setAccessibilityTrusted(status.trusted);
        if (!status.trusted && !accessibilityPromptDismissedRef.current) {
          setAccessibilityPermissionOpen(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAccessibilityPermissionOpen(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [assistantProviderPreferenceOpen, isSplashWindow, settingsLoaded, supportsMacAutomation]);

  useEffect(() => {
    if (isSplashWindow || !supportsMacAutomation) return undefined;

    const handleFocus = (): void => {
      void refreshAccessibilityPermission().catch(() => undefined);
    };

    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [isSplashWindow, refreshAccessibilityPermission, supportsMacAutomation]);

  useEffect(() => {
    if (isSplashWindow || !supportsMacAutomation || !accessibilityPermissionOpen || accessibilityTrusted === true) return undefined;

    const timer = window.setInterval(() => {
      void refreshAccessibilityPermission().catch(() => undefined);
    }, 1500);

    return () => window.clearInterval(timer);
  }, [accessibilityPermissionOpen, accessibilityTrusted, isSplashWindow, refreshAccessibilityPermission, supportsMacAutomation]);

  useEffect(() => {
    if (!isSplashWindow) {
      void refreshRecentProjects();
      void refreshAchievements();
    }
  }, [isSplashWindow, refreshAchievements, refreshRecentProjects]);

  useEffect(() => {
    if (isSplashWindow) return undefined;

    let cancelled = false;
    window.scatter.updates
      .getState()
      .then((state) => {
        if (!cancelled) setUpdateState(state);
      })
      .catch(() => undefined);

    const unsubscribe = window.scatter.updates.onStateChange((state) => {
      setUpdateState(state);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isSplashWindow]);

  const runTopbarUpdateAction = useCallback(async (): Promise<void> => {
    if (updateState.status === "checking" || updateState.status === "downloading" || updateState.status === "installing") return;

    try {
      const nextState =
        updateState.canInstall || updateState.status === "downloaded"
          ? await window.scatter.updates.install()
          : updateState.status === "available"
            ? await window.scatter.updates.download()
            : updateState;
      setUpdateState(nextState);
    } catch {
      return;
    }
  }, [updateState]);

  useEffect(() => {
    if (isSplashWindow) return undefined;

    const refresh = (): void => {
      void refreshRecentProjects();
    };
    const refreshWhenVisible = (): void => {
      if (document.visibilityState === "visible") refresh();
    };

    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [isSplashWindow, refreshRecentProjects]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = (): void => {
      setSystemTheme(media.matches ? "dark" : "light");
    };

    updateSystemTheme();
    media.addEventListener("change", updateSystemTheme);
    return () => media.removeEventListener("change", updateSystemTheme);
  }, []);

  useEffect(() => {
    const resolvedTheme = themePreference === "system" ? systemTheme : themePreference;
    if (theme !== resolvedTheme) {
      setTheme(resolvedTheme);
    }
  }, [setTheme, systemTheme, theme, themePreference]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.window = isSplashWindow ? "splash" : "main";
    document.documentElement.dataset.platform = appPlatform;
    document.documentElement.dataset.translucent = effectiveTranslucentBackground ? "true" : "false";
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [appPlatform, effectiveTranslucentBackground, isSplashWindow, language, theme]);

  useEffect(() => {
    function isSpaceKey(event: KeyboardEvent): boolean {
      return event.code === "Space" || event.key === " ";
    }

    function isShiftKey(event: KeyboardEvent): boolean {
      return event.key === "Shift" || event.code === "ShiftLeft" || event.code === "ShiftRight";
    }

    function canvasShortcutBlocked(event: KeyboardEvent): boolean {
      return (
        !isCanvasView ||
        assistantProviderPreferenceOpen ||
        accessibilityPermissionOpen ||
        settingsOpen ||
        searchOpen ||
        shortcutsOpen ||
        isEditableTarget(event.target)
      );
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (canvasShortcutBlocked(event)) return;

      if (isShiftKey(event)) {
        setShiftSelectionActive(true);
        setSelectedEdgeIds((current) => (current.length ? [] : current));
        return;
      }

      if (!isSpaceKey(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setSpacePanActive(true);
    }

    function handleKeyUp(event: KeyboardEvent): void {
      if (isShiftKey(event) && !event.shiftKey) {
        setShiftSelectionActive(false);
        return;
      }

      if (!isSpaceKey(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setSpacePanActive(false);
    }

    function resetTransientCanvasKeys(): void {
      setSpacePanActive(false);
      setShiftSelectionActive(false);
    }

    function handlePointerUp(event: PointerEvent): void {
      if (!event.shiftKey) setShiftSelectionActive(false);
    }

    function handleVisibilityChange(): void {
      if (document.visibilityState !== "visible") resetTransientCanvasKeys();
    }

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("keyup", handleKeyUp, { capture: true });
    window.addEventListener("pointerup", handlePointerUp, { capture: true });
    window.addEventListener("pointercancel", resetTransientCanvasKeys, { capture: true });
    window.addEventListener("blur", resetTransientCanvasKeys);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("keyup", handleKeyUp, { capture: true });
      window.removeEventListener("pointerup", handlePointerUp, { capture: true });
      window.removeEventListener("pointercancel", resetTransientCanvasKeys, { capture: true });
      window.removeEventListener("blur", resetTransientCanvasKeys);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [accessibilityPermissionOpen, assistantProviderPreferenceOpen, isCanvasView, searchOpen, settingsOpen, shortcutsOpen]);

  useEffect(() => {
    if (isCanvasView && !assistantProviderPreferenceOpen && !accessibilityPermissionOpen && !settingsOpen && !searchOpen) return;
    setSpacePanActive(false);
    setShiftSelectionActive(false);
  }, [accessibilityPermissionOpen, assistantProviderPreferenceOpen, isCanvasView, searchOpen, settingsOpen]);

  const saveDocumentSnapshot = useCallback(async (targetProject: ScatterProjectInfo, document: ScatterDocument, documentKey: string) => {
    const identity = projectCanvasIdentity(targetProject);
    if (loadedProjectIdentityRef.current !== identity) return false;
    if (!useScatterStore.getState().project || projectCanvasIdentity(useScatterStore.getState().project!) !== identity) return false;

    setSaving(true);
    try {
      await window.scatter.saveDocument(targetProject.path, document);
      const latest = latestDocumentSnapshotRef.current;
      const latestKey = latest?.identity === identity
        ? documentContentKey(
            latest.projectName,
            latest.nodes,
            latest.edges,
            latest.groups,
            latest.executionMode,
            latest.modelLibrary,
            latest.project.canvasId,
            latest.viewport
          )
        : null;
      if (latestKey === documentKey) {
        lastSavedDocumentKeyRef.current = documentKey;
        saveFirstChangeAtRef.current = null;
        setStatus(t("status.saved"));
      }
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.saveFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  }, [setSaving, setStatus, t]);

  const retryCanvasSave = useCallback((identity: string): void => {
    if (saveTimerRef.current) return;
    if (saveFirstChangeAtRef.current === null) saveFirstChangeAtRef.current = Date.now();
    const maxWaitRemaining = Math.max(0, CANVAS_AUTOSAVE_MAX_WAIT_MS - (Date.now() - saveFirstChangeAtRef.current));
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      if (nodeDragActiveRef.current) return;
      const snapshot = latestDocumentSnapshotRef.current;
      if (!snapshot || snapshot.identity !== identity) return;
      const document = toDocument(
        snapshot.projectName,
        snapshot.nodes,
        snapshot.edges,
        snapshot.groups,
        snapshot.executionMode,
        snapshot.modelLibrary,
        snapshot.project.canvasId,
        snapshot.viewport
      );
      const documentKey = documentContentKeyFromDocument(document);
      if (documentKey !== lastSavedDocumentKeyRef.current) {
        void saveDocumentSnapshot(snapshot.project, document, documentKey);
      }
    }, Math.min(CANVAS_AUTOSAVE_DEBOUNCE_MS, maxWaitRemaining));
  }, [saveDocumentSnapshot]);

  const flushCurrentCanvasSave = useCallback(async (): Promise<void> => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;

    while (true) {
      const snapshot = latestDocumentSnapshotRef.current;
      if (!snapshot || loadedProjectIdentityRef.current !== snapshot.identity) return;
      const document = toDocument(
        snapshot.projectName,
        snapshot.nodes,
        snapshot.edges,
        snapshot.groups,
        snapshot.executionMode,
        snapshot.modelLibrary,
        snapshot.project.canvasId,
        snapshot.viewport
      );
      const documentKey = documentContentKeyFromDocument(document);
      if (documentKey !== lastSavedDocumentKeyRef.current) {
        const saved = await saveDocumentSnapshot(snapshot.project, document, documentKey);
        if (!saved) {
          retryCanvasSave(snapshot.identity);
          throw new Error(t("status.saveFailed"));
        }
      } else {
        saveFirstChangeAtRef.current = null;
      }

      const latest = latestDocumentSnapshotRef.current;
      if (!latest || latest.identity !== snapshot.identity) return;
      const latestKey = documentContentKey(
        latest.projectName,
        latest.nodes,
        latest.edges,
        latest.groups,
        latest.executionMode,
        latest.modelLibrary,
        latest.project.canvasId,
        latest.viewport
      );
      if (latestKey === documentKey) return;
    }
  }, [retryCanvasSave, saveDocumentSnapshot, t]);

  const hydrateProject = useCallback(
    async (result: OpenProjectResult | null) => {
      if (!result) return;
      const shouldRevealCanvas = useScatterStore.getState().project === null;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      saveFirstChangeAtRef.current = null;
      const identity = projectCanvasIdentity(result.project);
      loadedProjectIdentityRef.current = identity;
      skipNextAutosaveIdentityRef.current = identity;
      lastSavedDocumentKeyRef.current = documentContentKey(result.document.projectName, result.document.nodes, result.document.edges, result.document.groups ?? [], result.document.executionMode, result.document.modelLibrary ?? [], result.document.canvasId, result.document.viewport);
      setModelLibrary(result.document.modelLibrary ?? []);
      setCanvasViewport(result.document.viewport);
      setViewportZoom(result.document.viewport.zoom);
      setActiveView("canvas");
      setCanvasRevealActive(shouldRevealCanvas);
      const document = {
        ...result.document,
        nodes: normalizeReferenceNodes(result.document.nodes, result.document.edges)
      };
      setProjectDocument(result.project, document);
      window.requestAnimationFrame(() => {
        void flowInstanceRef.current?.setViewport(result.document.viewport, { duration: 0 });
      });
      setStatus(t("app.openedProject", { name: result.project.canvasName || result.project.name }));
      await Promise.all([refreshRecentProjects(), refreshAchievements({ notify: true })]);
    },
    [normalizeReferenceNodes, refreshAchievements, refreshRecentProjects, setProjectDocument, setStatus, t]
  );

  useEffect(() => window.scatter.onViggleRunRecoveryUpdate((record: ViggleDurableRunRecord) => {
    const current = useScatterStore.getState();
    if (current.project?.path !== record.tracking.projectPath) return;
    if (current.project?.canvasId !== record.tracking.canvasId || !current.document) return;
    const reconciled = reconcileViggleRunJournal(current.document, [record]);
    if (JSON.stringify(reconciled.nodes) === JSON.stringify(current.document.nodes) && JSON.stringify(reconciled.edges) === JSON.stringify(current.document.edges)) return;
    current.replaceCanvasLive({ nodes: reconciled.nodes, edges: reconciled.edges });
  }), [project?.path]);

  const handleGitHubCanvasImported = useCallback(async (result: OpenProjectResult, omittedLocalMedia: number): Promise<void> => {
    await flushCurrentCanvasSave();
    await hydrateProject(result);
    setStatus(omittedLocalMedia > 0
      ? t("canvas.shareLocalMediaOmitted", { count: omittedLocalMedia })
      : t("canvas.shareImported"));
  }, [flushCurrentCanvasSave, hydrateProject, setStatus, t]);

  const createProject = useCallback(() => {
    void flushCurrentCanvasSave()
      .then(() => window.scatter.createProject())
      .then(hydrateProject)
      .catch((error) => setStatus(error instanceof Error ? error.message : t("status.saveFailed")));
  }, [flushCurrentCanvasSave, hydrateProject, setStatus, t]);

  const openRecentProject = useCallback(
    async (projectPath: string, canvasId?: string) => {
      const recentProject = recentProjects.find((item) => item.path === projectPath);
      if (recentProject?.missing) {
        setStatus(t("status.projectMissing"));
        return;
      }

      try {
        await flushCurrentCanvasSave();
        await hydrateProject(await window.scatter.openKnownProject(projectPath, canvasId));
      } catch (error) {
        await refreshRecentProjects();
        setStatus(error instanceof Error ? error.message : t("status.projectMissing"));
      }
    },
    [flushCurrentCanvasSave, hydrateProject, recentProjects, refreshRecentProjects, setStatus, t]
  );

  const createCanvasForProject = useCallback(async (projectPath?: string): Promise<void> => {
    try {
      await flushCurrentCanvasSave();
      const result = projectPath
        ? await window.scatter.createCanvas(projectPath)
        : await window.scatter.createStandaloneCanvas();
      await hydrateProject(result);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.saveFailed"));
    }
  }, [flushCurrentCanvasSave, hydrateProject, setStatus, t]);

  const renameProjectFromSidebar = useCallback(async (projectPath: string, name: string): Promise<void> => {
    try {
      setRecentProjects(await window.scatter.renameProject(projectPath, name));
      if (project?.path === projectPath) renameProjectName(name);
      setStatus(t("status.projectRenamed"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.projectRenameFailed"));
    }
  }, [project, renameProjectName, setStatus, t]);

  const renameCanvasFromSidebar = useCallback(async (projectPath: string, canvasId: string, name: string): Promise<void> => {
    try {
      setRecentProjects(await window.scatter.renameCanvas(projectPath, canvasId, name));
      if (project?.path === projectPath && project.canvasId === canvasId) renameCanvasName(name);
      setStatus(t("status.canvasRenamed"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.canvasRenameFailed"));
    }
  }, [project, renameCanvasName, setStatus, t]);

  const reorderCanvasesFromSidebar = useCallback(async (projectPath: string, canvasIds: string[]): Promise<void> => {
    try {
      setRecentProjects(await window.scatter.reorderCanvases(projectPath, canvasIds));
      setStatus(t("status.canvasOrderSaved"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.canvasOrderSaveFailed"));
    }
  }, [setRecentProjects, setStatus, t]);

  const deleteCanvasFromSidebar = useCallback(async (projectPath: string, canvasId: string): Promise<void> => {
    const deletesCurrentCanvas = project?.path === projectPath && project.canvasId === canvasId;
    try {
      if (deletesCurrentCanvas) await flushCurrentCanvasSave();
      const updatedProjects = await window.scatter.deleteCanvas(projectPath, canvasId);
      setRecentProjects(updatedProjects);
      if (deletesCurrentCanvas) {
        const updatedProject = updatedProjects.find((item) => item.path === projectPath);
        if (updatedProject?.activeCanvasId) {
          await hydrateProject(await window.scatter.openKnownProject(projectPath, updatedProject.activeCanvasId));
        } else {
          clearProject();
        }
      }
      setStatus(t("status.canvasDeleted"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.canvasDeleteFailed"));
    }
  }, [clearProject, flushCurrentCanvasSave, hydrateProject, project, setStatus, t]);

  const openAchievements = useCallback((): void => {
    setActiveView("achievements");
    setDrawer(null);
  }, [setDrawer]);

  const viewAchievementToast = useCallback((): void => {
    openAchievements();
    closeAchievementToast();
  }, [closeAchievementToast, openAchievements]);

  const moveCanvasFromSidebar = useCallback(async (sourcePath: string, canvasId: string, targetPath: string): Promise<void> => {
    try {
      if (project?.path === sourcePath && project.canvasId === canvasId) {
        await flushCurrentCanvasSave();
      }
      await hydrateProject(await window.scatter.moveCanvas(sourcePath, canvasId, targetPath));
      setStatus(t("status.canvasMoved"));
    } catch (error) {
      await refreshRecentProjects();
      setStatus(error instanceof Error ? error.message : t("status.canvasMoveFailed"));
    }
  }, [flushCurrentCanvasSave, hydrateProject, project, refreshRecentProjects, setStatus, t]);

  useEffect(() => {
    const flushWhenHidden = (): void => {
      if (document.visibilityState === "hidden") void flushCurrentCanvasSave().catch(() => undefined);
    };
    const flushOnPageHide = (): void => { void flushCurrentCanvasSave().catch(() => undefined); };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushOnPageHide);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushOnPageHide);
    };
  }, [flushCurrentCanvasSave]);

  useEffect(() => {
    if (!project || loadedProjectIdentityRef.current !== projectCanvasIdentity(project)) return;
    if (nodeDragActiveRef.current) return;
    const identity = projectCanvasIdentity(project);
    if (skipNextAutosaveIdentityRef.current === identity) {
      skipNextAutosaveIdentityRef.current = null;
      return;
    }
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    if (saveFirstChangeAtRef.current === null) saveFirstChangeAtRef.current = Date.now();
    const maxWaitRemaining = Math.max(0, CANVAS_AUTOSAVE_MAX_WAIT_MS - (Date.now() - saveFirstChangeAtRef.current));
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      if (nodeDragActiveRef.current) return;
      const snapshot = latestDocumentSnapshotRef.current;
      if (!snapshot || snapshot.identity !== identity) return;
      const nextDocument = toDocument(
        snapshot.projectName,
        snapshot.nodes,
        snapshot.edges,
        snapshot.groups,
        snapshot.executionMode,
        snapshot.modelLibrary,
        snapshot.project.canvasId,
        snapshot.viewport
      );
      const documentKey = documentContentKeyFromDocument(nextDocument);
      if (documentKey === lastSavedDocumentKeyRef.current) return;
      void saveDocumentSnapshot(snapshot.project, nextDocument, documentKey);
    }, Math.min(CANVAS_AUTOSAVE_DEBOUNCE_MS, maxWaitRemaining));
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [nodes, edges, groups, project, scatterDocument?.executionMode, modelLibrary, canvasViewport, saveDocumentSnapshot]);

  useEffect(() => {
    if (!project) return;
    const targetProject = project;
    const identity = projectCanvasIdentity(targetProject);
    const checkpoint = (): void => {
      const current = latestDocumentSnapshotRef.current;
      if (!current || current.identity !== identity) return;
      const createHistoryVersion = (window.scatter as { createAutosaveHistoryVersion?: typeof window.scatter.createAutosaveHistoryVersion } | undefined)?.createAutosaveHistoryVersion;
      if (typeof createHistoryVersion !== "function") return;
      const document = toDocument(
        current.projectName,
        current.nodes,
        current.edges,
        current.groups,
        current.executionMode,
        current.modelLibrary,
        current.project.canvasId,
        current.viewport
      );
      void createHistoryVersion(targetProject.path, document).then((version) => {
        if (version && loadedProjectIdentityRef.current === identity) {
          setHistoryRefreshKey((value) => value + 1);
        }
      }).catch(() => undefined);
    };
    checkpoint();
    const timer = window.setInterval(checkpoint, 60_000);
    return () => window.clearInterval(timer);
  }, [project]);

  const getVisibleCanvasCenterPosition = useCallback((): FlowPosition => {
    const canvasRect = canvasShellRef.current?.getBoundingClientRect();
    const screenCenter = canvasRect
      ? {
          x: canvasRect.left + canvasRect.width / 2,
          y: canvasRect.top + canvasRect.height / 2
        }
      : latestMouseRef.current;
    const flowCenter = flowInstanceRef.current?.screenToFlowPosition(screenCenter) ?? screenCenter;

    return {
      x: flowCenter.x - TASK_NODE_WIDTH / 2,
      y: flowCenter.y - TASK_NODE_HEIGHT / 2
    };
  }, []);

  const addNode = useCallback((kind: WorkflowNodeKind = "task", targetGroupId?: string, canvasAssetCategory?: "role" | "scene") => {
    if (!project || !isCanvasView) return;
    const targetGroup = targetGroupId ? groups.find((group) => group.id === targetGroupId) : undefined;
    if (targetGroupId && !targetGroup) return;
    const targetGroupBounds = targetGroup ? groupFrameBox(targetGroup, nodes, groups, nodeBounds) : null;
    const preferred = targetGroupBounds
      ? { x: targetGroupBounds.x + (targetGroup?.layout?.padding.left ?? 16), y: targetGroupBounds.y + (targetGroup?.layout?.padding.top ?? 40) }
      : selectedNode
      ? {
          x: selectedNode.position.x + nodeBounds(selectedNode).width + TASK_NODE_HORIZONTAL_GAP,
          y: selectedNode.position.y
        }
      : getVisibleCanvasCenterPosition();
    const titles: Partial<Record<WorkflowNodeKind, string>> = {
      "generic-prompt": t("workflow.genericPromptNode"),
      "model-call": t("workflow.modelCallNode"),
      "text-output": t("workflow.modelCallOutputNode"),
      "replication-comparison": t("workflow.replicationComparisonNode"),
      "seedance-generation": t("workflow.seedanceGenerationNode"),
      "media-reference": t("workflow.mediaNode"),
      "image-reference": t("workflow.imageNode"),
      "video-reference": t("workflow.videoNode"),
      "audio-reference": t("workflow.audioNode"),
      "reference-binding": t("workflow.referenceBindingNode"),
      "role-binding": t("workflow.roleBindingNode"),
      "depth-conversion": t("workflow.depthNode"),
      "audio-extract": t("workflow.audioExtractNode"),
      "video-processing": t("workflow.videoProcessingNode"),
      "video-first-frame-replace": t("workflow.firstFrameReplaceNode"),
      "pixverse-generation": t("workflow.pixverseGenerationNode"),
      "pixverse-image-generation": t("workflow.pixverseImageGenerationNode"),
      "pixverse-video-generation": t("workflow.pixverseVideoGenerationNode"),
      "image-generation": t("workflow.imageGenerationNode"),
      "video-generation": t("workflow.videoGenerationNode"),
      "audio-generation": t("workflow.audioGenerationNode"),
      "text-note": t("workflow.textNoteNode"),
      "viggle-remake": t("workflow.viggleRemakeNode"),
      "viggle-image-generation": t("workflow.viggleImageGenerationNode"),
      "viggle-swap-demo": t("workflow.viggleSwapDemoNode"),
      "viggle-swap-demo2": t("workflow.viggleSwapDemo2Node"),
      "multitrack-editor": t("workflow.multitrackEditorNode"),
      "director-desk": t("workflow.directorDeskNode")
    };
    const createdNode = kind === "task"
      ? emptyNode(preferred, nodes, t)
      : createWorkflowNode(kind, preferred, titles[kind] || kind);
    const node = canvasAssetCategory
      ? {
          ...createdNode,
          data: {
            ...createdNode.data,
            title: t(canvasAssetCategory === "role" ? "canvas.roleAssetNode" : "canvas.sceneAssetNode"),
            canvasAssetCategory
          }
        }
      : createdNode;
    if (canvasAssetCategory) {
      setCanvasToolPreferences((current) => ({ ...current, showRoleScene: true }));
    }
    if (targetGroupBounds && targetGroup) {
      const size = nodeBounds(node);
      const obstacles = nodes.map((item) => ({ x: item.position.x, y: item.position.y, ...nodeBounds(item) }));
      let position: FlowPosition | null = null;
      if (!targetGroup.layout) {
        const padding = 16;
        const startX = targetGroupBounds.x + padding;
        const startY = targetGroupBounds.y + Math.max(40, padding);
        const endX = targetGroupBounds.x + targetGroupBounds.width - size.width - padding;
        const endY = targetGroupBounds.y + targetGroupBounds.height - size.height - padding;
        const stepX = size.width + 20;
        const stepY = size.height + 20;
        for (let y = startY; position === null && y <= endY; y += stepY) {
          for (let x = startX; x <= endX; x += stepX) {
            const free = obstacles.every((box) => x + size.width + 12 <= box.x || box.x + box.width + 12 <= x
              || y + size.height + 12 <= box.y || box.y + box.height + 12 <= y);
            if (free) { position = { x, y }; break; }
          }
        }
      }
      position ||= suggestNodePosition(
        { x: targetGroupBounds.x + targetGroupBounds.width + 28, y: targetGroupBounds.y + 40 },
        size,
        obstacles,
        "right",
        32
      );
      node.position = roundPosition(position);
    } else {
      node.position = selectedNode
        ? findOpenPositionToRight(preferred, nodes, nodeBounds(node))
        : findOpenPositionNear(preferred, nodes, nodeBounds(node));
    }
    if (kind === "model-call") {
      node.data.modelProvider = modelCallDefaultProvider;
      node.data.modelName = modelCallDefaultModel;
      node.data.modelApiBaseUrl = modelCallDefaultBaseUrl;
    }
    if (kind === "replication-comparison") {
      node.data.replicationMode = selectedNode?.data.replicationMode || "video";
      node.data.skills = node.data.replicationMode === "photo" ? ["nano-prompt-studio"] : ["video-prompt-expert", "seedance-reverse-workflow"];
    }
    let nextNodes: ScatterNode[] = [...nodes.map((item) => ({ ...item, selected: false })), { ...node, selected: true }];
    let nextGroups = groups;
    if (targetGroup) {
      nextGroups = groups.map((group) => group.id === targetGroup.id ? {
        ...group,
        nodeIds: [...group.nodeIds, node.id],
        ...(group.layout ? { layout: { ...group.layout, childOrder: [...group.layout.childOrder.filter((id) => id !== node.id), node.id] } } : {})
      } : group);
      const updatedGroup = nextGroups.find((group) => group.id === targetGroup.id)!;
      if (updatedGroup.layout) {
        const layoutPatch = applyGroupLayoutPositions(updatedGroup, nextNodes, nextGroups, nodeBounds, targetGroupBounds ?? undefined);
        nextNodes = applyPositionPatch(nextNodes, layoutPatch);
      }
      const ancestors = [targetGroup.id];
      let parentId = targetGroup.parentGroupId;
      while (parentId && !ancestors.includes(parentId)) {
        ancestors.push(parentId);
        parentId = nextGroups.find((group) => group.id === parentId)?.parentGroupId;
      }
      for (const groupId of ancestors) {
        const group = nextGroups.find((item) => item.id === groupId);
        if (!group?.bounds || group.layout?.widthSizing === "hug" && group.layout.heightSizing === "hug") continue;
        const contentBoxes = [
          ...group.nodeIds.flatMap((id) => {
            const member = nextNodes.find((item) => item.id === id);
            return member ? [{ x: member.position.x, y: member.position.y, ...nodeBounds(member) }] : [];
          }),
          ...group.childGroupIds.flatMap((id) => {
            const child = nextGroups.find((item) => item.id === id);
            const box = child ? groupFrameBox(child, nextNodes, nextGroups, nodeBounds) : null;
            return box ? [box] : [];
          })
        ];
        const content = unionBox(contentBoxes);
        if (!content) continue;
        const padding = group.layout?.padding ?? { top: 16, right: 16, bottom: 16, left: 16 };
        const old = group.bounds;
        const x = Math.min(old.x, content.x - padding.left);
        const y = Math.min(old.y, content.y - padding.top);
        const right = group.layout?.widthSizing === "hug" ? old.x + old.width : Math.max(old.x + old.width, content.x + content.width + padding.right);
        const bottom = group.layout?.heightSizing === "hug" ? old.y + old.height : Math.max(old.y + old.height, content.y + content.height + padding.bottom);
        nextGroups = nextGroups.map((item) => item.id === groupId ? {
          ...item,
          bounds: {
            x: group.layout?.widthSizing === "hug" ? old.x : x,
            y: group.layout?.heightSizing === "hug" ? old.y : y,
            width: Math.max(old.width, right - (group.layout?.widthSizing === "hug" ? old.x : x)),
            height: Math.max(old.height, bottom - (group.layout?.heightSizing === "hug" ? old.y : y))
          }
        } : item);
      }
    }
    commitCanvasChange({ nodes: nextNodes, ...(targetGroup ? { groups: nextGroups } : {}) });
    setSelectedNodeId(node.id);
    if (targetGroup) setStatus(t("canvas.groupNodeAdded"));
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, groups, isCanvasView, modelCallDefaultBaseUrl, modelCallDefaultModel, modelCallDefaultProvider, nodes, project, selectedNode, setSelectedNodeId, setStatus, t]);

  const applyCanvasToolboxPreset = useCallback((presetId: string): void => {
    if (!project || !isCanvasView) return;
    const presets: Record<string, { title: string; role?: "role" | "scene"; prompt: string }> = {
      outfit: {
        title: t("canvas.toolboxPresetOutfit"),
        role: "role",
        prompt: "基于连接的角色参考图保留人物身份、五官、发型和体型，仅调整服装。请补充目标服装、材质和颜色；没有明确要求的外观保持不变。"
      },
      "multi-camera": {
        title: t("canvas.toolboxPresetMultiCamera"),
        role: "scene",
        prompt: "以连接的场景参考为依据，围绕同一空间设计多个机位，保持场景布局、主要道具和光线方向连续。请补充需要的景别与机位。"
      },
      "partial-redraw": {
        title: t("canvas.toolboxPresetPartialRedraw"),
        prompt: "只重绘用户指定的局部区域，画面其余部分的主体、构图、颜色、光线与细节保持不变。请描述要修改的区域及目标效果。"
      },
      atmosphere: {
        title: t("canvas.toolboxPresetAtmosphere"),
        role: "scene",
        prompt: "保留连接场景的构图、建筑、物体位置与空间结构，只调整场景氛围、天气、时间和色彩。请描述希望呈现的氛围。"
      },
      "multi-view": {
        title: t("canvas.toolboxPresetMultiView"),
        role: "role",
        prompt: "严格沿用连接的角色参考，生成同一角色的正面、侧面和背面全身视图，保持身份、服装、尺度一致，背景简洁统一。"
      },
      upscale: {
        title: t("canvas.toolboxPresetUpscale"),
        prompt: "提升连接图像的清晰度与细节，保留人物、构图、颜色、光线和所有现有内容，不新增或移除任何元素。"
      }
    };
    const preset = presets[presetId];
    if (!preset) return;

    const current = useScatterStore.getState();
    const center = getVisibleCanvasCenterPosition();
    const reference = createWorkflowNode("image-reference", { x: center.x - 820, y: center.y - 80 }, t("canvas.toolboxReferenceImage"));
    if (preset.role) reference.data.canvasAssetCategory = preset.role;
    const prompt = createWorkflowNode("generic-prompt", { x: center.x - 820, y: center.y + 310 }, t("canvas.toolboxPrompt"));
    prompt.data = { ...prompt.data, genericPromptText: preset.prompt, body: preset.prompt };
    const generation = createWorkflowNode("image-generation", { x: center.x, y: center.y + 40 }, preset.title);

    const placedNodes: ScatterNode[] = [];
    for (const [node, preferred] of [
      [reference, { x: center.x - 820, y: center.y - 80 }],
      [prompt, { x: center.x - 820, y: center.y + 310 }],
      [generation, { x: center.x, y: center.y + 40 }]
    ] as Array<[ScatterNode, FlowPosition]>) {
      node.position = findOpenPositionNear(preferred, [...current.nodes, ...placedNodes], nodeBounds(node));
      placedNodes.push(node);
    }
    const nextNodes = [
      ...current.nodes.map((node) => ({ ...node, selected: false })),
      ...placedNodes.map((node) => ({ ...node, selected: node.id === generation.id }))
    ];
    const nextEdges: ScatterEdge[] = [
      ...current.edges,
      { id: nanoid(), source: reference.id, target: generation.id },
      { id: nanoid(), source: prompt.id, target: generation.id }
    ];
    commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
    if (preset.role) setCanvasToolPreferences((preferences) => ({ ...preferences, showRoleScene: true }));
    setSelectedNodeId(generation.id);
    setStatus(t("canvas.toolboxPresetAdded"));
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, isCanvasView, project, setSelectedNodeId, setStatus, t]);

  const addReplicationAnalysis = useCallback((mode: ReplicationMode) => {
    if (!project || !isCanvasView) return;
    const title = mode === "photo" ? t("workflow.replicationAnalysisPhoto") : t("workflow.replicationAnalysisVideo");
    const position = selectedNode
      ? findOpenPositionToRight({ x: selectedNode.position.x + nodeBounds(selectedNode).width + TASK_NODE_HORIZONTAL_GAP, y: selectedNode.position.y }, nodes)
      : findOpenPositionNear(getVisibleCanvasCenterPosition(), nodes);
    const node = createWorkflowNode("replication-analysis", position, title);
    node.data = {
      ...node.data,
      replicationMode: mode,
      replicationStatus: "idle",
      skills: mode === "photo" ? ["nano-prompt-studio", "nano-prompt"] : ["video-prompt-expert", "seedance-reverse-workflow"],
      body: mode === "photo"
        ? "分析连接的目标写真，按写真整体与每个可区分人物拆分可观察分类并返回分类 JSON。运行后分类会收纳在本节点内，可逐项审阅编辑，也可从每个分类端口单独连线。区分目标模板与用户身份参考；不确定的细节标记待确认，不要臆测。"
        : "逐帧分析连接的目标视频，建立且只建立一个视频整体分类组；为每个可确认角色建立独立角色分类组，并按动作/镜头变化拆分覆盖全片、时间准确且互不重叠的时间段分类组。角色组记录稳定特征，动态事实记入对应时间段。目标视频仅作分析与对比依据，不自动成为 @视频1；只有用户明确选择的深度视频才可作为生成参考。"
    };
    commitCanvasChange({ nodes: [...nodes.map((item) => ({ ...item, selected: false })), { ...node, selected: true }] });
    setSelectedNodeId(node.id);
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, isCanvasView, nodes, project, selectedNode, setSelectedNodeId, t]);

  const quickCreateNode = useCallback((kind: QuickCreateKind): void => {
    if (project && isCanvasView) {
      addNode(kind);
      return;
    }

    setPendingQuickNodeKind(kind);
    setActiveView("canvas");
    if (!project) createProject();
  }, [addNode, createProject, isCanvasView, project]);

  useEffect(() => {
    if (!pendingQuickNodeKind || !project || !isCanvasView) return;
    const kind = pendingQuickNodeKind;
    setPendingQuickNodeKind(null);
    addNode(kind);
  }, [addNode, isCanvasView, pendingQuickNodeKind, project]);

  const addReplicationScope = useCallback((scopeKind: ReplicationScopeKind) => {
    if (!project || !isCanvasView) return;
    const current = useScatterStore.getState();
    const anchor = current.nodes.find((node) => node.id === current.selectedNodeId) || selectedNode;
    const mode: ReplicationMode = scopeKind === "photo"
      ? "photo"
      : scopeKind === "video" || scopeKind === "segment"
        ? "video"
      : anchor?.data.nodeKind === "image-reference"
        ? "photo"
        : anchor?.data.nodeKind === "video-reference"
          ? "video"
      : anchor?.data.replicationMode
        || (anchor?.data.title?.toLowerCase().includes("photo") || anchor?.data.title?.includes("写真") ? "photo" : "video");
    const analysisId = anchor?.data.nodeKind === "replication-analysis"
      ? anchor.id
      : anchor?.data.replicationAnalysisNodeId;
    let analysisNode = current.nodes.find((node) => node.id === analysisId && node.data.nodeKind === "replication-analysis")
      || current.nodes
        .filter((node) => node.data.nodeKind === "replication-analysis" && (node.data.replicationMode || "video") === mode)
        .sort((a, b) => Math.hypot(a.position.x - (anchor?.position.x || 0), a.position.y - (anchor?.position.y || 0)) - Math.hypot(b.position.x - (anchor?.position.x || 0), b.position.y - (anchor?.position.y || 0)))[0];
    let baseNodes = [...current.nodes];
    if (!analysisNode) {
      const analysisTitle = mode === "photo" ? t("workflow.replicationAnalysisPhoto") : t("workflow.replicationAnalysisVideo");
      analysisNode = createWorkflowNode("replication-analysis", findOpenPositionNear(getVisibleCanvasCenterPosition(), baseNodes), analysisTitle);
      analysisNode.data = {
        ...analysisNode.data,
        replicationMode: mode,
        replicationStatus: "idle",
        skills: mode === "photo" ? ["nano-prompt-studio", "nano-prompt"] : ["video-prompt-expert", "seedance-reverse-workflow"],
        body: mode === "photo"
          ? "分析连接的目标写真，将可见事实拆分为写真整体与角色分类组；不确定内容标记待确认。"
          : "逐帧分析连接的目标视频，建立一个视频整体组、每个角色一个稳定特征组，并按动作/镜头变化建立完整、互不重叠的时间段组；目标视频仅作分析依据，不自动成为 @视频1。"
      };
      baseNodes.push(analysisNode);
    }
    const effectiveAnalysisId = analysisNode?.id;
    const relatedPrompt = analysisNode
      ? promptForReplicationAnalysis(current.nodes, current.edges, analysisNode.id, mode)
      : undefined;
    const index = current.nodes.filter((node) => node.data.nodeKind === "replication-scope"
      && node.data.replicationScopeKind === scopeKind
      && node.data.replicationAnalysisNodeId === effectiveAnalysisId).length + 1;
    const scopeName = scopeKind === "photo" ? `写真整体 ${index}` : scopeKind === "video" ? `视频整体 ${index}` : scopeKind === "role" ? `角色 ${index <= 26 ? String.fromCharCode(64 + index) : index}` : `时间段 ${index}`;
    const origin = analysisNode || anchor;
    const scopePosition = origin
      ? findOpenPositionToRight({ x: origin.position.x + nodeBounds(origin).width + TASK_NODE_HORIZONTAL_GAP, y: origin.position.y }, baseNodes)
      : findOpenPositionNear(getVisibleCanvasCenterPosition(), baseNodes);
    const scopeId = nanoid();
    const scopeNode = createWorkflowNode("replication-scope", scopePosition, scopeName);
    scopeNode.data = {
      ...scopeNode.data,
      title: scopeName,
      replicationMode: mode,
      replicationScopeId: scopeId,
      replicationScopeKind: scopeKind,
      replicationScopeName: scopeName,
      replicationScopeKey: `manual-${scopeKind}-${index}`,
      replicationScopeNameEdited: false,
      replicationTimeRangeEdited: false,
      replicationTimeRange: "",
      replicationAnalysisNodeId: effectiveAnalysisId
    };

    const templates = replicationScopeSectionSpecs[scopeKind];
    let nextNodes = [...baseNodes, scopeNode];
    const sectionNodes = templates.map((spec, sectionIndex) => {
      const position = findOpenPositionNear({
        x: scopePosition.x + 470 + (sectionIndex % 2) * 410,
        y: scopePosition.y + Math.floor(sectionIndex / 2) * 250
      }, nextNodes);
      const section = createWorkflowNode("replication-section", position, `${scopeName} · ${spec.title}`);
      section.data = {
        ...section.data,
        body: `分析重点：${spec.focus}\n\n等待分析节点回填；此分类可以单独编辑。`,
        replicationMode: mode,
        replicationSectionId: `${scopeId}:${spec.id}`,
        replicationSectionEdited: false,
        replicationAnalysisNodeId: effectiveAnalysisId,
        replicationScopeId: scopeId,
        replicationScopeKind: scopeKind,
        replicationScopeName: scopeName,
        replicationTimeRange: ""
      };
      nextNodes.push(section);
      return section;
    });
    const nextEdges: ScatterEdge[] = [...current.edges];
    const anchorIsCompatibleMedia = anchor?.data.nodeKind === "image-reference" && mode === "photo"
      || anchor?.data.nodeKind === "video-reference" && mode === "video";
    if (anchor && anchorIsCompatibleMedia
      && analysisNode && !nextEdges.some((edge) => edge.source === anchor.id && edge.target === analysisNode?.id && !edge.targetHandle)) {
      nextEdges.push({ id: nanoid(), source: anchor.id, target: analysisNode.id });
    }
    if (analysisNode && !nextEdges.some((edge) => edge.source === analysisNode?.id && edge.target === scopeNode.id)) {
      nextEdges.push({ id: nanoid(), source: analysisNode.id, target: scopeNode.id });
    }
    for (const section of sectionNodes) {
      nextEdges.push({ id: nanoid(), source: scopeNode.id, target: section.id });
      if (relatedPrompt) nextEdges.push({ id: nanoid(), source: section.id, target: relatedPrompt.id });
    }
    if (relatedPrompt) {
      const promptWithMode = { ...relatedPrompt, data: { ...relatedPrompt.data, replicationMode: mode, replicationAnalysisNodeId: effectiveAnalysisId } };
      nextNodes = nextNodes.map((node) => node.id === relatedPrompt.id ? promptWithMode : node);
    }
    commitCanvasChange({
      nodes: [...nextNodes.map((node) => ({ ...node, selected: node.id === scopeNode.id }))],
      edges: nextEdges
    });
    setSelectedNodeId(scopeNode.id);
    setStatus(t("workflow.replicationScopeCategories", { count: sectionNodes.length }));
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, isCanvasView, project, selectedNode, setSelectedNodeId, setStatus, t]);

  const updateReplicationScope = useCallback((scopeNodeId: string, patch: Partial<ScatterNodeData>) => {
    const current = useScatterStore.getState();
    const scopeNode = current.nodes.find((node) => node.id === scopeNodeId && node.data.nodeKind === "replication-scope");
    if (!scopeNode) return;
    const scopeId = scopeNode.data.replicationScopeId;
    const oldName = scopeNode.data.replicationScopeName || scopeNode.data.title;
    const nextName = typeof patch.replicationScopeName === "string" ? patch.replicationScopeName : oldName;
    let nextNodes = current.nodes.map((node) => {
      if (node.id === scopeNodeId) return {
        ...node,
        data: {
          ...node.data,
          ...patch,
          ...(typeof patch.replicationScopeName === "string" ? { replicationScopeNameEdited: true } : {}),
          ...(typeof patch.replicationTimeRange === "string" ? { replicationTimeRangeEdited: true } : {})
        }
      };
      if (node.data.nodeKind !== "replication-section" || node.data.replicationScopeId !== scopeId) return node;
      const categoryTitle = node.data.title.startsWith(`${oldName} · `)
        ? node.data.title.slice(oldName.length + 3)
        : node.data.title;
      return {
        ...node,
        data: {
          ...node.data,
          ...(typeof patch.replicationScopeName === "string" ? {
            replicationScopeName: nextName,
            title: `${nextName} · ${categoryTitle}`
          } : {}),
          ...(typeof patch.replicationTimeRange === "string" ? { replicationTimeRange: patch.replicationTimeRange } : {})
        }
      };
    });
    const analysisId = scopeNode.data.replicationAnalysisNodeId;
    if (analysisId && scopeNode.data.replicationScopeKind === "segment") {
      const segmentNodes = nextNodes.filter((node) => node.data.nodeKind === "replication-scope"
        && node.data.replicationScopeKind === "segment"
        && node.data.replicationAnalysisNodeId === analysisId
        && !node.data.replicationScopeStale);
      const scopes = segmentNodes.map((node) => ({
        key: node.data.replicationScopeKey || node.id,
        kind: "segment" as const,
        name: node.data.replicationScopeName || node.data.title,
        timeRange: node.data.replicationTimeRange || "",
        categories: new Map<string, string>()
      }));
      const incomingAnalysis = current.edges
        .filter((edge) => edge.target === analysisId && !edge.targetHandle)
        .map((edge) => current.nodes.find((node) => node.id === edge.source))
        .find((node) => node?.data.nodeKind === "video-reference");
      const videoDurationMs = incomingAnalysis?.data.attachments
        .find((attachment) => attachment.kind === "video")?.durationMs;
      const valid = hasContinuousVideoSegmentCoverage(scopes, videoDurationMs);
      nextNodes = nextNodes.map((node) => node.data.nodeKind === "replication-scope"
        && node.data.replicationScopeKind === "segment"
        && node.data.replicationAnalysisNodeId === analysisId
        ? { ...node, data: { ...node.data, replicationTimeRangeValid: valid } }
        : node);
    }
    commitCanvasChange({ nodes: nextNodes });
  }, [commitCanvasChange]);

  const createConnectedNode = useCallback(
    (nodeId: string, side: ConnectedNodeSide, targetHandleId?: string) => {
      if (!project || !isCanvasView) return;
      const sourceNode = nodes.find((node) => node.id === nodeId);
      if (!sourceNode) return;
      clearConnectionHoverTarget();

      const sourceBounds = nodeBounds(sourceNode);
      const position =
        side === "right"
          ? findOpenPositionToRight(
              {
                x: sourceNode.position.x + sourceBounds.width + TASK_NODE_HORIZONTAL_GAP,
                y: sourceNode.position.y
              },
              nodes
            )
          : findOpenPositionToLeft(
              {
                x: sourceNode.position.x - TASK_NODE_WIDTH - TASK_NODE_HORIZONTAL_GAP,
                y: sourceNode.position.y
              },
              nodes
            );
      let newNode: ScatterNode;
      if (sourceNode.data.nodeKind === "viggle-image-generation" && side === "left" && targetHandleId) {
        if (targetHandleId === "prompt") {
          newNode = emptyNode(position, nodes, t);
          newNode.data.title = t("workflow.viggleImagePromptNode");
          newNode.selected = true;
        } else if (targetHandleId === "reference-image") {
          newNode = { ...createWorkflowNode("image-reference", position, t("workflow.viggleImageReferenceNode")), selected: true };
        } else {
          return;
        }
      } else if (sourceNode.data.nodeKind === "viggle-swap-demo" && side === "left" && targetHandleId) {
        const labels: Record<string, string> = {
          "tri-view-prompt": t("workflow.viggleSwapDemoInput.three-view-prompt"),
          "person-photo": t("workflow.viggleSwapDemoInput.person-photo"),
          "keyframe-prompt": t("workflow.viggleSwapDemoInput.keyframe-prompt"),
          "source-video": t("workflow.viggleSwapDemoInput.source-video")
        };
        const inputKind: WorkflowNodeKind = targetHandleId === "person-photo" ? "image-reference"
          : targetHandleId === "source-video" ? "video-reference" : "task";
        if (inputKind === "task") {
          newNode = emptyNode(position, nodes, t);
          newNode.data.title = labels[targetHandleId] || t("task.defaultTitle", { count: 1 });
          newNode.selected = true;
        } else {
          newNode = { ...createWorkflowNode(inputKind, position, labels[targetHandleId] || t("workflow.mediaNode")), selected: true };
        }
      } else if (sourceNode.data.nodeKind === "viggle-swap-demo2" && side === "left" && targetHandleId) {
        const inputKind: WorkflowNodeKind = targetHandleId === "replaced-frame" ? "image-reference" : "video-reference";
        const label = targetHandleId === "replaced-frame" ? t("workflow.viggleSwapDemo2Input.frame") : t("workflow.viggleSwapDemo2Input.video");
        newNode = { ...createWorkflowNode(inputKind, position, label), selected: true };
      } else if (sourceNode.data.nodeKind === "viggle-swap-demo2" && side === "right") {
        newNode = { ...createWorkflowNode("video-reference", position, t("workflow.viggleSwapDemo2Output")), selected: true };
      } else if (sourceNode.data.nodeKind === "audio-extract" && side === "right") {
        newNode = { ...createWorkflowNode("audio-reference", position, t("workflow.audioNode")), selected: true };
      } else if (sourceNode.data.nodeKind === "model-call" && side === "right") {
        newNode = { ...createWorkflowNode("text-output", position, t("workflow.modelCallOutputNode")), selected: true };
      } else if (sourceNode.data.nodeKind === "audio-extract" && side === "left") {
        newNode = { ...createWorkflowNode("video-reference", position, t("workflow.videoNode")), selected: true };
      } else if (sourceNode.data.nodeKind === "video-first-frame-replace" && side === "left") {
        newNode = { ...createWorkflowNode("media-reference", position, t("workflow.mediaNode")), selected: true };
      } else {
        newNode = { ...emptyNode(position, nodes, t), selected: true };
      }
      const actualSize = nodeBounds(newNode);
      newNode.position = side === "right"
        ? findOpenPositionToRight({
            x: sourceNode.position.x + sourceBounds.width + TASK_NODE_HORIZONTAL_GAP,
            y: sourceNode.position.y
          }, nodes, actualSize)
        : findOpenPositionToLeft({
            x: sourceNode.position.x - actualSize.width - TASK_NODE_HORIZONTAL_GAP,
            y: sourceNode.position.y
          }, nodes, actualSize);
      const connection =
        side === "right"
          ? { source: sourceNode.id, target: newNode.id }
          : { source: newNode.id, target: sourceNode.id, ...(targetHandleId ? { targetHandle: targetHandleId } : {}) };

      if (!isConnectionAllowed(connection, edges, [...nodes, newNode])) return;

      commitCanvasChange({
        nodes: [...nodes.map((node) => ({ ...node, selected: false })), newNode],
        edges: [...edges, { id: nanoid(), ...connection }]
      });
      setSelectedNodeId(newNode.id);
    },
    [clearConnectionHoverTarget, commitCanvasChange, edges, isCanvasView, nodes, project, setSelectedNodeId, t]
  );

  const createVideoInputForFrameExtraction = useCallback(
    (nodeId: string) => {
      if (!project || !isCanvasView) return;
      const target = nodes.find((node) => node.id === nodeId && (node.data.nodeKind === "video-frame-extract" || node.data.nodeKind === "audio-extract" || node.data.nodeKind === "video-processing"));
      if (!target) return;
      const input = createWorkflowNode("video-reference", { x: 0, y: 0 }, t("workflow.videoNode"));
      input.position = findOpenPositionToLeft({
        x: target.position.x - nodeBounds(input).width - TASK_NODE_HORIZONTAL_GAP,
        y: target.position.y
      }, nodes);
      input.selected = true;
      const baseEdges = edges.filter((edge) => !(edge.target === nodeId && !edge.targetHandle));
      const connection = { source: input.id, target: nodeId };
      if (!isConnectionAllowed(connection, baseEdges, [...nodes, input])) return;
      clearConnectionHoverTarget();
      commitCanvasChange({
        nodes: [...nodes.map((node) => ({ ...node, selected: false })), input],
        edges: [...baseEdges, { id: nanoid(), ...connection }]
      });
      setSelectedNodeId(input.id);
    },
    [clearConnectionHoverTarget, commitCanvasChange, edges, isCanvasView, nodes, project, setSelectedNodeId, t]
  );
  const createVideoInputForVideoProcessing = createVideoInputForFrameExtraction;

  const createMediaInputForFirstFrameReplace = useCallback((nodeId: string, mediaKind: "image" | "video") => {
    if (!project || !isCanvasView) return;
    const target = nodes.find((node) => node.id === nodeId && node.data.nodeKind === "video-first-frame-replace");
    if (!target) return;
    const inputKind: WorkflowNodeKind = mediaKind === "image" ? "image-reference" : "video-reference";
    const input = createWorkflowNode(inputKind, { x: 0, y: 0 }, t(mediaKind === "image" ? "workflow.imageNode" : "workflow.videoNode"));
    input.position = findOpenPositionToLeft({
      x: target.position.x - nodeBounds(input).width - TASK_NODE_HORIZONTAL_GAP,
      y: target.position.y + (mediaKind === "image" ? -100 : 100)
    }, nodes);
    input.selected = true;
    const targetHandle = mediaKind === "image" ? "image-input" : "video-input";
    const baseEdges = edges.filter((edge) => !(edge.target === nodeId && edge.targetHandle === targetHandle));
    const connection = { source: input.id, target: nodeId, targetHandle };
    if (!isConnectionAllowed(connection, baseEdges, [...nodes, input])) return;
    clearConnectionHoverTarget();
    commitCanvasChange({
      nodes: [...nodes.map((node) => ({ ...node, selected: false })), input],
      edges: [...baseEdges, { id: nanoid(), ...connection }]
    });
    setSelectedNodeId(input.id);
  }, [clearConnectionHoverTarget, commitCanvasChange, edges, isCanvasView, nodes, project, setSelectedNodeId, t]);

  const chooseFilesForNode = useCallback(
    async (nodeId: string) => {
      if (!project) return;

      try {
        const saved = await window.scatter.chooseAttachments(project.path);
        if (!saved.length) return;
        appendAttachments(nodeId, saved);
        setStatus(t("status.attachmentsAdded", { count: saved.length }));
      } catch (error) {
        setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
      }
    },
    [appendAttachments, project, setStatus, t]
  );

  const addMediaToTimelineNode = useCallback(async (nodeId: string): Promise<Attachment[]> => {
    if (!project) return [];
    try {
      const selected = await window.scatter.chooseAttachments(project.path);
      const media = selected.filter((attachment) => attachment.kind === "video" || attachment.kind === "audio");
      if (media.length !== selected.length) setStatus(t("workflow.timelineVideoAudioOnly"));
      if (!media.length) return [];
      const current = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
      if (!current) return [];
      const existing = new Set(current.data.attachments.map((attachment) => attachment.id));
      const additions = media.filter((attachment) => !existing.has(attachment.id));
      updateNodeData(nodeId, { attachments: [...current.data.attachments, ...additions] });
      return additions;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
      return [];
    }
  }, [project, setStatus, t, updateNodeData]);

  const handleTimelineExportComplete = useCallback((nodeId: string, attachment: Attachment): void => {
    const current = useScatterStore.getState();
    const editorNode = current.nodes.find((node) => node.id === nodeId);
    if (!editorNode) return;
    const outputNode = createWorkflowNode("video-reference", findOpenPositionToRight({
      x: editorNode.position.x + nodeBounds(editorNode).width + TASK_NODE_HORIZONTAL_GAP,
      y: editorNode.position.y
    }, current.nodes), attachment.originalName || t("workflow.timelineOutputTitle"));
    outputNode.data.attachments = [attachment];
    outputNode.data.mediaRole = "reference";
    const nextNodes = [...current.nodes.map((node) => node.id === nodeId
      ? { ...node, data: { ...node.data, timelineStatus: "completed" as const, timelineProgress: 100, timelineError: undefined, timelineOutputNodeId: outputNode.id } }
      : node), outputNode];
    const nextEdges = [...current.edges, { id: nanoid(), source: nodeId, target: outputNode.id }];
    current.commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
    setStatus(t("workflow.timelineExportComplete"));
  }, [setStatus, t]);

  const closeTimelineEditor = useCallback((): void => {
    setTimelineEditorNodeId(null);
    commitHistoryTransaction();
  }, [commitHistoryTransaction]);

  const addFilesToNode = useCallback(
    async (nodeId: string, files: FileList | File[], source: "upload" | "drop" | "paste", accept: MediaAccept = "any") => {
      if (!project) return;
      const target = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
      const acceptedFiles = accept === "any" && !isMediaNode(target) ? Array.from(files) : filterMediaFiles(files, accept);
      const inputs = await filesToInputs(acceptedFiles, source);
      if (!inputs.length) return;
      const saved = await window.scatter.saveAttachments(project.path, inputs);
      appendAttachments(nodeId, saved);
      setStatus(t("status.attachmentsAdded", { count: saved.length }));
    },
    [appendAttachments, project, setStatus, t]
  );

  const replaceFilesForNode = useCallback(
    async (nodeId: string, files: FileList | File[], source: "upload" | "drop" | "paste", accept: MediaAccept = "any") => {
      if (!project) return;
      const acceptedFiles = filterMediaFiles(files, accept);
      const inputs = await filesToInputs(acceptedFiles, source);
      if (!inputs.length) return;
      const saved = await window.scatter.saveAttachments(project.path, inputs);
      commitCanvasChange({
        nodes: nodes.map((node) => node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                attachments: accept === "any" || accept === "visual" ? saved : [...node.data.attachments.filter((attachment) => attachment.kind !== accept), ...saved],
                generationSnapshot: undefined,
                pixverseGenerationNodeId: undefined,
                viggleGenerationNodeId: undefined,
                videoAudioEnabled: true,
                videoAudioOriginalAttachments: undefined,
                videoAudioMutedAttachmentIds: undefined,
                ...(node.data.nodeKind === "media-reference" && (saved[0]?.kind === "image" || saved[0]?.kind === "video") ? { mediaKind: saved[0].kind } : {})
              }
            }
          : node)
      });
      setStatus(t("status.attachmentsAdded", { count: saved.length }));
    },
    [commitCanvasChange, nodes, project, setStatus, t]
  );

  const openMediaPickerForNode = useCallback((nodeId: string): void => {
    const target = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
    if (target?.data.nodeKind === "media-reference" || target?.data.nodeKind === "image-reference" || target?.data.nodeKind === "video-reference" || target?.data.nodeKind === "audio-reference") {
      setMediaPickerTargetNodeId(nodeId);
    }
  }, []);

  const addViggleMediaNodes = useCallback((nodeId: string, attachments: Attachment[]): void => {
    const current = useScatterStore.getState();
    const target = current.nodes.find((node) => node.id === nodeId && node.data.nodeKind === "viggle-remake");
    if (!target) return;

    let nextNodes = [...current.nodes];
    let nextEdges = [...current.edges];
    let imageCount = nextEdges
      .filter((edge) => edge.target === nodeId && !edge.targetHandle)
      .map((edge) => nextNodes.find((node) => node.id === edge.source))
      .filter((node): node is ScatterNode => node?.data.nodeKind === "image-reference")
      .reduce((count, node) => count + node.data.attachments.filter((attachment) => attachment.kind === "image").length, 0);
    let hasDrivingVideo = nextEdges
      .filter((edge) => edge.target === nodeId && !edge.targetHandle)
      .some((edge) => nextNodes.find((node) => node.id === edge.source)?.data.attachments.some((attachment) => attachment.kind === "video"));
    let addedCount = 0;
    let skippedCount = 0;
    let hitInputLimit = false;

    for (const attachment of attachments) {
      if (attachment.kind !== "image" && attachment.kind !== "video") {
        skippedCount += 1;
        continue;
      }
      if ((attachment.kind === "image" && imageCount >= 10) || (attachment.kind === "video" && hasDrivingVideo)) {
        skippedCount += 1;
        hitInputLimit = true;
        continue;
      }

      const kind = attachment.kind === "image" ? "image-reference" : "video-reference";
      const position = findOpenPositionToLeft({
        x: target.position.x - TASK_NODE_WIDTH - TASK_NODE_HORIZONTAL_GAP,
        y: target.position.y + addedCount * (TASK_NODE_HEIGHT + TASK_NODE_VERTICAL_GAP)
      }, nextNodes);
      const mediaNode = createWorkflowNode(kind, position, attachment.originalName);
      mediaNode.data.attachments = [attachment];
      mediaNode.data.mediaRole = "reference";
      const candidateNodes = [...nextNodes, mediaNode];
      const connection = { source: mediaNode.id, target: nodeId };
      if (!isConnectionAllowed(connection, nextEdges, candidateNodes)) {
        skippedCount += 1;
        continue;
      }

      nextNodes = candidateNodes;
      nextEdges = [...nextEdges, { id: nanoid(), ...connection }];
      addedCount += 1;
      if (attachment.kind === "image") imageCount += 1;
      else hasDrivingVideo = true;
    }

    if (addedCount) {
      commitCanvasChange({ nodes: normalizeReferenceNodes(nextNodes, nextEdges), edges: nextEdges });
      setStatus(hitInputLimit ? t("workflow.viggleMaterialLimit") : t("status.attachmentsAdded", { count: addedCount }));
    } else {
      setStatus(hitInputLimit ? t("workflow.viggleMaterialLimit") : t("picker.noMedia"));
    }
  }, [commitCanvasChange, normalizeReferenceNodes, setStatus, t]);

  const chooseViggleMaterialsForNode = useCallback(async (nodeId: string): Promise<void> => {
    if (!project || !isCanvasView) return;
    try {
      const attachments = await window.scatter.chooseAttachments(project.path);
      if (attachments.length) addViggleMediaNodes(nodeId, attachments);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
    }
  }, [addViggleMediaNodes, isCanvasView, project, setStatus, t]);

  const addViggleMaterialsForNode = useCallback(async (nodeId: string, files: FileList | File[], source: "upload" | "drop" | "paste"): Promise<void> => {
    if (!project || !isCanvasView) return;
    const mediaFiles = Array.from(files).filter((file) => isClipboardImageFile(file) || isDroppedVideoFile(file) || isDroppedAudioFile(file));
    if (!mediaFiles.length) {
      setStatus(t("picker.noMedia"));
      return;
    }
    try {
      const inputs = await filesToInputs(mediaFiles, source);
      const attachments = await window.scatter.saveAttachments(project.path, inputs);
      addViggleMediaNodes(nodeId, attachments);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
    }
  }, [addViggleMediaNodes, isCanvasView, project, setStatus, t]);

  const replaceNodeMediaFromAsset = useCallback((targetNodeId: string, sourceNodeId: string, attachmentId: string): void => {
    const current = useScatterStore.getState();
    const target = current.nodes.find((node) => node.id === targetNodeId);
    const source = current.nodes.find((node) => node.id === sourceNodeId);
    const targetKind = target?.data.nodeKind === "media-reference" ? "visual" : target?.data.nodeKind === "image-reference" ? "image" : target?.data.nodeKind === "video-reference" ? "video" : target?.data.nodeKind === "audio-reference" ? "audio" : null;
    const attachment = source?.data.attachments.find((item) => item.id === attachmentId);
    if (!target || !targetKind || !attachment || (targetKind === "visual" ? attachment.kind !== "image" && attachment.kind !== "video" : attachment.kind !== targetKind)) {
      setStatus(t("picker.notCompatible"));
      return;
    }
    commitCanvasChange({
      nodes: current.nodes.map((node) => node.id === targetNodeId
        ? { ...node, data: { ...node.data, attachments: [ { ...attachment } ], generationSnapshot: undefined, pixverseGenerationNodeId: undefined, viggleGenerationNodeId: undefined, ...(node.data.nodeKind === "media-reference" && (attachment.kind === "image" || attachment.kind === "video") ? { mediaKind: attachment.kind } : {}) } }
        : node)
    });
    setStatus(t("status.attachmentsAdded", { count: 1 }));
  }, [commitCanvasChange, setStatus, t]);

  const ensureTargetNode = useCallback((): ScatterNode | null => {
    if (!project) return null;
    const existing = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) : null;
    if (existing) return existing;
    const node = emptyNode(findOpenPositionNear(getVisibleCanvasCenterPosition(), nodes), nodes, t);
    replaceCanvasLive({ nodes: [...nodes.map((item) => ({ ...item, selected: false })), { ...node, selected: true }] });
    setSelectedNodeId(node.id);
    return node;
  }, [getVisibleCanvasCenterPosition, nodes, project, replaceCanvasLive, selectedNodeId, setSelectedNodeId, t]);

  const runNode = useCallback(
    async (nodeId: string, mode: RunMode, promptOutputPath?: string): Promise<boolean> => {
      if (useScatterStore.getState().document?.executionMode === "preview-only") {
        setStatus(t("status.previewOnly"));
        return false;
      }
      if (!project) return false;
      const node = nodes.find((item) => item.id === nodeId);
      if (!node) return false;
      const live = useScatterStore.getState();
      if (hasUnfilledConnectedMediaInput(nodeId, live.nodes, live.edges)) {
        setStatus(t("workflow.mediaInputPending"));
        return false;
      }
      if (!node.data.nodeKind || node.data.nodeKind === "task") {
        setStatus(t("workflow.modelCallConnectHint"));
        return false;
      }
      const result = buildMarkdown(nodes, edges, nodeId, mode, project.canvasName || project.name, project.path, language, promptOutputPath);
      if (result.nodes.every((item) => item.data.body.trim().length === 0 && item.data.attachments.length === 0 && item.data.nodeKind === "task")) {
        setStatus(t("status.cannotSendEmpty"));
        return false;
      }
      if (isWindows) {
        try {
          await navigator.clipboard.writeText(result.markdown);
          setStatus(t("status.manualRunnerCopied"));
          return true;
        } catch {
          setStatus(t("status.manualRunnerCopyFailed"));
          return false;
        }
      }
      if (assistantRunInFlightRef.current) {
        setStatus(t("status.sendingAssistant"));
        return false;
      }
      if (!(await ensureAccessibilityPermission())) {
        return false;
      }
      const threadName = mode === "flow" ? `Scatter Flow: ${node.data.title || t("drawer.unnamedTask")}` : `Scatter: ${node.data.title || t("drawer.unnamedTask")}`;
      assistantRunInFlightRef.current = true;
      setRunningNodeId(nodeId);
      setStatus(t("status.sendingAssistant"));
      try {
        const runResult = await window.scatter.runAssistant({
          provider: assistantProvider,
          projectPath: project.path,
          threadName,
          markdown: result.markdown,
          imagePaths: result.imagePaths,
          effort: node.data.effort || "xhigh",
          planMode: result.planMode
        });
        markNodeRun(nodeId, mode);
        if (runResult.provider === "codex") {
          await refreshAchievements({ notify: true });
        }
        setStatus(t("status.sentAssistant"));
        return true;
      } catch (error) {
        setStatus(error instanceof Error ? error.message : t("status.sendAssistantFailed"));
        return false;
      } finally {
        setRunningNodeId(null);
        assistantRunInFlightRef.current = false;
      }
    },
    [assistantProvider, edges, ensureAccessibilityPermission, isWindows, language, markNodeRun, nodes, project, refreshAchievements, setRunningNodeId, setStatus, t]
  );

  const runModelCallNode = useCallback(async (nodeId: string): Promise<void> => {
    const current = useScatterStore.getState();
    if (current.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const activeProject = current.project;
    const node = current.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "model-call");
    if (!activeProject || !node || modelCallRunInFlightRef.current.has(nodeId)) return;
    if (hasUnfilledConnectedMediaInput(nodeId, current.nodes, current.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const incoming = current.edges
      .filter((edge) => edge.target === nodeId && !edge.targetHandle)
      .map((edge) => current.nodes.find((item) => item.id === edge.source))
      .filter((item): item is ScatterNode => Boolean(item));
    const textSections: string[] = [];
    const images: NonNullable<ModelCallRequest["images"]> = [];
    for (const source of incoming) {
      if (mediaKindOf(source) === "image") {
        for (const attachment of source.data.attachments.filter((item) => item.kind === "image")) {
          images.push({ nodeId: source.id, attachmentId: attachment.id });
        }
        continue;
      }
      const content = source.data.nodeKind === "model-call"
        ? source.data.modelOutputText?.trim() || ""
        : source.data.nodeKind === "generic-prompt"
          ? source.data.genericPromptText?.trim() || source.data.body?.trim() || ""
          : source.data.nodeKind === "replication-analysis" || source.data.nodeKind === "replication-comparison"
            ? source.data.replicationOutputText?.trim() || source.data.body?.trim() || ""
            : source.data.nodeKind === "replication-section"
              ? source.data.replicationCategoryFields?.map((field) => `【${field.title}】\n${field.body}`).join("\n\n") || source.data.body?.trim() || ""
              : source.data.body?.trim() || "";
      if (content) textSections.push(`【${source.data.title}】\n${content}`);
    }
    const prompt = textSections.join("\n\n") || (images.length ? t("workflow.modelCallImageOnlyPrompt") : "");
    if (!prompt) {
      updateNodeData(nodeId, { modelStatus: "error", modelError: "invalid-request" });
      setStatus(t("workflow.modelCallConnectHint"));
      return;
    }

    modelCallRunInFlightRef.current.add(nodeId);
    updateNodeData(nodeId, { modelStatus: "running", modelError: undefined, modelErrorDetail: undefined });
    try {
      const request: ModelCallRequest = {
        projectPath: activeProject.path,
        nodeId,
        provider: node.data.modelProvider || "codex",
        model: node.data.modelName || "",
        effort: node.data.modelEffort || "xhigh",
        planMode: Boolean(node.data.planMode),
        baseUrl: node.data.modelApiBaseUrl,
        prompt,
        skills: node.data.skills || [],
        images
      };
      const result = await window.scatter.runModelCall(request);
      const latest = useScatterStore.getState();
      if (latest.project?.path !== activeProject.path || !latest.nodes.some((item) => item.id === nodeId)) return;
      if (!result.ok || !result.text) {
        const error = result.error || "request-failed";
        const message = error === "key-not-configured" ? t("workflow.modelCallKeyMissing")
          : error === "encryption-unavailable" ? t("workflow.modelCallKeyStorageUnavailable")
            : error === "auth-failed" ? t("workflow.modelCallAuthFailed")
              : error === "rate-limited" ? t("workflow.modelCallRateLimited")
                : error === "model-unavailable" ? t("workflow.modelCallModelUnavailable")
                  : error === "timeout" ? t("workflow.modelCallTimeout")
                    : error === "empty-response" ? t("workflow.modelCallEmptyResponse")
                      : error === "bridge-unavailable" ? t("workflow.modelCallBridgeUnavailable")
                        : t("workflow.modelCallFailed");
        updateNodeData(nodeId, { modelStatus: "error", modelError: error, modelErrorDetail: result.detail });
        setStatus(result.detail || message);
        return;
      }
      const currentModelNode = latest.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "model-call");
      if (!currentModelNode) return;
      const connectedOutputEdge = latest.edges.find((edge) => edge.source === nodeId
        && latest.nodes.some((item) => item.id === edge.target
          && (item.data.nodeKind === "text-output" || item.data.nodeKind === "task" || !item.data.nodeKind)));
      const referencedOutputNode = latest.nodes.find((item) => item.id === currentModelNode.data.modelOutputNodeId
        && (item.data.nodeKind === "text-output" || item.data.nodeKind === "task" || !item.data.nodeKind));
      const referencedOutputIsAvailable = referencedOutputNode
        && latest.edges.filter((edge) => edge.target === referencedOutputNode.id)
          .every((edge) => edge.source === nodeId);
      let outputNode = connectedOutputEdge
        ? latest.nodes.find((item) => item.id === connectedOutputEdge.target)
        : referencedOutputIsAvailable ? referencedOutputNode : undefined;
      let nextNodes = latest.nodes.map((item) => {
        if (item.id === nodeId) {
          return {
            ...item,
            data: {
              ...item.data,
              modelStatus: "completed" as const,
              modelOutputText: result.text,
              modelError: undefined,
              modelErrorDetail: undefined
            }
          };
        }
        return item;
      });
      let nextEdges = latest.edges;
      if (!outputNode) {
        const outputTitle = t("workflow.modelCallOutputNode");
        outputNode = createWorkflowNode(
          "text-output",
          findOpenPositionToRight({
            x: currentModelNode.position.x + nodeBounds(currentModelNode).width + TASK_NODE_HORIZONTAL_GAP,
            y: currentModelNode.position.y
          }, latest.nodes),
          outputTitle
        );
        nextNodes = [...nextNodes, outputNode];
        nextEdges = [...nextEdges, { id: nanoid(), source: nodeId, target: outputNode.id }];
      } else if (!latest.edges.some((edge) => edge.source === nodeId && edge.target === outputNode?.id)) {
        nextEdges = [...nextEdges, { id: nanoid(), source: nodeId, target: outputNode.id }];
      }
      nextNodes = nextNodes.map((item) => item.id === outputNode?.id
        ? {
            ...item,
            data: {
              ...item.data,
              body: result.text || "",
              ...(item.data.nodeKind === "text-output" ? { textOutputSourceNodeId: nodeId } : {})
            }
          }
        : item);
      nextNodes = nextNodes.map((item) => item.id === nodeId
        ? { ...item, data: { ...item.data, modelOutputNodeId: outputNode?.id } }
        : item);
      latest.commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
      setStatus(t("workflow.modelCallOutputReady", { model: result.modelUsed || request.model }));
    } catch {
      updateNodeData(nodeId, { modelStatus: "error", modelError: "request-failed" });
      setStatus(t("workflow.modelCallFailed"));
    } finally {
      modelCallRunInFlightRef.current.delete(nodeId);
    }
  }, [setStatus, t, updateNodeData]);

  const runPromptNode = useCallback(async (nodeId: string): Promise<void> => {
    if (useScatterStore.getState().document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    if (!project) return;
    const node = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
    if (!node || node.data.nodeKind !== "generic-prompt" || node.data.genericPromptStatus === "generating") return;
    const runKey = `prompt:${nodeId}`;
    if (promptOutputRunInFlightRef.current.has(runKey)) return;
    promptOutputRunInFlightRef.current.add(runKey);
    updateNodeData(nodeId, { genericPromptStatus: "generating", genericPromptError: undefined });

    try {
      const outputPath = await window.scatter.preparePromptOutput(project.path, nodeId);
      const submitted = await runNode(nodeId, "node", outputPath);
      if (!submitted) {
        updateNodeData(nodeId, { genericPromptStatus: "error", genericPromptError: t("workflow.genericPromptFailed") });
        return;
      }

      const deadline = Date.now() + 10 * 60 * 1000;
      let previousContent = "";
      let stableReads = 0;
      while (Date.now() < deadline) {
        const current = useScatterStore.getState();
        if (current.project?.path !== project.path || !current.nodes.some((item) => item.id === nodeId)) return;
        const output = await window.scatter.readPromptOutput(project.path, nodeId);
        const content = output?.content.trim() || "";
        if (content && content === previousContent) stableReads += 1;
        else stableReads = 0;
        previousContent = content;
        if (content && stableReads >= 2) {
          updateNodeData(nodeId, { genericPromptText: content, genericPromptStatus: "ready", genericPromptError: undefined });
          setStatus(t("workflow.genericPromptReady"));
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }

      updateNodeData(nodeId, { genericPromptStatus: "error", genericPromptError: t("workflow.genericPromptTimeout") });
    } catch (error) {
      const message = error instanceof Error ? error.message : t("workflow.genericPromptFailed");
      updateNodeData(nodeId, { genericPromptStatus: "error", genericPromptError: message });
      setStatus(message);
    } finally {
      promptOutputRunInFlightRef.current.delete(runKey);
    }
  }, [project, runNode, setStatus, t, updateNodeData]);

  const runGeminiPhotoAnalysis = useCallback(async (projectPath: string, nodeId: string): Promise<void> => {
    const initial = useScatterStore.getState();
    const analysisNode = initial.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "replication-analysis");
    if (!analysisNode) throw new Error("找不到写真分析节点。");

    const sourceEdge = initial.edges.find((edge) => edge.target === nodeId
      && initial.nodes.find((item) => item.id === edge.source)?.data.nodeKind === "image-reference");
    const sourceNode = sourceEdge ? initial.nodes.find((item) => item.id === sourceEdge.source) : undefined;
    const targetImage = sourceNode?.data.attachments.find((item) => item.kind === "image");
    if (!sourceNode || !targetImage) throw new Error("请先把包含目标照片的图片节点连接到分析节点。");

    const result = await window.scatter.analyzeGeminiImage({
      projectPath,
      nodeId: sourceNode.id,
      attachmentId: targetImage.id,
      prompt: geminiPhotoReversePrompt
    });
    if (!result.ok || !result.text) {
      const messages: Record<string, string> = {
        "key-not-configured": "尚未配置 Gemini API Key。请到设置中填写 Gemini API Key 后重试。",
        "encryption-unavailable": "本机安全存储不可用，Gemini API Key 未能安全读取。",
        "invalid-request": "目标照片或分析请求无效。",
        "model-unavailable": "Gemini 图片分析模型不可用。",
        "auth-failed": "Gemini API Key 无效或没有调用权限。",
        "rate-limited": "Gemini 免费额度或请求频率已达到限制，请稍后重试。",
        "service-error": "Gemini 服务暂时出错，请稍后重试。",
        timeout: "Gemini 图片分析超时，请稍后重试。",
        "empty-response": "Gemini 没有返回分析文本，请重试。",
        "request-failed": "连接 Gemini 失败，请检查网络后重试。"
      };
      throw new Error(messages[result.error || ""] || "Gemini 图片分析失败。");
    }

    const parsed = parseGeminiPhotoAnalysis(result.text);
    if (!parsed) throw new Error("Gemini 返回格式不完整，未能生成 A、B 两份可编辑提示词；请重试分析。");

    const current = useScatterStore.getState();
    if (current.project?.path !== projectPath || !current.nodes.some((item) => item.id === nodeId)) return;
    const outgoingPrompts = current.edges
      .filter((edge) => edge.source === nodeId)
      .map((edge) => current.nodes.find((item) => item.id === edge.target))
      .filter((item): item is ScatterNode => item?.data.nodeKind === "generic-prompt");
    const modelPromptNode = outgoingPrompts.find((item) => item.data.genericPromptRole === "model-portrait")
      || outgoingPrompts.find((item) => /模特|肖像/.test(item.data.title));
    const scenePromptNode = outgoingPrompts.find((item) => item.id !== modelPromptNode?.id && item.data.genericPromptRole === "scene-recreation")
      || outgoingPrompts.find((item) => item.id !== modelPromptNode?.id && /复刻|画面/.test(item.data.title));
    if (!modelPromptNode || !scenePromptNode) {
      throw new Error("分析节点需要分别连接「模特肖像提示词 A」和「目标画面复刻提示词 B」两个可编辑提示词节点。");
    }

    const nextNodes = current.nodes.map((item) => {
      if (item.id === nodeId) {
        return { ...item, data: {
          ...item.data,
          replicationOutputText: parsed.summary || `分析完成（${result.modelUsed || "Gemini"}）。目标照片仅用于反推和后续对比，没有传给 PixVerse。`,
          replicationStatus: "ready" as const,
          replicationError: undefined
        } };
      }
      if (item.id === modelPromptNode.id) {
        return { ...item, data: {
          ...item.data,
          genericPromptText: parsed.modelPortraitPrompt,
          genericPromptStatus: "ready" as const,
          genericPromptError: undefined,
          replicationMode: "photo" as const,
          replicationAnalysisNodeId: nodeId
        } };
      }
      if (item.id === scenePromptNode.id) {
        return { ...item, data: {
          ...item.data,
          genericPromptText: parsed.sceneRecreationPrompt,
          genericPromptStatus: "ready" as const,
          genericPromptError: undefined,
          replicationMode: "photo" as const,
          replicationAnalysisNodeId: nodeId
        } };
      }
      return item;
    });
    commitCanvasChange({ nodes: nextNodes });
    setStatus("Gemini 已完成反推；A、B 提示词已写入节点，请审阅后手动运行 PixVerse。");
  }, [commitCanvasChange, setStatus]);

  const runReplicationNode = useCallback(async (nodeId: string): Promise<void> => {
    const snapshot = useScatterStore.getState();
    if (snapshot.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const activeProject = snapshot.project;
    const node = snapshot.nodes.find((item) => item.id === nodeId);
    if (!activeProject || !node || (node.data.nodeKind !== "replication-analysis" && node.data.nodeKind !== "replication-comparison") || node.data.replicationStatus === "running") return;
    if (hasUnfilledConnectedMediaInput(nodeId, snapshot.nodes, snapshot.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const runKey = `replication:${nodeId}`;
    if (promptOutputRunInFlightRef.current.has(runKey)) return;
    promptOutputRunInFlightRef.current.add(runKey);
    updateNodeData(nodeId, { replicationStatus: "running", replicationError: undefined });

    try {
      if (node.data.nodeKind === "replication-analysis"
        && node.data.replicationMode === "photo"
        && node.data.replicationProvider === "gemini") {
        await runGeminiPhotoAnalysis(activeProject.path, nodeId);
        return;
      }

      const outputPath = await window.scatter.preparePromptOutput(activeProject.path, nodeId);
      const submitted = await runNode(nodeId, "node", outputPath);
      if (!submitted) {
        updateNodeData(nodeId, { replicationStatus: "error", replicationError: "未能提交本节点任务。" });
        return;
      }

      const deadline = Date.now() + 10 * 60 * 1000;
      let previousContent = "";
      let stableReads = 0;
      while (Date.now() < deadline) {
        const current = useScatterStore.getState();
        if (current.project?.path !== activeProject.path || !current.nodes.some((item) => item.id === nodeId)) return;
        const output = await window.scatter.readPromptOutput(activeProject.path, nodeId);
        const content = output?.content.trim() || "";
        if (content && content === previousContent) stableReads += 1;
        else stableReads = 0;
        previousContent = content;
        if (content && stableReads >= 2) {
          if (node.data.nodeKind === "replication-analysis") {
            const currentCanvas = useScatterStore.getState();
            const analysisNode = currentCanvas.nodes.find((item) => item.id === nodeId);
            if (!analysisNode) return;
      const incomingKinds = currentCanvas.edges
              .filter((edge) => edge.target === nodeId && !edge.targetHandle)
              .map((edge) => currentCanvas.nodes.find((item) => item.id === edge.source)?.data.nodeKind);
            const mode = analysisNode.data.replicationMode || (incomingKinds.includes("image-reference") ? "photo" : "video");
            const parsed = parseReplicationSections(content);
            if (!parsed) {
              updateNodeData(nodeId, {
                replicationOutputText: content,
                replicationStatus: "error",
                replicationError: analysisNode?.data.replicationMode === "photo"
                  ? "分析报告不是分类 JSON，未能回填本节点的分类面板。请重试分析。"
                  : "分析报告不是分类 JSON，未能自动回填分类节点。请重试分析。"
              });
              return;
            }

            const normalizedScopes = normalizeReplicationScopes(parsed.scopes, mode);

            const hasStructuredScopes = parsed.scopes.length > 0;
            const hasRequiredOverallScope = mode === "video"
              ? normalizedScopes.some((scope) => scope.kind === "video")
              : normalizedScopes.some((scope) => scope.kind === "photo");
            const hasExistingScopes = currentCanvas.nodes.some((item) => item.data.nodeKind === "replication-scope" && item.data.replicationAnalysisNodeId === nodeId);
            if ((mode === "video" && !hasRequiredOverallScope)
              || (mode === "photo" && hasStructuredScopes && !hasRequiredOverallScope)
              || (!normalizedScopes.length && hasExistingScopes && mode !== "photo")) {
              updateNodeData(nodeId, {
                replicationOutputText: content,
                replicationStatus: "error",
                replicationError: mode === "video"
                  ? "视频分析结果缺少必需的视频整体组，未覆盖到画布。请重新运行分析。"
                  : "写真分析结果缺少必需的写真整体组，未覆盖到画布。请重新运行分析。"
              });
              return;
            }

            const inputVideoDurationMs = currentCanvas.edges
              .filter((edge) => edge.target === nodeId && !edge.targetHandle)
              .map((edge) => currentCanvas.nodes.find((item) => item.id === edge.source))
              .flatMap((source) => source?.data.attachments || [])
              .find((attachment) => attachment.kind === "video" && Number.isFinite(attachment.durationMs) && Number(attachment.durationMs) > 0)
              ?.durationMs;
            if (mode === "video" && !hasContinuousVideoSegmentCoverage(normalizedScopes, inputVideoDurationMs)) {
              updateNodeData(nodeId, {
                replicationOutputText: content,
                replicationStatus: "error",
                replicationError: t("workflow.replicationInvalidVideoTimeline")
              });
              return;
            }

            if (mode === "photo") {
              let nextNodes = [...currentCanvas.nodes];
              let nextEdges = [...currentCanvas.edges];
              const previousFields = analysisNode.data.replicationCategoryFields || [];
              const previousFieldById = new Map(previousFields.map((field) => [field.id, field]));
              const legacyPhotoSections = currentCanvas.nodes.filter((item) => item.data.nodeKind === "replication-section" && item.data.replicationMode === "photo");
              const findLegacySection = (scopeKind: "photo" | "role", scopeName: string, sectionId: string): ScatterNode | undefined => legacyPhotoSections.find((item) => {
                if (item.data.replicationScopeKind !== scopeKind) return false;
                const itemSectionId = item.data.replicationSectionId || "";
                if (itemSectionId.split(":").at(-1) !== sectionId) return false;
                const itemScopeName = item.data.replicationScopeName?.trim().toLocaleLowerCase();
                return !itemScopeName || itemScopeName === scopeName.trim().toLocaleLowerCase();
              });
              const categoryFields: ReplicationCategoryField[] = normalizedScopes.length
                ? normalizedScopes.flatMap((candidate) => replicationScopeSectionSpecs[candidate.kind].map((spec) => {
                    const groupId = candidate.kind === "photo" ? "photo-overall" : `role:${candidate.key}`;
                    const id = `${groupId}:${spec.id}`;
                    const previous = previousFieldById.get(id);
                    const legacy = candidate.kind === "photo" || candidate.kind === "role"
                      ? findLegacySection(candidate.kind, candidate.name, spec.id)
                      : undefined;
                    const analyzedText = candidate.categories.get(spec.id)
                      || parsed.sections.get(spec.id)
                      || "待确认：分析结果未包含此分类，请手动补充。";
                    return {
                      id,
                      groupId,
                      groupTitle: candidate.kind === "photo" ? "写真整体" : candidate.name,
                      title: spec.title,
                      body: previous?.edited ? previous.body : legacy?.data.replicationSectionEdited ? legacy.data.body : analyzedText,
                      edited: previous?.edited || legacy?.data.replicationSectionEdited || false
                    };
                  }))
                : replicationSectionSpecs.photo.map((spec) => {
                    const id = `photo-overall:${spec.id}`;
                    const previous = previousFieldById.get(id);
                    const legacy = findLegacySection("photo", "写真整体", spec.id);
                    return {
                      id,
                      groupId: "photo-overall",
                      groupTitle: "写真整体",
                      title: spec.title,
                      body: previous?.edited ? previous.body : legacy?.data.replicationSectionEdited ? legacy.data.body : parsed.sections.get(spec.id) || "待确认：分析结果未包含此分类，请手动补充。",
                      edited: previous?.edited || legacy?.data.replicationSectionEdited || false
                    };
                  });

              let promptNode = promptForReplicationAnalysis(nextNodes, nextEdges, nodeId, mode);
              if (!promptNode) {
                promptNode = createWorkflowNode("generic-prompt", findOpenPositionToRight({
                  x: analysisNode.position.x + nodeBounds(analysisNode).width + TASK_NODE_HORIZONTAL_GAP,
                  y: analysisNode.position.y
                }, nextNodes), "写真提示词（可编辑）");
                promptNode.data = {
                  ...promptNode.data,
                  replicationMode: "photo",
                  replicationAnalysisNodeId: nodeId,
                  body: "汇总上游写真反推分析节点中的整体画面与各角色分类，整理成完整、可直接用于生图的提示词。保留分类职责，避免重复；区分目标模板与用户身份参考，只描述可观察事实，不确定内容标记待确认。每次先生成提示词供我审阅，不自动触发生图。",
                  skills: ["nano-prompt-studio", "nano-prompt"]
                };
                nextNodes.push(promptNode);
              }

              const photoScopeIds = new Set(currentCanvas.nodes
                .filter((item) => item.data.nodeKind === "replication-scope"
                  && item.data.replicationMode === "photo"
                  && (item.data.replicationAnalysisNodeId === nodeId || currentCanvas.edges.some((edge) => edge.source === nodeId && edge.target === item.id)))
                .map((item) => item.id));
              const retiredPhotoNodeIds = new Set(currentCanvas.nodes
                .filter((item) => item.data.nodeKind === "replication-section"
                  && item.data.replicationMode === "photo"
                  && (item.data.replicationAnalysisNodeId === nodeId
                    || currentCanvas.edges.some((edge) => edge.source === nodeId && edge.target === item.id)
                    || currentCanvas.edges.some((edge) => photoScopeIds.has(edge.source) && edge.target === item.id)))
                .map((item) => item.id));
              for (const id of photoScopeIds) retiredPhotoNodeIds.add(id);
              nextNodes = nextNodes.filter((item) => !retiredPhotoNodeIds.has(item.id));
              nextEdges = nextEdges.filter((edge) => !retiredPhotoNodeIds.has(edge.source) && !retiredPhotoNodeIds.has(edge.target));
              if (!nextEdges.some((edge) => edge.source === nodeId && edge.target === promptNode!.id)) {
                nextEdges.push({ id: nanoid(), source: nodeId, target: promptNode.id });
              }

              nextNodes = nextNodes.map((item) => {
                if (item.id === nodeId) {
                  return { ...item, data: {
                    ...item.data,
                    replicationMode: "photo",
                    replicationCategoryFields: categoryFields,
                    replicationOutputText: parsed.summary || "写真分析已完成；可在本节点展开分类审阅和修改。",
                    replicationStatus: "ready" as const,
                    replicationError: undefined
                  } };
                }
                if (item.id === promptNode!.id) {
                  return { ...item, data: { ...item.data, replicationMode: "photo", replicationAnalysisNodeId: nodeId } };
                }
                return item;
              });
              commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
            } else if (normalizedScopes.length) {
              let nextNodes = [...currentCanvas.nodes];
              let nextEdges = [...currentCanvas.edges];
              const existingScopeNodes = nextNodes.filter((item) => item.data.nodeKind === "replication-scope" && item.data.replicationAnalysisNodeId === nodeId);
              const existingSectionNodes = nextNodes.filter((item) => item.data.nodeKind === "replication-section" && item.data.replicationAnalysisNodeId === nodeId);
              let promptNode = promptForReplicationAnalysis(nextNodes, nextEdges, nodeId, mode);
              const activeScopeIds = new Set<string>();
              const activeSectionIds = new Set<string>();
              const matchedExistingScopeIds = new Set<string>();

              for (const [scopeIndex, candidate] of normalizedScopes.entries()) {
                const candidateKey = candidate.key.trim();
                const normalizedName = candidate.name.trim().toLocaleLowerCase();
                const normalizedRange = candidate.timeRange.trim().toLocaleLowerCase();
                const existingScope = existingScopeNodes.find((item) => !matchedExistingScopeIds.has(item.id)
                  && item.data.replicationScopeKind === candidate.kind && item.data.replicationScopeKey === candidateKey)
                  || existingScopeNodes.find((item) => !matchedExistingScopeIds.has(item.id)
                    && item.data.replicationScopeKind === candidate.kind
                    && ((item.data.replicationScopeName || item.data.title).trim().toLocaleLowerCase() === normalizedName
                      || (candidate.kind === "segment" && normalizedRange && (item.data.replicationTimeRange || "").trim().toLocaleLowerCase() === normalizedRange)));
                if (existingScope) matchedExistingScopeIds.add(existingScope.id);
                const scopeId = existingScope?.data.replicationScopeId || nanoid();
                const nextName = existingScope?.data.replicationScopeNameEdited
                  ? existingScope.data.replicationScopeName || existingScope.data.title
                  : candidate.name;
                const nextTimeRange = existingScope?.data.replicationTimeRangeEdited
                  ? existingScope.data.replicationTimeRange || candidate.timeRange
                  : candidate.timeRange;
                let scopeNode: ScatterNode;
                if (existingScope) {
                  scopeNode = {
                    ...existingScope,
                    data: {
                      ...existingScope.data,
                      title: nextName,
                      replicationMode: mode,
                      replicationScopeKind: candidate.kind,
                      replicationScopeKey: candidateKey,
                      replicationScopeName: nextName,
                      replicationScopeId: scopeId,
                      replicationTimeRange: nextTimeRange,
                      replicationScopeStale: undefined,
                      replicationAnalysisNodeId: nodeId
                    }
                  };
                  nextNodes = nextNodes.map((item) => item.id === scopeNode.id ? scopeNode : item);
                } else {
                  const scopePosition = findOpenPositionNear({
                    x: analysisNode.position.x + nodeBounds(analysisNode).width + TASK_NODE_HORIZONTAL_GAP + 80,
                    y: analysisNode.position.y + scopeIndex * 290
                  }, nextNodes);
                  scopeNode = createWorkflowNode("replication-scope", scopePosition, nextName);
                  scopeNode.data = {
                    ...scopeNode.data,
                    title: nextName,
                    replicationMode: mode,
                    replicationScopeId: scopeId,
                    replicationScopeKind: candidate.kind,
                    replicationScopeKey: candidateKey,
                    replicationScopeName: nextName,
                    replicationScopeNameEdited: false,
                    replicationTimeRange: nextTimeRange,
                    replicationTimeRangeEdited: false,
                    replicationScopeStale: undefined,
                    replicationAnalysisNodeId: nodeId
                  };
                  nextNodes.push(scopeNode);
                }
                activeScopeIds.add(scopeNode.id);

                if (!nextEdges.some((edge) => edge.source === nodeId && edge.target === scopeNode.id)) {
                  nextEdges.push({ id: nanoid(), source: nodeId, target: scopeNode.id });
                }
                const specs = replicationScopeSectionSpecs[candidate.kind];
                for (const [categoryIndex, spec] of specs.entries()) {
                  const sectionId = `${scopeId}:${spec.id}`;
                  const existingSection = existingSectionNodes.find((item) => item.data.replicationScopeId === scopeId && item.data.replicationSectionId === sectionId);
                  const categoryTitle = `${nextName} · ${spec.title}`;
                  const analyzedText = candidate.categories.get(spec.id) || "待确认：分析结果未包含此分类，请手动补充。";
                  let sectionNode: ScatterNode;
                  if (existingSection) {
                    const managedTitle = existingSection.data.title.startsWith(`${existingScope?.data.replicationScopeName || existingScope?.data.title || candidate.name} · `)
                      ? categoryTitle
                      : existingSection.data.title;
                    sectionNode = {
                        ...existingSection,
                        data: {
                          ...existingSection.data,
                          title: managedTitle,
                          body: existingSection.data.replicationSectionEdited ? existingSection.data.body : analyzedText,
                          replicationMode: mode,
                          replicationSectionId: sectionId,
                          replicationScopeKind: candidate.kind,
                          replicationScopeName: nextName,
                          replicationTimeRange: nextTimeRange,
                          replicationAnalysisNodeId: nodeId,
                          replicationScopeId: scopeId,
                          replicationScopeStale: undefined
                        }
                      };
                    nextNodes = nextNodes.map((item) => item.id === sectionNode.id ? sectionNode : item);
                  } else {
                    const sectionPosition = findOpenPositionNear({
                      x: scopeNode.position.x + nodeBounds(scopeNode).width + TASK_NODE_HORIZONTAL_GAP,
                      y: scopeNode.position.y + categoryIndex * 235
                    }, nextNodes);
                    sectionNode = createWorkflowNode("replication-section", sectionPosition, categoryTitle);
                    sectionNode.data = {
                      ...sectionNode.data,
                      title: categoryTitle,
                      body: analyzedText,
                      replicationMode: mode,
                      replicationSectionId: sectionId,
                      replicationSectionEdited: false,
                      replicationAnalysisNodeId: nodeId,
                      replicationScopeId: scopeId,
                      replicationScopeKind: candidate.kind,
                      replicationScopeName: nextName,
                      replicationTimeRange: nextTimeRange,
                      replicationScopeStale: undefined
                    };
                    nextNodes.push(sectionNode);
                  }
                  activeSectionIds.add(sectionNode.id);
                  if (!nextEdges.some((edge) => edge.source === scopeNode.id && edge.target === sectionNode.id)) {
                    nextEdges.push({ id: nanoid(), source: scopeNode.id, target: sectionNode.id });
                  }
                  if (!promptNode) {
                    const promptPosition = findOpenPositionToRight({
                      x: sectionNode.position.x + nodeBounds(sectionNode).width + TASK_NODE_HORIZONTAL_GAP,
                      y: analysisNode.position.y
                    }, nextNodes);
                    promptNode = createWorkflowNode("generic-prompt", promptPosition, "视频提示词（可编辑）");
                    promptNode.data.replicationMode = mode;
                    promptNode.data.replicationAnalysisNodeId = nodeId;
                    promptNode.data.body = "汇总视频整体、各角色稳定特征与各时间段分类节点的分析和人工修订，整理成完整、可直接用于视频生成的提示词；避免重复角色与时段动态事实。目标视频只作分析依据，不标成 @视频1。";
                    promptNode.data.skills = ["video-prompt-expert", "seedance-reverse-workflow"];
                    nextNodes.push(promptNode);
                  }
                  if (!nextEdges.some((edge) => edge.source === sectionNode.id && edge.target === promptNode!.id)) {
                    nextEdges.push({ id: nanoid(), source: sectionNode.id, target: promptNode.id });
                  }
                }
              }

              if (promptNode) {
                promptNode = { ...promptNode, data: { ...promptNode.data, replicationMode: mode, replicationAnalysisNodeId: nodeId } };
                nextNodes = nextNodes.map((item) => item.id === promptNode!.id ? promptNode! : item);
              }
              const staleSectionIds = new Set(existingSectionNodes.filter((section) => !activeSectionIds.has(section.id)).map((section) => section.id));
              nextNodes = nextNodes.map((item) => {
                if (item.data.nodeKind === "replication-scope" && item.data.replicationAnalysisNodeId === nodeId) {
                  return { ...item, data: { ...item.data, replicationScopeStale: !activeScopeIds.has(item.id) || undefined } };
                }
                if (item.data.nodeKind === "replication-section" && item.data.replicationAnalysisNodeId === nodeId) {
                  return { ...item, data: { ...item.data, replicationScopeStale: !activeSectionIds.has(item.id) || undefined } };
                }
                return item;
              });
              if (mode === "video") {
                const activeSegments = nextNodes.filter((item) => item.data.nodeKind === "replication-scope"
                  && item.data.replicationScopeKind === "segment"
                  && item.data.replicationAnalysisNodeId === nodeId
                  && !item.data.replicationScopeStale);
                const timelineValid = hasContinuousVideoSegmentCoverage(activeSegments.map((item) => ({
                  key: item.data.replicationScopeKey || item.id,
                  kind: "segment" as const,
                  name: item.data.replicationScopeName || item.data.title,
                  timeRange: item.data.replicationTimeRange || "",
                  categories: new Map<string, string>()
                })), inputVideoDurationMs);
                nextNodes = nextNodes.map((item) => item.data.nodeKind === "replication-scope"
                  && item.data.replicationScopeKind === "segment"
                  && item.data.replicationAnalysisNodeId === nodeId
                  ? { ...item, data: { ...item.data, replicationTimeRangeValid: timelineValid } }
                  : item);
              }
              if (promptNode) {
                nextEdges = nextEdges.filter((edge) => {
                  if (edge.target !== promptNode!.id) return true;
                  const source = nextNodes.find((item) => item.id === edge.source);
                  if (source?.data.nodeKind === "replication-section") return activeSectionIds.has(source.id);
                  if (source?.data.nodeKind === "replication-analysis") return source.id === nodeId;
                  if (source?.data.nodeKind === "replication-comparison") {
                    return source.data.replicationAnalysisNodeId === nodeId
                      || (!source.data.replicationAnalysisNodeId && source.data.replicationMode === mode);
                  }
                  return true;
                });
              }

              const analysisSummary = parsed.summary || "分析已拆分为角色/时段分类组；请逐项审核并编辑。";
              nextNodes = nextNodes.map((item) => item.id === nodeId
                ? { ...item, data: { ...item.data, replicationMode: mode, replicationOutputText: analysisSummary, replicationStatus: "ready" as const, replicationError: undefined } }
                : item);
              commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
            } else {
            let nextNodes = [...currentCanvas.nodes];
            let nextEdges = [...currentCanvas.edges];
            const existingSectionNodes = nextNodes.filter((item) => item.data.nodeKind === "replication-section" && item.data.replicationAnalysisNodeId === nodeId);
            // Structured role scopes/sections belong to the scoped pipeline. A flat
            // fallback run must not reactivate them, or the same person facts would
            // enter the prompt twice (once flat, once per role). Only genuinely flat
            // categories (no scope id) stay eligible to keep user-added ones.
            const structuredSectionIds = new Set(existingSectionNodes
              .filter((item) => Boolean(item.data.replicationScopeId))
              .map((item) => item.id));
            const flatSectionNodes = existingSectionNodes.filter((item) => !structuredSectionIds.has(item.id));
            const sectionSpecs = [
              ...replicationSectionSpecs[mode],
              ...flatSectionNodes
                .filter((item) => !replicationSectionSpecs[mode].some((spec) => spec.id === item.data.replicationSectionId))
                .map((item) => ({
                  id: item.data.replicationSectionId || item.id,
                  title: item.data.title,
                  focus: item.data.body?.trim() || "记录该分类下可观察到的事实；不确定内容标记待确认。"
                }))
            ];
            const uniqueSectionSpecs = [...new Map(sectionSpecs.map((spec) => [spec.id, spec])).values()];
            // Flat user categories without a replicationSectionId fall back to their
            // node id as the spec id, so the lookup must also match by node id;
            // otherwise a duplicate node is created and the original is marked stale.
            const findExistingSection = (specId: string): ScatterNode | undefined =>
              existingSectionNodes.find((item) => item.data.replicationSectionId === specId)
              ?? flatSectionNodes.find((item) => !item.data.replicationSectionId && item.id === specId);
            let promptNode = promptForReplicationAnalysis(nextNodes, nextEdges, nodeId, mode);

            const columns = 3;
            const rowStep = 300;
            const columnStep = 420;
            const sectionStartY = analysisNode.position.y + nodeBounds(analysisNode).height + 100;
            const activeSectionIds = new Set<string>();
            for (const [index, spec] of uniqueSectionSpecs.entries()) {
              const existing = findExistingSection(spec.id);
              let sectionNode = existing;
              // A user-made flat category has no analysis category id, so the
              // analysis result never carries text for it; keep its handwritten body.
              const userFlatSection = Boolean(existing) && !existing?.data.replicationSectionId;
              const analyzedText = userFlatSection
                ? (existing?.data.body?.trim() || "")
                : parsed.sections.get(spec.id) || "待确认：分析结果未包含此分类，请手动补充。";
              if (sectionNode) {
                if (!sectionNode.data.replicationSectionEdited) {
                  sectionNode = {
                    ...sectionNode,
                    data: { ...sectionNode.data, title: userFlatSection ? sectionNode.data.title : spec.title, body: analyzedText || sectionNode.data.body, replicationMode: mode, replicationScopeStale: undefined }
                  };
                  nextNodes = nextNodes.map((item) => item.id === sectionNode!.id ? sectionNode! : item);
                }
              } else {
                const position = findOpenPositionNear({
                  x: analysisNode.position.x + (index % columns) * columnStep,
                  y: sectionStartY + Math.floor(index / columns) * rowStep
                }, nextNodes);
                sectionNode = createWorkflowNode("replication-section", position, spec.title);
                sectionNode.data = {
                  ...sectionNode.data,
                  body: analyzedText,
                  replicationMode: mode,
                  replicationSectionId: spec.id,
                  replicationSectionEdited: false,
                  replicationAnalysisNodeId: nodeId,
                  replicationScopeStale: undefined
                };
                nextNodes.push(sectionNode);
              }

              if (!nextEdges.some((edge) => edge.source === nodeId && edge.target === sectionNode!.id)) {
                nextEdges.push({ id: nanoid(), source: nodeId, target: sectionNode.id });
              }
              activeSectionIds.add(sectionNode.id);
              if (!promptNode) {
                promptNode = createWorkflowNode("generic-prompt", {
                  x: analysisNode.position.x + 3 * columnStep + 300,
                  y: sectionStartY + Math.floor((uniqueSectionSpecs.length - 1) / columns) * rowStep / 2
                }, "视频提示词（可编辑）");
                promptNode.data.replicationMode = mode;
                promptNode.data.replicationAnalysisNodeId = nodeId;
                promptNode.data.body = "汇总视频整体、各角色稳定特征与各时间段分类节点中的分析和人工修订，整理成一份完整、可直接用于视频生成的提示词。保留角色连续性、时间段动作、镜头、道具、光影、声音及已确认内容，避免重复动态事实；目标视频只作分析依据，不标成 @视频1。每次运行先生成新版本供用户审阅，不自动触发生成。";
                promptNode.data.skills = ["video-prompt-expert", "seedance-reverse-workflow"];
                nextNodes.push(promptNode);
              }
              if (!nextEdges.some((edge) => edge.source === sectionNode!.id && edge.target === promptNode!.id)) {
                nextEdges.push({ id: nanoid(), source: sectionNode.id, target: promptNode.id });
              }
            }

            if (promptNode) {
              promptNode = { ...promptNode, data: { ...promptNode.data, replicationMode: mode, replicationAnalysisNodeId: nodeId } };
              nextNodes = nextNodes.map((item) => item.id === promptNode!.id ? promptNode! : item);
            }
            // A flat video result retires structured scopes from an earlier run,
            // even if the prompt node was removed. Keep current flat sections
            // active and preserve any text the user edited.
            nextNodes = nextNodes.map((item) => {
              if (item.data.nodeKind === "replication-scope" && item.data.replicationAnalysisNodeId === nodeId) {
                return { ...item, data: { ...item.data, replicationScopeStale: true } };
              }
              if (item.data.nodeKind === "replication-section" && item.data.replicationAnalysisNodeId === nodeId) {
                return { ...item, data: { ...item.data, replicationScopeStale: !activeSectionIds.has(item.id) || undefined } };
              }
              return item;
            });
            nextEdges = nextEdges.filter((edge) => {
              if (!promptNode || edge.target !== promptNode.id) return true;
              const source = nextNodes.find((item) => item.id === edge.source);
              const retiredSection = source?.data.nodeKind === "replication-section"
                && source.data.replicationAnalysisNodeId === nodeId
                && !activeSectionIds.has(source.id);
              return !retiredSection;
            });

            const analysisSummary = parsed.summary || "逐项分析完成；请审核并编辑右侧分类节点。";
            nextNodes = nextNodes.map((item) => item.id === nodeId
              ? { ...item, data: { ...item.data, replicationMode: mode, replicationOutputText: analysisSummary, replicationStatus: "ready" as const, replicationError: undefined } }
              : item);
            commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
            }
          } else {
            const json = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
            try {
              const parsed = JSON.parse(json) as { summary?: unknown; differences?: unknown };
              const currentComparison = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
              const previousDifferences = currentComparison?.data.replicationDifferences || [];
              const usedPrevious = new Set<string>();
              const differences = Array.isArray(parsed.differences)
                ? parsed.differences.map((item, index): ReplicationDifference => {
                    const difference = item && typeof item === "object" ? item as Record<string, unknown> : {};
                    const nextValue = {
                      timeRange: typeof difference.timeRange === "string" ? difference.timeRange : "",
                      category: typeof difference.category === "string" ? difference.category : "",
                      target: typeof difference.target === "string" ? difference.target : "",
                      generated: typeof difference.generated === "string" ? difference.generated : ""
                    };
                    const exactMatch = previousDifferences.find((previous) => !usedPrevious.has(previous.id)
                      && previous.timeRange === nextValue.timeRange
                      && previous.category === nextValue.category
                      && previous.target === nextValue.target
                      && previous.generated === nextValue.generated);
                    const contextualMatch = exactMatch || previousDifferences.find((previous) => !usedPrevious.has(previous.id)
                      && previous.timeRange === nextValue.timeRange
                      && previous.category === nextValue.category);
                    if (contextualMatch) usedPrevious.add(contextualMatch.id);
                    return {
                      id: contextualMatch?.id || `diff-${Date.now()}-${index}`,
                      ...nextValue,
                      correction: contextualMatch?.correction || ""
                    };
                  })
                : [];
              const carriedDifferences = previousDifferences.filter((previous) => !usedPrevious.has(previous.id)
                && (previous.manual || Boolean(previous.correction.trim())));
              differences.push(...carriedDifferences);
              const summary = typeof parsed.summary === "string" ? `对比总结：${parsed.summary}\n\n` : "";
              updateNodeData(nodeId, {
                replicationOutputText: `${summary}${content}`,
                replicationDifferences: differences,
                replicationStatus: "ready",
                replicationError: undefined
              });
            } catch {
              updateNodeData(nodeId, {
                replicationOutputText: content,
                replicationStatus: "error",
                replicationError: "对比报告格式无法解析。请重新运行，或手动添加差异项。"
              });
            }
          }
          setStatus(node.data.nodeKind === "replication-analysis"
            ? node.data.replicationMode === "photo" ? "写真分类已收纳在分析节点，可逐项编辑或单独连线。" : "逐项分析已回填，可审核各分类。"
            : "对比结果已回填，可填写逐项修改要求。 ");
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
      updateNodeData(nodeId, { replicationStatus: "error", replicationError: "等待输出超时。请检查 Codex 是否完成并写入指定结果文件。" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "节点运行失败。";
      updateNodeData(nodeId, { replicationStatus: "error", replicationError: message });
      setStatus(message);
    } finally {
      promptOutputRunInFlightRef.current.delete(runKey);
    }
  }, [commitCanvasChange, runGeminiPhotoAnalysis, runNode, setStatus, t, updateNodeData]);

  const runDepthConversion = useCallback(
    async (nodeId: string) => {
      if (useScatterStore.getState().document?.executionMode === "preview-only") {
        setStatus(t("status.previewOnly"));
        return;
      }
      if (!project) return;
      const node = nodes.find((item) => item.id === nodeId);
      if (!node) return;
      const live = useScatterStore.getState();
      if (hasUnfilledConnectedMediaInput(nodeId, live.nodes, live.edges)) {
        setStatus(t("workflow.mediaInputPending"));
        return;
      }
      const inputEdge = edges.find((edge) => edge.target === nodeId);
      const source = inputEdge ? nodes.find((item) => item.id === inputEdge.source) : null;
      const attachment = source?.data.attachments.find((item): item is Attachment & { kind: "image" | "video" } => item.kind === "image" || item.kind === "video");
      if (!attachment) {
        updateNodeData(nodeId, { depthStatus: "error", depthError: t("workflow.depthMissingMedia") });
        return;
      }
      const canvasId = project.canvasId || useScatterStore.getState().document?.canvasId || "";
      const runKey = `${project.path}\u0000${canvasId}\u0000${nodeId}`;
      if (depthRunInFlightRef.current.has(runKey)) return;
      depthRunInFlightRef.current.add(runKey);
      updateNodeData(nodeId, { depthStatus: "preparing", depthProgress: 0, depthError: undefined });
      const requestId = nanoid();
      let lastProgressAt = 0;
      const unsubscribeDepthProgress = window.scatter.onDepthProgress((progress) => {
        if (progress.requestId !== requestId) return;
        const now = Date.now();
        if (progress.progress < 100 && now - lastProgressAt < 250) return;
        lastProgressAt = now;
        updateNodeData(nodeId, {
          depthStatus: progress.phase === "model-download" ? "preparing" : progress.phase === "cpu-fallback" ? "cpu-fallback" : "converting",
          depthProgress: progress.progress
        });
      });
      try {
        const result = await window.scatter.runDepthConversion({
          requestId,
          projectPath: project.path,
          inputPath: attachment.storedPath,
          inputName: attachment.originalName,
          inputKind: attachment.kind,
          model: node.data.depthModel || "small",
          modelPrecision: typeof navigator !== "undefined" && Boolean((navigator as Navigator & { gpu?: unknown }).gpu) ? "fp16" : "q8",
          processingMode: node.data.depthProcessingMode || "quality",
          resolution: node.data.depthResolution || "original",
          temporalSmoothing: node.data.temporalSmoothing ?? 60,
          invert: Boolean(node.data.invertDepth)
        });
        // A conversion can take long enough for the user to edit the graph.
        // Read the live canvas instead of the nodes/edges captured when Run began.
        const latestCanvas = useScatterStore.getState();
        if (latestCanvas.project?.path !== project.path) return;
        const latestNodes = latestCanvas.nodes;
        const latestEdges = latestCanvas.edges;
        const latestDepthNode = latestNodes.find((item) => item.id === nodeId);
        if (!latestDepthNode) return;
        const outputKind: "image" | "video" = result.attachment.kind === "image" ? "image" : "video";
        const outputNodeKind = outputKind === "image" ? "image-reference" : "video-reference";
        const outputTitle = outputKind === "image" ? t("workflow.depthOutputImageNode") : t("workflow.depthOutputNode");
        const connectedOutputs = latestEdges
          .filter((edge) => edge.source === nodeId)
          .map((edge) => latestNodes.find((item) => item.id === edge.target))
          .filter((item): item is ScatterNode => canReceiveMediaOutput(item, outputKind));
        const storedConnectedOutput = connectedOutputs.find((item) => item.id === latestDepthNode.data.depthOutputNodeId);
        const storedOutput = latestNodes.find((item) => item.id === latestDepthNode.data.depthOutputNodeId && canReceiveMediaOutput(item, outputKind));
        const outputNode = connectedOutputs.find((item) => item.data.attachments.length === 0)
          || storedConnectedOutput
          || connectedOutputs[0]
          || storedOutput;
        if (outputNode) {
          const nextNodes = latestNodes.map((item) => item.id === nodeId
              ? { ...item, data: { ...item.data, depthOutputNodeId: outputNode.id, depthOutputKind: outputKind } }
              : item.id === outputNode.id
                ? { ...item, data: { ...item.data, title: item.data.nodeKind === "media-reference" ? item.data.title || outputTitle : outputTitle, attachments: [result.attachment], mediaKind: outputKind, mediaRole: "reference" as const, token: undefined } }
                : item);
          const nextEdges = latestEdges.some((edge) => edge.source === nodeId && edge.target === outputNode.id)
            ? latestEdges
            : [...latestEdges, { id: nanoid(), source: nodeId, target: outputNode.id }];
          commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
        } else {
          const fallbackOutput = createWorkflowNode(outputNodeKind, findOpenMediaOutputPositionToRight({ x: latestDepthNode.position.x + nodeBounds(latestDepthNode).width + TASK_NODE_HORIZONTAL_GAP, y: latestDepthNode.position.y }, latestNodes), outputTitle);
          fallbackOutput.data.attachments = [result.attachment];
          fallbackOutput.data.mediaKind = outputKind;
          fallbackOutput.selected = false;
          commitCanvasChange({
            nodes: [...latestNodes.map((item) => item.id === nodeId ? { ...item, data: { ...item.data, depthOutputNodeId: fallbackOutput.id, depthOutputKind: outputKind } } : item), fallbackOutput],
            edges: [...latestEdges, { id: nanoid(), source: nodeId, target: fallbackOutput.id }]
          });
        }
        updateNodeData(nodeId, { depthStatus: "completed", depthProgress: 100, depthError: undefined });
      } catch (error) {
        updateNodeData(nodeId, {
          depthStatus: "error",
          depthProgress: undefined,
          depthError: error instanceof Error ? error.message : t("workflow.depthConversionError")
        });
      } finally {
        unsubscribeDepthProgress();
        depthRunInFlightRef.current.delete(runKey);
      }
    },
    [commitCanvasChange, edges, nodes, project, t, updateNodeData]
  );

  const runVideoFrameExtraction = useCallback(async (nodeId: string): Promise<void> => {
    if (useScatterStore.getState().document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    if (!project) return;
    const canvasAtStart = useScatterStore.getState();
    const node = canvasAtStart.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "video-frame-extract");
    if (!node || node.data.videoFrameExtractionStatus === "extracting") return;
    if (hasUnfilledConnectedMediaInput(nodeId, canvasAtStart.nodes, canvasAtStart.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const inputEdge = canvasAtStart.edges.find((edge) => edge.target === nodeId && !edge.targetHandle);
    const source = inputEdge ? canvasAtStart.nodes.find((item) => item.id === inputEdge.source) : null;
    const attachment = source?.data.attachments.find((item) => item.kind === "video");
    if (!attachment) {
      updateNodeData(nodeId, { videoFrameExtractionStatus: "error", videoFrameExtractionError: t("workflow.frameExtractMissingVideo") });
      return;
    }

    updateNodeData(nodeId, { videoFrameExtractionStatus: "extracting", videoFrameExtractionError: undefined });
    try {
      const extractFirstFrame = window.scatter?.extractVideoFirstFrame;
      if (typeof extractFirstFrame !== "function") {
        throw new Error(t("workflow.frameExtractRestartRequired"));
      }
      const result = await extractFirstFrame({ projectPath: project.path, inputPath: attachment.storedPath, inputName: attachment.originalName });
      const latestCanvas = useScatterStore.getState();
      if (latestCanvas.project?.path !== project.path) return;
      const latestNodes = latestCanvas.nodes;
      const latestEdges = latestCanvas.edges;
      const latestFrameNode = latestNodes.find((item) => item.id === nodeId);
      if (!latestFrameNode) return;
      const connectedImageOutputs = latestEdges
        .filter((edge) => edge.source === nodeId && !edge.sourceHandle)
        .map((edge) => latestNodes.find((item) => item.id === edge.target))
        .filter((item): item is ScatterNode => canReceiveMediaOutput(item, "image"));
      const storedOutput = latestNodes.find((item) => item.id === latestFrameNode.data.videoFrameExtractionOutputNodeId && canReceiveMediaOutput(item, "image"));
      const outputNode = connectedImageOutputs.find((item) => item.data.attachments.length === 0)
        || connectedImageOutputs.find((item) => item.id === latestFrameNode.data.videoFrameExtractionOutputNodeId)
        || storedOutput
        || connectedImageOutputs[0];

      if (outputNode) {
        const nextNodes = latestNodes.map((item) => item.id === nodeId
          ? { ...item, data: { ...item.data, videoFrameExtractionOutputNodeId: outputNode.id } }
          : item.id === outputNode.id
            ? { ...item, data: { ...item.data, title: item.data.nodeKind === "media-reference" ? item.data.title || t("workflow.frameExtractOutputNode") : t("workflow.frameExtractOutputNode"), attachments: [result.attachment], mediaKind: "image" as const, mediaRole: "reference" as const, token: undefined } }
            : item);
        const nextEdges = latestEdges.some((edge) => edge.source === nodeId && edge.target === outputNode.id)
          ? latestEdges
          : [...latestEdges, { id: nanoid(), source: nodeId, target: outputNode.id }];
        commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
      } else {
        const output = createWorkflowNode(
          "image-reference",
          findOpenMediaOutputPositionToRight({ x: latestFrameNode.position.x + nodeBounds(latestFrameNode).width + TASK_NODE_HORIZONTAL_GAP, y: latestFrameNode.position.y }, latestNodes),
          t("workflow.frameExtractOutputNode")
        );
        output.data.attachments = [result.attachment];
        output.data.mediaKind = "image";
        output.selected = false;
        commitCanvasChange({
          nodes: [...latestNodes.map((item) => item.id === nodeId ? { ...item, data: { ...item.data, videoFrameExtractionOutputNodeId: output.id } } : item), output],
          edges: [...latestEdges, { id: nanoid(), source: nodeId, target: output.id }]
        });
      }
      updateNodeData(nodeId, { videoFrameExtractionStatus: "completed", videoFrameExtractionError: undefined });
      setStatus(t("workflow.frameExtractCompleted", { width: result.width, height: result.height }));
    } catch (error) {
      if (useScatterStore.getState().project?.path !== project.path) return;
      const message = error instanceof Error ? error.message : t("workflow.frameExtractFailed");
      updateNodeData(nodeId, { videoFrameExtractionStatus: "error", videoFrameExtractionError: message });
      setStatus(message);
    }
  }, [commitCanvasChange, project, setStatus, t, updateNodeData]);

  const runAudioExtraction = useCallback(async (nodeId: string): Promise<void> => {
    const start = useScatterStore.getState();
    if (start.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const projectAtStart = start.project;
    if (!projectAtStart) return;
    const node = start.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "audio-extract");
    if (!node || node.data.audioExtractionStatus === "extracting") return;
    if (hasUnfilledConnectedMediaInput(nodeId, start.nodes, start.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const inputEdge = start.edges.find((edge) => edge.target === nodeId && !edge.targetHandle);
    const inputNode = inputEdge ? start.nodes.find((item) => item.id === inputEdge.source) : null;
    const video = inputNode?.data.attachments.find((item) => item.kind === "video");
    if (!video) {
      updateNodeData(nodeId, { audioExtractionStatus: "error", audioExtractionError: t("workflow.audioExtractMissingVideo") });
      return;
    }

    updateNodeData(nodeId, { audioExtractionStatus: "extracting", audioExtractionError: undefined });
    try {
      const extractAudio = window.scatter?.extractVideoAudio;
      if (typeof extractAudio !== "function") throw new Error(t("workflow.audioExtractRestartRequired"));
      const result = await extractAudio({
        projectPath: projectAtStart.path,
        inputPath: video.remoteUrl || video.storedPath || video.relativePath,
        inputName: video.originalName
      });
      const latest = useScatterStore.getState();
      if (latest.project?.path !== projectAtStart.path) return;
      const latestNode = latest.nodes.find((item) => item.id === nodeId);
      if (!latestNode) return;
      const outgoing = latest.edges
        .filter((edge) => edge.source === nodeId && !edge.sourceHandle)
        .map((edge) => latest.nodes.find((item) => item.id === edge.target))
        .filter((item): item is ScatterNode => canReceiveAudioOutput(item));
      const storedOutput = latest.nodes.find((item) => item.id === latestNode.data.audioExtractionOutputNodeId && canReceiveAudioOutput(item));
      const output = outgoing.find((item) => item.data.attachments.length === 0)
        || outgoing.find((item) => item.id === latestNode.data.audioExtractionOutputNodeId)
        || storedOutput;

      if (output) {
        const updatedNodes = latest.nodes.map((item) => item.id === nodeId
          ? { ...item, data: { ...item.data, audioExtractionOutputNodeId: output.id } }
          : item.id === output.id
            ? { ...item, data: { ...item.data, title: item.data.title || t("workflow.audioExtractOutputNode"), attachments: [result.attachment], mediaKind: "audio" as const, mediaRole: "reference" as const, token: undefined } }
            : item);
        const updatedEdges = latest.edges.some((edge) => edge.source === nodeId && edge.target === output.id)
          ? latest.edges
          : [...latest.edges, { id: nanoid(), source: nodeId, target: output.id }];
        commitCanvasChange({ nodes: updatedNodes, edges: updatedEdges });
      } else if (latest.edges.some((edge) => edge.source === nodeId && !edge.sourceHandle)) {
        throw new Error(t("workflow.audioExtractOutputMustBeEmpty"));
      } else {
        const generatedOutput = createWorkflowNode(
          "audio-reference",
          findOpenMediaOutputPositionToRight({ x: latestNode.position.x + nodeBounds(latestNode).width + TASK_NODE_HORIZONTAL_GAP, y: latestNode.position.y }, latest.nodes),
          t("workflow.audioExtractOutputNode")
        );
        generatedOutput.data.attachments = [result.attachment];
        generatedOutput.data.mediaKind = "audio";
        generatedOutput.data.mediaRole = "reference";
        generatedOutput.selected = false;
        commitCanvasChange({
          nodes: [...latest.nodes.map((item) => item.id === nodeId ? { ...item, data: { ...item.data, audioExtractionOutputNodeId: generatedOutput.id } } : item), generatedOutput],
          edges: [...latest.edges, { id: nanoid(), source: nodeId, target: generatedOutput.id }]
        });
      }
      updateNodeData(nodeId, { audioExtractionStatus: "completed", audioExtractionError: undefined });
      setStatus(t("workflow.audioExtractCompleted"));
    } catch (error) {
      if (useScatterStore.getState().project?.path !== projectAtStart.path) return;
      const message = error instanceof Error ? error.message : t("workflow.audioExtractFailed");
      updateNodeData(nodeId, { audioExtractionStatus: "error", audioExtractionError: message });
      setStatus(message);
    }
  }, [commitCanvasChange, project, setStatus, t, updateNodeData]);

  const runVideoProcessing = useCallback(async (nodeId: string): Promise<void> => {
    const start = useScatterStore.getState();
    if (start.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const projectAtStart = start.project;
    if (!projectAtStart) return;
    const node = start.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "video-processing");
    if (!node || node.data.videoProcessingStatus === "processing") return;
    if (hasUnfilledConnectedMediaInput(nodeId, start.nodes, start.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const inputEdge = start.edges.find((edge) => edge.target === nodeId && !edge.targetHandle);
    const source = inputEdge ? start.nodes.find((item) => item.id === inputEdge.source) : null;
    const attachment = source?.data.attachments.find((item) => item.kind === "video");
    if (!attachment) {
      updateNodeData(nodeId, { videoProcessingStatus: "error", videoProcessingError: t("workflow.videoProcessingMissingVideo") });
      return;
    }
    const outputVideo = node.data.videoProcessingOutputVideo !== false;
    const outputCover = node.data.videoProcessingOutputCover !== false;
    if (!outputVideo && !outputCover) {
      updateNodeData(nodeId, { videoProcessingStatus: "error", videoProcessingError: t("workflow.videoProcessingNoOutput") });
      return;
    }

    updateNodeData(nodeId, { videoProcessingStatus: "processing", videoProcessingError: undefined });
    try {
      const runVideoProcessingApi = (window.scatter as { runVideoProcessing?: typeof window.scatter.runVideoProcessing } | undefined)?.runVideoProcessing;
      if (typeof runVideoProcessingApi !== "function") {
        throw new Error(t("workflow.videoProcessingRestartRequired"));
      }
      const result = await runVideoProcessingApi({
        projectPath: projectAtStart.path,
        inputPath: attachment.storedPath,
        inputName: attachment.originalName,
        outputVideo,
        outputCover,
        compressCover: node.data.videoProcessingCompressCover !== false,
        width: node.data.videoProcessingWidth || 900,
        height: node.data.videoProcessingHeight || 1600,
        quality: node.data.videoProcessingQuality || "high"
      });
      const latest = useScatterStore.getState();
      if (latest.project?.path !== projectAtStart.path) return;
      let nextNodes = [...latest.nodes];
      let nextEdges = [...latest.edges];
      let processor = nextNodes.find((item) => item.id === nodeId);
      if (!processor) return;

      const upsertOutput = (
        outputAttachment: typeof result.video,
        outputKind: "video-reference" | "image-reference",
        outputKey: "videoProcessingVideoOutputNodeId" | "videoProcessingCoverOutputNodeId",
        title: string,
        verticalOffset: number
      ): void => {
        if (!outputAttachment || !processor) return;
        const connectedOutputs = nextEdges
          .filter((edge) => edge.source === nodeId)
          .map((edge) => nextNodes.find((item) => item.id === edge.target))
          .filter((item): item is ScatterNode => canReceiveMediaOutput(item, outputKind === "image-reference" ? "image" : "video"));
        const outputMediaKind = outputKind === "image-reference" ? "image" : "video";
        const storedOutput = nextNodes.find((item) => item.id === processor?.data[outputKey]
          && canReceiveMediaOutput(item, outputMediaKind));
        const outputNode = connectedOutputs.find((item) => item.data.attachments.length === 0)
          || storedOutput
          || connectedOutputs[0];
        if (outputNode) {
          nextNodes = nextNodes.map((item) => item.id === outputNode.id
            ? { ...item, data: { ...item.data, title: item.data.nodeKind === "media-reference" ? item.data.title || title : title, attachments: [outputAttachment], mediaKind: outputMediaKind, mediaRole: "reference" as const, token: undefined } }
            : item);
          if (!nextEdges.some((edge) => edge.source === nodeId && edge.target === outputNode.id)) {
            nextEdges.push({ id: nanoid(), source: nodeId, target: outputNode.id });
          }
          processor = { ...processor, data: { ...processor.data, [outputKey]: outputNode.id } };
          nextNodes = nextNodes.map((item) => item.id === nodeId ? processor! : item);
          return;
        }
        const output = createWorkflowNode(outputKind, findOpenMediaOutputPositionToRight({
          x: processor.position.x + nodeBounds(processor).width + TASK_NODE_HORIZONTAL_GAP + (verticalOffset > 0 ? TASK_NODE_WIDTH + TASK_NODE_HORIZONTAL_GAP : 0),
          y: processor.position.y
        }, nextNodes), title);
        output.data.attachments = [outputAttachment];
        output.data.mediaKind = outputKind === "image-reference" ? "image" : "video";
        output.data.mediaRole = "reference";
        output.selected = false;
        nextNodes.push(output);
        nextEdges.push({ id: nanoid(), source: nodeId, target: output.id });
        processor = { ...processor, data: { ...processor.data, [outputKey]: output.id } };
        nextNodes = nextNodes.map((item) => item.id === nodeId ? processor! : item);
      };

      upsertOutput(result.video, "video-reference", "videoProcessingVideoOutputNodeId", "压缩视频", 0);
      upsertOutput(result.cover, "image-reference", "videoProcessingCoverOutputNodeId", "首帧封面", 420);
      processor = { ...processor, data: { ...processor.data, videoProcessingStatus: "completed", videoProcessingError: undefined } };
      nextNodes = nextNodes.map((item) => item.id === nodeId ? processor! : item);
      commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
      setStatus(t("workflow.videoProcessingCompleted"));
    } catch (error) {
      if (useScatterStore.getState().project?.path !== projectAtStart.path) return;
      const message = error instanceof Error ? error.message : t("workflow.videoProcessingFailed");
      updateNodeData(nodeId, { videoProcessingStatus: "error", videoProcessingError: message });
      setStatus(message);
    }
  }, [commitCanvasChange, setStatus, t, updateNodeData]);

  const setVideoAudioEnabled = useCallback(async (nodeId: string, enabled: boolean): Promise<void> => {
    const start = useScatterStore.getState();
    const projectAtStart = start.project;
    const documentAtStart = start.document;
    const node = start.nodes.find((item) => item.id === nodeId);
    if (!projectAtStart || !node) throw new Error(t("workflow.videoAudioToggleFailed"));
    if ((node.data.videoAudioEnabled !== false) === enabled) return;

    if (enabled) {
      const originalVideos = node.data.videoAudioOriginalAttachments || [];
      const mutedIds = node.data.videoAudioMutedAttachmentIds || [];
      const canRestore = originalVideos.length > 0 && originalVideos.length === mutedIds.length;
      const currentVideoIds = node.data.attachments.filter((attachment) => attachment.kind === "video").map((attachment) => attachment.id);
      if (canRestore && (currentVideoIds.length !== mutedIds.length || currentVideoIds.some((id, index) => id !== mutedIds[index]))) {
        throw new Error(t("workflow.videoAudioSourceChanged"));
      }
      let originalIndex = 0;
      const attachments = canRestore
        ? node.data.attachments.map((attachment) => {
            if (attachment.kind !== "video") return attachment;
            const expectedMutedId = mutedIds[originalIndex];
            const original = originalVideos[originalIndex];
            originalIndex += 1;
            return attachment.id === expectedMutedId && original ? original : attachment;
          })
        : node.data.attachments;
      updateNodeData(nodeId, {
        attachments,
        videoAudioEnabled: true,
        videoAudioOriginalAttachments: undefined,
        videoAudioMutedAttachmentIds: undefined
      });
      return;
    }

    const originalVideos = node.data.attachments.filter((attachment) => attachment.kind === "video");
    if (!originalVideos.length) throw new Error(t("workflow.videoAudioToggleFailed"));
    const stripAudio = (window.scatter as { stripVideoAudio?: typeof window.scatter.stripVideoAudio } | undefined)?.stripVideoAudio;
    if (typeof stripAudio !== "function") throw new Error(t("workflow.videoAudioToggleFailed"));
    const silentVideos = await Promise.all(originalVideos.map(async (attachment) => {
      const result = await stripAudio({
        projectPath: projectAtStart.path,
        inputPath: attachment.remoteUrl || attachment.storedPath,
        inputName: attachment.originalName
      });
      return result.attachment;
    }));

    const latest = useScatterStore.getState();
    if (latest.project?.path !== projectAtStart.path || latest.document?.canvasId !== documentAtStart?.canvasId) {
      throw new Error(t("workflow.videoAudioCanvasChanged"));
    }
    const current = latest.nodes.find((item) => item.id === nodeId);
    const originalIds = originalVideos.map((attachment) => attachment.id);
    const currentVideoIds = current?.data.attachments.filter((attachment) => attachment.kind === "video").map((attachment) => attachment.id) || [];
    if (!current || originalIds.length !== currentVideoIds.length || originalIds.some((id, index) => id !== currentVideoIds[index])) {
      throw new Error(t("workflow.videoAudioSourceChanged"));
    }
    let silentIndex = 0;
    const attachments = current.data.attachments.map((attachment) => attachment.kind === "video" ? silentVideos[silentIndex++] : attachment);
    updateNodeData(nodeId, {
      attachments,
      videoAudioEnabled: false,
      videoAudioOriginalAttachments: originalVideos,
      videoAudioMutedAttachmentIds: silentVideos.map((attachment) => attachment.id)
    });
  }, [t, updateNodeData]);

  const runVideoFirstFrameReplace = useCallback(async (nodeId: string): Promise<void> => {
    if (generationRunInFlightRef.current.has(nodeId)) return;
    const start = useScatterStore.getState();
    if (start.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const projectAtStart = start.project;
    if (!projectAtStart) return;
    const node = start.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "video-first-frame-replace");
    if (!node || node.data.videoFirstFrameReplaceStatus === "replacing") return;
    if (hasUnfilledConnectedMediaInput(nodeId, start.nodes, start.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const connectedMediaNodes = [...new Set(start.edges.filter((edge) => edge.target === nodeId).map((edge) => edge.source))]
      .map((sourceId) => start.nodes.find((item) => item.id === sourceId))
      .filter((item): item is ScatterNode => Boolean(item && isMediaNode(item)));
    const imageNodes = connectedMediaNodes.filter((item) => mediaKindOf(item) === "image");
    const videoNodes = connectedMediaNodes.filter((item) => mediaKindOf(item) === "video");
    if (imageNodes.length > 2 || videoNodes.length > 1 || connectedMediaNodes.length > 3) {
      const error = t("workflow.firstFrameReplaceInputLimit");
      updateNodeData(nodeId, { videoFirstFrameReplaceStatus: "error", videoFirstFrameReplaceError: error });
      setStatus(error);
      return;
    }
    const imageOrder = node.data.videoFirstFrameReplaceImageOrder || [];
    const orderedImageNodes = [...imageNodes].sort((a, b) => {
      const ai = imageOrder.indexOf(a.id);
      const bi = imageOrder.indexOf(b.id);
      return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
    });
    const imageNode = orderedImageNodes[0];
    const endImageNode = orderedImageNodes[1];
    const videoNode = videoNodes[0];
    const image = imageNode?.data.attachments.find((item) => item.kind === "image");
    const endImage = endImageNode?.data.attachments.find((item) => item.kind === "image");
    const video = videoNode?.data.attachments.find((item) => item.kind === "video");
    const replaceEndFrame = Boolean(node.data.videoFirstFrameReplaceEndFrame);
    if (!image || !video || replaceEndFrame && !endImage) {
      const error = !image ? t("workflow.firstFrameReplaceMissingImage")
        : replaceEndFrame && !endImage ? t("workflow.firstFrameReplaceMissingEndImage")
          : t("workflow.firstFrameReplaceMissingVideo");
      updateNodeData(nodeId, { videoFirstFrameReplaceStatus: "error", videoFirstFrameReplaceError: error });
      setStatus(error);
      return;
    }

    generationRunInFlightRef.current.add(nodeId);
    updateNodeData(nodeId, { videoFirstFrameReplaceStatus: "replacing", videoFirstFrameReplaceError: undefined });
    setStatus(t("workflow.firstFrameReplaceRunning"));
    try {
      const replaceFirstFrame = window.scatter?.replaceVideoFirstFrame;
      if (typeof replaceFirstFrame !== "function") throw new Error(t("workflow.firstFrameReplaceRestartRequired"));
      const result = await replaceFirstFrame({
        projectPath: projectAtStart.path,
        imagePath: image.storedPath,
        imageName: image.originalName,
        ...(replaceEndFrame && endImage ? { endImagePath: endImage.storedPath, endImageName: endImage.originalName } : {}),
        videoPath: video.storedPath,
        videoName: video.originalName,
        replaceAtSeconds: node.data.videoFirstFrameReplaceAtSeconds ?? 0,
        replaceEndFrame
      });
      const latest = useScatterStore.getState();
      if (latest.project?.path !== projectAtStart.path) return;
      const latestNode = latest.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "video-first-frame-replace");
      if (!latestNode) return;
      let nextNodes = [...latest.nodes];
      let nextEdges = [...latest.edges];
      const connectedOutputs = nextEdges
        .filter((edge) => edge.source === nodeId && !edge.sourceHandle)
        .map((edge) => nextNodes.find((item) => item.id === edge.target))
        .filter((item): item is ScatterNode => canReceiveMediaOutput(item, "video"));
      const storedOutput = nextNodes.find((item) => item.id === latestNode.data.videoFirstFrameReplaceOutputNodeId
        && canReceiveMediaOutput(item, "video"));
      const outputNode = connectedOutputs.find((item) => item.data.attachments.length === 0)
        || storedOutput
        || connectedOutputs[0];
      if (outputNode) {
        nextNodes = nextNodes.map((item) => item.id === outputNode.id
          ? { ...item, data: { ...item.data, title: item.data.nodeKind === "media-reference" ? item.data.title || t("workflow.firstFrameReplaceOutputNode") : t("workflow.firstFrameReplaceOutputNode"), attachments: [result.video], mediaKind: "video" as const, mediaRole: "reference" as const, token: undefined } }
          : item.id === nodeId
            ? { ...item, data: { ...item.data, videoFirstFrameReplaceOutputNodeId: outputNode.id, videoFirstFrameReplaceStatus: "completed", videoFirstFrameReplaceError: undefined } }
            : item);
        if (!nextEdges.some((edge) => edge.source === nodeId && edge.target === outputNode.id && !edge.sourceHandle)) {
          nextEdges.push({ id: nanoid(), source: nodeId, target: outputNode.id });
        }
      } else {
        const output = createWorkflowNode("video-reference", findOpenMediaOutputPositionToRight({
          x: latestNode.position.x + nodeBounds(latestNode).width + TASK_NODE_HORIZONTAL_GAP,
          y: latestNode.position.y
        }, nextNodes), t("workflow.firstFrameReplaceOutputNode"));
        output.data.attachments = [result.video];
        output.data.mediaKind = "video";
        output.data.mediaRole = "reference";
        output.selected = false;
        nextNodes = nextNodes.map((item) => item.id === nodeId
          ? { ...item, data: { ...item.data, videoFirstFrameReplaceOutputNodeId: output.id, videoFirstFrameReplaceStatus: "completed", videoFirstFrameReplaceError: undefined } }
          : item);
        nextNodes.push(output);
        nextEdges.push({ id: nanoid(), source: nodeId, target: output.id });
      }
      commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
      setStatus(t("workflow.firstFrameReplaceCompleted"));
    } catch (error) {
      if (useScatterStore.getState().project?.path !== projectAtStart.path) return;
      const message = error instanceof Error ? error.message : t("workflow.firstFrameReplaceFailed");
      updateNodeData(nodeId, { videoFirstFrameReplaceStatus: "error", videoFirstFrameReplaceError: message });
      setStatus(message);
    } finally {
      generationRunInFlightRef.current.delete(nodeId);
    }
  }, [commitCanvasChange, setStatus, t, updateNodeData]);

  const runPixverseGeneration = useCallback(async (nodeId: string): Promise<void> => {
    if (generationRunInFlightRef.current.has(nodeId)) return;
    if (useScatterStore.getState().document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    if (!project) return;
    const canvasAtStart = useScatterStore.getState();
    const node = canvasAtStart.nodes.find((item) => item.id === nodeId && isPixverseGenerationKind(item.data.nodeKind));
    if (!node) return;
    const fixedPixverseMode = node.data.nodeKind === "pixverse-image-generation" || node.data.nodeKind === "image-generation" ? "image"
      : node.data.nodeKind === "pixverse-video-generation" || node.data.nodeKind === "video-generation" ? "video" : undefined;
    const effectivePixverseMode = fixedPixverseMode || node.data.pixverseMode || "video";
    const requestedMode: PixverseCreateMode = effectivePixverseMode === "image"
      ? "image"
      : node.data.pixverseVideoMethod === "reference" ? "reference" : "video";
    const hasSavedRun = Boolean(node.data.pixverseActiveRunId
      && node.data.pixverseRecoveryMode
      && node.data.pixverseStatus !== "completed");
    const mode: PixverseCreateMode = hasSavedRun ? node.data.pixverseRecoveryMode! : requestedMode;
    const recoveryTaskIds = node.data.pixverseTaskIds?.length
      && (node.data.pixverseRecoveryMode === mode || !node.data.pixverseActiveRunId)
      ? node.data.pixverseTaskIds
      : undefined;
    const recovering = Boolean(recoveryTaskIds?.length || hasSavedRun);
    if (node.data.pixverseStatus === "running" && !recovering) {
      updateNodeData(nodeId, { pixverseStatus: "error", pixverseProgress: undefined, pixverseError: "generation-response-missing-id" });
      setStatus(t("workflow.pixverseError.generation-response-missing-id"));
      return;
    }
    const recoverySnapshot = recovering ? node.data.pixverseRecoverySnapshot : undefined;
    if (!recovering && hasUnfilledConnectedMediaInput(nodeId, canvasAtStart.nodes, canvasAtStart.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }

    const connectedSources = canvasAtStart.edges
      .filter((edge) => edge.target === nodeId && !edge.targetHandle)
      .map((edge) => canvasAtStart.nodes.find((item) => item.id === edge.source))
      .filter((item): item is ScatterNode => Boolean(item));
    const generationMode: ReplicationMode = effectivePixverseMode === "image" ? "photo" : "video";
    const promptCandidates = connectedSources.filter((item) => (item.data.nodeKind === "generic-prompt" && (item.data.genericPromptText?.trim() || item.data.body?.trim()))
      || (item.data.nodeKind === "model-call" && item.data.modelOutputText?.trim())
      || (item.data.nodeKind === "text-output" && item.data.body?.trim()));
    const taskPromptCandidates = connectedSources.filter((item) => (item.data.nodeKind === "task" || !item.data.nodeKind) && item.data.body?.trim());
    const promptMode = (item: ScatterNode) => item.data.replicationMode || inferReplicationMode(item, canvasAtStart.nodes, canvasAtStart.edges);
    const mismatchedPrompt = promptCandidates.find((item) => {
      const mode = promptMode(item);
      return Boolean(mode && mode !== generationMode);
    });
    if (!recovering && node.data.replicationMode && node.data.replicationMode !== generationMode) {
      updateNodeData(nodeId, { pixverseStatus: "error", pixverseProgress: undefined, pixverseRunStartedAt: undefined, pixverseError: "invalid-request" });
      setStatus(t("workflow.replicationPromptModeMismatch"));
      return;
    }
    const expectedAnalysisId = node.data.replicationAnalysisNodeId;
    const matchingPromptSource = promptCandidates.find((item) => isReplicationPromptCompatible(
      promptMode(item), generationMode, item.data.replicationAnalysisNodeId, expectedAnalysisId));
    const scopedPromptIds = new Set(promptCandidates.map((item) => item.data.replicationAnalysisNodeId).filter((id): id is string => Boolean(id)));
    const taskPromptSource = promptCandidates.length === 0 && taskPromptCandidates.length === 1 ? taskPromptCandidates[0] : undefined;
    const promptLoopMismatch = expectedAnalysisId ? !matchingPromptSource && !taskPromptSource : scopedPromptIds.size > 1;
    if (!recovering && (promptLoopMismatch || (!matchingPromptSource && mismatchedPrompt))) {
      updateNodeData(nodeId, { pixverseStatus: "error", pixverseProgress: undefined, pixverseRunStartedAt: undefined, pixverseError: "invalid-request" });
      setStatus(t("workflow.replicationPromptModeMismatch"));
      return;
    }
    const promptSource = matchingPromptSource || taskPromptSource;
    const prompt = recoverySnapshot?.prompt || promptSource?.data.modelOutputText?.trim()
      || promptSource?.data.genericPromptText?.trim()
      || promptSource?.data.body?.trim()
      || node.data.body?.trim()
      || "";
    if (!prompt && !recovering) {
      updateNodeData(nodeId, { pixverseStatus: "error", pixverseProgress: undefined, pixverseRunStartedAt: undefined, pixverseError: "prompt-required" });
      setStatus(t("workflow.pixverseError.prompt-required"));
      return;
    }

    const requiresDepthVideo = !recovering && ((node.data.replicationMode === "video"
      || promptSource?.data.replicationMode === "video")
      && node.data.pixverseVideoMethod !== "reference");
    const replicationAnalysisId = node.data.replicationAnalysisNodeId || promptSource?.data.replicationAnalysisNodeId;
    if (promptSource?.data.replicationAnalysisNodeId && !node.data.replicationAnalysisNodeId) {
      updateNodeData(nodeId, {
        replicationMode: promptSource.data.replicationMode || generationMode,
        replicationAnalysisNodeId: promptSource.data.replicationAnalysisNodeId
      });
    }
    if (!recovering && requiresDepthVideo && replicationAnalysisId) {
      const segmentNodes = canvasAtStart.nodes.filter((item) => item.data.nodeKind === "replication-scope"
        && item.data.replicationScopeKind === "segment"
        && item.data.replicationAnalysisNodeId === replicationAnalysisId
        && !item.data.replicationScopeStale);
      const scopes = segmentNodes.map((item) => ({
        key: item.data.replicationScopeKey || item.id,
        kind: "segment" as const,
        name: item.data.replicationScopeName || item.data.title,
        timeRange: item.data.replicationTimeRange || "",
        categories: new Map<string, string>()
      }));
      const analysisNode = canvasAtStart.nodes.find((item) => item.id === replicationAnalysisId);
      const sourceVideo = canvasAtStart.edges
        .filter((edge) => edge.target === replicationAnalysisId && !edge.targetHandle)
        .map((edge) => canvasAtStart.nodes.find((item) => item.id === edge.source))
        .find((item) => item?.data.nodeKind === "video-reference");
      const videoDurationMs = sourceVideo?.data.attachments.find((attachment) => attachment.kind === "video")?.durationMs;
      if (!analysisNode || !hasContinuousVideoSegmentCoverage(scopes, videoDurationMs)) {
        updateNodeData(nodeId, { pixverseStatus: "error", pixverseProgress: undefined, pixverseRunStartedAt: undefined, pixverseError: "invalid-request" });
        setStatus(t("workflow.replicationTimelineRunBlocked"));
        return;
      }
    }
    const followsImageDefault = node.data.pixverseModelSource === "default"
      || (node.data.pixverseModelSource !== "custom"
        && (!node.data.pixverseModel || node.data.pixverseModel === canvasAtStart.pixverseImageCliDefaultModel));
    const depthOutputs = depthOutputVideoIds(canvasAtStart.nodes, canvasAtStart.edges);
    const assignedMediaSources = connectedSources
      .filter((source) => mediaKindOf(source) === "image" || mediaKindOf(source) === "video" || mediaKindOf(source) === "audio")
      .filter((source) => {
        const assignment = node.data.referenceAssignments?.[source.id];
        return canUseGenerationMedia(
          assignment,
          mediaKindOf(source) === "video",
          false,
          depthOutputs.has(source.id),
          requiresDepthVideo,
          true
        );
      })
      .map((source, index) => ({ source, order: node.data.referenceAssignments?.[source.id]?.order ?? index }))
      .sort((a, b) => a.order - b.order)
      .map(({ source }) => source);
    const hasMissingAssignedImage = connectedSources.some((source) => {
      if (mediaKindOf(source) !== "image") return false;
      const assignment = node.data.referenceAssignments?.[source.id];
      return Boolean(assignment && !assignment.analysisOnly && assignment.kind === "image" && assignment.alias.trim())
        && !source.data.attachments.some((attachment) => mediaKindOfAttachment(attachment) === "image");
    });
    if (!recovering && hasMissingAssignedImage) {
      updateNodeData(nodeId, { pixverseStatus: "error", pixverseProgress: undefined, pixverseRunStartedAt: undefined, pixverseError: "reference-required" });
      setStatus(t("workflow.pixverseFailed"));
      return;
    }
    const connectedImagePaths = assignedMediaSources.flatMap((source) => mediaKindOf(source) === "image"
      ? source.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "image").map((attachment) => attachment.storedPath)
      : []);
    const connectedVideoPaths = assignedMediaSources.flatMap((source) => mediaKindOf(source) === "video"
      ? source.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "video").map((attachment) => attachment.storedPath)
      : []);
    const connectedAudioPaths = assignedMediaSources.flatMap((source) => mediaKindOf(source) === "audio"
      ? source.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "audio").map((attachment) => attachment.storedPath)
      : []);
    const snapshotAttachments = recoverySnapshot?.references?.map((reference) => reference.attachment) || [];
    const imagePaths = recovering && recoverySnapshot
      ? snapshotAttachments.filter((attachment) => attachment.kind === "image").map((attachment) => attachment.storedPath)
      : connectedImagePaths;
    const videoPaths = recovering && recoverySnapshot
      ? snapshotAttachments.filter((attachment) => attachment.kind === "video").map((attachment) => attachment.storedPath)
      : connectedVideoPaths;
    const audioPaths = recovering && recoverySnapshot
      ? snapshotAttachments.filter((attachment) => attachment.kind === "audio").map((attachment) => attachment.storedPath)
      : connectedAudioPaths;
    const requestedModel = recovering && recoverySnapshot?.model
      ? recoverySnapshot.model
      : mode === "image" && followsImageDefault
      ? canvasAtStart.pixverseImageDefaultModel
      : node.data.pixverseModel || "";
    const generationSnapshot: VideoGenerationSnapshot = recovering && recoverySnapshot
      ? recoverySnapshot
      : {
      provider: "pixverse-cli" as const,
      model: requestedModel || undefined,
      mode,
      prompt,
      promptSourceNodeId: promptSource?.id,
      promptSourceField: promptSource?.data.nodeKind === "model-call"
        ? "modelOutputText"
        : promptSource?.data.nodeKind === "generic-prompt" && promptSource.data.genericPromptText?.trim()
          ? "genericPromptText"
          : "body",
      parameters: { ...(node.data.pixverseSettings || {}) },
      references: assignedMediaSources.flatMap((source) => {
        const kind = mediaKindOf(source);
        if (kind !== "image" && kind !== "video" && kind !== "audio") return [];
        const assignment = node.data.referenceAssignments?.[source.id];
        return source.data.attachments
          .filter((attachment) => mediaKindOfAttachment(attachment) === kind)
          .map((attachment) => snapshotGenerationReference(
            source,
            attachment,
            kind === "image" ? "reference-image" : kind === "video" ? "reference-video" : "reference-audio",
            assignment?.alias,
            assignment?.purpose,
            assignment?.order
          ));
      }),
      createdAt: new Date().toISOString()
    };

    const connectedOutputs = canvasAtStart.edges
      .filter((edge) => edge.source === nodeId)
      .map((edge) => canvasAtStart.nodes.find((item) => item.id === edge.target))
      .filter((item): item is ScatterNode => canReceiveMediaOutput(item, mode === "image" ? "image" : "video"));
    const knownRunNumbers = connectedOutputs
      .map((item) => item.data.pixverseRunNumber)
      .filter((value): value is number => typeof value === "number");
    const pendingRunNumber = recovering
      ? node.data.pixversePendingRunNumber || Math.max(node.data.pixverseRunCount || 0, ...knownRunNumbers) + 1
      : Math.max(node.data.pixverseRunCount || 0, ...knownRunNumbers) + 1;
    const runId = recovering ? node.data.pixverseActiveRunId || nanoid() : nanoid();
    updateNodeData(nodeId, {
      pixverseStatus: "running",
      pixverseProgress: "preparing",
      pixverseRunStartedAt: node.data.pixverseRunStartedAt || Date.now(),
      pixverseCompletedCount: node.data.pixverseCompletedCount || 0,
      pixverseTotalCount: node.data.pixverseTotalCount,
      pixverseTaskStatuses: node.data.pixverseTaskStatuses || [],
      pixverseActiveRunId: runId,
      pixversePendingRunNumber: pendingRunNumber,
      pixverseRecoveryMode: mode,
      pixverseRecoverySnapshot: generationSnapshot,
      pixverseError: undefined
    });
    setStatus(t(recovering ? "workflow.pixverseRecovering" : "workflow.pixverseRunning"));

    generationRunInFlightRef.current.add(nodeId);
    try {
      const result = await window.scatter.runPixverseGeneration({
        projectPath: project.path,
        nodeId,
        ...(project.canvasId ? { canvasId: project.canvasId } : {}),
        runId,
        runNumber: pendingRunNumber,
        outputTitle: mode === "image" ? t("workflow.imageNode") : t("workflow.videoNode"),
        roundLabel: t("workflow.pixverseRoundLabel", { round: pendingRunNumber }),
        generationSnapshot,
        mode,
        model: requestedModel,
        prompt,
        imagePaths,
        videoPaths,
        audioPaths,
        parameters: generationSnapshot.parameters as Record<string, PixverseGenerationParameter>,
        ...(recoveryTaskIds?.length ? { resumeTaskIds: recoveryTaskIds } : {})
      }, (progress: PixverseGenerationProgress) => {
        const current = useScatterStore.getState();
        if (current.project?.path !== project.path) return;
        if (progress.runRecord && current.document?.canvasId === progress.runRecord.canvasId) {
          const reconciled = reconcilePixverseRunJournal(current.document, [progress.runRecord]);
          const nodeWithRun = reconciled.nodes.find((item) => item.id === nodeId);
          const activeRun = [...(nodeWithRun?.data.generationRunHistory || [])].reverse().find((run) => run.status === "running");
          const taskProgress = progress.runRecord.taskStatuses
            .map((task) => task.progress)
            .filter((value): value is number => typeof value === "number");
          const generationRunHistory = activeRun && nodeWithRun
            ? updateGenerationRun(nodeWithRun.data.generationRunHistory, activeRun.runId, {
              taskIds: progress.runRecord.taskIds,
              progress: taskProgress.length ? taskProgress.reduce((sum, value) => sum + value, 0) / taskProgress.length : undefined,
              progressLabel: progress.runRecord.phase || progress.phase
            })
            : nodeWithRun?.data.generationRunHistory;
          current.replaceCanvasLive({
            nodes: nodeWithRun && generationRunHistory
              ? reconciled.nodes.map((item) => item.id === nodeId ? { ...item, data: { ...item.data, generationRunHistory } } : item)
              : reconciled.nodes,
            edges: reconciled.edges
          });
          return;
        }
        updateNodeData(nodeId, {
          pixverseStatus: "running",
          pixverseProgress: progress.phase,
          pixverseRunStartedAt: node.data.pixverseRunStartedAt || Date.now(),
          pixverseCompletedCount: progress.completedCount ?? 0,
          pixverseTotalCount: progress.totalCount,
          pixverseTaskStatuses: progress.taskStatuses || [],
          ...(progress.taskIds?.length ? {
            pixverseTaskIds: progress.taskIds,
            pixverseRecoveryMode: mode,
            pixverseRecoverySnapshot: generationSnapshot
          } : {})
        });
      });
      if (result.runRecord) {
        const latest = useScatterStore.getState();
        if (latest.project?.path === project.path && latest.document?.canvasId === result.runRecord.canvasId) {
          const reconciled = reconcilePixverseRunJournal(latest.document, [result.runRecord]);
          latest.replaceCanvasLive({ nodes: reconciled.nodes, edges: reconciled.edges });
        }
        if (!result.ok) {
          setStatus(t(`workflow.pixverseError.${result.error || "generation-failed"}` as "workflow.pixverseError.generation-failed"));
          return;
        }
        setStatus(t("workflow.pixverseCompleted", { count: result.runRecord.completedResults.length }));
        return;
      }
      if (!result.ok || !result.attachments.length) {
        const error = result.error || "generation-failed";
        updateNodeData(nodeId, {
          pixverseStatus: "error",
          pixverseProgress: undefined,
          pixverseRunStartedAt: undefined,
          pixverseError: error,
          pixverseTaskIds: result.taskIds?.length ? result.taskIds : undefined,
          pixverseTaskStatuses: undefined,
          pixverseActiveRunId: result.taskIds?.length ? node.data.pixverseActiveRunId : undefined,
          pixversePendingRunNumber: result.taskIds?.length ? node.data.pixversePendingRunNumber : undefined,
          pixverseRecoveryMode: result.taskIds?.length ? mode : undefined,
          pixverseRecoverySnapshot: result.taskIds?.length ? generationSnapshot : undefined
        });
        setStatus(t("workflow.pixverseFailed"));
        return;
      }

      const latestCanvas = useScatterStore.getState();
      if (latestCanvas.project?.path !== project.path) return;
      const latestNode = latestCanvas.nodes.find((item) => item.id === nodeId && isPixverseGenerationKind(item.data.nodeKind));
      if (!latestNode) return;
      const outputKind = mode === "image" ? "image" : "video";
      const outputNodeKind = outputKind === "image" ? "image-reference" : "video-reference";
      const outputTitle = outputKind === "image" ? t("workflow.imageNode") : t("workflow.videoNode");
      const connectedOutputs = latestCanvas.edges
        .filter((edge) => edge.source === nodeId)
        .map((edge) => latestCanvas.nodes.find((item) => item.id === edge.target))
        .filter((item): item is ScatterNode => canReceiveMediaOutput(item, outputKind));
      const emptyOutputSlots = connectedOutputs.filter((item) => item.data.attachments.length === 0);
      const previousOutputHasAttachment = connectedOutputs.some((item) =>
        item.id === latestNode.data.pixverseOutputNodeId && item.data.attachments.length > 0);
      const knownRunNumbers = connectedOutputs
        .map((item) => item.data.pixverseRunNumber)
        .filter((value): value is number => typeof value === "number");
      const runNumber = Math.max(latestNode.data.pixverseRunCount || 0, previousOutputHasAttachment ? 1 : 0, ...knownRunNumbers) + 1;
      const matchingComparisons = latestNode.data.replicationAnalysisNodeId
        ? latestCanvas.nodes.filter((item) => item.data.nodeKind === "replication-comparison"
          && item.data.replicationAnalysisNodeId === latestNode.data.replicationAnalysisNodeId)
        : [];
      let nextNodes = [...latestCanvas.nodes];
      let nextEdges = [...latestCanvas.edges];
      const outputIds: string[] = [];

      for (const [index, attachment] of result.attachments.entries()) {
        let outputNode = emptyOutputSlots[index];
        if (!outputNode) {
          const position = findOpenMediaOutputPositionToRight({
            x: latestNode.position.x + nodeBounds(latestNode).width + TASK_NODE_HORIZONTAL_GAP + index * (TASK_NODE_WIDTH + TASK_NODE_HORIZONTAL_GAP),
            y: latestNode.position.y
          }, nextNodes);
          const resultTitle = outputTitle + " · " + t("workflow.pixverseRoundLabel", { round: runNumber }) + " · " + (index + 1);
          outputNode = createWorkflowNode(outputNodeKind, position, resultTitle);
          nextNodes.push(outputNode);
        }
        outputIds.push(outputNode.id);
        nextNodes = nextNodes.map((item) => item.id === outputNode!.id
          ? { ...item, data: {
            ...item.data,
            title: item.data.nodeKind === "media-reference" ? item.data.title || outputTitle : item.data.title || outputTitle,
            mediaKind: outputKind,
            mediaRole: "reference" as const,
            attachments: [attachment],
            token: undefined,
            pixverseGenerationNodeId: nodeId,
            pixverseRunNumber: runNumber,
            pixverseResultIndex: index + 1,
            generationSnapshot
          } }
          : item);
        if (!nextEdges.some((edge) => edge.source === nodeId && edge.target === outputNode!.id)) {
          nextEdges.push({ id: nanoid(), source: nodeId, target: outputNode.id });
        }
      }

      for (const comparison of matchingComparisons) {
        for (const outputId of outputIds) {
          if (!nextEdges.some((edge) => edge.source === outputId && edge.target === comparison.id)) {
            nextEdges.push({ id: nanoid(), source: outputId, target: comparison.id });
          }
          const currentComparison = nextNodes.find((item) => item.id === comparison.id);
          if (!currentComparison?.data.referenceAssignments?.[outputId]) {
            const assignments = currentComparison?.data.referenceAssignments || {};
            const nextOrder = Math.max(-1, ...Object.values(assignments).map((assignment) => assignment.order)) + 1;
            const outputNode = nextNodes.find((item) => item.id === outputId);
            const round = outputNode?.data.pixverseRunNumber || runNumber;
            nextNodes = nextNodes.map((item) => item.id === comparison.id
              ? { ...item, data: { ...item.data, referenceAssignments: {
                ...assignments,
                [outputId]: {
                  kind: outputKind,
                  alias: "",
                  purpose: "PixVerse 生成结果，第 " + round + " 轮",
                  order: nextOrder,
                  analysisOnly: true,
                  analysisOnlyManual: true
                }
              } } }
              : item);
          }
        }
      }

      nextNodes = nextNodes.map((item) => item.id === nodeId
        ? { ...item, data: { ...item.data, pixverseOutputNodeId: outputIds[0], pixverseRunCount: runNumber, pixverseStatus: "completed" as const, pixverseProgress: undefined, pixverseRunStartedAt: undefined, pixverseCompletedCount: undefined, pixverseTotalCount: undefined, pixverseError: undefined, pixverseTaskIds: undefined, pixverseRecoveryMode: undefined, pixverseRecoverySnapshot: undefined } }
        : item);
      commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
      setStatus(t("workflow.pixverseCompleted", { count: result.attachments.length }));
    } catch {
      updateNodeData(nodeId, {
        pixverseStatus: "error",
        pixverseProgress: undefined,
        pixverseRunStartedAt: undefined,
        pixverseError: "generation-failed",
        ...(recoveryTaskIds?.length ? {
          pixverseTaskIds: recoveryTaskIds,
          pixverseRecoveryMode: mode,
          pixverseRecoverySnapshot: generationSnapshot
        } : {})
      });
      setStatus(t("workflow.pixverseError.generation-failed"));
    } finally {
      generationRunInFlightRef.current.delete(nodeId);
    }
  }, [commitCanvasChange, project, setStatus, t, updateNodeData]);

  useEffect(() => {
    if (!project || !isCanvasView || scatterDocument?.executionMode === "preview-only") return undefined;
    const pendingRecoveries = nodes.filter((node) => isPixverseGenerationKind(node.data.nodeKind)
      && node.data.pixverseStatus === "running"
      && Boolean(node.data.pixverseActiveRunId || node.data.pixverseTaskIds?.length));
    if (!pendingRecoveries.length) return undefined;

    const identity = projectCanvasIdentity(project);
    const timer = window.setTimeout(() => {
      const current = useScatterStore.getState();
      if (!current.project || projectCanvasIdentity(current.project) !== identity) return;
      for (const pending of pendingRecoveries) {
        const latest = current.nodes.find((node) => node.id === pending.id && isPixverseGenerationKind(node.data.nodeKind));
        if (!latest || latest.data.pixverseStatus !== "running" || !(latest.data.pixverseActiveRunId || latest.data.pixverseTaskIds?.length)
          || generationRunInFlightRef.current.has(latest.id)) continue;
        void runPixverseGeneration(latest.id);
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isCanvasView, nodes, project, runPixverseGeneration, scatterDocument?.executionMode]);


  const runViggleRemake = useCallback(async (nodeId: string): Promise<void> => {
    if (generationRunInFlightRef.current.has(nodeId)) return;
    if (useScatterStore.getState().document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      setViggleRunFeedback({ tone: "negative", message: t("status.previewOnly") });
      return;
    }
    if (!project) return;
    const canvasAtStart = useScatterStore.getState();
    const node = canvasAtStart.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-remake");
    if (!node || node.data.viggleStatus === "running") return;
    if (hasUnfilledConnectedMediaInput(nodeId, canvasAtStart.nodes, canvasAtStart.edges)) {
      const message = t("workflow.mediaInputPending");
      setStatus(message);
      setViggleRunFeedback({ tone: "negative", message });
      return;
    }
    const connectedSources = canvasAtStart.edges
      .filter((edge) => edge.target === nodeId && !edge.targetHandle)
      .map((edge) => canvasAtStart.nodes.find((item) => item.id === edge.source))
      .filter((item): item is ScatterNode => Boolean(item));
    const promptSource = connectedSources.find((item) => (item.data.nodeKind === "generic-prompt" && (item.data.genericPromptText?.trim() || item.data.body?.trim()))
      || (item.data.nodeKind === "model-call" && item.data.modelOutputText?.trim())
      || (item.data.nodeKind === "text-output" && item.data.body?.trim()))
      ?? connectedSources.find((item) => (item.data.nodeKind === "task" || !item.data.nodeKind) && item.data.body?.trim());
    const connectedPrompt = promptSource?.data.nodeKind === "model-call"
      ? promptSource.data.modelOutputText?.trim() || ""
      : promptSource?.data.nodeKind === "generic-prompt"
        ? promptSource.data.genericPromptText?.trim() || promptSource.data.body?.trim() || ""
        : promptSource?.data.body?.trim() || "";
    const prompt = connectedPrompt || node.data.vigglePrompt?.trim() || "";
    const assignedMedia = connectedSources
      .filter((source) => mediaKindOf(source) !== null)
      .filter((source) => !isTargetMediaNode(source, canvasAtStart.nodes, canvasAtStart.edges))
      .map((source, index) => ({ source, order: node.data.referenceAssignments?.[source.id]?.order ?? index }))
      .sort((a, b) => a.order - b.order)
      .map(({ source }) => source);
    const drivingNode = assignedMedia.find((source) => mediaKindOf(source) === "video" && source.data.attachments.some((a) => a.kind === "video"));
    const drivingAttachment = drivingNode?.data.attachments.find((a) => a.kind === "video");
    if (!drivingNode || !drivingAttachment) {
      updateNodeData(nodeId, { viggleStatus: "error", viggleError: "driving-video-required" });
      setStatus(t("workflow.viggleNoDrivingVideo"));
      setViggleRunFeedback({ tone: "negative", message: t("workflow.viggleNoDrivingVideo") });
      return;
    }
    if (Number.isFinite(drivingAttachment.durationMs) && Number(drivingAttachment.durationMs) < 5000) {
      const error = "driving-video-too-short";
      const message = t(`workflow.viggleError.${error}` as "workflow.viggleError.driving-video-too-short");
      updateNodeData(nodeId, { viggleStatus: "error", viggleProgressPhase: undefined, viggleRunStartedAt: undefined, viggleError: error });
      setStatus(message);
      setViggleRunFeedback({ tone: "negative", message });
      return;
    }
    const characterMaterials = assignedMedia
      .filter((source) => mediaKindOf(source) === "image")
      .map((source, index) => ({
        source,
        alias: node.data.referenceAssignments?.[source.id]?.alias || `@图${index + 1}`,
        purpose: node.data.referenceAssignments?.[source.id]?.purpose,
        order: node.data.referenceAssignments?.[source.id]?.order ?? index
      }))
      .flatMap(({ source, alias, purpose }) => source.data.attachments
        .filter((attachment) => attachment.kind === "image")
        .map((attachment) => ({ source, attachment, path: attachment.storedPath, alias, purpose })));
    const characterPaths = characterMaterials.map((material) => material.path);
    const characterImageAliases = characterMaterials.map((material) => material.alias);
    if (!characterPaths.length) {
      updateNodeData(nodeId, { viggleStatus: "error", viggleError: "character-required" });
      setStatus(t("workflow.viggleNoCharacter"));
      setViggleRunFeedback({ tone: "negative", message: t("workflow.viggleNoCharacter") });
      return;
    }
    if (characterPaths.length > 10) {
      updateNodeData(nodeId, { viggleStatus: "error", viggleError: "too-many-characters" });
      setStatus(t("workflow.viggleTooManyCharacters"));
      setViggleRunFeedback({ tone: "negative", message: t("workflow.viggleTooManyCharacters") });
      return;
    }
    const enhanceMode = node.data.viggleEnhanceMode || "planner";
    const drivingAssignment = node.data.referenceAssignments?.[drivingNode.id];
    const generationSnapshot: VideoGenerationSnapshot = {
      provider: "viggle-remake",
      model: "Viggle Remake",
      mode: "remake",
      prompt,
      ...(promptSource && connectedPrompt ? {
        promptSourceNodeId: promptSource.id,
        promptSourceField: promptSource.data.nodeKind === "model-call"
          ? "modelOutputText"
          : promptSource.data.nodeKind === "generic-prompt" && promptSource.data.genericPromptText?.trim()
            ? "genericPromptText"
            : "body"
      } : node.data.vigglePrompt?.trim() ? { promptSourceField: "vigglePrompt" } : {}),
      parameters: {
        enhanceMode,
        watermark: Boolean(node.data.viggleWatermark),
        ...(typeof drivingAttachment.durationMs === "number" ? { drivingVideoDurationMs: drivingAttachment.durationMs } : {})
      },
      references: [
        snapshotGenerationReference(
          drivingNode,
          drivingAttachment,
          "driving-video",
          drivingAssignment?.alias || "@视频1",
          drivingAssignment?.purpose,
          drivingAssignment?.order
        ),
        ...characterMaterials.map(({ source, attachment, alias, purpose }) =>
          snapshotGenerationReference(source, attachment, "character-image", alias, purpose, node.data.referenceAssignments?.[source.id]?.order))
      ],
      createdAt: new Date().toISOString()
    };
    const runId = nanoid();
    const runStartedAt = Date.now();
    const estimatedCostCredits = viggleCostCredits(enhanceMode, drivingAttachment.durationMs);
    const provisionalRun: ViggleRunRecord = {
      runId,
      enhanceMode,
      costCredits: 0,
      estimatedCostCredits,
      status: "running",
      createdAt: generationSnapshot.createdAt,
      phase: "preparing",
      generationSnapshot
    };
    const canvasId = project.canvasId || canvasAtStart.document?.canvasId || "";
    let reservedNodes = [...canvasAtStart.nodes];
    let reservedEdges = [...canvasAtStart.edges];
    const connectedOutputs = reservedEdges
      .filter((edge) => edge.source === nodeId)
      .map((edge) => reservedNodes.find((item) => item.id === edge.target))
      .filter((item): item is ScatterNode => canReceiveMediaOutput(item, "video"));
    let outputNode = connectedOutputs.find((item) => item.data.attachments.length === 0);
    if (!outputNode) {
      outputNode = createWorkflowNode("video-reference", findOpenMediaOutputPositionToRight({
        x: node.position.x + nodeBounds(node).width + TASK_NODE_HORIZONTAL_GAP,
        y: node.position.y
      }, reservedNodes), `${t("workflow.videoNode")} · ${t("results.round", { round: (node.data.viggleRunCount || 0) + 1 })}`);
      outputNode.selected = false;
      reservedNodes.push(outputNode);
    }
    if (!reservedEdges.some((edge) => edge.source === nodeId && edge.target === outputNode!.id)) {
      reservedEdges.push({ id: nanoid(), source: nodeId, target: outputNode.id });
    }
    const tracking: ViggleRunTracking = {
      runId,
      nodeId,
      projectPath: project.path,
      canvasId,
      kind: "remake",
      outputNodeId: outputNode.id,
      outputNodeSeed: { ...outputNode, selected: false },
      estimatedCostCredits,
      generationSnapshot
    };
    reservedNodes = reservedNodes.map((item) => item.id === nodeId ? { ...item, data: {
      ...item.data,
      viggleStatus: "running",
      viggleProgressPhase: "preparing",
      viggleProgressPercent: undefined,
      viggleRunStartedAt: runStartedAt,
      viggleEstimatedCostCredits: estimatedCostCredits,
      viggleActiveRunId: runId,
      viggleOutputNodeId: outputNode!.id,
      viggleJobId: undefined,
      viggleServiceStatus: undefined,
      viggleQueuePosition: undefined,
      viggleEstimatedWaitSeconds: undefined,
      viggleError: undefined,
      viggleRunHistory: [...(item.data.viggleRunHistory || []).filter((run) => run.runId !== runId), provisionalRun]
    } } : item);
    generationRunInFlightRef.current.add(nodeId);
    commitCanvasChange({ nodes: reservedNodes, edges: reservedEdges });
    try {
      await flushCurrentCanvasSave();
    } catch {
      generationRunInFlightRef.current.delete(nodeId);
      const currentNode = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
      const history = currentNode?.data.viggleRunHistory || [];
      updateNodeData(nodeId, {
        viggleStatus: "error", viggleProgressPhase: undefined, viggleProgressPercent: undefined,
        viggleRunStartedAt: undefined, viggleActiveRunId: undefined, viggleError: "request-failed",
        viggleRunHistory: [...history.filter((run) => run.runId !== runId), { ...provisionalRun, status: "failed", updatedAt: new Date().toISOString(), error: "request-failed" }]
      });
      setStatus(t("status.saveFailed"));
      return;
    }
    setViggleRunFeedback({ tone: "loading", message: t("workflow.viggleStarting") });
    let unsubscribeProgress = (): void => undefined;
    try {
      if (typeof window.scatter?.onViggleProgress !== "function") throw new Error("progress-bridge-unavailable");
      unsubscribeProgress = window.scatter.onViggleProgress((progress) => {
        if (progress.nodeId !== nodeId || progress.runId && progress.runId !== runId
          || useScatterStore.getState().project?.path !== project.path
          || useScatterStore.getState().project?.canvasId !== canvasId) return;
        const currentNode = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
        const previous = currentNode?.data.viggleRunHistory || [];
        const run: ViggleRunRecord = {
          ...(previous.find((item) => item.runId === runId) || provisionalRun),
          ...(progress.jobId ? { jobId: progress.jobId } : {}),
          phase: progress.phase,
          progress: progress.progress,
          serviceStatus: progress.serviceStatus,
          queuePosition: progress.queuePosition,
          estimatedWaitSeconds: progress.estimatedWaitSeconds,
          updatedAt: new Date().toISOString()
        };
        updateNodeData(nodeId, {
          viggleProgressPhase: progress.phase,
          viggleProgressPercent: progress.progress,
          viggleJobId: progress.jobId,
          viggleServiceStatus: progress.serviceStatus,
          viggleQueuePosition: progress.queuePosition,
          viggleEstimatedWaitSeconds: progress.estimatedWaitSeconds,
          viggleRunHistory: [...previous.filter((item) => item.runId !== runId), run]
        });
        setViggleRunFeedback({ tone: "loading", message: t(`workflow.viggleProgress.${progress.phase}` as "workflow.viggleProgress.preparing") });
      });
      const result = await window.scatter.runViggleRemake({
        projectPath: project.path,
        nodeId,
        tracking,
        drivingVideoPath: drivingAttachment.storedPath,
        drivingVideoDurationMs: drivingAttachment.durationMs,
        characterImagePaths: characterPaths,
        characterImageAliases,
        prompt,
        enhanceMode,
        watermark: Boolean(node.data.viggleWatermark)
      });
      if (!result.ok || !result.attachments.length) {
        const error = result.error || "generation-failed";
        const message = t(`workflow.viggleError.${error}` as "workflow.viggleError.generation-failed");
        const latest = useScatterStore.getState();
        if (result.runRecord && latest.project?.path === project.path && latest.project?.canvasId === canvasId && latest.document) {
          const reconciled = reconcileViggleRunJournal(latest.document, [result.runRecord]);
          commitCanvasChange({ nodes: reconciled.nodes, edges: reconciled.edges });
        } else {
          const currentNode = latest.nodes.find((item) => item.id === nodeId);
          const history = currentNode?.data.viggleRunHistory || [];
          updateNodeData(nodeId, {
            viggleStatus: "error", viggleProgressPhase: undefined, viggleProgressPercent: undefined,
            viggleRunStartedAt: undefined, viggleError: error,
            viggleRunHistory: [...history.filter((run) => run.runId !== runId), { ...provisionalRun, status: "failed", updatedAt: new Date().toISOString(), error }]
          });
        }
        setStatus(message);
        setViggleRunFeedback({ tone: "negative", message });
        return;
      }
      const latestCanvas = useScatterStore.getState();
      if (latestCanvas.project?.path !== project.path || latestCanvas.project?.canvasId !== canvasId) return;
      const latestNode = latestCanvas.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-remake");
      if (!latestNode) return;
      const durableRecord = result.runRecord || {
        tracking,
        status: "completed" as const,
        createdAt: generationSnapshot.createdAt,
        updatedAt: new Date().toISOString(),
        phase: "saving" as const,
        jobId: result.jobId,
        request: result.requestSnapshot,
        responses: result.responseSnapshot ? [{ at: new Date().toISOString(), request: result.requestSnapshot, response: result.responseSnapshot }] : [],
        attachment: result.attachments[0],
        costCredits: result.costCredits
      };
      const reconciled = reconcileViggleRunJournal(latestCanvas.document!, [durableRecord]);
      commitCanvasChange({ nodes: reconciled.nodes, edges: reconciled.edges });
      setStatus(t("workflow.viggleCompleted"));
      setViggleRunFeedback({ tone: "positive", message: t("workflow.viggleRoundCompleted", { round: (reconciled.nodes.find((item) => item.id === nodeId)?.data.viggleRunCount || 1) }) });
    } catch {
      const currentNode = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
      const history = currentNode?.data.viggleRunHistory || [];
      updateNodeData(nodeId, {
        viggleStatus: "error", viggleProgressPhase: undefined, viggleProgressPercent: undefined,
        viggleRunStartedAt: undefined, viggleActiveRunId: undefined, viggleError: "request-failed",
        viggleRunHistory: [...history.filter((run) => run.runId !== runId), { ...provisionalRun, status: "failed", updatedAt: new Date().toISOString(), error: "request-failed" }]
      });
      setStatus(t("workflow.viggleFailed"));
      setViggleRunFeedback({ tone: "negative", message: t("workflow.viggleFailed") });
    } finally {
      unsubscribeProgress();
      generationRunInFlightRef.current.delete(nodeId);
    }
  }, [commitCanvasChange, flushCurrentCanvasSave, project, setStatus, t, updateNodeData]);

  const stopViggleImageGeneration = useCallback((nodeId: string): void => {
    const state = useScatterStore.getState();
    const node = state.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-image-generation");
    if (!project || state.project?.path !== project.path || !node || node.data.viggleImageStatus !== "running"
      || node.data.viggleImageProgressPhase !== "preparing" || node.data.viggleImageJobId) return;
    const runId = node.data.viggleImageActiveRunId;
    if (typeof window.scatter?.requestStopViggleSwapDemo === "function") {
      void window.scatter.requestStopViggleSwapDemo({ projectPath: project.path, nodeId });
    }
    const now = new Date().toISOString();
    const history = node.data.viggleImageRunHistory || [];
    const previous = history.find((run) => run.runId === runId);
    const cancelled: ViggleImageRunRecord = {
      ...(previous || { runId: runId || nanoid(), createdAt: now, estimatedCostCredits: node.data.viggleImageEstimatedCostCredits }),
      status: "cancelled",
      phase: "preparing",
      error: "workflow-stopped",
      updatedAt: now
    };
    updateNodeData(nodeId, {
      viggleImageStatus: "error",
      viggleImageProgressPhase: undefined,
      viggleImageProgressPercent: undefined,
      viggleImageRunStartedAt: undefined,
      viggleImageServiceStatus: undefined,
      viggleImageQueuePosition: undefined,
      viggleImageEstimatedWaitSeconds: undefined,
      viggleImageActiveRunId: undefined,
      viggleImageError: "workflow-stopped",
      viggleImageRunHistory: [...history.filter((run) => run.runId !== cancelled.runId), cancelled]
    });
    const message = t("workflow.viggleImageCancelled");
    setStatus(message);
    setViggleRunFeedback({ tone: "negative", message });
  }, [project, setStatus, t, updateNodeData]);

  const runViggleImageGeneration = useCallback(async (nodeId: string): Promise<void> => {
    if (generationRunInFlightRef.current.has(nodeId)) return;
    const initial = useScatterStore.getState();
    if (initial.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      setViggleRunFeedback({ tone: "negative", message: t("status.previewOnly") });
      return;
    }
    if (!project || initial.project?.path !== project.path) return;
    const node = initial.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-image-generation");
    if (!node || node.data.viggleImageStatus === "running") return;

    const inputEdges = initial.edges.filter((edge) => edge.target === nodeId);
    const promptEdge = inputEdges.find((edge) => edge.targetHandle === "prompt");
    const promptSource = promptEdge ? initial.nodes.find((item) => item.id === promptEdge.source) : undefined;
    const connectedPrompt = promptSource?.data.nodeKind === "model-call"
      ? promptSource.data.modelOutputText?.trim() || promptSource.data.body?.trim() || ""
      : promptSource?.data.nodeKind === "generic-prompt"
        ? promptSource.data.genericPromptText?.trim() || promptSource.data.body?.trim() || ""
        : promptSource?.data.body?.trim() || "";
    const prompt = connectedPrompt || node.data.viggleImagePrompt?.trim() || "";
    const failBeforeRun = (error: "prompt-required" | "image-required" | "too-many-images"): void => {
      updateNodeData(nodeId, { viggleImageStatus: "error", viggleImageProgressPhase: undefined, viggleImageError: error });
      const message = t(`workflow.viggleSwapDemoError.${error}` as "workflow.viggleSwapDemoError.prompt-required");
      setStatus(message);
      setViggleRunFeedback({ tone: "negative", message });
    };
    if (!prompt) {
      failBeforeRun("prompt-required");
      return;
    }

    const referenceSources = inputEdges
      .filter((edge) => edge.targetHandle === "reference-image")
      .map((edge, index) => ({ source: initial.nodes.find((item) => item.id === edge.source), order: index }))
      .filter((item): item is { source: ScatterNode; order: number } => Boolean(item.source));
    if (referenceSources.some(({ source }) => isMediaNode(source) && source.data.attachments.length === 0)) {
      const message = t("workflow.mediaInputPending");
      setStatus(message);
      setViggleRunFeedback({ tone: "negative", message });
      return;
    }
    const references = referenceSources.flatMap(({ source, order }) => source.data.attachments
      .filter((attachment) => mediaKindOfAttachment(attachment) === "image")
      .map((attachment) => ({ source, attachment, order })));
    if (!references.length) {
      failBeforeRun("image-required");
      return;
    }
    if (references.length > 8) {
      failBeforeRun("too-many-images");
      return;
    }

    const aspectRatio = node.data.viggleImageAspectRatio || "1:1";
    const resolution = node.data.viggleImageResolution || "1K";
    const generationSnapshot: VideoGenerationSnapshot = {
      provider: "viggle-image",
      model: "Viggle Image",
      mode: "image-to-image",
      prompt,
      ...(promptSource && connectedPrompt ? {
        promptSourceNodeId: promptSource.id,
        promptSourceField: promptSource.data.nodeKind === "model-call"
          ? "modelOutputText"
          : promptSource.data.nodeKind === "generic-prompt" && promptSource.data.genericPromptText?.trim()
            ? "genericPromptText" : "body"
      } : node.data.viggleImagePrompt?.trim() ? { promptSourceField: "viggleImagePrompt" } : {}),
      parameters: { aspect_ratio: aspectRatio, resolution },
      references: references.map(({ source, attachment, order }) => snapshotGenerationReference(source, attachment, "reference-image", undefined, undefined, order)),
      createdAt: new Date().toISOString()
    };
    const runId = nanoid();
    const runStartedAt = Date.now();
    const estimatedCostCredits = viggleImageCostCredits(resolution);
    const provisionalRun: ViggleImageRunRecord = {
      runId,
      status: "running",
      createdAt: new Date(runStartedAt).toISOString(),
      phase: "preparing",
      estimatedCostCredits,
      generationSnapshot
    };
    const canvasId = project.canvasId || initial.document?.canvasId || "";
    const runNumber = (node.data.viggleImageRunHistory || []).length + 1;
    const outputNode = createWorkflowNode("image-reference", findOpenPositionToRight({
      x: node.position.x + nodeBounds(node).width + TASK_NODE_HORIZONTAL_GAP,
      y: node.position.y
    }, initial.nodes), t("workflow.viggleImageOutputTitle", { round: runNumber }));
    outputNode.selected = false;
    const tracking: ViggleRunTracking = {
      runId,
      nodeId,
      projectPath: project.path,
      canvasId,
      kind: "image-generation",
      outputNodeId: outputNode.id,
      outputNodeSeed: outputNode,
      estimatedCostCredits,
      generationSnapshot
    };
    const nextNodes = initial.nodes.map((item) => item.id === nodeId ? { ...item, data: {
      ...item.data,
      viggleImageStatus: "running" as const,
      viggleImageProgressPhase: "preparing" as const,
      viggleImageProgressPercent: undefined,
      viggleImageRunStartedAt: runStartedAt,
      viggleImageServiceStatus: undefined,
      viggleImageQueuePosition: undefined,
      viggleImageEstimatedWaitSeconds: undefined,
      viggleImageEstimatedCostCredits: estimatedCostCredits,
      viggleImageActiveRunId: runId,
      viggleImageJobId: undefined,
      viggleImageError: undefined,
      viggleImageRunHistory: [...(item.data.viggleImageRunHistory || []).filter((run) => run.runId !== runId), provisionalRun]
    } } : item);
    generationRunInFlightRef.current.add(nodeId);
    commitCanvasChange({ nodes: nextNodes });
    try {
      await flushCurrentCanvasSave();
    } catch {
      generationRunInFlightRef.current.delete(nodeId);
      updateNodeData(nodeId, { viggleImageStatus: "error", viggleImageProgressPhase: undefined, viggleImageProgressPercent: undefined, viggleImageRunStartedAt: undefined, viggleImageActiveRunId: undefined,
        viggleImageError: "request-failed", viggleImageRunHistory: [...(node.data.viggleImageRunHistory || []), { ...provisionalRun, status: "failed", error: "request-failed", updatedAt: new Date().toISOString() }] });
      setStatus(t("status.saveFailed"));
      return;
    }

    setViggleRunFeedback({ tone: "loading", message: t("workflow.viggleImageRunning") });
    let unsubscribeProgress = (): void => undefined;
    const prepWatchdog = window.setTimeout(() => {
      const current = useScatterStore.getState();
      const latest = current.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-image-generation");
      if (current.project?.path === project.path && current.project?.canvasId === canvasId
        && latest?.data.viggleImageStatus === "running"
        && latest.data.viggleImageActiveRunId === runId
        && latest.data.viggleImageProgressPhase === "preparing"
        && !latest.data.viggleImageJobId) stopViggleImageGeneration(nodeId);
    }, 90_000);
    try {
      if (typeof window.scatter?.onViggleImageProgress !== "function") throw new Error("progress-bridge-unavailable");
      unsubscribeProgress = window.scatter.onViggleImageProgress((progress) => {
        const currentNode = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
        if (progress.nodeId !== nodeId || progress.runId && progress.runId !== runId
          || useScatterStore.getState().project?.path !== project.path
          || useScatterStore.getState().project?.canvasId !== canvasId
          || currentNode?.data.viggleImageStatus !== "running"
          || currentNode.data.viggleImageActiveRunId !== runId) return;
        const history = currentNode.data.viggleImageRunHistory || [];
        const run: ViggleImageRunRecord = {
          ...(history.find((item) => item.runId === runId) || provisionalRun),
          ...(progress.jobId ? { jobId: progress.jobId } : {}),
          phase: progress.phase,
          serviceStatus: progress.serviceStatus,
          progress: progress.progress,
          queuePosition: progress.queuePosition,
          estimatedWaitSeconds: progress.estimatedWaitSeconds,
          updatedAt: new Date().toISOString()
        };
        updateNodeData(nodeId, {
          viggleImageProgressPhase: progress.phase,
          viggleImageProgressPercent: progress.progress,
          viggleImageJobId: progress.jobId,
          viggleImageServiceStatus: progress.serviceStatus,
          viggleImageQueuePosition: progress.queuePosition,
          viggleImageEstimatedWaitSeconds: progress.estimatedWaitSeconds,
          viggleImageError: undefined,
          viggleImageRunHistory: [...history.filter((item) => item.runId !== runId), run]
        });
      });
      const result = await window.scatter.runViggleImageGeneration({
        projectPath: project.path,
        nodeId,
        tracking,
        prompt,
        referenceImagePaths: references.map(({ attachment }) => attachment.storedPath),
        aspectRatio,
        resolution
      });
      const latest = useScatterStore.getState();
      if (latest.project?.path !== project.path || latest.project?.canvasId !== canvasId || !latest.document) return;
      if (result.runRecord) {
        const reconciled = reconcileViggleRunJournal(latest.document, [result.runRecord]);
        commitCanvasChange({ nodes: reconciled.nodes, edges: reconciled.edges });
      } else if (!result.ok || !result.attachment) {
        const current = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
        const history = current?.data.viggleImageRunHistory || [];
        const cancelled = result.error === "workflow-stopped";
        updateNodeData(nodeId, {
          viggleImageStatus: "error", viggleImageProgressPhase: undefined, viggleImageProgressPercent: undefined,
          viggleImageActiveRunId: undefined, viggleImageError: result.error || "generation-failed",
          viggleImageRunHistory: [...history.filter((run) => run.runId !== runId), {
            ...(history.find((run) => run.runId === runId) || provisionalRun),
            status: cancelled ? "cancelled" : "failed", error: result.error || "generation-failed", updatedAt: new Date().toISOString()
          }]
        });
      }
      if (!result.ok || !result.attachment) {
        const error = result.error || "generation-failed";
        const message = t(`workflow.viggleSwapDemoError.${error}` as "workflow.viggleSwapDemoError.generation-failed");
        setStatus(message);
        setViggleRunFeedback({ tone: "negative", message });
      } else {
        setStatus(t("workflow.viggleImageCompleted"));
        setViggleRunFeedback({ tone: "positive", message: t("workflow.viggleImageCompleted") });
      }
    } catch {
      const current = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
      const history = current?.data.viggleImageRunHistory || [];
      updateNodeData(nodeId, {
        viggleImageStatus: "error", viggleImageProgressPhase: undefined, viggleImageProgressPercent: undefined,
        viggleImageActiveRunId: undefined, viggleImageError: "request-failed",
        viggleImageRunHistory: [...history.filter((run) => run.runId !== runId), {
          ...(history.find((run) => run.runId === runId) || provisionalRun), status: "failed", error: "request-failed", updatedAt: new Date().toISOString()
        }]
      });
      const message = t("workflow.viggleImageFailed");
      setStatus(message);
      setViggleRunFeedback({ tone: "negative", message });
    } finally {
      window.clearTimeout(prepWatchdog);
      unsubscribeProgress();
      generationRunInFlightRef.current.delete(nodeId);
    }
  }, [commitCanvasChange, flushCurrentCanvasSave, project, setStatus, stopViggleImageGeneration, t, updateNodeData]);

  const runViggleSwapDemo = useCallback(async (nodeId: string): Promise<void> => {
    const initial = useScatterStore.getState();
    if (!project || initial.project?.path !== project.path || generationRunInFlightRef.current.has(nodeId)) return;
    const node = initial.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-swap-demo");
    if (!node) return;
    if (hasUnfilledConnectedMediaInput(nodeId, initial.nodes, initial.edges)) {
      setStatus(t("workflow.mediaInputPending"));
      return;
    }
    const stages: ViggleSwapDemoStage[] = ["three-view", "source-frame", "replaced-frame", "animate"];
    const stage = node.data.viggleSwapDemoStage || "three-view";
    const sourceFor = (handleId: string): ScatterNode | undefined => {
      const edge = initial.edges.find((item) => item.target === nodeId && item.targetHandle === handleId);
      return edge ? initial.nodes.find((item) => item.id === edge.source) : undefined;
    };
    const promptFrom = (promptNode: ScatterNode | undefined): string => {
      if (!promptNode) return "";
      if (promptNode.data.nodeKind === "model-call") return promptNode.data.modelOutputText?.trim() || promptNode.data.body?.trim() || "";
      if (promptNode.data.nodeKind === "generic-prompt") return promptNode.data.genericPromptText?.trim() || promptNode.data.body?.trim() || "";
      return promptNode.data.body?.trim() || "";
    };
    const triPromptNode = sourceFor("tri-view-prompt");
    const personPhotoNode = sourceFor("person-photo");
    const keyframePromptNode = sourceFor("keyframe-prompt");
    const sourceVideoNode = sourceFor("source-video");
    const triViewPrompt = promptFrom(triPromptNode);
    const keyframePrompt = promptFrom(keyframePromptNode);
    const animatePrompt = node.data.viggleSwapDemoAnimatePrompt?.trim() || "";
    const personPhoto = personPhotoNode?.data.attachments.find((item) => item.kind === "image");
    const sourceVideo = sourceVideoNode?.data.attachments.find((item) => item.kind === "video");
    const invalidError = !triViewPrompt || !keyframePrompt ? "prompt-required"
      : !personPhoto ? "image-required"
        : !sourceVideo ? "video-required" : null;
    if (invalidError) {
      updateNodeData(nodeId, { viggleSwapDemoStatus: "error", viggleSwapDemoError: invalidError });
      setStatus(t(`workflow.viggleSwapDemoError.${invalidError}` as "workflow.viggleSwapDemoError.request-failed"));
      return;
    }
    const artifacts = node.data.viggleSwapDemoArtifacts || {};
    const attachmentFor = (outputStage: ViggleSwapDemoStage): Attachment | undefined => {
      const outputNodeId = artifacts[outputStage]?.outputNodeId;
      return outputNodeId ? initial.nodes.find((item) => item.id === outputNodeId)?.data.attachments[0] : undefined;
    };
    const threeView = attachmentFor("three-view");
    const sourceFrame = attachmentFor("source-frame");
    const replacedFrame = attachmentFor("replaced-frame");
    if (stage === "replaced-frame" && (!threeView || !sourceFrame)) {
      updateNodeData(nodeId, { viggleSwapDemoStatus: "error", viggleSwapDemoError: "image-required" });
      setStatus(t("workflow.viggleSwapDemoError.image-required"));
      return;
    }
    if (stage === "animate" && !replacedFrame) {
      updateNodeData(nodeId, { viggleSwapDemoStatus: "error", viggleSwapDemoError: "image-required" });
      setStatus(t("workflow.viggleSwapDemoError.image-required"));
      return;
    }
    const prompt = stage === "three-view" ? triViewPrompt : stage === "replaced-frame" ? keyframePrompt : stage === "animate" ? animatePrompt : undefined;
    const request = {
      projectPath: project.path,
      nodeId,
      stage,
      ...(prompt ? { prompt } : {}),
      ...(stage === "three-view" && personPhoto ? { personImagePath: personPhoto.storedPath } : {}),
      ...(sourceVideo ? { sourceVideoPath: sourceVideo.storedPath, sourceVideoDurationMs: sourceVideo.durationMs } : {}),
      ...(stage === "replaced-frame" && threeView && sourceFrame ? {
        threeViewImagePath: threeView.storedPath,
        sourceFramePath: sourceFrame.storedPath,
        sourceFrameWidth: node.data.viggleSwapDemoFrameWidth,
        sourceFrameHeight: node.data.viggleSwapDemoFrameHeight
      } : {}),
      ...(stage === "animate" && replacedFrame ? { replacedFramePath: replacedFrame.storedPath } : {}),
      enhanceMode: node.data.viggleSwapDemoEnhanceMode || "normal",
      watermark: Boolean(node.data.viggleSwapDemoWatermark)
    };
    const generationSnapshot: VideoGenerationSnapshot = {
      provider: "viggle-remake",
      model: stage === "three-view" || stage === "replaced-frame" ? "Viggle Image" : stage === "source-frame" ? "FFmpeg" : "Viggle Remake",
      mode: stage === "three-view" || stage === "replaced-frame" ? "image" : stage === "source-frame" ? "local-extraction" : "remake",
      prompt: prompt || "",
      ...(stage === "three-view" && triPromptNode ? { promptSourceNodeId: triPromptNode.id, promptSourceField: triPromptNode.data.nodeKind === "model-call" ? "modelOutputText" as const : triPromptNode.data.nodeKind === "generic-prompt" && triPromptNode.data.genericPromptText?.trim() ? "genericPromptText" as const : "body" as const } : {}),
      ...(stage === "replaced-frame" && keyframePromptNode ? { promptSourceNodeId: keyframePromptNode.id, promptSourceField: keyframePromptNode.data.nodeKind === "model-call" ? "modelOutputText" as const : keyframePromptNode.data.nodeKind === "generic-prompt" && keyframePromptNode.data.genericPromptText?.trim() ? "genericPromptText" as const : "body" as const } : {}),
      parameters: {
        stage,
        enhanceMode: request.enhanceMode || "normal",
        watermark: Boolean(request.watermark),
        ...(stage === "source-frame" ? { frameTimeSeconds: 0 } : {}),
        ...(typeof sourceVideo?.durationMs === "number" ? { drivingVideoDurationMs: sourceVideo.durationMs } : {})
      },
      references: stage === "three-view" && personPhotoNode && personPhoto
        ? [snapshotGenerationReference(personPhotoNode, personPhoto, "character-image", "人物照片", "三视图角色依据", 0)]
        : stage === "source-frame" && sourceVideoNode && sourceVideo
          ? [snapshotGenerationReference(sourceVideoNode, sourceVideo, "driving-video", "驱动视频", "提取原视频首帧", 0)]
          : stage === "replaced-frame" && threeView && sourceFrame
            ? [
              snapshotGenerationReference(initial.nodes.find((item) => item.id === artifacts["three-view"]?.outputNodeId) || node, threeView, "character-image", "角色三视图", "关键帧换人角色参考", 0),
              snapshotGenerationReference(initial.nodes.find((item) => item.id === artifacts["source-frame"]?.outputNodeId) || node, sourceFrame, "reference-image", "原视频首帧", "保留原视频构图", 1)
            ]
            : stage === "animate" && replacedFrame
              ? [
                snapshotGenerationReference(initial.nodes.find((item) => item.id === artifacts["replaced-frame"]?.outputNodeId) || node, replacedFrame, "character-image", "换人后的首帧", "Animate 角色外观", 0),
                ...(sourceVideoNode && sourceVideo ? [snapshotGenerationReference(sourceVideoNode, sourceVideo, "driving-video", "驱动视频", "动作与镜头驱动", 1)] : [])
              ]
              : [],
      createdAt: new Date().toISOString()
    };
    const outputType = stage === "animate" ? "video-reference" : "image-reference";
    const outputKind = stage === "animate" ? "video" : "image";
    const stageTitleKey = stage === "three-view" ? "workflow.viggleSwapDemoOutput.three-view"
      : stage === "source-frame" ? "workflow.viggleSwapDemoOutput.source-frame"
        : stage === "replaced-frame" ? "workflow.viggleSwapDemoOutput.replaced-frame"
          : "workflow.viggleSwapDemoOutput.animate";
    const outputTitle = t(stageTitleKey as "workflow.viggleSwapDemoOutput.three-view");
    const runId = nanoid();
    const canvasId = project.canvasId || initial.document?.canvasId || "";
    let reservedNodes = [...initial.nodes];
    let reservedEdges = [...initial.edges];
    const stageOutputId = artifacts[stage]?.outputNodeId;
    const connectedOutputs = reservedEdges.filter((edge) => edge.source === nodeId)
      .map((edge) => reservedNodes.find((item) => item.id === edge.target))
      .filter((item): item is ScatterNode => canReceiveMediaOutput(item, outputKind));
    let outputNode = connectedOutputs.find((item) => item.data.attachments.length === 0)
      || reservedNodes.find((item) => item.id === stageOutputId && canReceiveMediaOutput(item, outputKind));
    if (!outputNode) {
      outputNode = createWorkflowNode(outputType, findOpenMediaOutputPositionToRight({
        x: node.position.x + nodeBounds(node).width + TASK_NODE_HORIZONTAL_GAP,
        y: node.position.y
      }, reservedNodes), outputTitle);
      outputNode.selected = false;
      reservedNodes.push(outputNode);
    }
    if (!reservedEdges.some((edge) => edge.source === nodeId && edge.target === outputNode!.id)) {
      reservedEdges.push({ id: nanoid(), source: nodeId, target: outputNode.id });
    }
    const tracking: ViggleRunTracking = {
      runId,
      nodeId,
      projectPath: project.path,
      canvasId,
      kind: "swap-demo",
      outputNodeId: outputNode.id,
      outputNodeSeed: { ...outputNode, selected: false },
      generationSnapshot
    };
    const initialRecord: ViggleSwapDemoStageRecord = {
      runId,
      stage,
      status: "running",
      phase: "preparing",
      ...(prompt ? { prompt } : {}),
      outputNodeId: outputNode.id,
      request: { stage, ...(prompt ? { prompt } : {}), inputs: generationSnapshot.references?.map((reference) => ({ role: reference.role, name: reference.attachment.originalName })) || [], parameters: generationSnapshot.parameters },
      createdAt: generationSnapshot.createdAt
    };
    const priorRecords = node.data.viggleSwapDemoRecords || [];
    reservedNodes = reservedNodes.map((item) => item.id === nodeId ? { ...item, data: {
      ...item.data,
      viggleSwapDemoStatus: "running",
      viggleSwapDemoPhase: "preparing",
      viggleSwapDemoPercent: undefined,
      viggleSwapDemoJobId: undefined,
      viggleSwapDemoError: undefined,
      viggleSwapDemoStopRequested: false,
      viggleActiveRunId: runId,
      viggleSwapDemoRecords: [...priorRecords.filter((record) => record.runId !== runId), initialRecord]
    } } : item);
    commitCanvasChange({ nodes: reservedNodes, edges: reservedEdges });
    generationRunInFlightRef.current.add(nodeId);
    try {
      await flushCurrentCanvasSave();
    } catch {
      generationRunInFlightRef.current.delete(nodeId);
      updateNodeData(nodeId, { viggleSwapDemoStatus: "error", viggleSwapDemoPhase: undefined, viggleSwapDemoError: "request-failed", viggleActiveRunId: undefined });
      setStatus(t("status.saveFailed"));
      return;
    }
    const trackedRequest = { ...request, tracking, runKind: "swap-demo" as const };
    const unsubscribeProgress = window.scatter.onViggleSwapDemoProgress((progress) => {
      if (progress.nodeId !== nodeId || useScatterStore.getState().project?.path !== project.path || useScatterStore.getState().project?.canvasId !== canvasId) return;
      const current = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
      const records = current?.data.viggleSwapDemoRecords || [];
      const previousRecord = records.find((record) => record.runId === runId) || initialRecord;
      const nextRecord: ViggleSwapDemoStageRecord = {
        ...previousRecord,
        status: "running",
        phase: progress.phase,
        ...(progress.serviceStatus ? { serviceStatus: progress.serviceStatus } : {}),
        ...(typeof progress.progress === "number" ? { progress: progress.progress } : {}),
        ...(typeof progress.queuePosition === "number" ? { queuePosition: progress.queuePosition } : {}),
        ...(typeof progress.estimatedWaitSeconds === "number" ? { estimatedWaitSeconds: progress.estimatedWaitSeconds } : {}),
        ...(progress.jobId ? { jobId: progress.jobId } : {}),
        ...(progress.requestSnapshot ? { request: progress.requestSnapshot } : {}),
        ...(progress.responseSnapshot ? { response: progress.responseSnapshot } : {})
      };
      updateNodeData(nodeId, { viggleSwapDemoRecords: [...records.filter((record) => record.runId !== runId), nextRecord] });
      updateNodeData(nodeId, {
        viggleSwapDemoStage: progress.stage,
        viggleSwapDemoPhase: progress.phase,
        viggleSwapDemoJobId: progress.jobId,
        viggleSwapDemoPercent: progress.progress
      });
    });
    try {
      const result = await window.scatter.runViggleSwapDemoStage(trackedRequest);
      const resultAttachment = result.attachment;
      const latest = useScatterStore.getState();
      if (latest.project?.path !== project.path || latest.project?.canvasId !== canvasId) return;
      const latestNode = latest.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-swap-demo");
      if (!latestNode) return;
      if (!result.ok || !resultAttachment) {
        const error = result.error || "generation-failed";
        const durableRecord: ViggleDurableRunRecord = result.runRecord || {
          tracking,
          stage,
          status: error === "workflow-stopped" ? "stopped" : "failed",
          createdAt: generationSnapshot.createdAt,
          updatedAt: new Date().toISOString(),
          ...(result.jobId ? { jobId: result.jobId } : {}),
          ...(result.requestSnapshot ? { request: result.requestSnapshot } : {}),
          responses: result.responseSnapshot ? [{ at: new Date().toISOString(), request: result.requestSnapshot, response: result.responseSnapshot }] : [],
          error
        };
        const reconciled = reconcileViggleRunJournal(latest.document!, [durableRecord]);
        commitCanvasChange({ nodes: reconciled.nodes, edges: reconciled.edges });
        const stopped = error === "workflow-stopped" || latestNode.data.viggleSwapDemoStopRequested;
        if (!stopped) setStatus(t(`workflow.viggleSwapDemoError.${error}` as "workflow.viggleSwapDemoError.request-failed"));
        return;
      }
      const durableRecord: ViggleDurableRunRecord = result.runRecord || {
        tracking,
        stage,
        status: "review",
        createdAt: generationSnapshot.createdAt,
        updatedAt: new Date().toISOString(),
        phase: "saving",
        jobId: result.jobId,
        request: result.requestSnapshot,
        responses: result.responseSnapshot ? [{ at: new Date().toISOString(), request: result.requestSnapshot, response: result.responseSnapshot }] : [],
        attachment: resultAttachment,
        costCredits: result.costCredits,
        width: result.width,
        height: result.height
      };
      const reconciled = reconcileViggleRunJournal(latest.document!, [durableRecord]);
      commitCanvasChange({ nodes: reconciled.nodes, edges: reconciled.edges });
      setStatus(stage === "animate" ? t("workflow.viggleSwapDemoCompleted") : t("workflow.viggleSwapDemoReview"));
    } catch {
      updateNodeData(nodeId, { viggleSwapDemoStatus: "error", viggleSwapDemoPhase: undefined, viggleSwapDemoPercent: undefined, viggleSwapDemoError: "request-failed", viggleSwapDemoStopRequested: false });
      setStatus(t("workflow.viggleSwapDemoError.request-failed"));
    } finally {
      unsubscribeProgress();
      generationRunInFlightRef.current.delete(nodeId);
    }
  }, [commitCanvasChange, flushCurrentCanvasSave, project, setStatus, t, updateNodeData]);

  const runViggleSwapDemo2 = useCallback(async (nodeId: string): Promise<void> => {
    const initial = useScatterStore.getState();
    if (!project || initial.project?.path !== project.path || generationRunInFlightRef.current.has(nodeId)) return;
    if (initial.document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const node = initial.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-swap-demo2");
    if (!node) return;
    if (hasUnfilledConnectedMediaInput(nodeId, initial.nodes, initial.edges)) {
      setStatus(t("workflow.viggleSwapDemo2InputsPending"));
      return;
    }
    const sourceFor = (handle: string): ScatterNode | undefined => {
      const edge = initial.edges.find((item) => item.target === nodeId && item.targetHandle === handle);
      return edge ? initial.nodes.find((item) => item.id === edge.source) : undefined;
    };
    const frameNode = sourceFor("replaced-frame");
    const videoNode = sourceFor("source-video");
    const frame = frameNode?.data.attachments.find((attachment) => attachment.kind === "image");
    const video = videoNode?.data.attachments.find((attachment) => attachment.kind === "video");
    if (!frame || !video) {
      const invalidError = !frame ? "image-required" : "video-required";
      updateNodeData(nodeId, { viggleSwapDemo2Status: "error", viggleSwapDemo2Error: invalidError });
      setStatus(t(`workflow.viggleSwapDemoError.${invalidError}` as "workflow.viggleSwapDemoError.request-failed"));
      return;
    }
    const enhanceMode = node.data.viggleSwapDemo2EnhanceMode || "normal";
    const prompt = node.data.viggleSwapDemo2Prompt?.trim() || "";
    const request = {
      projectPath: project.path,
      nodeId,
      stage: "animate" as const,
      prompt,
      replacedFramePath: frame.storedPath,
      sourceVideoPath: video.storedPath,
      sourceVideoDurationMs: video.durationMs,
      enhanceMode,
      watermark: Boolean(node.data.viggleSwapDemo2Watermark)
    };
    const generationSnapshot: VideoGenerationSnapshot = {
      provider: "viggle-remake",
      model: "Viggle Remake",
      mode: "remake",
      prompt,
      parameters: {
        stage: "animate",
        enhanceMode,
        watermark: Boolean(node.data.viggleSwapDemo2Watermark),
        ...(typeof video.durationMs === "number" ? { drivingVideoDurationMs: video.durationMs } : {})
      },
      references: [
        snapshotGenerationReference(frameNode!, frame, "character-image", t("workflow.viggleSwapDemo2Input.frame"), t("workflow.viggleSwapDemo2Input.frame"), 0),
        snapshotGenerationReference(videoNode!, video, "driving-video", t("workflow.viggleSwapDemo2Input.video"), t("workflow.viggleSwapDemo2Input.video"), 1)
      ],
      createdAt: new Date().toISOString()
    };
    const runId = nanoid();
    const canvasId = project.canvasId || initial.document?.canvasId || "";
    let reservedNodes = [...initial.nodes];
    let reservedEdges = [...initial.edges];
    const connectedOutputs = reservedEdges
      .filter((edge) => edge.source === nodeId && !edge.sourceHandle)
      .map((edge) => reservedNodes.find((item) => item.id === edge.target))
      .filter((item): item is ScatterNode => canReceiveMediaOutput(item, "video"));
    const previousOutput = reservedNodes.find((item) => item.id === node.data.viggleSwapDemo2OutputNodeId && canReceiveMediaOutput(item, "video"));
    let outputNode = connectedOutputs.find((item) => item.data.attachments.length === 0) || previousOutput;
    if (!outputNode) {
      outputNode = createWorkflowNode("video-reference", findOpenMediaOutputPositionToRight({
        x: node.position.x + nodeBounds(node).width + TASK_NODE_HORIZONTAL_GAP,
        y: node.position.y
      }, reservedNodes), t("workflow.viggleSwapDemo2Output"));
      outputNode.selected = false;
      reservedNodes.push(outputNode);
    }
    if (!reservedEdges.some((edge) => edge.source === nodeId && edge.target === outputNode!.id && !edge.sourceHandle)) {
      reservedEdges.push({ id: nanoid(), source: nodeId, target: outputNode.id });
    }
    const tracking: ViggleRunTracking = {
      runId,
      nodeId,
      projectPath: project.path,
      canvasId,
      kind: "swap-demo2",
      outputNodeId: outputNode.id,
      outputNodeSeed: { ...outputNode, selected: false },
      generationSnapshot
    };
    const initialRecord: ViggleSwapDemoStageRecord = {
      runId,
      stage: "animate",
      status: "running",
      phase: "preparing",
      outputNodeId: outputNode.id,
      request: {
        endpoint: "POST /v1/videos",
        mode: "Viggle Remake",
        driving_video: video.originalName,
        character_image: frame.originalName,
        ...(prompt ? { prompt } : {}),
        parameters: generationSnapshot.parameters
      },
      createdAt: generationSnapshot.createdAt
    };
    reservedNodes = reservedNodes.map((item) => item.id === nodeId ? { ...item, data: {
      ...item.data,
      viggleSwapDemo2Status: "running",
      viggleSwapDemo2Phase: "preparing",
      viggleSwapDemo2Percent: undefined,
      viggleSwapDemo2JobId: undefined,
      viggleSwapDemo2Error: undefined,
      viggleSwapDemo2OutputNodeId: outputNode!.id,
      viggleSwapDemo2RequestSnapshot: initialRecord.request,
      viggleSwapDemo2ResponseSnapshot: undefined,
      viggleSwapDemo2Record: initialRecord,
      viggleActiveRunId: runId
    } } : item);
    generationRunInFlightRef.current.add(nodeId);
    commitCanvasChange({ nodes: reservedNodes, edges: reservedEdges });
    try {
      await flushCurrentCanvasSave();
    } catch {
      generationRunInFlightRef.current.delete(nodeId);
      updateNodeData(nodeId, { viggleSwapDemo2Status: "error", viggleSwapDemo2Phase: undefined, viggleSwapDemo2Error: "request-failed", viggleActiveRunId: undefined });
      setStatus(t("status.saveFailed"));
      return;
    }
    const unsubscribeProgress = window.scatter.onViggleSwapDemoProgress((progress) => {
      const current = useScatterStore.getState();
      if (progress.nodeId !== nodeId || current.project?.path !== project.path || current.project?.canvasId !== canvasId) return;
      const currentNode = current.nodes.find((item) => item.id === nodeId);
      const previousRecord = currentNode?.data.viggleSwapDemo2Record || initialRecord;
      const nextRecord: ViggleSwapDemoStageRecord = {
        ...previousRecord,
        status: "running",
        phase: progress.phase,
        ...(progress.serviceStatus ? { serviceStatus: progress.serviceStatus } : {}),
        ...(typeof progress.progress === "number" ? { progress: progress.progress } : {}),
        ...(typeof progress.queuePosition === "number" ? { queuePosition: progress.queuePosition } : {}),
        ...(typeof progress.estimatedWaitSeconds === "number" ? { estimatedWaitSeconds: progress.estimatedWaitSeconds } : {}),
        ...(progress.jobId ? { jobId: progress.jobId } : {}),
        ...(progress.requestSnapshot ? { request: progress.requestSnapshot } : {}),
        ...(progress.responseSnapshot ? {
          response: progress.responseSnapshot,
          responses: [...(previousRecord.responses || []), {
            at: new Date().toISOString(),
            ...(progress.requestSnapshot?.endpoint ? { endpoint: String(progress.requestSnapshot.endpoint) } : {}),
            ...(progress.requestSnapshot ? { request: progress.requestSnapshot } : {}),
            response: progress.responseSnapshot
          }].slice(-20)
        } : {})
      };
      updateNodeData(nodeId, {
        viggleSwapDemo2Phase: progress.phase,
        viggleSwapDemo2JobId: progress.jobId,
        viggleSwapDemo2Percent: progress.progress,
        viggleSwapDemo2RequestSnapshot: progress.requestSnapshot || previousRecord.request,
        viggleSwapDemo2ResponseSnapshot: progress.responseSnapshot || previousRecord.response,
        viggleSwapDemo2Record: nextRecord
      });
    });
    try {
      const result = await window.scatter.runViggleSwapDemoStage({ ...request, tracking, runKind: "swap-demo2" });
      const latest = useScatterStore.getState();
      if (latest.project?.path !== project.path || latest.project?.canvasId !== canvasId || !latest.document) return;
      const latestNode = latest.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-swap-demo2");
      if (!latestNode) return;
      const requestSnapshot = result.requestSnapshot || {
        endpoint: "POST /v1/videos",
        mode: "Viggle Remake",
        driving_video: video.originalName,
        character_image: frame.originalName,
        ...(prompt ? { prompt } : {}),
        enhance_mode: enhanceMode
      };
      const error = result.error || (!result.ok || !result.attachment ? "generation-failed" : undefined);
      const durableRecord: ViggleDurableRunRecord = result.runRecord || {
        tracking,
        stage: "animate",
        status: error ? error === "workflow-stopped" ? "stopped" : "failed" : "completed",
        createdAt: generationSnapshot.createdAt,
        updatedAt: new Date().toISOString(),
        ...(result.jobId ? { jobId: result.jobId } : {}),
        request: result.requestSnapshot || requestSnapshot,
        responses: result.responseSnapshot ? [{ at: new Date().toISOString(), request: result.requestSnapshot || requestSnapshot, response: result.responseSnapshot }] : [],
        ...(result.attachment ? { attachment: result.attachment } : {}),
        ...(typeof result.costCredits === "number" ? { costCredits: result.costCredits } : {}),
        ...(error ? { error } : {})
      };
      const reconciled = reconcileViggleRunJournal(latest.document, [durableRecord]);
      commitCanvasChange({ nodes: reconciled.nodes, edges: reconciled.edges });
      if (error) setStatus(t(`workflow.viggleSwapDemoError.${error}` as "workflow.viggleSwapDemoError.request-failed"));
      else setStatus(t("workflow.viggleSwapDemo2Completed"));
    } catch {
      const latest = useScatterStore.getState();
      if (latest.project?.path === project.path && latest.project?.canvasId === canvasId) {
        updateNodeData(nodeId, {
          viggleSwapDemo2Status: "running",
          viggleSwapDemo2Phase: undefined,
          viggleSwapDemo2Error: "request-failed"
        });
        setStatus(t("workflow.viggleSwapDemo2Running"));
      }
    } finally {
      unsubscribeProgress();
      generationRunInFlightRef.current.delete(nodeId);
    }
  }, [commitCanvasChange, flushCurrentCanvasSave, project, setStatus, t, updateNodeData]);

  const stopViggleSwapDemo = useCallback((nodeId: string): void => {
    const state = useScatterStore.getState();
    const node = state.nodes.find((item) => item.id === nodeId && item.data.nodeKind === "viggle-swap-demo");
    if (!project || state.project?.path !== project.path || !node) return;
    if (generationRunInFlightRef.current.has(nodeId)) {
      void window.scatter.requestStopViggleSwapDemo({ projectPath: project.path, nodeId });
      updateNodeData(nodeId, { viggleSwapDemoStopRequested: true });
      return;
    }
    if (node.data.viggleSwapDemoStatus !== "completed") updateNodeData(nodeId, { viggleSwapDemoStatus: "stopped", viggleSwapDemoStopRequested: false });
    setStatus(t("workflow.viggleSwapDemoStopped"));
  }, [project, setStatus, t, updateNodeData]);

  const restoreAndRetryGeneration = useCallback(async (resultNodeId: string): Promise<void> => {
    const state = useScatterStore.getState();
    if (!project || state.project?.path !== project.path) return;
    const resultNode = state.nodes.find((node) => node.id === resultNodeId);
    const snapshot = resultNode?.data.generationSnapshot;
    if (!resultNode || !snapshot) {
      setStatus(t("workflow.generationRecordUnavailable"));
      return;
    }
    const generationNodeId = snapshot.provider === "pixverse-cli"
      ? resultNode.data.pixverseGenerationNodeId
      : resultNode.data.viggleGenerationNodeId;
    const generationNode = generationNodeId ? state.nodes.find((node) => node.id === generationNodeId) : undefined;
    if (!generationNode) {
      setStatus(t("workflow.generationRetrySourceMissing"));
      return;
    }

    const incoming = state.edges.filter((edge) => edge.target === generationNode.id);
    const refs = snapshot.references ?? [];
    const restoredReferences: Array<{ sourceId: string; attachment: Attachment; reference: VideoGenerationReferenceSnapshot }> = [];
    for (const reference of refs) {
      const sourceId = reference.sourceNodeId
        || state.nodes.find((node) => node.data.title === reference.sourceTitle
          && node.data.attachments.some((item) => item.id === reference.attachment.id))?.id;
      const sourceNode = sourceId ? state.nodes.find((node) => node.id === sourceId) : undefined;
      const storedAttachment = reference.attachment.storedPath && reference.attachment.relativePath
        ? reference.attachment
        : sourceNode?.data.attachments.find((item) => item.id === reference.attachment.id);
      if (!sourceNode || !storedAttachment || (storedAttachment.kind !== "image" && storedAttachment.kind !== "video") || (sourceNode.data.nodeKind !== "image-reference"
        && sourceNode.data.nodeKind !== "video-reference" && sourceNode.data.nodeKind !== "media-reference")) {
        setStatus(t("workflow.generationRetryMaterialsUnavailable"));
        return;
      }
      restoredReferences.push({ sourceId: sourceNode.id, attachment: { ...storedAttachment }, reference });
    }

    const isViggleImageNode = generationNode.data.nodeKind === "viggle-image-generation";
    const promptSourceId = snapshot.promptSourceNodeId
      || incoming.filter((edge) => !isViggleImageNode || edge.targetHandle === "prompt").map((edge) => state.nodes.find((node) => node.id === edge.source))
        .find((node) => node && (node.data.nodeKind === "task" || node.data.nodeKind === "generic-prompt" || node.data.nodeKind === "model-call" || node.data.nodeKind === "text-output"))?.id;
    const promptSource = promptSourceId ? state.nodes.find((node) => node.id === promptSourceId) : undefined;
    const promptSourceIsValid = Boolean(promptSource && (promptSource.data.nodeKind === "task" || promptSource.data.nodeKind === "generic-prompt" || promptSource.data.nodeKind === "model-call" || promptSource.data.nodeKind === "text-output" || !promptSource.data.nodeKind));
    if (isViggleImageNode && promptSourceId && !promptSourceIsValid) {
      setStatus(t("workflow.generationRetryPromptUnavailable"));
      return;
    }
    if (!isViggleImageNode && !promptSourceIsValid) {
      setStatus(t("workflow.generationRetryPromptUnavailable"));
      return;
    }
    const promptField = snapshot.promptSourceField
      || (promptSource?.data.nodeKind === "model-call" ? "modelOutputText"
        : promptSource?.data.nodeKind === "generic-prompt" && promptSource.data.genericPromptText ? "genericPromptText" : isViggleImageNode && !promptSource ? "viggleImagePrompt" : "body");

    if (isViggleImageNode) {
      const attachmentsBySource = new Map<string, Attachment[]>();
      for (const { sourceId, attachment } of restoredReferences) {
        const attachments = attachmentsBySource.get(sourceId) || [];
        if (!attachments.some((item) => item.id === attachment.id)) attachments.push(attachment);
        attachmentsBySource.set(sourceId, attachments);
      }
      const imageSourceIds = [...new Set(restoredReferences.map(({ sourceId }) => sourceId))];
      const nextNodes = state.nodes.map((item): ScatterNode => {
        const restoredAttachments = attachmentsBySource.get(item.id);
        if (restoredAttachments) return { ...item, data: { ...item.data, attachments: restoredAttachments, mediaKind: "image" } };
        if (promptSource && item.id === promptSource.id) return { ...item, data: { ...item.data, [promptField]: snapshot.prompt } };
        if (item.id !== generationNode.id) return item;
        const ratio = String(snapshot.parameters.aspect_ratio || "1:1");
        const resolution = snapshot.parameters.resolution === "2K" ? "2K" : "1K";
        return { ...item, data: {
          ...item.data,
          viggleImagePrompt: snapshot.prompt,
          viggleImageAspectRatio: (["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"].includes(ratio) ? ratio : "1:1") as ScatterNodeData["viggleImageAspectRatio"],
          viggleImageResolution: resolution,
          viggleImageStatus: "idle",
          viggleImageProgressPhase: undefined,
          viggleImageActiveRunId: undefined,
          viggleImageError: undefined
        } };
      });
      const nextEdges = [
        ...state.edges.filter((edge) => edge.target !== generationNode.id),
        ...(promptSource ? [{ id: nanoid(), source: promptSource.id, target: generationNode.id, targetHandle: "prompt" }] : []),
        ...imageSourceIds.map((sourceId) => ({ id: nanoid(), source: sourceId, target: generationNode.id, targetHandle: "reference-image" }))
      ];
      commitCanvasChange({ nodes: normalizeReferenceNodes(nextNodes, nextEdges), edges: nextEdges });
      setStatus(t("workflow.generationRetryRestored"));
      await runWithGenerationHistoryRef.current(generationNode.id, () => runViggleImageGeneration(generationNode.id));
      return;
    }
    if (!promptSource) {
      setStatus(t("workflow.generationRetryPromptUnavailable"));
      return;
    }

    const attachmentsBySource = new Map<string, Attachment[]>();
    const restoredAssignments: NonNullable<ScatterNode["data"]["referenceAssignments"]> = {};
    const orderedSourceIds: string[] = [];
    for (const { sourceId, attachment, reference } of restoredReferences) {
      const list = attachmentsBySource.get(sourceId) ?? [];
      if (!list.some((item) => item.id === attachment.id)) list.push(attachment);
      attachmentsBySource.set(sourceId, list);
      if (!orderedSourceIds.includes(sourceId)) orderedSourceIds.push(sourceId);
      restoredAssignments[sourceId] = {
        kind: attachment.kind === "image" ? "image" : "video",
        alias: reference.alias || "",
        purpose: reference.purpose || "",
        order: reference.order ?? orderedSourceIds.indexOf(sourceId)
      };
    }

    const nextNodes: ScatterNode[] = state.nodes.map((node): ScatterNode => {
      const restoredAttachments = attachmentsBySource.get(node.id);
      if (restoredAttachments) return { ...node, data: { ...node.data, attachments: restoredAttachments, mediaKind: (restoredAttachments[0]?.kind === "image" ? "image" : "video") as "image" | "video" } };
      if (node.id === promptSource.id) return { ...node, data: { ...node.data, [promptField]: snapshot.prompt } };
      if (node.id !== generationNode.id) return node;
      if (snapshot.provider === "pixverse-cli") {
        const mode: "image" | "video" = snapshot.mode === "image" ? "image" : "video";
        const videoMethod: "reference" | "create" = snapshot.mode === "reference" ? "reference" : "create";
        return { ...node, data: {
          ...node.data,
          pixverseMode: mode,
          pixverseVideoMethod: videoMethod,
          pixverseModel: snapshot.model || "",
          pixverseSettings: { ...snapshot.parameters },
          referenceAssignments: restoredAssignments,
          pixverseStatus: "idle" as const,
          pixverseError: undefined
        } };
      }
      return { ...node, data: {
        ...node.data,
        viggleEnhanceMode: snapshot.parameters.enhanceMode === "normal" || snapshot.parameters.enhanceMode === "agent" ? snapshot.parameters.enhanceMode : "planner",
        viggleWatermark: Boolean(snapshot.parameters.watermark),
        referenceAssignments: restoredAssignments,
        viggleStatus: "idle" as const,
        viggleError: undefined
      } };
    });
    const restoredInputIds = [...new Set([promptSource.id, ...orderedSourceIds])];
    const nextEdges = [
      ...state.edges.filter((edge) => edge.target !== generationNode.id),
      ...restoredInputIds.map((sourceId) => ({ id: nanoid(), source: sourceId, target: generationNode.id }))
    ];
    commitCanvasChange({ nodes: normalizeReferenceNodes(nextNodes, nextEdges), edges: nextEdges });
    setStatus(t("workflow.generationRetryRestored"));
    if (snapshot.provider === "pixverse-cli") await runWithGenerationHistoryRef.current(generationNode.id, () => runPixverseGeneration(generationNode.id));
    else await runWithGenerationHistoryRef.current(generationNode.id, () => runViggleRemake(generationNode.id));
  }, [commitCanvasChange, normalizeReferenceNodes, project, runPixverseGeneration, runViggleImageGeneration, runViggleRemake, setStatus, t]);

  const restoreGenerationRunConfiguration = useCallback((run: GenerationRunRecord): boolean => {
    const state = useScatterStore.getState();
    if (!project || state.project?.path !== project.path) return false;
    const generationNode = state.nodes.find((node) => node.id === run.nodeId);
    if (!generationNode) {
      setStatus(t("history.runSourceDeleted"));
      return false;
    }
    const snapshot = run.generationSnapshot;
    const incoming = state.edges.filter((edge) => edge.target === generationNode.id);
    const promptSourceId = snapshot?.promptSourceNodeId
      || incoming.map((edge) => state.nodes.find((node) => node.id === edge.source))
        .find((node) => node && ["task", "generic-prompt", "model-call", "text-output"].includes(node.data.nodeKind || "task"))?.id;
    const promptSource = promptSourceId ? state.nodes.find((node) => node.id === promptSourceId) : undefined;
    const promptField = snapshot?.promptSourceField
      || (promptSource?.data.nodeKind === "model-call" ? "modelOutputText"
        : promptSource?.data.nodeKind === "generic-prompt" ? "genericPromptText" : "body");
    const referenceSources: Array<{ source: ScatterNode; attachment: Attachment; reference: VideoGenerationReferenceSnapshot }> = [];
    for (const reference of snapshot?.references || []) {
      const source = (reference.sourceNodeId && state.nodes.find((node) => node.id === reference.sourceNodeId))
        || state.nodes.find((node) => node.data.title === reference.sourceTitle
          && node.data.attachments.some((attachment) => attachment.id === reference.attachment.id));
      if (!source || !["media-reference", "image-reference", "video-reference", "audio-reference"].includes(source.data.nodeKind || "")) {
        setStatus(t("workflow.generationRetryMaterialsUnavailable"));
        return false;
      }
      referenceSources.push({ source, attachment: { ...reference.attachment }, reference });
    }
    if ((snapshot?.provider === "pixverse-cli" || snapshot?.promptSourceNodeId) && !promptSource) {
      setStatus(t("workflow.generationRetryPromptUnavailable"));
      return false;
    }

    const attachmentsBySource = new Map<string, Attachment[]>();
    const assignments: NonNullable<ScatterNode["data"]["referenceAssignments"]> = {};
    for (const { source, attachment, reference } of referenceSources) {
      const attachments = attachmentsBySource.get(source.id) || [...source.data.attachments];
      if (!attachments.some((item) => item.id === attachment.id)) attachments.push(attachment);
      attachmentsBySource.set(source.id, attachments);
      assignments[source.id] = {
        kind: attachment.kind === "image" ? "image" : "video",
        alias: reference.alias || "",
        purpose: reference.purpose || "",
        order: reference.order ?? Object.keys(assignments).length
      };
    }
    const genericConfig: Partial<ScatterNodeData> = {};
    for (const [key, value] of Object.entries(run.parameters)) {
      if (key !== "submitted" && key in generationNode.data) (genericConfig as Record<string, unknown>)[key] = value;
    }
    const nextNodes = state.nodes.map((node): ScatterNode => {
      const restoredAttachments = attachmentsBySource.get(node.id);
      if (restoredAttachments) return { ...node, data: { ...node.data, attachments: restoredAttachments } };
      if (promptSource && node.id === promptSource.id) return { ...node, data: { ...node.data, [promptField]: snapshot?.prompt || run.prompt || "" } };
      if (node.id !== generationNode.id) return node;
      const base = { ...node.data, ...genericConfig };
      if (snapshot?.provider === "pixverse-cli") return { ...node, data: {
        ...base,
        pixverseMode: snapshot.mode === "image" ? "image" as const : "video" as const,
        pixverseVideoMethod: snapshot.mode === "reference" ? "reference" as const : "create" as const,
        pixverseModel: snapshot.model || "",
        pixverseSettings: { ...snapshot.parameters },
        referenceAssignments: assignments,
        pixverseStatus: "idle",
        pixverseError: undefined
      } };
      if (snapshot?.provider === "viggle-image") return { ...node, data: {
        ...base,
        viggleImagePrompt: snapshot.prompt,
        viggleImageAspectRatio: snapshot.parameters.aspect_ratio === "16:9" || snapshot.parameters.aspect_ratio === "9:16" || snapshot.parameters.aspect_ratio === "4:3" || snapshot.parameters.aspect_ratio === "3:4" || snapshot.parameters.aspect_ratio === "3:2" || snapshot.parameters.aspect_ratio === "2:3" ? snapshot.parameters.aspect_ratio : "1:1",
        viggleImageResolution: snapshot.parameters.resolution === "2K" ? "2K" : "1K",
        referenceAssignments: assignments,
        viggleImageStatus: "idle",
        viggleImageError: undefined
      } };
      if (snapshot?.provider === "viggle-remake") return { ...node, data: {
        ...base,
        vigglePrompt: snapshot.prompt,
        viggleEnhanceMode: snapshot.parameters.enhanceMode === "normal" || snapshot.parameters.enhanceMode === "agent" ? snapshot.parameters.enhanceMode : "planner",
        viggleWatermark: Boolean(snapshot.parameters.watermark),
        referenceAssignments: assignments,
        viggleStatus: "idle",
        viggleError: undefined
      } };
      return { ...node, data: { ...base, ...(run.prompt && node.data.nodeKind === "task" ? { body: run.prompt } : {}) } };
    });
    const incomingEdges: ScatterEdge[] = [];
    if (promptSource && snapshot?.provider === "viggle-image") incomingEdges.push({ id: nanoid(), source: promptSource.id, target: generationNode.id, targetHandle: "prompt" });
    else if (promptSource) incomingEdges.push({ id: nanoid(), source: promptSource.id, target: generationNode.id });
    const uniqueReferences = [...new Map(referenceSources.map((entry) => [`${entry.source.id}:${entry.reference.role}`, entry])).values()];
    for (const { source } of uniqueReferences) {
      incomingEdges.push({ id: nanoid(), source: source.id, target: generationNode.id,
        ...(snapshot?.provider === "viggle-image" ? { targetHandle: "reference-image" } : {}) });
    }
    const nextEdges = [...state.edges.filter((edge) => edge.target !== generationNode.id), ...incomingEdges];
    commitCanvasChange({ nodes: normalizeReferenceNodes(nextNodes, nextEdges), edges: nextEdges });
    setStatus(t("history.runConfigRestored"));
    return true;
  }, [commitCanvasChange, normalizeReferenceNodes, project, setStatus, t]);

  const restoreAndRerunGenerationRun = useCallback(async (run: GenerationRunRecord): Promise<void> => {
    if (!restoreGenerationRunConfiguration(run)) return;
    const node = useScatterStore.getState().nodes.find((item) => item.id === run.nodeId);
    if (!node) return;
    const operation = node.data.nodeKind && isPixverseGenerationKind(node.data.nodeKind) ? () => runPixverseGeneration(node.id)
      : node.data.nodeKind === "viggle-image-generation" ? () => runViggleImageGeneration(node.id)
        : node.data.nodeKind === "viggle-remake" ? () => runViggleRemake(node.id)
          : node.data.nodeKind === "viggle-swap-demo" ? () => runViggleSwapDemo(node.id)
            : node.data.nodeKind === "viggle-swap-demo2" ? () => runViggleSwapDemo2(node.id)
              : node.data.nodeKind === "depth-conversion" ? () => runDepthConversion(node.id)
                : node.data.nodeKind === "video-processing" ? () => runVideoProcessing(node.id)
                  : node.data.nodeKind === "video-first-frame-replace" ? () => runVideoFirstFrameReplace(node.id)
                    : node.data.nodeKind === "audio-extract" ? () => runAudioExtraction(node.id)
                      : node.data.nodeKind === "replication-analysis" || node.data.nodeKind === "replication-comparison" ? () => runReplicationNode(node.id)
                        : node.data.nodeKind === "model-call" ? () => runModelCallNode(node.id)
                          : node.data.nodeKind === "generic-prompt" ? () => runPromptNode(node.id)
                            : node.data.nodeKind === "task" ? () => runNode(node.id, "node")
                              : null;
    if (operation) await runWithGenerationHistoryRef.current(node.id, operation);
  }, [restoreGenerationRunConfiguration, runAudioExtraction, runDepthConversion, runModelCallNode, runNode, runPixverseGeneration, runPromptNode, runReplicationNode, runVideoFirstFrameReplace, runVideoProcessing, runViggleImageGeneration, runViggleRemake, runViggleSwapDemo, runViggleSwapDemo2]);

  const deleteGenerationRun = useCallback(async (run: GenerationRunRecord): Promise<void> => {
    if (project) await window.scatter.deleteGenerationRunRecord(project.path, run.runId);
    const state = useScatterStore.getState();
    const node = state.nodes.find((item) => item.data.generationRunHistory?.some((entry) => entry.runId === run.runId))
      || state.nodes.find((item) => item.id === run.nodeId);
    if (!node) return;
    updateNodeData(node.id, { generationRunHistory: (node.data.generationRunHistory || []).filter((item) => item.runId !== run.runId) });
  }, [project, updateNodeData]);

  const duplicateNode = useCallback(
    (nodeId: string) => {
      const source = nodes.find((node) => node.id === nodeId);
      if (!source) return;
      const preferredPosition = {
        x: source.position.x + nodeBounds(source).width + 48,
        y: source.position.y
      };
      const duplicate: ScatterNode = {
        ...duplicateNodeAt(source, preferredPosition),
        data: {
          ...source.data,
          attachments: source.data.attachments.map((attachment) => ({ ...attachment })),
          title: defaultTaskTitle(nodes, t),
          ...(source.data.nodeKind === "generic-prompt" ? {
            genericPromptStatus: source.data.genericPromptText?.trim() ? "ready" as const : "idle" as const,
            genericPromptError: undefined
          } : {}),
          ...(isPixverseGenerationKind(source.data.nodeKind) ? {
            pixverseStatus: "idle" as const,
            pixverseError: undefined,
            pixverseOutputNodeId: undefined
          } : {}),
          ...(source.data.nodeKind === "viggle-remake" ? {
            viggleStatus: "idle" as const,
            viggleError: undefined,
            viggleJobId: undefined,
            viggleOutputNodeId: undefined
          } : {})
        }
      };
      commitCanvasChange({ nodes: [...nodes.map((node) => ({ ...node, selected: false })), duplicate] });
      setSelectedNodeId(duplicate.id);
    },
    [commitCanvasChange, nodes, setSelectedNodeId, t]
  );

  const removeAttachment = useCallback((nodeId: string, attachmentId: string) => {
    const sourceNode = nodes.find((node) => node.id === nodeId);
    const removedAttachment = sourceNode?.data.attachments.find((attachment) => attachment.id === attachmentId);
    removeAttachmentFromStore(nodeId, attachmentId);
    if (!removedAttachment) return;

    const remainingNodes = nodes.map((node) => node.id === nodeId
      ? { ...node, data: { ...node.data, attachments: node.data.attachments.filter((attachment) => attachment.id !== attachmentId) } }
      : node);
    setModelLibrary((current) => {
      const next = pruneSavedMediaForRemovedAttachments(current, [removedAttachment], remainingNodes);
      return next.length === current.length ? current : next;
    });
  }, [nodes, removeAttachmentFromStore, setModelLibrary]);

  const deleteNode = useCallback(
    (nodeId: string) => {
      const removedNode = nodes.find((node) => node.id === nodeId);
      const nextNodes0 = nodes.filter((node) => node.id !== nodeId);
      const nextEdges = edgesForExistingNodes(edges, nextNodes0);
      const nextNodes = normalizeReferenceNodes(nextNodes0, nextEdges);
      if (removedNode) {
        setModelLibrary((current) => {
          const next = pruneSavedMediaForRemovedAttachments(current, removedNode.data.attachments, nextNodes0);
          return next.length === current.length ? current : next;
        });
      }
      clearConnectionHoverTarget();
      commitCanvasChange({
        nodes: nextNodes,
        edges: nextEdges
      });
      setSelectedEdgeIds((current) => current.filter((edgeId) => nextEdges.some((edge) => edge.id === edgeId)));
      if (selectedNodeId === nodeId) {
        setSelectedNodeId(null);
      }
    },
    [clearConnectionHoverTarget, commitCanvasChange, edges, nodes, normalizeReferenceNodes, selectedNodeId, setModelLibrary, setSelectedNodeId]
  );


  const restoreHistoryVersionById = useCallback(async (versionId: string): Promise<void> => {
    if (!project) return;
    const identity = projectCanvasIdentity(project);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    saveFirstChangeAtRef.current = null;
    let document: ScatterDocument;
    try {
      document = await window.scatter.restoreHistoryVersion(project.path, versionId, project.canvasId);
    } catch (error) {
      const snapshot = latestDocumentSnapshotRef.current;
      if (snapshot?.identity === identity) {
        const currentDocument = toDocument(
          snapshot.projectName,
          snapshot.nodes,
          snapshot.edges,
          snapshot.groups,
          snapshot.executionMode,
          snapshot.modelLibrary,
          snapshot.project.canvasId,
          snapshot.viewport
        );
        const documentKey = documentContentKeyFromDocument(currentDocument);
        if (documentKey !== lastSavedDocumentKeyRef.current) {
          void saveDocumentSnapshot(snapshot.project, currentDocument, documentKey);
        }
      }
      throw error;
    }
    historyPreviewRequestRef.current += 1;
    historyPreviewCanvasIdentityRef.current = null;
    setHistoryPreview(null);
    setHistoryPreviewViewport(null);
    lastSavedDocumentKeyRef.current = documentContentKey(document.projectName, document.nodes, document.edges, document.groups ?? [], document.executionMode, document.modelLibrary ?? [], document.canvasId, document.viewport);
    setModelLibrary(document.modelLibrary ?? []);
    setCanvasViewport(document.viewport);
    setViewportZoom(document.viewport.zoom);
    setProjectDocument(project, { ...document, nodes: normalizeReferenceNodes(document.nodes, document.edges) });
    window.requestAnimationFrame(() => {
      void flowInstanceRef.current?.setViewport(document.viewport, { duration: 0 });
    });
    setStatus(t("history.restored"));
  }, [normalizeReferenceNodes, project, saveDocumentSnapshot, setProjectDocument, setStatus, t]);

  const closeHistoryPreview = useCallback((): void => {
    historyPreviewRequestRef.current += 1;
    historyPreviewCanvasIdentityRef.current = null;
    setHistoryPreview(null);
    setHistoryPreviewViewport(null);
    setViewportZoom(canvasViewportRef.current.zoom);
    window.requestAnimationFrame(() => {
      void flowInstanceRef.current?.setViewport(canvasViewportRef.current, { duration: 0 });
    });
  }, []);

  const previewHistoryVersionById = useCallback(async (versionId: string): Promise<void> => {
    if (!project) return;
    const requestId = ++historyPreviewRequestRef.current;
    const version = await window.scatter.getHistoryVersion(project.path, versionId, project.canvasId);
    if (requestId !== historyPreviewRequestRef.current) return;
    historyPreviewCanvasIdentityRef.current = `${project.path}\u0000${project.canvasId ?? ""}`;
    setCanvasTitleEditing(false);
    setSelectedNodeId(null);
    setSelectedEdgeIds([]);
    setSelectedGroupIds([]);
    setDrawer(null);
    clearConnectionHoverTarget();
    setHistoryPreview(version);
    setHistoryPreviewViewport(version.document.viewport);
    setViewportZoom(version.document.viewport.zoom);
    window.requestAnimationFrame(() => {
      if (requestId === historyPreviewRequestRef.current) {
        void flowInstanceRef.current?.setViewport(version.document.viewport, { duration: 0 });
      }
    });
  }, [clearConnectionHoverTarget, project, setDrawer, setSelectedNodeId]);

  const restorePreviewedHistoryVersion = useCallback(async (): Promise<void> => {
    if (!historyPreview) return;
    if (!window.confirm(t("history.restoreConfirm"))) return;
    try {
      await restoreHistoryVersionById(historyPreview.id);
      setHistoryOpen(false);
    } catch {
      setStatus(t("history.restoreFailed"));
    }
  }, [historyPreview, restoreHistoryVersionById, setStatus, t]);

  const handleHistoryOpenChange = useCallback((open: boolean): void => {
    setHistoryOpen(open);
    if (!open) closeHistoryPreview();
  }, [closeHistoryPreview]);

  const currentCanvasIdentity = project ? `${project.path}\u0000${project.canvasId ?? ""}` : null;
  useEffect(() => {
    if (historyPreview && (activeView !== "canvas" || historyPreviewCanvasIdentityRef.current !== currentCanvasIdentity)) {
      closeHistoryPreview();
      if (activeView !== "canvas") setHistoryOpen(false);
    }
  }, [activeView, closeHistoryPreview, currentCanvasIdentity, historyPreview]);

  const createNamedHistoryVersion = useCallback(async (label: string): Promise<void> => {
    if (!project) return;
    const document = toDocument(
      project.canvasName || project.name,
      nodes,
      edges,
      groups,
      scatterDocument?.executionMode,
      modelLibrary,
      project.canvasId,
      canvasViewport
    );
    await window.scatter.createNamedHistoryVersion(project.path, document, label);
    setHistoryRefreshKey((current) => current + 1);
    setStatus(t("history.versionSaved"));
  }, [canvasViewport, edges, groups, modelLibrary, nodes, project, scatterDocument?.executionMode, setStatus, t]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || !event.altKey || event.key.toLowerCase() !== "s") return;
      if (!project || !isCanvasView || isEditableTarget(event.target)) return;
      event.preventDefault();
      setHistoryOpen(true);
      void createNamedHistoryVersion(t("history.manualDefaultLabel"));
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [createNamedHistoryVersion, isCanvasView, project, t]);

  const applyVigglePreset = useCallback((settings: VigglePresetSettings): void => {
    const targetId = presetsNodeId || selectedNodeId;
    if (!targetId) return;
    updateNodeData(targetId, { viggleEnhanceMode: settings.enhanceMode, vigglePrompt: settings.prompt, viggleWatermark: settings.watermark, viggleStatus: "idle", viggleError: undefined });
    setStatus(t("presets.applied"));
  }, [presetsNodeId, selectedNodeId, setStatus, t, updateNodeData]);

  const applyVigglePresetNew = useCallback((settings: VigglePresetSettings): void => {
    if (!project || !isCanvasView) return;
    const position = findOpenPositionNear(getVisibleCanvasCenterPosition(), nodes);
    const node = createWorkflowNode("viggle-remake", position, t("workflow.viggleRemakeNode"));
    node.data.viggleEnhanceMode = settings.enhanceMode;
    node.data.vigglePrompt = settings.prompt;
    node.data.viggleWatermark = settings.watermark;
    commitCanvasChange({ nodes: [...nodes.map((item) => ({ ...item, selected: false })), { ...node, selected: true }] });
    setSelectedNodeId(node.id);
    setStatus(t("presets.applied"));
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, isCanvasView, nodes, project, setSelectedNodeId, setStatus, t]);

  const pickMediaNodeForSelected = useCallback((mediaNodeId: string): void => {
    const isViggleImageNode = selectedNode?.data.nodeKind === "viggle-image-generation";
    if (!selectedNode || (!isViggleImageNode && selectedNode.data.nodeKind !== "viggle-remake" && !isPixverseGenerationKind(selectedNode.data.nodeKind))) return;
    const sourceNode = nodes.find((node) => node.id === mediaNodeId);
    const sourceMediaKind = mediaKindOf(sourceNode);
    if (!sourceNode || !sourceMediaKind) return;
    if (isViggleImageNode && sourceMediaKind !== "image") {
      setStatus(t("picker.notCompatible"));
      return;
    }
    const targetHandle = isViggleImageNode ? "reference-image" : undefined;
    if (edges.some((edge) => edge.source === mediaNodeId && edge.target === selectedNode.id && edge.targetHandle === targetHandle)) {
      setStatus(t("picker.alreadyConnected"));
      return;
    }

    let baseEdges = edges;
    if (selectedNode.data.nodeKind === "viggle-remake") {
      if (isTargetMediaNode(sourceNode, nodes, edges)) {
        setStatus(t("picker.targetUnavailable"));
        return;
      }
      if (sourceMediaKind === "image") {
        const characterCount = edges.filter((edge) => edge.target === selectedNode.id
          && !edge.targetHandle
          && mediaKindOf(nodes.find((node) => node.id === edge.source)) === "image").length;
        if (characterCount >= 10) {
          setStatus(t("workflow.viggleTooManyCharacters"));
          return;
        }
      } else {
        baseEdges = edges.filter((edge) => !(edge.target === selectedNode.id
          && !edge.targetHandle
          && mediaKindOf(nodes.find((node) => node.id === edge.source)) === "video"));
      }
    } else if (isViggleImageNode) {
      const existingImageCount = edges
        .filter((edge) => edge.target === selectedNode.id && edge.targetHandle === "reference-image")
        .flatMap((edge) => nodes.find((node) => node.id === edge.source)?.data.attachments || [])
        .filter((attachment) => mediaKindOfAttachment(attachment) === "image").length;
      const addedImageCount = sourceNode.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "image").length;
      if (existingImageCount + addedImageCount > 8) {
        setStatus(t("workflow.viggleSwapDemoError.too-many-images"));
        return;
      }
    }

    const connection = { source: mediaNodeId, target: selectedNode.id, ...(targetHandle ? { targetHandle } : {}) };
    if (!isConnectionAllowed(connection, baseEdges, nodes)) {
      setStatus(t("picker.notCompatible"));
      return;
    }
    const nextEdges = [...baseEdges, { id: nanoid(), ...connection }];
    commitCanvasChange({ nodes: normalizeReferenceNodes(nodes, nextEdges), edges: nextEdges });
    setStatus(t("picker.picked"));
  }, [commitCanvasChange, edges, nodes, normalizeReferenceNodes, selectedNode, setStatus, t]);

  const getEagleBridgeStatus = useCallback(() => window.scatter.getEagleBridgeStatus(), []);
  const openEagleSelection = useCallback(() => window.scatter.openEagleSelection(), []);
  const importEagleSelectionForSelectedNode = useCallback(async (): Promise<void> => {
    const isViggleImageNode = selectedNode?.data.nodeKind === "viggle-image-generation";
    if (!project || !selectedNode || (!isViggleImageNode && selectedNode.data.nodeKind !== "viggle-remake" && !isPixverseGenerationKind(selectedNode.data.nodeKind))) {
      throw new Error(t("picker.eagleNoTarget"));
    }

    const attachments = await window.scatter.importEagleSelectedAssets(project.path);
    let nextNodes = [...nodes];
    let nextEdges = [...edges];
    let importedCount = 0;
    let skippedCount = 0;
    let importedVideo = false;

    for (const attachment of attachments) {
      if (attachment.kind !== "image" && attachment.kind !== "video") {
        skippedCount += 1;
        continue;
      }
      if (isViggleImageNode && attachment.kind !== "image") {
        skippedCount += 1;
        continue;
      }
      if (isViggleImageNode) {
        const existingImageCount = nextEdges
          .filter((edge) => edge.target === selectedNode.id && edge.targetHandle === "reference-image")
          .flatMap((edge) => nextNodes.find((node) => node.id === edge.source)?.data.attachments || [])
          .filter((item) => mediaKindOfAttachment(item) === "image").length;
        if (existingImageCount >= 8) {
          skippedCount += 1;
          continue;
        }
      }
      if (selectedNode.data.nodeKind === "viggle-remake") {
        if (attachment.kind === "image") {
          const characterCount = nextEdges.filter((edge) => edge.target === selectedNode.id
            && !edge.targetHandle
            && nextNodes.find((node) => node.id === edge.source)?.data.nodeKind === "image-reference").length;
          if (characterCount >= 10) {
            skippedCount += 1;
            continue;
          }
        } else {
          if (importedVideo) {
            skippedCount += 1;
            continue;
          }
          nextEdges = nextEdges.filter((edge) => !(edge.target === selectedNode.id
            && !edge.targetHandle
            && nextNodes.find((node) => node.id === edge.source)?.data.nodeKind === "video-reference"));
          importedVideo = true;
        }
      }

      const kind = attachment.kind === "image" ? "image-reference" : "video-reference";
      const position = findOpenPositionToLeft({
        x: selectedNode.position.x - TASK_NODE_WIDTH - TASK_NODE_HORIZONTAL_GAP,
        y: selectedNode.position.y + importedCount * (TASK_NODE_HEIGHT + TASK_NODE_VERTICAL_GAP)
      }, nextNodes);
      const mediaNode = createWorkflowNode(kind, position, attachment.originalName);
      mediaNode.data.attachments = [attachment];
      const nextCandidateNodes = [...nextNodes, mediaNode];
      const connection = { source: mediaNode.id, target: selectedNode.id, ...(isViggleImageNode ? { targetHandle: "reference-image" } : {}) };
      if (!isConnectionAllowed(connection, nextEdges, nextCandidateNodes)) {
        skippedCount += 1;
        continue;
      }
      nextNodes = nextCandidateNodes;
      nextEdges = [...nextEdges, { id: nanoid(), ...connection }];
      importedCount += 1;
    }

    if (!importedCount) {
      throw new Error(t("picker.eagleNothingConnected", { count: skippedCount }));
    }
    commitCanvasChange({ nodes: normalizeReferenceNodes(nextNodes, nextEdges), edges: nextEdges });
    setStatus(t("picker.eagleImported", { count: importedCount, skipped: skippedCount }));
  }, [commitCanvasChange, edges, nodes, normalizeReferenceNodes, project, selectedNode, setStatus, t]);

  const reuseResultNew = useCallback((generationNodeId: string): void => {
    duplicateNode(generationNodeId);
  }, [duplicateNode]);

  const reuseResultCurrent = useCallback((generationNodeId: string): void => {
    const source = nodes.find((node) => node.id === generationNodeId);
    if (!source || !selectedNode) return;
    const config = generationNodeConfig(source);
    if (config.kind === "viggle" && selectedNode.data.nodeKind === "viggle-remake" && config.viggle) {
      updateNodeData(selectedNode.id, { viggleEnhanceMode: config.viggle.enhanceMode, vigglePrompt: config.viggle.prompt, viggleWatermark: config.viggle.watermark, viggleStatus: "idle", viggleError: undefined });
      setStatus(t("presets.applied"));
    } else if (config.kind === "pixverse" && isPixverseGenerationKind(selectedNode.data.nodeKind) && config.pixverse) {
      updateNodeData(selectedNode.id, { pixverseMode: config.pixverse.mode, pixverseModel: config.pixverse.model, pixverseSettings: config.pixverse.settings, pixverseStatus: "idle", pixverseError: undefined });
      setStatus(t("presets.applied"));
    }
  }, [nodes, selectedNode, setStatus, t, updateNodeData]);

  const openResultsView = useCallback((): void => { setActiveView("results"); setDrawer(null); }, [setDrawer]);

  const deleteSelectedEdges = useCallback(() => {
    if (!selectedEdgeIds.length) return;

    const selectedEdgeIdSet = new Set(selectedEdgeIds);
    const nextEdges = edges.filter((edge) => !selectedEdgeIdSet.has(edge.id));
    commitCanvasChange({
      nodes: normalizeReferenceNodes(nodes, nextEdges),
      edges: nextEdges
    });
    setSelectedEdgeIds([]);
  }, [commitCanvasChange, edges, nodes, normalizeReferenceNodes, selectedEdgeIds]);

  // --- Figma-style canvas sections (pure metadata, never edges) ---
  const selectedCanvasNodes = useMemo(() => nodes.filter((node) => Boolean(node.selected)), [nodes]);
  const boundsOfNode = useCallback((node: ScatterNode) => nodeBounds(node), []);
  const connectionNodeOptions = useMemo<ConnectionNodeOption[]>(() => {
    if (!connectionNodePicker) return [];
    const specs: Array<{ kind: WorkflowNodeKind; key: string; icon: string }> = [
      { kind: "task", key: "task.defaultTitle", icon: "tasks" },
      { kind: "model-call", key: "workflow.modelCallNode", icon: "sparkles" },
      { kind: "text-output", key: "workflow.modelCallOutputNode", icon: "file-presentation" },
      { kind: "media-reference", key: "workflow.mediaNode", icon: "image-square" },
      { kind: "audio-reference", key: "workflow.audioNode", icon: "voice-5-bars, soundwave.svg" },
      { kind: "viggle-remake", key: "workflow.viggleRemakeNode", icon: "video" },
      { kind: "viggle-image-generation", key: "workflow.viggleImageGenerationNode", icon: "image-square" },
      { kind: "viggle-swap-demo", key: "workflow.viggleSwapDemoNode", icon: "video" },
      { kind: "viggle-swap-demo2", key: "workflow.viggleSwapDemo2Node", icon: "video" },
      { kind: "pixverse-image-generation", key: "workflow.pixverseImageGenerationNode", icon: "image-square" },
      { kind: "pixverse-video-generation", key: "workflow.pixverseVideoGenerationNode", icon: "video" },
      { kind: "depth-conversion", key: "workflow.depthNode", icon: "video" },
      { kind: "audio-extract", key: "workflow.audioExtractNode", icon: "voice-5-bars, soundwave.svg" },
      { kind: "video-processing", key: "workflow.videoProcessingNode", icon: "video" },
      { kind: "multitrack-editor", key: "workflow.multitrackEditorNode", icon: "video" },
      { kind: "video-first-frame-replace", key: "workflow.firstFrameReplaceNode", icon: "video" },
      { kind: "seedance-generation", key: "workflow.seedanceGenerationNode", icon: "sparkles" }
    ];
    const sourceNode = nodes.find((node) => node.id === connectionNodePicker.start.nodeId);
    if (!sourceNode) return [];
    return specs.flatMap((spec) => {
      const label = spec.kind === "task"
        ? t("task.defaultTitle", { count: nodes.length + 1 })
        : t(spec.key as "workflow.genericPromptNode");
      const candidate = spec.kind === "task"
        ? emptyNode(connectionNodePicker.flowPosition, nodes, t)
        : createWorkflowNode(spec.kind, connectionNodePicker.flowPosition, label);
      const connection = connectionNodePicker.start.handleType === "source"
        ? { source: sourceNode.id, sourceHandle: connectionNodePicker.start.handleId, target: candidate.id }
        : { source: candidate.id, target: sourceNode.id, targetHandle: connectionNodePicker.start.handleId };
      return isConnectionAllowed(connection, edges, [...nodes, candidate]) ? [{ kind: spec.kind, label, icon: spec.icon }] : [];
    });
  }, [connectionNodePicker, edges, nodes, t]);
  const createNodeFromConnectionPicker = useCallback((kind: WorkflowNodeKind): void => {
    const picker = connectionNodePicker;
    const option = connectionNodeOptions.find((item) => item.kind === kind);
    const sourceNode = picker ? nodes.find((node) => node.id === picker.start.nodeId) : undefined;
    if (!picker || !option || !sourceNode) {
      setConnectionNodePicker(null);
      return;
    }
    const candidate = kind === "task"
      ? emptyNode(picker.flowPosition, nodes, t)
      : createWorkflowNode(kind, picker.flowPosition, option.label);
    const newNode = { ...candidate, selected: true };
    const connection = picker.start.handleType === "source"
      ? { source: sourceNode.id, sourceHandle: picker.start.handleId, target: newNode.id }
      : { source: newNode.id, target: sourceNode.id, targetHandle: picker.start.handleId };
    if (!isConnectionAllowed(connection, edges, [...nodes, newNode])) {
      setConnectionNodePicker(null);
      return;
    }
    const nextEdges = [...edges, { ...connection, id: nanoid() } as ScatterEdge];
    const nextNodes = normalizeReferenceNodes(
      [...nodes.map((node) => ({ ...node, selected: false })), newNode],
      nextEdges
    );
    commitCanvasChange({ nodes: nextNodes, edges: nextEdges });
    setSelectedNodeId(newNode.id);
    setConnectionNodePicker(null);
  }, [commitCanvasChange, connectionNodeOptions, connectionNodePicker, edges, nodes, normalizeReferenceNodes, setSelectedNodeId, t]);
  const renderedGroups = useMemo(
    () => {
      const collapsedGroupIds = new Set(displayGroups.filter((group) => group.collapsed).map((group) => group.id));
      const nestedUnderCollapsed = new Set<string>();
      const collectCollapsedChildren = (groupId: string): void => {
        const group = displayGroups.find((item) => item.id === groupId);
        for (const childId of group?.childGroupIds ?? []) {
          nestedUnderCollapsed.add(childId);
          collectCollapsedChildren(childId);
        }
      };
      collapsedGroupIds.forEach(collectCollapsedChildren);
      return renderedGroupFrames(displayNodes, displayGroups, boundsOfNode)
        .filter((frame) => !nestedUnderCollapsed.has(frame.id))
        .map((frame) => frame.collapsed ? { ...frame, height: 42 } : frame);
    },
    [displayNodes, displayGroups, boundsOfNode]
  );
  const selectedGroup = selectedGroupId ? groups.find((group) => group.id === selectedGroupId) ?? null : null;
  const selectedGroupBounds = selectedGroupId ? renderedGroups.find((group) => group.id === selectedGroupId) : undefined;
  const selectionToolbarBounds = useMemo(() => {
    if (selectedGroupBounds) return selectedGroupBounds;
    return unionBox(selectedCanvasNodes.map((node) => ({ ...node.position, ...nodeBounds(node) })));
  }, [selectedCanvasNodes, selectedGroupBounds]);

  // Upgrade old visual groups into persistent sections once their node geometry is measurable.
  useEffect(() => {
    if (historyPreviewActive) return;
    if (!groups.some((group) => !group.bounds)) return;
    const frames = new Map(renderedGroups.map((group) => [group.id, {
      x: group.x,
      y: group.y,
      width: group.width,
      height: group.height
    }]));
    let changed = false;
    const nextGroups = groups.map((group) => {
      if (group.bounds) return group;
      const bounds = frames.get(group.id);
      if (!bounds) return group;
      changed = true;
      return { ...group, bounds };
    });
    if (changed) commitCanvasChange({ groups: nextGroups });
  }, [commitCanvasChange, groups, historyPreviewActive, renderedGroups]);

  const groupSelection = useCallback(() => {
    const ids = [...new Set(selectedCanvasNodes.map((node) => node.id))];
    if (!ids.length) return;
    const name = nextSectionName(groups, (index) => t("canvas.sectionName", { index }));
    let nextGroups: CanvasGroup[];
    let created: CanvasGroup;

    if (ids.length === 1) {
      const node = nodes.find((item) => item.id === ids[0]);
      if (!node) return;
      const size = boundsOfNode(node);
      const owner = groups.find((group) => group.nodeIds.includes(node.id));
      created = {
        id: nanoid(),
        name,
        nodeIds: [node.id],
        childGroupIds: [],
        bounds: { x: node.position.x - 24, y: node.position.y - 40, width: size.width + 48, height: size.height + 64 },
        ...(owner ? { parentGroupId: owner.id } : {})
      };
      nextGroups = groups.map((group) => group.id === owner?.id
        ? { ...group, nodeIds: group.nodeIds.filter((id) => id !== node.id), childGroupIds: [...group.childGroupIds, created.id] }
        : group).concat(created);
    } else {
      const grouped = groupNodes(ids, groups, () => nanoid());
      const newGroup = grouped.find((group) => !groups.some((existing) => existing.id === group.id));
      if (!newGroup) return;
      const bounds = groupFrameBox(newGroup, nodes, grouped, boundsOfNode);
      if (!bounds) return;
      created = { ...newGroup, name, bounds };
      nextGroups = grouped.map((group) => group.id === created.id ? created : group);
    }

    commitCanvasChange({ groups: nextGroups, nodes: nodes.map((node) => ({ ...node, selected: false })) });
    setSelectedNodeId(null);
    setSelectedGroupId(created.id);
    setStatus(t("canvas.grouped"));
  }, [boundsOfNode, commitCanvasChange, groups, nodes, selectedCanvasNodes, setSelectedNodeId, setStatus, t]);

  const ungroupSelection = useCallback(() => {
    const selectedIds = new Set(selectedCanvasNodes.map((node) => node.id));
    const targetGroupIds = selectedGroupIds.length
      ? selectedGroupIds
      : groups
        .filter((group) => group.nodeIds.some((id) => selectedIds.has(id)))
        .filter((group) => group.nodeIds.every((id) => selectedIds.has(id)))
        .map((group) => group.id);
    if (!targetGroupIds.length) return;
    commitCanvasChange({ groups: ungroupGroups(targetGroupIds, groups) });
    setSelectedGroupId(null);
    setStatus(t("canvas.ungrouped"));
  }, [commitCanvasChange, groups, selectedCanvasNodes, selectedGroupIds, setStatus, t]);

  const beginGenerationRun = useCallback((nodeId: string): GenerationRunCapture | null => {
    const current = useScatterStore.getState();
    const node = current.nodes.find((item) => item.id === nodeId);
    if (!node) return null;
    const outputNodeIds = new Set([
      nodeId,
      ...current.edges.filter((edge) => edge.source === nodeId).map((edge) => edge.target)
    ]);
    const initialAttachmentIds = new Set(current.nodes
      .filter((item) => outputNodeIds.has(item.id))
      .flatMap((item) => (item.data.attachments || []).map((attachment) => attachment.id)));
    const priorHistory = node.data.generationRunHistory || [];
    const connectedPrompt = current.edges
      .filter((edge) => edge.target === nodeId)
      .map((edge) => current.nodes.find((item) => item.id === edge.source))
      .filter((source): source is ScatterNode => Boolean(source))
      .map((source) => source.data.modelOutputText?.trim()
        || source.data.genericPromptText?.trim()
        || source.data.replicationOutputText?.trim()
        || (source.data.nodeKind === "task" ? source.data.body?.trim() : ""))
      .find(Boolean);
    const snapshot = node.data.generationSnapshot || node.data.pixverseRecoverySnapshot
      || node.data.viggleRunHistory?.at(-1)?.generationSnapshot
      || node.data.viggleImageRunHistory?.at(-1)?.generationSnapshot;
    const prompt = snapshot?.prompt?.trim()
      || node.data.viggleSwapDemo2Prompt?.trim()
      || node.data.viggleSwapDemoAnimatePrompt?.trim()
      || node.data.vigglePrompt?.trim()
      || node.data.viggleImagePrompt?.trim()
      || connectedPrompt
      || node.data.genericPromptText?.trim()
      || (node.data.nodeKind === "task" ? node.data.body?.trim() : "")
      || undefined;
    const model = node.data.pixverseModel
      || snapshot?.model
      || node.data.modelName
      || (node.data.nodeKind === "viggle-remake" ? "Viggle Remake" : undefined)
      || (node.data.nodeKind?.startsWith("viggle-") ? "Viggle" : undefined);
    const parameterKeys = [
      "effort", "planMode", "modelProvider", "modelEffort", "pixverseMode", "pixverseVideoMethod", "pixverseSettings",
      "viggleEnhanceMode", "viggleWatermark", "viggleImageAspectRatio", "viggleImageResolution",
      "viggleSwapDemoEnhanceMode", "viggleSwapDemoWatermark", "viggleSwapDemoFrameWidth", "viggleSwapDemoFrameHeight",
      "viggleSwapDemo2EnhanceMode", "viggleSwapDemo2Watermark", "depthProcessingMode", "depthModel", "depthResolution",
      "temporalSmoothing", "invertDepth", "videoProcessingOutputVideo", "videoProcessingOutputCover",
      "videoProcessingCompressCover", "videoProcessingWidth", "videoProcessingHeight", "videoProcessingQuality",
      "videoFirstFrameReplaceAtSeconds", "videoFirstFrameReplaceEndFrame", "videoAudioEnabled", "timelineComposition"
    ];
    const parameters: Record<string, unknown> = {};
    for (const key of parameterKeys) {
      const value = node.data[key];
      if (value !== undefined) parameters[key] = sanitizeRunParameter(value);
    }
    if (snapshot?.parameters) parameters.submitted = sanitizeRunParameter(snapshot.parameters);
    const startedAt = new Date().toISOString();
    const record: GenerationRunRecord = {
      runId: nanoid(),
      nodeId,
      nodeKind: node.data.nodeKind || "task",
      nodeTitle: node.data.title || node.data.nodeKind || t("drawer.unnamedTask"),
      runNumber: Math.max(0, ...priorHistory.map((run) => run.runNumber)) + 1,
      status: "running",
      startedAt,
      ...(prompt ? { prompt } : {}),
      ...(model ? { model } : {}),
      parameters,
      ...(snapshot ? { generationSnapshot: structuredClone(snapshot) } : {}),
      taskIds: node.data.pixverseRecoveryMode && node.data.pixverseTaskIds?.length ? generationRunTaskIds(node.data) : [],
      outputs: []
    };
    current.updateNodeDataLive(nodeId, { generationRunHistory: appendGenerationRun(priorHistory, record) });
    return { record, initialAttachmentIds };
  }, [t]);

  const finishGenerationRun = useCallback((
    capture: GenerationRunCapture,
    status: GenerationRunRecord["status"],
    error?: string
  ): void => {
    const current = useScatterStore.getState();
    const source = current.nodes.find((node) => node.id === capture.record.nodeId);
    if (!source) return;
    const outputNodeIds = new Set([
      source.id,
      ...current.edges.filter((edge) => edge.source === source.id).map((edge) => edge.target)
    ]);
    const outputs = current.nodes
      .filter((node) => outputNodeIds.has(node.id))
      .flatMap((node) => (node.data.attachments || [])
        .filter((attachment) => !capture.initialAttachmentIds.has(attachment.id))
        .map((attachment, index) => ({ outputNodeId: node.id, index, attachment: { ...attachment } })));
    const currentRun = source.data.generationRunHistory?.find((run) => run.runId === capture.record.runId);
    const taskIds = [...new Set([...(currentRun?.taskIds || capture.record.taskIds), ...generationRunTaskIds(source.data)])];
    const outputText = [
      source.data.modelOutputText,
      source.data.genericPromptText,
      source.data.replicationOutputText,
      ...current.nodes.filter((node) => outputNodeIds.has(node.id) && node.data.nodeKind === "text-output").map((node) => node.data.body)
    ].filter((text): text is string => typeof text === "string" && Boolean(text.trim())).join("\n\n") || undefined;
    const failure = error || generationRunError(source.data);
    const patch: Partial<GenerationRunRecord> = {
      status,
      taskIds,
      outputs,
      outputText,
      ...((source.data.pixverseRecoverySnapshot
        || source.data.generationSnapshot
        || source.data.viggleRunHistory?.at(-1)?.generationSnapshot
        || source.data.viggleImageRunHistory?.at(-1)?.generationSnapshot
        || currentRun?.generationSnapshot) ? {
        generationSnapshot: structuredClone(source.data.pixverseRecoverySnapshot
          || source.data.generationSnapshot
          || source.data.viggleRunHistory?.at(-1)?.generationSnapshot
          || source.data.viggleImageRunHistory?.at(-1)?.generationSnapshot
          || currentRun!.generationSnapshot!)
      } : {}),
      ...(status === "running" ? {} : { completedAt: new Date().toISOString() }),
      ...(failure ? { error: failure } : {})
    };
    current.updateNodeDataLive(source.id, {
      generationRunHistory: updateGenerationRun(source.data.generationRunHistory, capture.record.runId, patch)
    });
  }, []);

  const runWithGenerationHistory = useCallback(async <T,>(nodeId: string, operation: () => Promise<T>): Promise<T> => {
    const capture = beginGenerationRun(nodeId);
    try {
      const result = await operation();
      const latest = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
      const underlyingStatus = latest ? generationRunStatus(latest.data) : undefined;
      const resultObject = result && typeof result === "object" ? result as { ok?: unknown } : undefined;
      const cancelled = /cancel/i.test(underlyingStatus || "");
      const failed = result === false || resultObject?.ok === false || underlyingStatus === "error" || underlyingStatus === "failed";
      if (capture) finishGenerationRun(capture, cancelled ? "cancelled" : failed ? "failed" : underlyingStatus === "running" || underlyingStatus === "generating" || underlyingStatus === "exporting" ? "running" : "completed");
      return result;
    } catch (error) {
      if (capture) finishGenerationRun(capture, "failed", error instanceof Error ? error.message : String(error));
      throw error;
    }
  }, [beginGenerationRun, finishGenerationRun]);
  runWithGenerationHistoryRef.current = runWithGenerationHistory;

  useEffect(() => {
    const current = useScatterStore.getState();
    for (const node of current.nodes) {
      const run = [...(node.data.generationRunHistory || [])].reverse().find((item) => item.status === "running");
      if (!run) continue;
      const rawStatus = generationRunStatus(node.data)?.toLowerCase();
      const terminalStatus: GenerationRunRecord["status"] | undefined = rawStatus && /cancel|stop/.test(rawStatus) ? "cancelled"
        : rawStatus && /error|fail/.test(rawStatus) ? "failed"
          : rawStatus && /complete|ready|success/.test(rawStatus) ? "completed"
            : undefined;
      const taskIds = generationRunTaskIds(node.data);
      const progressValues = node.data.nodeKind && isPixverseGenerationKind(node.data.nodeKind)
        ? (node.data.pixverseTaskStatuses || []).map((task) => task.progress).filter((value): value is number => typeof value === "number")
        : [
          node.data.viggleProgressPercent,
          node.data.viggleImageProgressPercent,
          node.data.viggleSwapDemoPercent,
          node.data.viggleSwapDemo2Percent,
          node.data.timelineProgress,
          node.data.depthProgress
        ].filter((value): value is number => typeof value === "number");
      const progress = progressValues.length
        ? progressValues.reduce((sum, value) => sum + value, 0) / progressValues.length
        : node.data.nodeKind && isPixverseGenerationKind(node.data.nodeKind) && node.data.pixverseTotalCount
          ? ((node.data.pixverseCompletedCount || 0) / node.data.pixverseTotalCount) * 100
          : undefined;
      const progressLabel = node.data.pixverseProgress
        || node.data.viggleProgressPhase
        || node.data.viggleImageProgressPhase
        || node.data.viggleSwapDemoPhase
        || node.data.viggleSwapDemo2Phase
        || node.data.depthStatus
        || node.data.timelineStatus
        || node.data.viggleServiceStatus
        || node.data.viggleImageServiceStatus;
      const queuePosition = node.data.viggleQueuePosition ?? node.data.viggleImageQueuePosition;
      const estimatedWaitSeconds = node.data.viggleEstimatedWaitSeconds ?? node.data.viggleImageEstimatedWaitSeconds;
      const nextStatus = terminalStatus || run.status;
      if (JSON.stringify(run.taskIds) === JSON.stringify(taskIds)
        && run.progress === progress
        && run.progressLabel === progressLabel
        && run.queuePosition === queuePosition
        && run.estimatedWaitSeconds === estimatedWaitSeconds
        && run.status === nextStatus) continue;
      current.updateNodeDataLive(node.id, {
        generationRunHistory: updateGenerationRun(node.data.generationRunHistory, run.runId, {
          status: nextStatus,
          taskIds,
          progress,
          progressLabel,
          queuePosition,
          estimatedWaitSeconds,
          ...(nextStatus === "running" ? {} : {
            completedAt: new Date().toISOString(),
            ...(nextStatus === "failed" ? { error: generationRunError(node.data) || run.error } : {})
          })
        })
      });
    }
  }, [nodes]);

  const runGroupAssistantBatch = useCallback(async (nodeIds: string[], groupName: string): Promise<boolean> => {
    const current = useScatterStore.getState();
    const activeProject = current.project;
    if (!activeProject || !nodeIds.length || assistantRunInFlightRef.current) return false;
    const taskNodes = nodeIds.map((id) => current.nodes.find((node) => node.id === id)).filter((node): node is ScatterNode => Boolean(node));
    if (!taskNodes.length) return false;
    const documents = taskNodes.map((node) => buildMarkdown(current.nodes, current.edges, node.id, "flow", activeProject.canvasName || activeProject.name, activeProject.path, language));
    const markdown = documents.map((result, index) => `## ${taskNodes[index].data.title || t("drawer.unnamedTask")}\n\n${result.markdown}`).join("\n\n---\n\n");
    const imagePaths = [...new Set(documents.flatMap((result) => result.imagePaths))];
    const runCaptures = taskNodes.map((node) => beginGenerationRun(node.id)).filter((capture): capture is GenerationRunCapture => Boolean(capture));
    if (isWindows) {
      try {
        await navigator.clipboard.writeText(markdown);
        runCaptures.forEach((capture) => finishGenerationRun(capture, "completed"));
        setStatus(t("status.manualRunnerCopied"));
        return true;
      } catch {
        runCaptures.forEach((capture) => finishGenerationRun(capture, "failed"));
        setStatus(t("status.manualRunnerCopyFailed"));
        return false;
      }
    }
    if (!(await ensureAccessibilityPermission())) {
      runCaptures.forEach((capture) => finishGenerationRun(capture, "cancelled"));
      return false;
    }
    assistantRunInFlightRef.current = true;
    setRunningNodeId(taskNodes[0].id);
    setStatus(t("status.sendingAssistant"));
    try {
      const result = await window.scatter.runAssistant({
        provider: assistantProvider,
        projectPath: activeProject.path,
        threadName: `Scatter Group: ${groupName}`,
        markdown,
        imagePaths,
        effort: taskNodes[0].data.effort || "xhigh",
        planMode: documents.some((document) => document.planMode)
      });
      runCaptures.forEach((capture) => finishGenerationRun(capture, "completed"));
      for (const node of taskNodes) markNodeRun(node.id, "flow");
      if (result.provider === "codex") await refreshAchievements({ notify: true });
      setStatus(t("status.sentAssistant"));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : t("status.sendAssistantFailed");
      runCaptures.forEach((capture) => finishGenerationRun(capture, "failed", message));
      setStatus(error instanceof Error ? error.message : t("status.sendAssistantFailed"));
      return false;
    } finally {
      setRunningNodeId(null);
      assistantRunInFlightRef.current = false;
    }
  }, [assistantProvider, beginGenerationRun, ensureAccessibilityPermission, finishGenerationRun, isWindows, language, markNodeRun, refreshAchievements, setRunningNodeId, setStatus, t]);

  const runGroupNode = useCallback(async (nodeId: string): Promise<boolean> => {
    const node = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
    if (!node) return false;
    const kind = node.data.nodeKind;
    if (kind === "seedance-generation") {
      setStatus(t("workflow.seedanceIntegrationPending"));
      return false;
    }
    const run: (() => Promise<unknown>) | null = !kind || kind === "task" ? () => runNode(nodeId, "flow")
      : kind === "generic-prompt" ? () => runPromptNode(nodeId)
        : kind === "model-call" ? () => runModelCallNode(nodeId)
          : kind === "replication-analysis" || kind === "replication-comparison" ? () => runReplicationNode(nodeId)
            : kind === "depth-conversion" ? () => runDepthConversion(nodeId)
              : kind === "video-frame-extract" ? () => runVideoFrameExtraction(nodeId)
                : kind === "audio-extract" ? () => runAudioExtraction(nodeId)
                  : kind === "video-processing" ? () => runVideoProcessing(nodeId)
                    : kind === "video-first-frame-replace" ? () => runVideoFirstFrameReplace(nodeId)
                      : isPixverseGenerationKind(kind) ? () => runPixverseGeneration(nodeId)
                        : kind === "viggle-remake" ? () => runViggleRemake(nodeId)
                          : kind === "viggle-image-generation" ? () => runViggleImageGeneration(nodeId)
                            : kind === "viggle-swap-demo" ? () => runViggleSwapDemo(nodeId)
                              : kind === "viggle-swap-demo2" ? () => runViggleSwapDemo2(nodeId)
                                : null;
    if (!run) return true;
    const result = await runWithGenerationHistory(nodeId, run);
    if (result === false) return false;

    const latest = useScatterStore.getState().nodes.find((item) => item.id === nodeId);
    if (!latest) return false;
    return ![
      latest.data.pixverseStatus,
      latest.data.viggleStatus,
      latest.data.viggleImageStatus,
      latest.data.viggleSwapDemoStatus,
      latest.data.viggleSwapDemo2Status,
      latest.data.genericPromptStatus,
      latest.data.modelStatus,
      latest.data.replicationStatus,
      latest.data.depthStatus,
      latest.data.videoFrameExtractionStatus,
      latest.data.audioExtractionStatus,
      latest.data.videoProcessingStatus,
      latest.data.videoFirstFrameReplaceStatus
    ].some((status) => status === "error");
  }, [runAudioExtraction, runDepthConversion, runModelCallNode, runNode, runPixverseGeneration, runPromptNode, runReplicationNode, runVideoFirstFrameReplace, runVideoFrameExtraction, runVideoProcessing, runViggleImageGeneration, runViggleRemake, runViggleSwapDemo, runViggleSwapDemo2, runWithGenerationHistory, setStatus, t]);

  const runCanvasGroup = useCallback(async (groupId: string): Promise<void> => {
    if (useScatterStore.getState().document?.executionMode === "preview-only") {
      setStatus(t("status.previewOnly"));
      return;
    }
    const current = useScatterStore.getState();
    const group = current.groups.find((item) => item.id === groupId);
    if (!group || groupExecutionStates[groupId]?.status === "running") return;
    const plan = planCanvasGroupRun(groupId, current.nodes, current.edges, current.groups);
    if (plan.cycleNodeIds.length) {
      setGroupExecutionStates((states) => ({
        ...states,
        [groupId]: { status: "partial-failure", completedNodeIds: [], totalNodeCount: 0, failedNodeId: plan.cycleNodeIds[0] }
      }));
      setStatus(t("canvas.groupRunCycle"));
      return;
    }
    const runnableIds = plan.memberIds.filter((id) => {
      const kind = current.nodes.find((node) => node.id === id)?.data.nodeKind;
      return Boolean(kind && kind !== "image-reference" && kind !== "video-reference" && kind !== "audio-reference" && kind !== "media-reference" && kind !== "text-output" && kind !== "role-binding" && kind !== "reference-binding" && kind !== "multitrack-editor");
    });
    if (!runnableIds.length) {
      setStatus(t("canvas.groupRunEmpty"));
      return;
    }
    const previous = groupExecutionStates[groupId];
    const resume = previous?.status === "partial-failure" || previous?.status === "cancelled";
    const completed = new Set((resume ? previous?.completedNodeIds : []).filter((id) => runnableIds.includes(id)));
    const total = runnableIds.length;
    const setProgress = (patch: Partial<CanvasGroupExecutionState>): void => {
      setGroupExecutionStates((states) => ({
        ...states,
        [groupId]: {
          ...states[groupId],
          status: "running",
          completedNodeIds: [...completed],
          totalNodeCount: total,
          ...patch
        }
      }));
    };
    groupCancelRequestedRef.current.delete(groupId);
    setGroupExecutionStates((states) => ({
      ...states,
      [groupId]: { status: "running", completedNodeIds: [...completed], totalNodeCount: total }
    }));

    for (const batch of plan.batches) {
      if (groupCancelRequestedRef.current.has(groupId)) break;
      const pending = batch.filter((id) => runnableIds.includes(id) && !completed.has(id));
      const assistantIds = pending.filter((id) => current.nodes.find((node) => node.id === id)?.data.nodeKind === "task");
      if (assistantIds.length) {
        setProgress({ currentNodeIds: assistantIds, failedNodeId: undefined });
        const ok = await runGroupAssistantBatch(assistantIds, group.name);
        if (!ok) {
          setGroupExecutionStates((states) => ({
            ...states,
            [groupId]: { status: "partial-failure", completedNodeIds: [...completed], totalNodeCount: total, failedNodeId: assistantIds[0] }
          }));
          return;
        }
        assistantIds.forEach((id) => completed.add(id));
        setProgress({ completedNodeIds: [...completed], currentNodeIds: [] });
      }

      const workIds = pending.filter((id) => !assistantIds.includes(id));
      let cursor = 0;
      let failedNodeId: string | undefined;
      const activeNodeIds = new Set<string>();
      const worker = async (): Promise<void> => {
        while (!failedNodeId && !groupCancelRequestedRef.current.has(groupId)) {
          const id = workIds[cursor++];
          if (!id) return;
          activeNodeIds.add(id);
          setProgress({ currentNodeIds: [...activeNodeIds], failedNodeId: undefined });
          let ok = false;
          try {
            ok = await runGroupNode(id);
          } catch (error) {
            setStatus(error instanceof Error ? error.message : t("canvas.groupRunFailed"));
          }
          activeNodeIds.delete(id);
          if (!ok) {
            failedNodeId = id;
            setProgress({ currentNodeIds: [...activeNodeIds] });
            return;
          }
          completed.add(id);
          setProgress({ completedNodeIds: [...completed], currentNodeIds: [...activeNodeIds] });
        }
      };
      await Promise.all([worker(), worker()]);
      if (failedNodeId) {
        setGroupExecutionStates((states) => ({
          ...states,
          [groupId]: { status: "partial-failure", completedNodeIds: [...completed], totalNodeCount: total, failedNodeId }
        }));
        return;
      }
    }

    const cancelled = groupCancelRequestedRef.current.has(groupId);
    setGroupExecutionStates((states) => ({
      ...states,
      [groupId]: {
        status: cancelled ? "cancelled" : "completed",
        completedNodeIds: [...completed],
        totalNodeCount: total,
        currentNodeIds: []
      }
    }));
    setStatus(t(cancelled ? "canvas.groupRunCancelled" : "canvas.groupRunCompleted"));
  }, [groupExecutionStates, runGroupAssistantBatch, runGroupNode, setStatus, t]);

  const cancelCanvasGroupRun = useCallback((groupId: string): void => {
    groupCancelRequestedRef.current.add(groupId);
  }, []);

  const toggleGroupCollapsed = useCallback((groupId: string): void => {
    commitCanvasChange({ groups: groups.map((group) => group.id === groupId ? { ...group, collapsed: !group.collapsed } : group) });
  }, [commitCanvasChange, groups]);

  const saveSelectedGroupToToolbox = useCallback(async (name: string): Promise<void> => {
    const current = useScatterStore.getState();
    const groupId = groupToolboxTargetId;
    const rootGroup = current.groups.find((group) => group.id === groupId);
    if (!current.project || !rootGroup) throw new Error(t("canvas.toolboxSaveFailed"));
    const groupIds = new Set(collectGroupTreeIds(rootGroup.id, current.groups));
    const nodeIds = new Set(collectGroupMemberIds(rootGroup.id, current.groups));
    const selectedGroups = current.groups
      .filter((group) => groupIds.has(group.id))
      .map((group) => group.id === rootGroup.id ? { ...group, parentGroupId: undefined } : group);
    await window.scatter.saveCanvasGroupToolboxTemplate({
      projectPath: current.project.path,
      name,
      nodes: current.nodes.filter((node) => nodeIds.has(node.id)),
      edges: current.edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target)),
      groups: selectedGroups
    });
    setStatus(t("canvas.toolboxSaved"));
  }, [groupToolboxTargetId, setStatus, t]);

  const saveSelectedNodesToToolbox = useCallback(async (name: string): Promise<CanvasGroupToolboxSummary[]> => {
    const current = useScatterStore.getState();
    const selectedNodes = current.nodes.filter((node) => Boolean(node.selected));
    if (!current.project || !selectedNodes.length) throw new Error(t("canvas.toolboxSaveSelectionUnavailable"));
    const selectedIds = new Set(selectedNodes.map((node) => node.id));
    const entries = await window.scatter.saveCanvasGroupToolboxTemplate({
      projectPath: current.project.path,
      name,
      nodes: selectedNodes,
      edges: current.edges.filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target)),
      groups: []
    });
    setStatus(t("canvas.toolboxSaved"));
    return entries;
  }, [setStatus, t]);

  const insertGroupFromToolbox = useCallback(async (templateId: string): Promise<void> => {
    const current = useScatterStore.getState();
    if (!current.project) throw new Error(t("canvas.toolboxInsertFailed"));
    const template = await window.scatter.loadCanvasGroupToolboxTemplate(current.project.path, templateId);
    if (!template) throw new Error(t("canvas.toolboxInsertFailed"));
    const geometry = [
      ...template.nodes.map((node) => ({ x: node.position.x, y: node.position.y, ...nodeBounds(node) })),
      ...template.groups.flatMap((group) => group.bounds ? [group.bounds] : [])
    ];
    const minX = Math.min(...geometry.map((box) => box.x));
    const minY = Math.min(...geometry.map((box) => box.y));
    const maxX = Math.max(...geometry.map((box) => box.x + box.width));
    const maxY = Math.max(...geometry.map((box) => box.y + box.height));
    const size = { width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
    const origin = suggestNodePosition(
      getVisibleCanvasCenterPosition(),
      size,
      current.nodes.map((node) => ({ x: node.position.x, y: node.position.y, ...nodeBounds(node) })),
      "near",
      40
    );
    const placed = instantiateCanvasGroupTemplate(template, origin, () => nanoid());
    const root = placed.groups.find((group) => !group.parentGroupId);
    const selectedNodeIdAfterInsert = placed.nodes.at(-1)?.id ?? null;
    const insertedNodes = placed.nodes.map((node) => ({
      ...node,
      selected: root ? false : node.id === selectedNodeIdAfterInsert
    }));
    commitCanvasChange({
      nodes: [...current.nodes.map((node) => ({ ...node, selected: false })), ...insertedNodes],
      edges: [...current.edges, ...placed.edges],
      groups: [...current.groups, ...placed.groups]
    });
    if (root) {
      setSelectedNodeId(null);
      setSelectedGroupId(root.id);
    } else {
      setSelectedGroupId(null);
      setSelectedNodeId(selectedNodeIdAfterInsert);
    }
    setStatus(t("canvas.toolboxInserted"));
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, setSelectedGroupId, setSelectedNodeId, setStatus, t]);

  const duplicateCanvasGroup = useCallback((groupId: string): void => {
    const current = useScatterStore.getState();
    const rootGroup = current.groups.find((group) => group.id === groupId);
    if (!rootGroup) return;
    const groupIds = new Set(collectGroupTreeIds(rootGroup.id, current.groups));
    const nodeIds = new Set(collectGroupMemberIds(rootGroup.id, current.groups));
    const groupTree = current.groups
      .filter((group) => groupIds.has(group.id))
      .map((group) => group.id === rootGroup.id ? { ...group, parentGroupId: undefined } : group);
    const groupNodes = current.nodes
      .filter((node) => nodeIds.has(node.id))
      .map(resetCanvasGroupNodeRuntime);
    const groupEdges = current.edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
    const groupBoxes = groupTree.flatMap((group) => {
      const box = groupFrameBox(group, current.nodes, current.groups, nodeBounds);
      return box ? [box] : [];
    });
    const geometry = [
      ...groupNodes.map((node) => ({ x: node.position.x, y: node.position.y, ...nodeBounds(node) })),
      ...groupBoxes
    ];
    const sourceBounds = groupFrameBox(rootGroup, current.nodes, current.groups, nodeBounds)
      || unionBox(geometry)
      || { x: 0, y: 0, width: 320, height: 240 };
    const bounds = unionBox(geometry) || sourceBounds;
    const size = { width: bounds.width, height: bounds.height };
    const obstacles = [
      ...current.nodes.filter((node) => !nodeIds.has(node.id)).map((node) => ({ x: node.position.x, y: node.position.y, ...nodeBounds(node) })),
      ...current.groups.filter((group) => !groupIds.has(group.id)).flatMap((group) => {
        const box = groupFrameBox(group, current.nodes, current.groups, nodeBounds);
        return box ? [box] : [];
      })
    ];
    const origin = suggestNodePosition(
      { x: sourceBounds.x + sourceBounds.width + 40, y: sourceBounds.y },
      size,
      obstacles,
      "right",
      40
    );
    const placed = instantiateCanvasGroupTemplate({ nodes: groupNodes, edges: groupEdges, groups: groupTree }, origin, () => nanoid());
    const newRoot = placed.groups.find((group) => !group.parentGroupId);
    if (!newRoot) return;
    const baseName = t("canvas.groupCopyName", { name: rootGroup.name });
    const usedNames = new Set(current.groups.map((group) => group.name));
    let copyName = baseName;
    let suffix = 2;
    while (usedNames.has(copyName)) copyName = `${baseName} ${suffix++}`;
    const placedGroups = placed.groups.map((group) => group.id === newRoot.id ? { ...group, name: copyName } : group);
    commitCanvasChange({
      nodes: [...current.nodes.map((node) => ({ ...node, selected: false })), ...placed.nodes],
      edges: [...current.edges, ...placed.edges],
      groups: [...current.groups, ...placedGroups]
    });
    setSelectedNodeId(null);
    setSelectedGroupId(newRoot.id);
    setStatus(t("canvas.groupDuplicated"));
  }, [commitCanvasChange, setSelectedGroupId, setSelectedNodeId, setStatus, t]);

  const createSectionInBounds = useCallback((bounds: CanvasBox) => {
    const state = useScatterStore.getState();
    const id = nanoid();
    const sectionBoxes = new Map<string, CanvasBox | null>(state.groups.map((group) => [
      group.id,
      groupFrameBox(group, state.nodes, state.groups, (node) => nodeBounds(node))
    ] as const));
    const containedGroupIds = new Set(state.groups.filter((group) => {
      const box = sectionBoxes.get(group.id);
      return Boolean(box && box.x >= bounds.x && box.y >= bounds.y
        && box.x + box.width <= bounds.x + bounds.width
        && box.y + box.height <= bounds.y + bounds.height);
    }).map((group) => group.id));
    const childGroupIds = state.groups
      .filter((group) => containedGroupIds.has(group.id) && (!group.parentGroupId || !containedGroupIds.has(group.parentGroupId)))
      .map((group) => group.id);
    const childMemberIds = new Set(childGroupIds.flatMap((groupId) => collectGroupMemberIds(groupId, state.groups)));
    const memberIds = state.nodes.filter((node) => {
      const box = nodeBounds(node);
      return !childMemberIds.has(node.id)
        && node.position.x >= bounds.x
        && node.position.y >= bounds.y
        && node.position.x + box.width <= bounds.x + bounds.width
        && node.position.y + box.height <= bounds.y + bounds.height;
    }).map((node) => node.id);
    const memberIdSet = new Set(memberIds);
    const parentGroup = state.groups
      .filter((group) => !containedGroupIds.has(group.id))
      .map((group) => ({ group, box: sectionBoxes.get(group.id) }))
      .filter((entry): entry is { group: CanvasGroup; box: CanvasBox } => entry.box !== null && entry.box !== undefined
        && bounds.x >= entry.box.x && bounds.y >= entry.box.y
        && bounds.x + bounds.width <= entry.box.x + entry.box.width
        && bounds.y + bounds.height <= entry.box.y + entry.box.height)
      .sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0]?.group;
    const section: CanvasGroup = {
      id,
      name: nextSectionName(state.groups, (index) => t("canvas.sectionName", { index })),
      nodeIds: [...memberIds],
      childGroupIds: [...childGroupIds],
      bounds: { ...bounds },
      ...(parentGroup ? { parentGroupId: parentGroup.id } : {})
    };
    const childGroupIdSet = new Set(childGroupIds);
    const nextGroups = state.groups.map((group) => {
      const next = {
        ...group,
        nodeIds: group.nodeIds.filter((nodeId) => !memberIdSet.has(nodeId)),
        childGroupIds: group.childGroupIds.filter((childId) => !childGroupIdSet.has(childId))
      };
      if (childGroupIdSet.has(group.id)) next.parentGroupId = id;
      if (parentGroup?.id === group.id) next.childGroupIds = [...next.childGroupIds, id];
      return next;
    }).concat(section);
    state.commitCanvasChange({ groups: nextGroups, nodes: state.nodes.map((node) => ({ ...node, selected: false })) });
    setSelectedNodeId(null);
    setSelectedEdgeIds([]);
    setSelectedGroupId(id);
    setStatus(t("canvas.grouped"));
  }, [setSelectedNodeId, setStatus, t]);

  const commitGroupRename = useCallback((groupId: string, name: string) => {
    const trimmed = name.trim();
    if (trimmed) {
      commitCanvasChange({ groups: groups.map((group) => group.id === groupId ? { ...group, name: trimmed } : group) });
    }
    setRenamingGroupId(null);
  }, [commitCanvasChange, groups]);

  // Auto Layout controls: the innermost group that has a layout and contains
  // every currently selected node. The Coze component now consumes the repo's
  // own CanvasGroupLayout directly; onChange merges the patch into the
  // persisted layout (preserving childOrder) and re-flows in one commit.
  const activeLayoutGroup = useMemo(() => {
    if (selectedGroupId) return groups.find((group) => group.id === selectedGroupId && group.layout) ?? null;
    const ids = new Set(selectedCanvasNodes.map((n) => n.id));
    if (!ids.size) return null;
    const candidates = groups.filter(
      (g) => g.layout && [...ids].every((id) => g.nodeIds.includes(id))
    );
    candidates.sort((a, b) => a.nodeIds.length - b.nodeIds.length);
    return candidates[0] ?? null;
  }, [groups, selectedCanvasNodes, selectedGroupId]);

  const updateActiveGroupLayout = useCallback(
    (patch: Partial<CanvasGroupLayout>, groupId?: string) => {
      const target = groupId ? groups.find((group) => group.id === groupId) : activeLayoutGroup;
      const layout = target?.layout;
      if (!target || !layout) return;
      const g = target;
      const old = layout;
      // Capture the frame BEFORE the layout change so the outer top-left stays
      // fixed while changed padding shifts content (frame is derived live, so
      // re-deriving it after the change would cancel the new padding).
      const baseline = groupFrameBox(g, nodes, groups, (node) => nodeBounds(node));
      const nextGroups = groups.map((item) =>
        item.id === g.id
          ? {
              ...item,
              layout: {
                ...old,
                ...patch,
                padding: { ...old.padding, ...(patch.padding ?? {}) },
                childOrder: [...old.childOrder]
              }
            }
          : item
      );
      const updated = nextGroups.find((item) => item.id === g.id)!;
      const reflow = applyGroupLayoutPositions(updated, nodes, nextGroups, (node) => nodeBounds(node), baseline ?? undefined);
      commitCanvasChange({ nodes: applyPositionPatch(nodes, reflow), groups: nextGroups });
    },
    [activeLayoutGroup, applyPositionPatch, applyGroupLayoutPositions, commitCanvasChange, groups, nodes]
  );

  const toggleAutoLayout = useCallback((groupId?: string) => {
    const selectedIds = new Set(selectedCanvasNodes.map((node) => node.id));
    const target = groupId
      ? groups.find((group) => group.id === groupId)
      : (() => {
          const owning = groups.filter((group) => group.nodeIds.some((id) => selectedIds.has(id)));
          return owning.length === 1 ? owning[0] : undefined;
        })();
    if (!target) return;
    const turningOn = !target.layout;

    let nextGroups: CanvasGroup[];
    if (turningOn) {
      const memberNodes = target.nodeIds
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is ScatterNode => Boolean(n));
      // Persisted container state: axis/gap/padding/alignment/child order.
      const childOrder = [...memberNodes].sort((a, b) => a.position.x - b.position.x).map((n) => n.id);
      const layout = defaultGroupLayout("horizontal", childOrder);
      nextGroups = groups.map((group) =>
        group.id === target.id
          ? { ...group, nodeIds: [...group.nodeIds], childGroupIds: [...group.childGroupIds], layout }
          : group
      );
    } else {
      nextGroups = groups.map((group) => {
        if (group.id !== target.id) return group;
        const { layout: _layout, ...rest } = { ...group, nodeIds: [...group.nodeIds], childGroupIds: [...group.childGroupIds] };
        return rest;
      });
    }

    const updated = nextGroups.find((g) => g.id === target.id)!;
    let nextNodes = nodes;
    if (turningOn) {
      const patch = applyGroupLayoutPositions(updated, nodes, nextGroups, boundsOfNode);
      nextNodes = applyPositionPatch(nodes, patch);
    }
    commitCanvasChange({ nodes: nextNodes, groups: nextGroups });
    setStatus(turningOn ? t("canvas.autoLayoutOn") : t("canvas.autoLayoutOff"));
  }, [boundsOfNode, commitCanvasChange, groups, nodes, selectedCanvasNodes, setStatus, t]);

  const resizeGroupFrame = useCallback((groupId: string, width: number, height: number, dimension?: "width" | "height") => {
    const frame = renderedGroups.find((group) => group.id === groupId);
    if (!frame) return;
    const nextWidth = Math.min(10000, Math.max(80, Math.round(Number.isFinite(width) ? width : frame.width)));
    const nextHeight = Math.min(10000, Math.max(60, Math.round(Number.isFinite(height) ? height : frame.height)));
    commitCanvasChange({ groups: groups.map((group) => group.id === groupId ? {
      ...group,
      bounds: { x: frame.x, y: frame.y, width: nextWidth, height: nextHeight },
      ...(group.layout && dimension ? {
        layout: { ...group.layout, [dimension === "width" ? "widthSizing" : "heightSizing"]: "fixed" as const }
      } : {})
    } : group) });
  }, [commitCanvasChange, groups, renderedGroups]);

  const setGroupSizing = useCallback((groupId: string, dimension: "width" | "height", mode: "fixed" | "hug") => {
    const group = groups.find((item) => item.id === groupId);
    const frame = renderedGroups.find((item) => item.id === groupId);
    if (!group?.layout || !frame) return;
    const bounds = group.bounds ?? { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
    commitCanvasChange({ groups: groups.map((item) => item.id === groupId ? {
      ...item,
      bounds: {
        ...bounds,
        ...(dimension === "width" ? { width: frame.width } : { height: frame.height })
      },
      layout: { ...item.layout!, [dimension === "width" ? "widthSizing" : "heightSizing"]: mode }
    } : item) });
  }, [commitCanvasChange, groups, renderedGroups]);

  const updateGroupAppearance = useCallback((groupId: string, patch: Partial<CanvasGroupAppearance>) => {
    const current = groups.find((group) => group.id === groupId);
    if (!current) return;
    const appearance: CanvasGroupAppearance = {
      opacity: current.appearance?.opacity ?? 100,
      radius: current.appearance?.radius ?? 16,
      cornerRadii: {
        topLeft: current.appearance?.cornerRadii?.topLeft ?? current.appearance?.radius ?? 16,
        topRight: current.appearance?.cornerRadii?.topRight ?? current.appearance?.radius ?? 16,
        bottomRight: current.appearance?.cornerRadii?.bottomRight ?? current.appearance?.radius ?? 16,
        bottomLeft: current.appearance?.cornerRadii?.bottomLeft ?? current.appearance?.radius ?? 16
      },
      fill: current.appearance?.fill ?? "#d9d9d9",
      fillOpacity: current.appearance?.fillOpacity ?? 8,
      fillVisible: current.appearance?.fillVisible ?? true,
      stroke: current.appearance?.stroke ?? "#818181",
      strokeWidth: current.appearance?.strokeWidth ?? 1,
      strokeVisible: current.appearance?.strokeVisible ?? true,
      clipContent: current.appearance?.clipContent ?? false,
      ...patch
    };
    appearance.opacity = Math.min(100, Math.max(0, appearance.opacity));
    appearance.radius = Math.min(120, Math.max(0, appearance.radius));
    appearance.fillOpacity = Math.min(100, Math.max(0, appearance.fillOpacity));
    appearance.strokeWidth = Math.min(12, Math.max(0, appearance.strokeWidth));
    appearance.cornerRadii = {
      topLeft: Math.min(120, Math.max(0, appearance.cornerRadii?.topLeft ?? appearance.radius)),
      topRight: Math.min(120, Math.max(0, appearance.cornerRadii?.topRight ?? appearance.radius)),
      bottomRight: Math.min(120, Math.max(0, appearance.cornerRadii?.bottomRight ?? appearance.radius)),
      bottomLeft: Math.min(120, Math.max(0, appearance.cornerRadii?.bottomLeft ?? appearance.radius))
    };
    if (!/^#[0-9a-f]{6}$/i.test(appearance.fill)) appearance.fill = current.appearance?.fill || "#d9d9d9";
    if (!/^#[0-9a-f]{6}$/i.test(appearance.stroke)) appearance.stroke = current.appearance?.stroke || "#818181";
    commitCanvasChange({ groups: groups.map((group) => group.id === groupId ? { ...group, appearance } : group) });
  }, [commitCanvasChange, groups]);

  const deleteSelectedNodes = useCallback(() => {
    const removedIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id));
    if (!removedIds.size) return;
    const removedNodes = nodes.filter((node) => removedIds.has(node.id));
    const nextNodes0 = nodes.filter((node) => !removedIds.has(node.id));
    const nextEdges = edgesForExistingNodes(edges, nextNodes0);
    const nextNodes = normalizeReferenceNodes(nextNodes0, nextEdges);
    const nextGroups = pruneGroupsAfterNodeRemoval([...removedIds], groups);
    setModelLibrary((current) => {
      const next = pruneSavedMediaForRemovedAttachments(current, removedNodes.flatMap((node) => node.data.attachments), nextNodes0);
      return next.length === current.length ? current : next;
    });
    clearConnectionHoverTarget();
    commitCanvasChange({
      nodes: nextNodes,
      edges: nextEdges,
      groups: nextGroups
    });
    setSelectedEdgeIds((current) => current.filter((edgeId) => nextEdges.some((edge) => edge.id === edgeId)));
    if (selectedNodeId && removedIds.has(selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [clearConnectionHoverTarget, commitCanvasChange, edges, groups, nodes, normalizeReferenceNodes, selectedNodeId, setModelLibrary, setSelectedNodeId]);

  const updateReferenceAlias = useCallback(
    (nodeId: string, mediaNodeId: string, alias: string) => {
      const taskNode = nodes.find((node) => node.id === nodeId);
      if (!taskNode) return;
      const assignments = taskNode.data.referenceAssignments ?? {};
      const record = assignments[mediaNodeId];
      if (!record) return;
      const trimmed = alias.trim();
      if (!isValidAlias(trimmed, record.kind)) return;
      const takenByOther = Object.entries(assignments).some(
        ([id, item]) => id !== mediaNodeId && item.alias === trimmed
      );
      if (takenByOther || trimmed === record.alias) return;

      const body = replaceAliasInBody(taskNode.data.body ?? "", record.alias, trimmed);
      const nextAssignments = { ...assignments, [mediaNodeId]: { ...record, alias: trimmed } };
      commitCanvasChange({
        nodes: nodes.map((node) =>
          node.id === nodeId
            ? { ...node, data: { ...node.data, referenceAssignments: nextAssignments, body } }
            : node
        )
      });
    },
    [commitCanvasChange, nodes]
  );

  const updateReferencePurpose = useCallback(
    (nodeId: string, mediaNodeId: string, purpose: string) => {
      const taskNode = nodes.find((node) => node.id === nodeId);
      if (!taskNode) return;
      const assignments = taskNode.data.referenceAssignments ?? {};
      const record = assignments[mediaNodeId];
      if (!record) return;
      const nextAssignments = { ...assignments, [mediaNodeId]: { ...record, purpose } };
      commitCanvasChange({
        nodes: nodes.map((node) =>
          node.id === nodeId
            ? { ...node, data: { ...node.data, referenceAssignments: nextAssignments } }
            : node
        )
      });
    },
    [commitCanvasChange, nodes]
  );

  const updateReferenceRole = useCallback(
    (nodeId: string, mediaNodeId: string, analysisOnly: boolean) => {
      const taskNode = nodes.find((node) => node.id === nodeId);
      if (!taskNode) return;
      const assignments = taskNode.data.referenceAssignments ?? {};
      const record = assignments[mediaNodeId];
      if (!record) return;
      const depthOutputIds = depthOutputVideoIds(nodes, edges);
      const mediaNode = nodes.find((node) => node.id === mediaNodeId);
      const isProtectedTargetMedia = Boolean(mediaNode && isTargetMediaNode(mediaNode, nodes, edges) && !depthOutputIds.has(mediaNodeId));
      const result = updateTaskReferenceRole(assignments, taskNode.data.body ?? "", mediaNodeId, analysisOnly || isProtectedTargetMedia, depthOutputIds.has(mediaNodeId));
      if (result.assignments === assignments && result.body === undefined) return;
      commitCanvasChange({
        nodes: nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  referenceAssignments: result.assignments,
                  body: result.body ?? taskNode.data.body ?? ""
                }
              }
            : node
        )
      });
    },
    [commitCanvasChange, edges, nodes]
  );

  const moveReference = useCallback(
    (nodeId: string, mediaNodeId: string, direction: -1 | 1) => {
      const taskNode = nodes.find((node) => node.id === nodeId);
      if (!taskNode) return;
      const assignments = taskNode.data.referenceAssignments ?? {};
      const entries = Object.entries(assignments).sort((a, b) => a[1].order - b[1].order);
      const index = entries.findIndex(([id]) => id === mediaNodeId);
      const targetIndex = index + direction;
      if (index < 0 || targetIndex < 0 || targetIndex >= entries.length) return;

      const next = [...entries];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      const nextAssignments: typeof assignments = {};
      next.forEach(([id, item], i) => {
        nextAssignments[id] = { ...item, order: i + 1 };
      });
      commitCanvasChange({
        nodes: nodes.map((node) =>
          node.id === nodeId
            ? { ...node, data: { ...node.data, referenceAssignments: nextAssignments } }
            : node
        )
      });
    },
    [commitCanvasChange, nodes]
  );

  const reorderReferences = useCallback(
    (nodeId: string, requestedMediaIds: string[]) => {
      const taskNode = nodes.find((node) => node.id === nodeId);
      if (!taskNode) return;
      const assignments = taskNode.data.referenceAssignments ?? {};
      const incomingMediaIds = edges
        .filter((edge) => edge.target === nodeId && !edge.targetHandle)
        .map((edge, index) => ({
          id: edge.source,
          index,
          node: nodes.find((node) => node.id === edge.source)
        }))
        .filter((item) => isMediaNode(item.node) && (mediaKindOf(item.node) === "image" || mediaKindOf(item.node) === "video"))
        .sort((a, b) => (assignments[a.id]?.order ?? a.index) - (assignments[b.id]?.order ?? b.index))
        .map((item) => item.id);
      const incomingSet = new Set(incomingMediaIds);
      const ordered = requestedMediaIds.filter((id, index) => incomingSet.has(id) && requestedMediaIds.indexOf(id) === index);
      for (const id of incomingMediaIds) if (!ordered.includes(id)) ordered.push(id);
      const nextAssignments = { ...assignments };
      ordered.forEach((id, index) => {
        nextAssignments[id] = { ...nextAssignments[id], order: index + 1 };
      });
      commitCanvasChange({
        nodes: nodes.map((node) => node.id === nodeId
          ? { ...node, data: { ...node.data, referenceAssignments: nextAssignments } }
          : node)
      });
    },
    [commitCanvasChange, edges, nodes]
  );

  const unlinkReference = useCallback(
    (nodeId: string, mediaNodeId: string) => {
      const nextEdges = edges.filter((edge) => !(edge.source === mediaNodeId && edge.target === nodeId && !edge.targetHandle));
      const nextNodes = normalizeReferenceNodes(nodes, nextEdges);
      commitCanvasChange({
        nodes: nextNodes,
        edges: nextEdges
      });
    },
    [commitCanvasChange, edges, nodes, normalizeReferenceNodes]
  );

  const focusCanvasNodeInView = useCallback((nodeId: string): void => {
    const current = useScatterStore.getState();
    const target = current.nodes.find((node) => node.id === nodeId);
    if (!target) return;
    setSelectedGroupId(null);
    setSelectedGroupIds([]);
    setSelectedEdgeIds([]);
    setSelectedNodeId(nodeId);
    replaceCanvasLive({ nodes: current.nodes.map((node) => ({ ...node, selected: node.id === nodeId })) });
    const bounds = nodeBounds(target);
    window.requestAnimationFrame(() => {
      void flowInstanceRef.current?.setCenter(target.position.x + bounds.width / 2, target.position.y + bounds.height / 2, {
        duration: 240,
        zoom: canvasViewportRef.current.zoom
      });
    });
  }, [replaceCanvasLive, setSelectedEdgeIds, setSelectedGroupId, setSelectedGroupIds, setSelectedNodeId]);

  useEffect(() => {
    setTaskNodeActions({
      updateNodeData,
      updateReplicationScope,
      beginNodeEdit: beginHistoryTransaction,
      commitNodeEdit: commitHistoryTransaction,
      chooseFilesForNode,
      chooseViggleMaterialsForNode,
      addViggleMaterialsForNode,
      addFilesToNode,
      replaceFilesForNode,
      openMediaPickerForNode,
      removeAttachment,
      setVideoAudioEnabled,
      createConnectedNode,
      createVideoInputForFrameExtraction,
      createVideoInputForVideoProcessing,
      createMediaInputForFirstFrameReplace,
      duplicateNode,
      copyNodeToClipboard: (nodeId) => {
        if (!project) return;
        const source = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
        if (!source) return;
        canvasNodesClipboardRef.current = {
          projectPath: project.path,
          nodes: [cloneCanvasNode(source)],
          edges: [],
          groups: []
        };
        canvasClipboardPasteCountRef.current = 0;
      },
      addNodeToAssets: (nodeId, category) => {
        const source = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
        if (!source) return;
        const attachments = source.data.attachments.filter((attachment) => attachment.kind === "image" || attachment.kind === "video");
        if (!attachments.length) return;
        setModelLibrary((current) => {
          const knownAttachmentIds = new Set(current.map((item) => item.attachmentId));
          const categoryTag = category ? `${category}-asset` : null;
          const updatedCurrent = categoryTag
            ? current.map((item) => attachments.some((attachment) => attachment.id === item.attachmentId) && !item.tags.includes(categoryTag)
              ? { ...item, tags: [...item.tags, categoryTag] }
              : item)
            : current;
          const additions: ModelLibraryItem[] = attachments.filter((attachment) => !knownAttachmentIds.has(attachment.id)).map((attachment) => ({
            id: nanoid(),
            name: attachment.originalName,
            tags: [...new Set([...(attachment.eagleTags || []), ...(category ? [`${category}-asset`] : [])])],
            source: attachment.source === "generated" ? "generated" : "upload",
            attachmentId: attachment.id,
            storedPath: attachment.storedPath,
            relativePath: attachment.relativePath,
            fileUrl: attachment.fileUrl,
            ...(attachment.remoteUrl ? { remoteUrl: attachment.remoteUrl } : {}),
            ...(attachment.remoteProvider ? { remoteProvider: attachment.remoteProvider } : {}),
            ...(attachment.remoteAssetId ? { remoteAssetId: attachment.remoteAssetId } : {}),
            originalName: attachment.originalName,
            mime: attachment.mime,
            size: attachment.size,
            createdAt: new Date().toISOString()
          }));
          return additions.length ? [...updatedCurrent, ...additions] : updatedCurrent;
        });
      },
      deleteNode,
      runNode: (nodeId, mode, promptOutputPath) => runWithGenerationHistory(nodeId, () => runNode(nodeId, mode, promptOutputPath)),
      runPromptNode: (nodeId) => runWithGenerationHistory(nodeId, () => runPromptNode(nodeId)),
      runModelCallNode: (nodeId) => runWithGenerationHistory(nodeId, () => runModelCallNode(nodeId)),
      runReplicationNode: (nodeId) => runWithGenerationHistory(nodeId, () => runReplicationNode(nodeId)),
      runDepthConversion: (nodeId) => runWithGenerationHistory(nodeId, () => runDepthConversion(nodeId)),
      runVideoFrameExtraction: (nodeId) => runWithGenerationHistory(nodeId, () => runVideoFrameExtraction(nodeId)),
      runAudioExtraction: (nodeId) => runWithGenerationHistory(nodeId, () => runAudioExtraction(nodeId)),
      runVideoProcessing: (nodeId) => runWithGenerationHistory(nodeId, () => runVideoProcessing(nodeId)),
      runVideoFirstFrameReplace: (nodeId) => runWithGenerationHistory(nodeId, () => runVideoFirstFrameReplace(nodeId)),
      runPixverseGeneration: (nodeId) => runWithGenerationHistory(nodeId, () => runPixverseGeneration(nodeId)),
      runViggleRemake: (nodeId) => runWithGenerationHistory(nodeId, () => runViggleRemake(nodeId)),
      runViggleImageGeneration: (nodeId) => runWithGenerationHistory(nodeId, () => runViggleImageGeneration(nodeId)),
      stopViggleImageGeneration,
      runViggleSwapDemo: (nodeId) => runWithGenerationHistory(nodeId, () => runViggleSwapDemo(nodeId)),
      runViggleSwapDemo2: (nodeId) => runWithGenerationHistory(nodeId, () => runViggleSwapDemo2(nodeId)),
      stopViggleSwapDemo,
      restoreAndRetryGeneration,
      selectCanvasNode: focusCanvasNodeInView,
      navigateToCanvasNode: (nodeId, returnNodeId) => {
        setCanvasNodeReturnId(returnNodeId);
        focusCanvasNodeInView(nodeId);
      },
      openNodeDetail: (nodeId: string) => { setSelectedNodeId(nodeId); setDrawer("node"); },
      openTimelineEditor: (nodeId: string) => { beginHistoryTransaction(); setTimelineEditorNodeId(nodeId); },
      openDirectorDesk: (nodeId: string) => {
        const target = useScatterStore.getState().nodes.find((node) => node.id === nodeId);
        if (!target || target.data.nodeKind !== "director-desk") return;
        useDirectorDeskStore.getState().openDirectorDesk(nodeId, target.data.directorScene);
      },
      openVigglePresets: (nodeId: string) => { setPresetsNodeId(nodeId); setPresetsOpen(true); },
      updateReferenceAlias,
      updateReferencePurpose,
      updateReferenceRole,
      moveReference,
      reorderReferences,
      unlinkReference
    });
  }, [addFilesToNode, addViggleMaterialsForNode, beginHistoryTransaction, chooseFilesForNode, chooseViggleMaterialsForNode, commitHistoryTransaction, createConnectedNode, createMediaInputForFirstFrameReplace, createVideoInputForFrameExtraction, createVideoInputForVideoProcessing, deleteNode, duplicateNode, focusCanvasNodeInView, project, moveReference, nodeBounds, openMediaPickerForNode, reorderReferences, removeAttachment, replaceCanvasLive, replaceFilesForNode, restoreAndRetryGeneration, runDepthConversion, runVideoFrameExtraction, runAudioExtraction, runVideoProcessing, runVideoFirstFrameReplace, runNode, runPromptNode, runModelCallNode, runReplicationNode, runPixverseGeneration, runViggleRemake, runViggleImageGeneration, runWithGenerationHistory, stopViggleImageGeneration, runViggleSwapDemo, runViggleSwapDemo2, stopViggleSwapDemo, setDrawer, setSelectedEdgeIds, setSelectedGroupId, setSelectedGroupIds, setSelectedNodeId, setVideoAudioEnabled, unlinkReference, updateNodeData, updateReferenceAlias, updateReferencePurpose, updateReferenceRole, updateReplicationScope]);

  const onNodesChange = useCallback(
    (changes: NodeChange<ScatterNode>[]) => {
      if (historyPreviewActive) return;
      const nextNodes = applyNodeChanges(changes as NodeChange[], nodes as Node<ScatterNodeData>[]) as ScatterNode[];
      const hasStructuralChange = changes.some((change) => change.type === "add" || change.type === "remove" || change.type === "replace");
      const hasPositionChange = changes.some((change) => change.type === "position");
      const hasDraggingPosition = changes.some((change) => change.type === "position" && change.dragging);
      const removedNodeIds = changes.flatMap((change) => (change.type === "remove" ? [change.id] : []));

      if (hasStructuralChange) {
        clearConnectionHoverTarget();
        commitCanvasChange({
          nodes: nextNodes,
          edges: removedNodeIds.length ? edgesForExistingNodes(edges, nextNodes) : edges
        });
        return;
      }

      if (hasPositionChange) {
        const settledSourceId = optionDuplicateSettledSourceRef.current;
        if (settledSourceId && changes.some((change) => change.type === "position" && change.id === settledSourceId)) {
          return;
        }

        const optionDuplicateDrag = optionDuplicateDragRef.current;
        if (optionDuplicateDrag) {
          const draggedNode = nextNodes.find((node) => node.id === optionDuplicateDrag.sourceId);
          const nextPosition = draggedNode?.position ?? optionDuplicateDrag.lastPosition;
          optionDuplicateDrag.lastPosition = roundPosition(nextPosition);
          optionDuplicateDrag.hasPreview = true;
          nodeDragActiveRef.current = true;
          replaceCanvasLive({ nodes: optionDuplicatePreviewNodes(optionDuplicateDrag, optionDuplicateDrag.lastPosition) });
          setSelectedNodeId(optionDuplicateDrag.duplicateId);
          return;
        }

        if (hasDraggingPosition) {
          nodeDragActiveRef.current = true;
          if (!nodeDragHistoryOpenRef.current) {
            beginHistoryTransaction();
            nodeDragHistoryOpenRef.current = true;
          }
          replaceCanvasLive({ nodes: nextNodes });
          return;
        }

        if (nodeDragHistoryOpenRef.current) {
          nodeDragActiveRef.current = false;
          replaceCanvasLive({ nodes: nextNodes });
          commitHistoryTransaction();
          nodeDragHistoryOpenRef.current = false;
          return;
        }

        nodeDragActiveRef.current = false;
        commitCanvasChange({ nodes: nextNodes });
        return;
      }

      if (!scatterNodesEqualForLive(nodes, nextNodes)) {
        replaceCanvasLive({ nodes: nextNodes });
      }
    },
    [beginHistoryTransaction, clearConnectionHoverTarget, commitCanvasChange, commitHistoryTransaction, edges, historyPreviewActive, nodes, replaceCanvasLive, setSelectedNodeId]
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<ScatterEdge>[]) => {
      if (historyPreviewActive) return;
      const next = applyEdgeChanges(changes as EdgeChange[], edges as Edge[]);
      const nextEdges = next.map((edge) => ({
        id: edge.id,
        source: edge.source,
        sourceHandle: typeof edge.sourceHandle === "string" ? edge.sourceHandle : undefined,
        target: edge.target,
        targetHandle: typeof edge.targetHandle === "string" ? edge.targetHandle : undefined,
        label: typeof (edge as Edge).label === "string" ? ((edge as Edge).label as string) : undefined,
        routePoints: (edge as Edge & { routePoints?: ScatterEdge["routePoints"] }).routePoints
      }));
      const hasDocumentChange = changes.some((change) => change.type !== "select");

      if (hasDocumentChange) {
        commitCanvasChange({
          nodes: normalizeReferenceNodes(nodes, nextEdges),
          edges: nextEdges
        });
        return;
      }

      if (shiftSelectionActive) {
        setSelectedEdgeIds((current) => (current.length ? [] : current));
        return;
      }

      const nextSelectedEdgeIds = next.filter((edge) => Boolean(edge.selected)).map((edge) => edge.id);
      setSelectedEdgeIds((current) => (stringArraysEqual(current, nextSelectedEdgeIds) ? current : nextSelectedEdgeIds));
      if (!scatterEdgesEqual(edges, nextEdges)) {
        replaceCanvasLive({ edges: nextEdges });
      }
    },
    [commitCanvasChange, edges, historyPreviewActive, nodes, normalizeReferenceNodes, replaceCanvasLive, shiftSelectionActive, setSelectedEdgeIds]
  );

  const commitExistingConnection = useCallback(
    (connection: Pick<ScatterEdge, "source" | "sourceHandle" | "target" | "targetHandle">, selectedNodeIdAfterCommit: string) => {
      if (!isConnectionAllowed(connection, edges, nodes)) return false;

      const nextEdges = [...edges, { id: nanoid(), ...connection }];
      const normalizedNodes = normalizeReferenceNodes(
        nodes.map((node) => ({ ...node, selected: node.id === selectedNodeIdAfterCommit })),
        nextEdges
      );
      const sourceNode = normalizedNodes.find((node) => node.id === connection.source);
      const targetNode = normalizedNodes.find((node) => node.id === connection.target);
      const carriesReplicationContext = targetNode?.data.nodeKind === "generic-prompt"
        && (sourceNode?.data.nodeKind === "replication-analysis"
          || sourceNode?.data.nodeKind === "replication-section"
          || sourceNode?.data.nodeKind === "replication-comparison");
      const promptFeedsGeneration = isPixverseGenerationKind(targetNode?.data.nodeKind)
        && sourceNode?.data.nodeKind === "generic-prompt";
      const contextSourceMode = sourceNode?.data.replicationMode
        || (sourceNode ? inferReplicationMode(sourceNode, normalizedNodes, nextEdges) : undefined);
      const contextAnalysisId = sourceNode?.data.nodeKind === "replication-analysis"
        ? sourceNode.id
        : sourceNode?.data.replicationAnalysisNodeId;
      const nextNodes = normalizedNodes.map((node) => {
        if (node.id !== connection.target) return node;
        if (carriesReplicationContext && contextAnalysisId) {
          return {
            ...node,
            data: {
              ...node.data,
              replicationMode: contextSourceMode || node.data.replicationMode,
              replicationAnalysisNodeId: contextAnalysisId
            }
          };
        }
        if (promptFeedsGeneration && sourceNode?.data.replicationAnalysisNodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              replicationMode: sourceNode.data.replicationMode || contextSourceMode || node.data.replicationMode,
              replicationAnalysisNodeId: sourceNode.data.replicationAnalysisNodeId
            }
          };
        }
        return node;
      });
      commitCanvasChange({
        nodes: nextNodes,
        edges: nextEdges
      });
      setSelectedNodeId(selectedNodeIdAfterCommit);
      return true;
    },
    [commitCanvasChange, edges, nodes, normalizeReferenceNodes, setSelectedNodeId]
  );

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => {
      const validationEdges = reconnectingEdgeIdRef.current
        ? edges.filter((edge) => edge.id !== reconnectingEdgeIdRef.current)
        : edges;
      return isConnectionAllowed({ source: connection.source, sourceHandle: connection.sourceHandle || undefined, target: connection.target, targetHandle: connection.targetHandle || undefined }, validationEdges, nodes);
    },
    [edges, nodes]
  );

  const handleReconnectStart = useCallback(
    (_event: ReactMouseEvent, edge: Edge, _handleType: HandleType): void => {
      reconnectingEdgeIdRef.current = edge.id;
      reconnectSucceededRef.current = false;
      connectionStartRef.current = null;
      clearConnectionHoverTarget();
      setIsConnecting(true);
    },
    [clearConnectionHoverTarget]
  );

  const handleReconnect = useCallback<OnReconnect<Edge>>(
    (oldEdge, newConnection) => {
      const remainingEdges = edges.filter((edge) => edge.id !== oldEdge.id);
      const connection = {
        source: newConnection.source,
        sourceHandle: newConnection.sourceHandle || undefined,
        target: newConnection.target,
        targetHandle: newConnection.targetHandle || undefined
      };
      if (!isConnectionAllowed(connection, remainingEdges, nodes)) return;
      const nextEdges = edges.map((edge) => edge.id === oldEdge.id
        ? { id: edge.id, ...connection }
        : edge);
      commitCanvasChange({ nodes: normalizeReferenceNodes(nodes, nextEdges), edges: nextEdges });
      reconnectSucceededRef.current = true;
    },
    [commitCanvasChange, edges, nodes, normalizeReferenceNodes]
  );

  const handleReconnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, edge: Edge, fixedHandleType: HandleType, _connectionState: FinalConnectionState): void => {
      setIsConnecting(false);
      const succeeded = reconnectSucceededRef.current;
      reconnectSucceededRef.current = false;
      reconnectingEdgeIdRef.current = null;
      connectionStartRef.current = null;
      connectionSucceededRef.current = false;
      clearConnectionHoverTarget();
      if (succeeded) return;

      const clientPosition = eventClientPosition(event);
      const nearbyNodeId = nodeIdNearConnectionEvent(event);
      if (!nearbyNodeId) {
        const nextEdges = edges.filter((item) => item.id !== edge.id);
        if (nextEdges.length === edges.length) return;
        commitCanvasChange({ nodes: normalizeReferenceNodes(nodes, nextEdges), edges: nextEdges });
        setSelectedEdgeIds((current) => current.filter((id) => id !== edge.id));
        return;
      }
      if (!clientPosition) return;

      const movedHandleType = fixedHandleType === "source" ? "target" : "source";
      const remainingEdges = edges.filter((item) => item.id !== edge.id);
      const connection = nearestHandleIdsOnNode(nearbyNodeId, movedHandleType, clientPosition)
        .map((handleId) => movedHandleType === "source"
          ? { source: nearbyNodeId, sourceHandle: handleId, target: edge.target, targetHandle: edge.targetHandle || undefined }
          : { source: edge.source, sourceHandle: edge.sourceHandle || undefined, target: nearbyNodeId, targetHandle: handleId })
        .find((candidate) => isConnectionAllowed(candidate, remainingEdges, nodes));
      if (!connection) return;

      const nextEdges = edges.map((item) => item.id === edge.id ? { id: item.id, ...connection } : item);
      commitCanvasChange({ nodes: normalizeReferenceNodes(nodes, nextEdges), edges: nextEdges });
    },
    [clearConnectionHoverTarget, commitCanvasChange, edges, nodes, normalizeReferenceNodes, setSelectedEdgeIds]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      const didCommit = commitExistingConnection({ source: connection.source, sourceHandle: connection.sourceHandle || undefined, target: connection.target, targetHandle: connection.targetHandle || undefined }, connection.target);
      connectionSucceededRef.current = didCommit;
      if (didCommit) clearConnectionHoverTarget();
    },
    [clearConnectionHoverTarget, commitExistingConnection]
  );

  const handleConnectStart = useCallback<OnConnectStart>(
    (_event, params) => {
      setIsConnecting(true);
      if (reconnectingEdgeIdRef.current) {
        connectionStartRef.current = null;
        return;
      }
      connectionSucceededRef.current = false;
      clearConnectionHoverTarget();

      if (!params.nodeId || !params.handleType) {
        connectionStartRef.current = null;
        return;
      }

      const hasExistingParent = params.handleType === "target" && edges.some((edge) => edge.target === params.nodeId);
      const hasExistingHandleParent = params.handleType === "target" && Boolean(params.handleId) && edges.some((edge) => edge.target === params.nodeId && edge.targetHandle === params.handleId);
      const startNode = nodes.find((node) => node.id === params.nodeId);
      const acceptsMultipleInputs = startNode?.data.nodeKind === "model-call"
        || isPixverseGenerationKind(startNode?.data.nodeKind)
        || startNode?.data.nodeKind === "viggle-remake"
        || startNode?.data.nodeKind === "replication-comparison"
        || startNode?.data.nodeKind === "video-first-frame-replace"
        || startNode?.data.nodeKind === "viggle-image-generation"
        || startNode?.data.nodeKind === "multitrack-editor";
      if ((hasExistingParent && !params.handleId && !acceptsMultipleInputs) || hasExistingHandleParent) {
        connectionStartRef.current = null;
        return;
      }

      connectionStartRef.current = {
        nodeId: params.nodeId,
        handleType: params.handleType,
        handleId: params.handleId || undefined
      };
      setSelectedNodeId(params.nodeId);
      replaceCanvasLive({ nodes: nodes.map((node) => ({ ...node, selected: node.id === params.nodeId })) });
    },
    [clearConnectionHoverTarget, edges, nodes, replaceCanvasLive, setSelectedNodeId]
  );

  const handleConnectEnd = useCallback<OnConnectEnd>(
    (event, connectionState) => {
      setIsConnecting(false);
      if (reconnectingEdgeIdRef.current) {
        connectionStartRef.current = null;
        connectionSucceededRef.current = false;
        clearConnectionHoverTarget();
        return;
      }

      const connectionStart = connectionStartRef.current;
      const connectedSuccessfully = connectionSucceededRef.current || connectionState.isValid === true;
      const hoveredNodeId = connectionHoverTargetRef.current?.hoveredNodeId ?? nodeIdFromConnectionEvent(event);
      connectionStartRef.current = null;
      connectionSucceededRef.current = false;
      clearConnectionHoverTarget();

      if (connectedSuccessfully || !project || !isCanvasView || !connectionStart) return;

      if (hoveredNodeId) {
        const hoveredConnection = connectionFromStart(connectionStart, hoveredNodeId);
        if (hoveredConnection) {
          commitExistingConnection(hoveredConnection, hoveredNodeId);
        }
        return;
      }

      if (connectionState.toHandle || connectionState.toNode) return;

      const clientPosition = eventClientPosition(event);
      const canvasRect = canvasShellRef.current?.getBoundingClientRect();
      if (!clientPosition || !canvasRect) return;
      const isInsideCanvas =
        clientPosition.x >= canvasRect.left &&
        clientPosition.x <= canvasRect.right &&
        clientPosition.y >= canvasRect.top &&
        clientPosition.y <= canvasRect.bottom;
      if (!isInsideCanvas) return;

      const flowPosition = flowInstanceRef.current?.screenToFlowPosition(clientPosition);
      if (!flowPosition) return;

      const sourceNode = nodes.find((node) => node.id === connectionStart.nodeId);
      if (!sourceNode) return;

      const nodePosition = findConnectionDropPosition(flowPosition, connectionStart.handleType, sourceNode, nodes);
      const leftLimit = Math.max(12, canvasRect.width - 292);
      const topLimit = Math.max(12, canvasRect.height - 480);
      setConnectionNodePicker({
        start: connectionStart,
        flowPosition: nodePosition,
        left: Math.max(12, Math.min(clientPosition.x - canvasRect.left + 12, leftLimit)),
        top: Math.max(12, Math.min(clientPosition.y - canvasRect.top + 12, topLimit))
      });
    },
    [clearConnectionHoverTarget, commitExistingConnection, isCanvasView, nodes, project]
  );

  const handleNodeDragStart = useCallback<OnNodeDrag<Node>>(
    (event, node) => {
      nodeDragActiveRef.current = true;

      if (!event.altKey) return;
      const source = nodes.find((item) => item.id === node.id);
      if (!source) return;

      optionDuplicateDragRef.current = {
        sourceId: node.id,
        duplicateId: nanoid(),
        originalNodes: nodes.map(cloneCanvasNode),
        lastPosition: source.position,
        hasPreview: false
      };
      beginHistoryTransaction();
    },
    [beginHistoryTransaction, nodes]
  );

  // --- Interactive section title: selecting/moving the title acts on the
  // section container and all its descendants, while clicks on child nodes
  // remain available to React Flow.
  const groupFrameDragRef = useRef<{
    groupId: string;
    startFlow: FlowPosition;
    startPositions: Map<string, FlowPosition>;
    startGroupBounds: Map<string, CanvasBox>;
    moved: boolean;
  } | null>(null);

  const onGroupFramePointerDown = useCallback(
    (groupId: string, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || panModeActive) return;
      event.stopPropagation();
      const state = useScatterStore.getState();
      const memberIds = collectGroupMemberIds(groupId, state.groups);
      const sectionIds = new Set(collectGroupTreeIds(groupId, state.groups));
      const startFlow =
        flowInstanceRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY }) ?? {
          x: event.clientX,
          y: event.clientY
        };
      const startPositions = new Map(
        state.nodes.filter((n) => memberIds.includes(n.id)).map((n) => [n.id, { ...n.position }])
      );
      const startGroupBounds = new Map(
        state.groups
          .filter((group) => sectionIds.has(group.id))
          .map((group) => [group.id, groupFrameBox(group, state.nodes, state.groups, (node) => nodeBounds(node))])
          .filter((entry): entry is [string, CanvasBox] => Boolean(entry[1]))
      );
      groupFrameDragRef.current = { groupId, startFlow, startPositions, startGroupBounds, moved: false };
      setSelectedGroupId(groupId);
      setRenamingGroupId(null);
      replaceCanvasLive({ nodes: state.nodes.map((node) => ({ ...node, selected: false })) });
      setSelectedNodeId(null);
      setSelectedEdgeIds([]);

      const onMove = (ev: PointerEvent): void => {
        const drag = groupFrameDragRef.current;
        if (!drag) return;
        const cur =
          flowInstanceRef.current?.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }) ?? {
            x: ev.clientX,
            y: ev.clientY
          };
        const dx = cur.x - drag.startFlow.x;
        const dy = cur.y - drag.startFlow.y;
        if (!drag.moved && Math.hypot(dx, dy) < 2) return;
        if (!drag.moved) {
          drag.moved = true;
          beginHistoryTransaction();
        }
        const current = useScatterStore.getState();
        replaceCanvasLive({
          nodes: current.nodes.map((node) => {
            const start = drag.startPositions.get(node.id);
            return start ? { ...node, position: { x: start.x + dx, y: start.y + dy } } : node;
          }),
          groups: current.groups.map((group) => {
            const start = drag.startGroupBounds.get(group.id);
            return start ? { ...group, bounds: { ...start, x: start.x + dx, y: start.y + dy } } : group;
          })
        });
      };

      const onUp = (): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        const drag = groupFrameDragRef.current;
        groupFrameDragRef.current = null;
        if (!drag) return;
        if (drag.moved) {
          commitHistoryTransaction();
          return;
        }
        const current = useScatterStore.getState();
        replaceCanvasLive({ nodes: current.nodes.map((node) => ({ ...node, selected: false })) });
        setSelectedNodeId(null);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [beginHistoryTransaction, commitHistoryTransaction, panModeActive, replaceCanvasLive, setSelectedEdgeIds, setSelectedGroupId, setSelectedNodeId]
  );

  const onGroupResizePointerDown = useCallback(
    (groupId: string, handle: GroupResizeHandle, event: ReactPointerEvent<HTMLSpanElement>) => {
      if (event.button !== 0 || panModeActive) return;
      event.stopPropagation();
      event.preventDefault();
      const state = useScatterStore.getState();
      const group = state.groups.find((item) => item.id === groupId);
      const startBounds = group && groupFrameBox(group, state.nodes, state.groups, (node) => nodeBounds(node));
      if (!startBounds) return;
      const startFlow = flowInstanceRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY }) ?? {
        x: event.clientX,
        y: event.clientY
      };
      groupResizeRef.current = { groupId, handle, startFlow, startBounds, moved: false };
      setSelectedGroupId(groupId);
      setRenamingGroupId(null);
      replaceCanvasLive({ nodes: state.nodes.map((node) => ({ ...node, selected: false })) });
      setSelectedNodeId(null);
      setSelectedEdgeIds([]);

      const onMove = (ev: PointerEvent): void => {
        const drag = groupResizeRef.current;
        if (!drag) return;
        const currentFlow = flowInstanceRef.current?.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }) ?? {
          x: ev.clientX,
          y: ev.clientY
        };
        const dx = currentFlow.x - drag.startFlow.x;
        const dy = currentFlow.y - drag.startFlow.y;
        if (!drag.moved && Math.hypot(dx, dy) < 2) return;
        if (!drag.moved) {
          drag.moved = true;
          beginHistoryTransaction();
        }
        const minimum = 80 / Math.max(canvasViewport.zoom, 0.01);
        let left = drag.startBounds.x;
        let top = drag.startBounds.y;
        let right = drag.startBounds.x + drag.startBounds.width;
        let bottom = drag.startBounds.y + drag.startBounds.height;
        if (drag.handle.includes("w")) left = Math.min(right - minimum, drag.startBounds.x + dx);
        if (drag.handle.includes("e")) right = Math.max(left + minimum, drag.startBounds.x + drag.startBounds.width + dx);
        if (drag.handle.includes("n")) top = Math.min(bottom - minimum, drag.startBounds.y + dy);
        if (drag.handle.includes("s")) bottom = Math.max(top + minimum, drag.startBounds.y + drag.startBounds.height + dy);
        const bounds = { x: left, y: top, width: right - left, height: bottom - top };
        const current = useScatterStore.getState();
        replaceCanvasLive({
          groups: current.groups.map((item) => item.id === drag.groupId ? { ...item, bounds } : item)
        });
      };

      const onUp = (): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        const drag = groupResizeRef.current;
        groupResizeRef.current = null;
        if (!drag?.moved) return;
        const current = useScatterStore.getState();
        const resized = current.groups.find((item) => item.id === drag.groupId);
        const resizedBounds = resized?.bounds;
        if (resizedBounds) {
          const memberIds = collectGroupMemberIds(drag.groupId, current.groups);
          const newlyContainedIds = current.nodes.filter((node) => {
            const box = nodeBounds(node);
            return node.position.x >= resizedBounds.x
              && node.position.y >= resizedBounds.y
              && node.position.x + box.width <= resizedBounds.x + resizedBounds.width
              && node.position.y + box.height <= resizedBounds.y + resizedBounds.height;
          }).map((node) => node.id);
          const affectedIds = [...new Set([...memberIds, ...newlyContainedIds])];
          const referenceNodes = current.history?.transactionStart?.nodes ?? current.nodes;
          const nextGroups = syncNodeGroupsToSections(affectedIds, current.nodes, current.groups, (node) => nodeBounds(node), referenceNodes);
          current.commitCanvasChange({ groups: nextGroups });
        }
        commitHistoryTransaction();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [beginHistoryTransaction, canvasViewport.zoom, commitHistoryTransaction, panModeActive, replaceCanvasLive, setSelectedEdgeIds, setSelectedGroupId, setSelectedNodeId]
  );

  const onSectionDrawPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || canvasTool !== "section" || panModeActive) return;
      event.preventDefault();
      event.stopPropagation();
      const startFlow = flowInstanceRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY }) ?? {
        x: event.clientX,
        y: event.clientY
      };
      const startClient = { x: event.clientX, y: event.clientY };
      sectionDrawRef.current = { startFlow, startClient };
      setSectionDraft(null);
      setSelectedGroupId(null);
      setRenamingGroupId(null);
      const state = useScatterStore.getState();
      replaceCanvasLive({ nodes: state.nodes.map((node) => ({ ...node, selected: false })) });
      setSelectedNodeId(null);
      setSelectedEdgeIds([]);

      const toBounds = (flowX: number, flowY: number): CanvasBox => ({
        x: Math.min(startFlow.x, flowX),
        y: Math.min(startFlow.y, flowY),
        width: Math.abs(flowX - startFlow.x),
        height: Math.abs(flowY - startFlow.y)
      });
      const onMove = (ev: PointerEvent): void => {
        const drag = sectionDrawRef.current;
        if (!drag || Math.hypot(ev.clientX - drag.startClient.x, ev.clientY - drag.startClient.y) < 4) return;
        const flow = flowInstanceRef.current?.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }) ?? { x: ev.clientX, y: ev.clientY };
        setSectionDraft(toBounds(flow.x, flow.y));
      };
      const onUp = (ev: PointerEvent): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        const drag = sectionDrawRef.current;
        sectionDrawRef.current = null;
        setSectionDraft(null);
        if (!drag) return;
        const flow = flowInstanceRef.current?.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }) ?? { x: ev.clientX, y: ev.clientY };
        const bounds = toBounds(flow.x, flow.y);
        const minimumSize = 32 / Math.max(canvasViewport.zoom, 0.01);
        if (bounds.width < minimumSize || bounds.height < minimumSize) return;
        createSectionInBounds(bounds);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [canvasTool, canvasViewport.zoom, createSectionInBounds, panModeActive, replaceCanvasLive, setSelectedEdgeIds, setSelectedNodeId]
  );

  // After a drag settles inside an open drag transaction, re-flow every touched
  // Auto Layout group: children dropped inside the frame re-order along the
  // main axis; children whose center landed OUTSIDE the frame detach from the
  // group. Runs INSIDE the drag transaction so it stays one undo step.
  const reflowAutoLayoutAfterDrag = useCallback(() => {
    const state = useScatterStore.getState();
    const draggedIds = new Set(state.nodes.filter((node) => node.selected).map((node) => node.id));
    if (!draggedIds.size) return;
    const touched = state.groups.filter((group) => group.layout && group.nodeIds.some((id) => draggedIds.has(id)));
    if (!touched.length) return;

    let nextNodes = state.nodes;
    let nextGroups = state.groups;
    const baselineNodes = state.history?.transactionStart?.nodes ?? state.nodes;
    for (const group of touched) {
      const baseline = groupFrameBox(group, baselineNodes, nextGroups, (node) => nodeBounds(node));
      if (!baseline) continue;
      const plan = planGroupAfterDrag(group, nextNodes, nextGroups, (node) => nodeBounds(node), baseline);
      if (!plan) continue;
      nextGroups = nextGroups.map((item) => (item.id === plan.group.id ? plan.group : item));
      nextNodes = applyPositionPatch(nextNodes, plan.patch);
    }
    state.commitCanvasChange({ nodes: nextNodes, groups: nextGroups });
  }, []);

  const syncMovedNodesToSections = useCallback((nodeIds: string[]) => {
    const state = useScatterStore.getState();
    const referenceNodes = state.history?.transactionStart?.nodes ?? state.nodes;
    const nextGroups = syncNodeGroupsToSections(nodeIds, state.nodes, state.groups, (node) => nodeBounds(node), referenceNodes);
    if (JSON.stringify(nextGroups) !== JSON.stringify(state.groups)) state.commitCanvasChange({ groups: nextGroups });
  }, []);

  const handleNodeDragStop = useCallback<OnNodeDrag<Node>>(
    (_event, draggedNode) => {
      const optionDuplicateDrag = optionDuplicateDragRef.current;
      if (optionDuplicateDrag) {
        if (!optionDuplicateDrag.hasPreview) {
          optionDuplicateDragRef.current = null;
          nodeDragActiveRef.current = false;
          cancelHistoryTransaction();
          return;
        }

        optionDuplicateDragRef.current = null;
        nodeDragHistoryOpenRef.current = false;
        nodeDragActiveRef.current = false;
        optionDuplicateSettledSourceRef.current = optionDuplicateDrag.sourceId;
        const duplicateNodes = optionDuplicatePreviewNodes(optionDuplicateDrag, optionDuplicateDrag.lastPosition);
        replaceCanvasLive({ nodes: duplicateNodes });
        setSelectedNodeId(optionDuplicateDrag.duplicateId);
        syncMovedNodesToSections([optionDuplicateDrag.duplicateId]);
        commitHistoryTransaction();
        window.setTimeout(() => {
          if (optionDuplicateSettledSourceRef.current === optionDuplicateDrag.sourceId) {
            optionDuplicateSettledSourceRef.current = null;
          }
        }, 0);
        return;
      }

      window.setTimeout(() => {
        nodeDragActiveRef.current = false;
        const selectedIds = useScatterStore.getState().nodes.filter((node) => node.selected).map((node) => node.id);
        const priorityIds = [...selectedIds, draggedNode.id];
        if (!nodeDragHistoryOpenRef.current) return;
        reflowAutoLayoutAfterDrag();
        syncMovedNodesToSections(priorityIds);
        commitHistoryTransaction();
        nodeDragHistoryOpenRef.current = false;
      }, 0);
    },
    [cancelHistoryTransaction, commitHistoryTransaction, reflowAutoLayoutAfterDrag, replaceCanvasLive, setSelectedNodeId, syncMovedNodesToSections]
  );

  const selectCanvasNode = useCallback(
    (nodeId: string | null) => {
      setSelectedNodeId(nodeId);
      setSelectedGroupId(null);
      setRenamingGroupId(null);
    },
    [setSelectedNodeId, setSelectedGroupId]
  );

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      selectCanvasNode(node.id);
    },
    [selectCanvasNode]
  );

  const handleNodeDoubleClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      const kind = (node.data as { nodeKind?: string } | undefined)?.nodeKind;
      if (kind !== "director-desk") return;
      const target = useScatterStore.getState().nodes.find((item) => item.id === node.id);
      if (!target) return;
      useDirectorDeskStore.getState().openDirectorDesk(node.id, target.data.directorScene);
    },
    []
  );

  const handlePaneClick = useCallback(() => {
    selectCanvasNode(null);
    setSelectedEdgeIds([]);
    setHoveredEdgeId(null);
  }, [selectCanvasNode]);

  const handleSelectionStart = useCallback((event: ReactMouseEvent) => {
    selectionStartRef.current = { x: event.clientX, y: event.clientY };
  }, []);

  const handleSelectionEnd = useCallback((event: ReactMouseEvent) => {
    const start = selectionStartRef.current;
    selectionStartRef.current = null;
    const selectedNode = flowInstanceRef.current?.getNodes().find((node) => node.selected);
    selectCanvasNode(selectedNode?.id ?? null);
    if (!start || historyPreviewActive || shiftSelectionActive) return;

    const selection = {
      left: Math.min(start.x, event.clientX),
      right: Math.max(start.x, event.clientX),
      top: Math.min(start.y, event.clientY),
      bottom: Math.max(start.y, event.clientY)
    };
    const intersectedEdgeIds = new Set<string>();
    const edgeElements = document.querySelectorAll<SVGGElement>(".react-flow__edge[data-id]");
    edgeElements.forEach((edgeElement) => {
      const edgeId = edgeElement.dataset.id;
      const path = edgeElement.querySelector<SVGPathElement>("path.react-flow__edge-path");
      if (!edgeId || !path) return;
      try {
        const matrix = path.getScreenCTM();
        const length = path.getTotalLength();
        if (!matrix || !Number.isFinite(length) || length <= 0) return;
        const screenScale = Math.max(0.01, Math.hypot(matrix.a, matrix.b));
        const step = Math.max(0.5, 5 / screenScale);
        for (let distance = 0; distance <= length; distance += step) {
          const point = path.getPointAtLength(distance);
          const screenX = matrix.a * point.x + matrix.c * point.y + matrix.e;
          const screenY = matrix.b * point.x + matrix.d * point.y + matrix.f;
          if (screenX >= selection.left && screenX <= selection.right && screenY >= selection.top && screenY <= selection.bottom) {
            intersectedEdgeIds.add(edgeId);
            break;
          }
        }
      } catch {
        // Ignore SVG paths that are detached while the canvas is updating.
      }
    });
    const flowSelectedEdgeIds = flowInstanceRef.current?.getEdges()
      .filter((edge) => edge.selected)
      .map((edge) => edge.id) ?? [];
    setSelectedEdgeIds([...new Set([...flowSelectedEdgeIds, ...intersectedEdgeIds])]);
  }, [historyPreviewActive, selectCanvasNode, shiftSelectionActive]);

  const handleNodeMouseEnter = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setHoveredNodeId(node.id);

      const connectionStart = connectionStartRef.current;
      if (!connectionStart) return;

      const hoverConnection = connectionFromStart(connectionStart, node.id);
      if (!hoverConnection || !isConnectionAllowed(hoverConnection, edges, nodes)) {
        clearConnectionHoverTarget();
        return;
      }

      updateConnectionHoverTarget({
        sourceId: hoverConnection.source,
        targetId: hoverConnection.target,
        hoveredNodeId: node.id
      });
    },
    [clearConnectionHoverTarget, edges, nodes, updateConnectionHoverTarget]
  );

  const handleNodeMouseLeave = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setHoveredNodeId(null);
      if (connectionHoverTargetRef.current?.hoveredNodeId === node.id) {
        clearConnectionHoverTarget();
      }
    },
    [clearConnectionHoverTarget]
  );

  const insertPastedMediaNodes = useCallback((attachments: Attachment[], dropScreenPosition?: FlowPosition): void => {
    if (!project || !isCanvasView) return;
    const mediaAttachments = attachments.filter((attachment) => attachment.kind === "image" || attachment.kind === "video" || attachment.kind === "audio");
    if (!mediaAttachments.length) return;

    const currentNodes = useScatterStore.getState().nodes;
    const canvasRect = canvasShellRef.current?.getBoundingClientRect();
    const mouse = dropScreenPosition ?? latestMouseRef.current;
    const mouseInsideCanvas = Boolean(canvasRect
      && mouse.x >= canvasRect.left && mouse.x <= canvasRect.right
      && mouse.y >= canvasRect.top && mouse.y <= canvasRect.bottom);
    const anchor = mouseInsideCanvas
      ? flowInstanceRef.current?.screenToFlowPosition(mouse)
      : undefined;
    const basePosition = anchor ? { x: anchor.x - TASK_NODE_WIDTH / 2, y: anchor.y - TASK_NODE_HEIGHT / 2 } : getVisibleCanvasCenterPosition();
    const pastedNodes = mediaAttachments.map((attachment) => {
      const kind: WorkflowNodeKind = attachment.kind === "image" ? "image-reference" : attachment.kind === "video" ? "video-reference" : "audio-reference";
      const node = createWorkflowNode(kind, basePosition, attachment.originalName || t(kind === "image-reference" ? "workflow.imageNode" : kind === "video-reference" ? "workflow.videoNode" : "workflow.audioNode"));
      node.data.attachments = [{ ...attachment }];
      if (attachment.kind === "audio") node.data.mediaKind = "audio";
      node.selected = true;
      return node;
    });
    const placementOrigin = anchor
      ? { x: anchor.x - nodeBounds(pastedNodes[0]).width / 2, y: anchor.y - nodeBounds(pastedNodes[0]).height / 2 }
      : basePosition;
    const positions = suggestBatchPositions(
      placementOrigin,
      pastedNodes.map((node) => nodeBounds(node)),
      currentNodes.map((node) => ({ ...node.position, ...nodeBounds(node) })),
      TASK_NODE_VERTICAL_GAP
    );
    pastedNodes.forEach((node, index) => { node.position = positions[index]; });

    commitCanvasChange({
      nodes: [...currentNodes.map((node) => ({ ...node, selected: false })), ...pastedNodes]
    });
    setSelectedNodeId(pastedNodes[pastedNodes.length - 1]?.id ?? null);
    setSelectedEdgeIds([]);
    setSelectedGroupId(null);
  }, [commitCanvasChange, getVisibleCanvasCenterPosition, isCanvasView, project, setSelectedNodeId, t]);

  const pasteCopiedNodes = useCallback(async (): Promise<boolean> => {
    const clipboard = canvasNodesClipboardRef.current;
    if (!project || !isCanvasView || !clipboard || (!clipboard.nodes.length && !clipboard.groups.length)) return false;

    const currentNodes = useScatterStore.getState().nodes;
    const pastedEdgesBase = useScatterStore.getState().edges;
    let copiedAttachments = new Map<string, Attachment[]>();
    if (clipboard.projectPath !== project.path) {
      try {
        const entries = await Promise.all(clipboard.nodes.map(async (node) => [
          node.id,
          await window.scatter.copyAttachmentsToProject(project.path, node.data.attachments)
        ] as const));
        copiedAttachments = new Map(entries);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
        return false;
      }
    }
    const idMap = new Map(clipboard.nodes.map((node) => [node.id, nanoid()]));
    const scopeIds = new Set(clipboard.nodes.map((node) => node.data.replicationScopeId).filter((id): id is string => Boolean(id)));
    const scopeIdMap = new Map([...scopeIds].map((id) => [id, nanoid()]));
    const groupIdMap = new Map(clipboard.groups.map((group) => [group.id, nanoid()]));
    const preferredOffset = 40 * (canvasClipboardPasteCountRef.current + 1);
    const pastedNodes = clipboard.nodes.map((source) => {
      const id = idMap.get(source.id)!;
      const nextData: ScatterNodeData = resetViggleSwapDemoRuntime({
        ...source.data,
        attachments: (copiedAttachments.get(source.id) || source.data.attachments).map((attachment) => ({ ...attachment })),
        ...(source.data.replicationAnalysisNodeId
          ? { replicationAnalysisNodeId: idMap.get(source.data.replicationAnalysisNodeId) ?? source.data.replicationAnalysisNodeId }
          : {}),
        ...(source.data.replicationScopeId
          ? { replicationScopeId: scopeIdMap.get(source.data.replicationScopeId) ?? source.data.replicationScopeId }
          : {}),
        ...(source.data.videoFirstFrameReplaceImageOrder
          ? { videoFirstFrameReplaceImageOrder: source.data.videoFirstFrameReplaceImageOrder.map((nodeId) => idMap.get(nodeId)).filter((nodeId): nodeId is string => Boolean(nodeId)) }
          : {}),
        ...(source.data.referenceAssignments
          ? { referenceAssignments: Object.fromEntries(Object.entries(source.data.referenceAssignments)
              .filter(([nodeId]) => idMap.has(nodeId))
              .map(([nodeId, assignment]) => [idMap.get(nodeId)!, { ...assignment }])) }
          : {})
      });
      if (source.data.nodeKind === "generic-prompt") {
        nextData.genericPromptStatus = source.data.genericPromptText?.trim() ? "ready" : "idle";
        nextData.genericPromptError = undefined;
      }
      if (isPixverseGenerationKind(source.data.nodeKind)) {
        nextData.pixverseStatus = "idle";
        nextData.pixverseError = undefined;
        nextData.pixverseOutputNodeId = undefined;
      }
      if (source.data.nodeKind === "viggle-remake") {
        nextData.viggleStatus = "idle";
        nextData.viggleError = undefined;
        nextData.viggleJobId = undefined;
        nextData.viggleOutputNodeId = undefined;
      }
      for (const key of ["pixverseGenerationNodeId", "viggleGenerationNodeId", "depthOutputNodeId"] as const) {
        const referencedId = source.data[key];
        if (referencedId && idMap.has(referencedId)) nextData[key] = idMap.get(referencedId);
      }

      return {
        ...source,
        id,
        selected: true,
        position: { ...source.position },
        data: nextData
      };
    });
    const translation = { x: preferredOffset, y: preferredOffset };
    for (const node of pastedNodes) {
      node.position = roundPosition({ x: node.position.x + translation.x, y: node.position.y + translation.y });
    }
    const pastedEdges: ScatterEdge[] = clipboard.edges.map((edge) => ({
      ...edge,
      id: nanoid(),
      source: idMap.get(edge.source)!,
      target: idMap.get(edge.target)!,
      ...(edge.routePoints ? { routePoints: edge.routePoints.map((point) => ({ x: point.x + translation.x, y: point.y + translation.y })) } : {})
    }));
    const pastedGroups: CanvasGroup[] = clipboard.groups.map((group) => {
      const nextGroup: CanvasGroup = {
        ...group,
        id: groupIdMap.get(group.id)!,
        nodeIds: group.nodeIds.flatMap((nodeId) => idMap.has(nodeId) ? [idMap.get(nodeId)!] : []),
        childGroupIds: group.childGroupIds.flatMap((groupId) => groupIdMap.has(groupId) ? [groupIdMap.get(groupId)!] : []),
        ...(group.parentGroupId && groupIdMap.has(group.parentGroupId) ? { parentGroupId: groupIdMap.get(group.parentGroupId)! } : {})
      };
      if (group.parentGroupId && !groupIdMap.has(group.parentGroupId)) delete nextGroup.parentGroupId;
      if (group.bounds) nextGroup.bounds = {
        x: group.bounds.x + translation.x,
        y: group.bounds.y + translation.y,
        width: group.bounds.width,
        height: group.bounds.height
      };
      return nextGroup;
    });

    commitCanvasChange({
      nodes: [...currentNodes.map((node) => ({ ...node, selected: false })), ...pastedNodes],
      edges: [...pastedEdgesBase, ...pastedEdges],
      groups: [...groups, ...pastedGroups]
    });
    canvasClipboardPasteCountRef.current += 1;
    setSelectedNodeId(pastedNodes[pastedNodes.length - 1]?.id ?? null);
    setSelectedEdgeIds([]);
    setSelectedGroupIds(pastedGroups.map((group) => group.id));
    return true;
  }, [commitCanvasChange, groups, isCanvasView, project, setSelectedGroupIds, setSelectedNodeId, setStatus, t]);

  const handlePaste = useCallback(
    async (event: React.ClipboardEvent) => {
      if (!project || !isCanvasView || assistantProviderPreferenceOpen || accessibilityPermissionOpen || settingsOpen || searchOpen || isEditableTarget(event.target)) return;

      const files = event.clipboardData.files;
      if (files.length > 0) {
        const fileList = Array.from(files);
        const imageFiles = fileList.filter(isClipboardImageFile);
        if (imageFiles.length && imageFiles.length === fileList.length) {
          event.preventDefault();
          try {
            const inputs = await filesToInputs(imageFiles, "paste");
            insertPastedMediaNodes(await window.scatter.saveAttachments(project.path, inputs));
          } catch (error) {
            setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
          }
          return;
        }
        event.preventDefault();
        beginHistoryTransaction();
        const target = ensureTargetNode();
        if (!target) {
          cancelHistoryTransaction();
          return;
        }

        try {
          await addFilesToNode(target.id, files, "paste");
          commitHistoryTransaction();
        } catch (error) {
          cancelHistoryTransaction();
          setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
        }
        return;
      }

      const itemImageFiles = Array.from(event.clipboardData.items)
        .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (itemImageFiles.length) {
        event.preventDefault();
        try {
          const inputs = await filesToInputs(itemImageFiles, "paste");
          insertPastedMediaNodes(await window.scatter.saveAttachments(project.path, inputs));
        } catch (error) {
          setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
        }
        return;
      }

      const text = event.clipboardData.getData("text/plain");
      if (text.trim()) {
        const remoteAttachment = await window.scatter.createRemoteMediaAttachment(text.trim());
        if (remoteAttachment) {
          event.preventDefault();
          insertPastedMediaNodes([remoteAttachment]);
          setStatus(t("status.remoteMediaAdded", { name: remoteAttachment.originalName }));
          return;
        }
      }
      const savedImage = await window.scatter.saveClipboardImage(project.path);
      if (savedImage) {
        event.preventDefault();
        insertPastedMediaNodes([savedImage]);
        return;
      }

      const savedFiles = await window.scatter.saveClipboardFiles(project.path);
      if (savedFiles.length) {
        const mediaOnly = savedFiles.every((attachment) => attachment.kind === "image" || attachment.kind === "video" || attachment.kind === "audio");
        if (mediaOnly) {
          event.preventDefault();
          insertPastedMediaNodes(savedFiles);
          return;
        }
        event.preventDefault();
        beginHistoryTransaction();
        const target = ensureTargetNode();
        if (!target) {
          cancelHistoryTransaction();
          return;
        }
        appendAttachments(target.id, savedFiles);
        commitHistoryTransaction();
        return;
      }

      if (text && !isEditableTarget(event.target)) {
        event.preventDefault();
        beginHistoryTransaction();
        const target = ensureTargetNode();
        if (!target) {
          cancelHistoryTransaction();
          return;
        }
        updateNodeData(target.id, {
          body: `${target.data.body ? `${target.data.body}\n` : ""}${text}`
        });
        commitHistoryTransaction();
      }
    },
    [
      addFilesToNode,
      appendAttachments,
      accessibilityPermissionOpen,
      assistantProviderPreferenceOpen,
      beginHistoryTransaction,
      cancelHistoryTransaction,
      commitHistoryTransaction,
      ensureTargetNode,
      insertPastedMediaNodes,
      isCanvasView,
      project,
      searchOpen,
      settingsOpen,
      setStatus,
      t,
      updateNodeData
    ]
  );

  const handleDrop = useCallback(
    async (event: React.DragEvent) => {
      if (
        !project ||
        !isCanvasView ||
        assistantProviderPreferenceOpen ||
        accessibilityPermissionOpen ||
        settingsOpen ||
        searchOpen ||
        event.dataTransfer.files.length === 0
      ) {
        return;
      }
      if (!(event.target instanceof window.Node) || !canvasShellRef.current?.contains(event.target)) return;
      event.preventDefault();

      const droppedFiles = Array.from(event.dataTransfer.files);
      const mediaFiles = droppedFiles.filter((file) => isClipboardImageFile(file) || isDroppedVideoFile(file) || isDroppedAudioFile(file));
      if (mediaFiles.length === droppedFiles.length) {
        const dropScreenPosition = { x: event.clientX, y: event.clientY };
        beginHistoryTransaction();
        try {
          const inputs = await filesToInputs(mediaFiles, "drop");
          const saved = await window.scatter.saveAttachments(project.path, inputs);
          insertPastedMediaNodes(saved, dropScreenPosition);
          commitHistoryTransaction();
        } catch (error) {
          cancelHistoryTransaction();
          setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
        }
        return;
      }

      beginHistoryTransaction();
      const target = ensureTargetNode();
      if (!target) {
        cancelHistoryTransaction();
        return;
      }

      try {
        await addFilesToNode(target.id, event.dataTransfer.files, "drop");
        commitHistoryTransaction();
      } catch (error) {
        cancelHistoryTransaction();
        setStatus(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
      }
    },
    [accessibilityPermissionOpen, addFilesToNode, assistantProviderPreferenceOpen, beginHistoryTransaction, cancelHistoryTransaction, commitHistoryTransaction, ensureTargetNode, insertPastedMediaNodes, isCanvasView, project, searchOpen, settingsOpen, setStatus, t]
  );

  const runActiveNode = useCallback(() => {
    if (!isCanvasView) return;
    if (!selectedNode) return;
    if (selectedNode.data.nodeKind === "seedance-generation") {
      setStatus(t("workflow.seedanceIntegrationPending"));
      return;
    }
    if (!selectedNode.data.nodeKind || selectedNode.data.nodeKind === "task") {
      setTaskRunModeOverride({ nodeId: selectedNode.id, mode: "flow" });
    }
    void runGroupNode(selectedNode.id);
  }, [isCanvasView, runGroupNode, selectedNode, setStatus, setTaskRunModeOverride, t]);

  const selectedNodeKind = selectedNode?.data.nodeKind;

  useEffect(() => {
    if (!selectedNodeId || !isCanvasView) return;
    if (selectedNodeKind === "image-generation" || selectedNodeKind === "video-generation" || selectedNodeKind === "audio-generation") {
      if (drawer === "node") setDrawer(null);
      return;
    }
    setDrawer("node");
  }, [drawer, isCanvasView, selectedNodeId, selectedNodeKind, setDrawer]);

  const resetCanvas = useCallback(() => {
    if (!isCanvasView) return;
    void flowInstanceRef.current?.fitView({ padding: 0.24, duration: 180 });
  }, [isCanvasView]);

  const toggleCanvasToolPreference = useCallback((key: keyof CanvasToolPreferences) => {
    setCanvasToolPreferences((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const arrangeCanvas = useCallback(() => {
    if (historyPreviewActive || nodes.length < 2) return;
    const groupedNodeIds = new Set(groups.flatMap((group) => group.nodeIds));
    const arrangeableNodes = nodes.filter((node) => !groupedNodeIds.has(node.id));
    if (arrangeableNodes.length < 2) return;

    const nodeIds = new Set(arrangeableNodes.map((node) => node.id));
    const outgoing = new Map<string, string[]>();
    const inDegree = new Map(arrangeableNodes.map((node) => [node.id, 0]));
    for (const edge of edges) {
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
      outgoing.set(edge.source, [...(outgoing.get(edge.source) || []), edge.target]);
      inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
    }

    const rank = new Map(arrangeableNodes.map((node) => [node.id, 0]));
    const queue = arrangeableNodes.filter((node) => inDegree.get(node.id) === 0).map((node) => node.id);
    const visited = new Set<string>();
    while (queue.length) {
      const sourceId = queue.shift()!;
      if (visited.has(sourceId)) continue;
      visited.add(sourceId);
      for (const targetId of outgoing.get(sourceId) || []) {
        rank.set(targetId, Math.max(rank.get(targetId) || 0, (rank.get(sourceId) || 0) + 1));
        const nextDegree = (inDegree.get(targetId) || 0) - 1;
        inDegree.set(targetId, nextDegree);
        if (nextDegree === 0) queue.push(targetId);
      }
    }

    const columns = new Map<number, ScatterNode[]>();
    for (const node of arrangeableNodes) {
      const column = rank.get(node.id) || 0;
      columns.set(column, [...(columns.get(column) || []), node]);
    }
    const minX = Math.min(...arrangeableNodes.map((node) => node.position.x));
    const minY = Math.min(...arrangeableNodes.map((node) => node.position.y));
    const columnX = new Map<number, number>();
    let nextX = minX;
    for (const columnIndex of [...columns.keys()].sort((a, b) => a - b)) {
      columnX.set(columnIndex, nextX);
      const width = Math.max(...(columns.get(columnIndex) || []).map((node) => nodeBounds(node).width));
      nextX += width + 120;
    }

    const arrangedPositions = new Map<string, FlowPosition>();
    for (const columnIndex of [...columns.keys()].sort((a, b) => a - b)) {
      const column = [...(columns.get(columnIndex) || [])].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
      let nextY = minY;
      for (const node of column) {
        arrangedPositions.set(node.id, { x: columnX.get(columnIndex) || minX, y: nextY });
        nextY += nodeBounds(node).height + 72;
      }
    }

    const nextNodes = nodes.map((node) => {
      const position = arrangedPositions.get(node.id);
      return position ? { ...node, position } : node;
    });
    commitCanvasChange({ nodes: nextNodes });
    window.setTimeout(() => flowInstanceRef.current?.fitView({ padding: 0.18, duration: 420 }), 0);
  }, [commitCanvasChange, edges, groups, historyPreviewActive, nodes]);

  const handleMove = useCallback<OnMove>((_event, viewport) => {
    syncCanvasViewportStyle(viewport);
    if (zoomPercentLabelRef.current) zoomPercentLabelRef.current.textContent = `${Math.round(viewport.zoom * 100)}%`;
    if (selectionToolbarRef.current) selectionToolbarRef.current.style.visibility = viewport.zoom >= 0.35 ? "visible" : "hidden";
    if (historyPreviewActive) {
      return;
    }
    canvasViewportRef.current = viewport;
    const snapshot = latestDocumentSnapshotRef.current;
    if (snapshot) latestDocumentSnapshotRef.current = { ...snapshot, viewport };
    if (!viewportMoveActiveRef.current) {
      viewportMoveActiveRef.current = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (isReplicationDemo && replicationDemoProjectPath) replicationDemoViewportsRef.current.set(replicationDemoProjectPath, viewport);
  }, [historyPreviewActive, isReplicationDemo, replicationDemoProjectPath, syncCanvasViewportStyle]);

  const handleMoveEnd = useCallback<OnMoveEnd>((_event, viewport) => {
    syncCanvasViewportStyle(viewport);
    if (zoomPercentLabelRef.current) zoomPercentLabelRef.current.textContent = `${Math.round(viewport.zoom * 100)}%`;
    if (selectionToolbarRef.current) selectionToolbarRef.current.style.visibility = viewport.zoom >= 0.35 ? "visible" : "hidden";
    if (historyPreviewActive) {
      setHistoryPreviewViewport(viewport);
      setViewportZoom(viewport.zoom);
      return;
    }
    viewportMoveActiveRef.current = false;
    if (isReplicationDemo && replicationDemoProjectPath) replicationDemoViewportsRef.current.set(replicationDemoProjectPath, viewport);
    setCanvasViewport(viewport);
    setViewportZoom(viewport.zoom);
  }, [historyPreviewActive, isReplicationDemo, replicationDemoProjectPath, setCanvasViewport, syncCanvasViewportStyle]);

  const toggleTasksDrawer = useCallback(() => {
    if (!project || !isCanvasView) return;
    setDrawer(drawer === "tasks" ? null : "tasks");
  }, [drawer, isCanvasView, project, setDrawer]);

  const toggleMarkdownDrawer = useCallback(() => {
    if (!project || !isCanvasView || !selectedNode) return;
    setDrawer(drawer === "markdown" ? null : "markdown");
  }, [drawer, isCanvasView, project, selectedNode, setDrawer]);

  useEffect(() => {
    function handleUndoRedoKeyDown(event: KeyboardEvent): void {
      if (
        !isCanvasView ||
        historyPreviewActive ||
        assistantProviderPreferenceOpen ||
        accessibilityPermissionOpen ||
        settingsOpen ||
        searchOpen ||
        shortcutsOpen ||
        isEditableTarget(event.target)
      ) {
        return;
      }

      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z") return;

      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) redo();
      else undo();
    }

    window.addEventListener("keydown", handleUndoRedoKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleUndoRedoKeyDown, { capture: true });
  }, [accessibilityPermissionOpen, assistantProviderPreferenceOpen, historyPreviewActive, isCanvasView, redo, searchOpen, settingsOpen, shortcutsOpen, undo]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const key = event.key.toLowerCase();
      const hasPrimaryModifier = event.metaKey || event.ctrlKey;
      if (hasPrimaryModifier && !event.altKey && !event.shiftKey && key === "/" && !isEditableTarget(event.target)) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (shortcutsOpen) {
        if (event.key === "Escape") setShortcutsOpen(false);
        return;
      }
      if (assistantProviderPreferenceOpen || accessibilityPermissionOpen || settingsOpen || searchOpen || isEditableTarget(event.target)) {
        return;
      }

      if (hasPrimaryModifier && !event.altKey) {
        if (!event.shiftKey && key === "f") {
          event.preventDefault();
          setSearchOpen(true);
          return;
        }

        if (event.shiftKey && key === "n") {
          event.preventDefault();
          createProject();
          return;
        }

        if (!event.shiftKey && event.key === ",") {
          event.preventDefault();
          openSettingsDialog();
          return;
        }

        if (!event.shiftKey && key === "b") {
          event.preventDefault();
          setSidebarCollapsed((collapsed) => !collapsed);
          return;
        }

        if (historyPreviewActive || !isCanvasView) return;

        if (project && !event.shiftKey && (key === "c" || key === "x")) {
          const nodeIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id));
          if (!nodeIds.size && selectedNodeId) nodeIds.add(selectedNodeId);
          const selectedGroups = selectedGroupIds
            .map((groupId) => groups.find((group) => group.id === groupId))
            .filter((group): group is CanvasGroup => Boolean(group));
          const copiedGroupIds = new Set(selectedGroups.flatMap((group) => collectGroupTreeIds(group.id, groups)));
          for (const group of selectedGroups) {
            for (const nodeId of collectGroupMemberIds(group.id, groups)) nodeIds.add(nodeId);
          }
          const selectedNodes = nodes.filter((node) => nodeIds.has(node.id));
          if (selectedNodes.length || selectedGroups.length) {
            event.preventDefault();
            event.stopPropagation();
            const selectedIds = new Set(selectedNodes.map((node) => node.id));
            canvasNodesClipboardRef.current = {
              projectPath: project.path,
              nodes: selectedNodes.map(cloneCanvasNode),
              edges: edges
                .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target))
                .map((edge) => ({ ...edge, ...(edge.routePoints ? { routePoints: edge.routePoints.map((point) => ({ ...point })) } : {}) })),
              groups: groups.filter((group) => copiedGroupIds.has(group.id)).map((group) => structuredClone(group))
            };
            canvasClipboardPasteCountRef.current = 0;
            if (key === "x") {
              const nextNodes = nodes.filter((node) => !selectedIds.has(node.id));
              const nextEdges = edgesForExistingNodes(edges, nextNodes);
              const nextGroups = pruneGroupsAfterNodeRemoval([...selectedIds], groups)
                .filter((group) => !copiedGroupIds.has(group.id))
                .map((group) => ({
                  ...group,
                  childGroupIds: group.childGroupIds.filter((groupId) => !copiedGroupIds.has(groupId)),
                  ...(group.parentGroupId && copiedGroupIds.has(group.parentGroupId) ? { parentGroupId: undefined } : {})
                }));
              commitCanvasChange({ nodes: normalizeReferenceNodes(nextNodes, nextEdges), edges: nextEdges, groups: nextGroups });
              setSelectedNodeId(null);
              setSelectedGroupIds([]);
              setSelectedEdgeIds([]);
            }
            event.stopImmediatePropagation();
            return;
          }
        }

        if (project && !event.shiftKey && key === "v" && (canvasNodesClipboardRef.current?.nodes.length || canvasNodesClipboardRef.current?.groups.length)) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          void pasteCopiedNodes();
          return;
        }

        if (project && key === "g") {
          event.preventDefault();
          if (event.shiftKey) {
            ungroupSelection();
          } else {
            groupSelection();
          }
          return;
        }

        if (project && !event.shiftKey && event.key === "Enter") {
          event.preventDefault();
          runActiveNode();
          return;
        }

        if (project && !event.shiftKey && key === "n") {
          event.preventDefault();
          addNode();
          return;
        }

        if (project && !event.shiftKey && key === "0") {
          event.preventDefault();
          resetCanvas();
          return;
        }

        if (project && event.shiftKey && key === "t") {
          event.preventDefault();
          toggleTasksDrawer();
          return;
        }

        if (project && event.shiftKey && key === "m") {
          event.preventDefault();
          toggleMarkdownDrawer();
          return;
        }
      }

      if (historyPreviewActive || !isCanvasView) return;

      // Figma real shortcut for toggling Auto Layout: Shift+A.
      if (project && event.shiftKey && !hasPrimaryModifier && !event.altKey && key === "a") {
        event.preventDefault();
        toggleAutoLayout();
        return;
      }

      if (project && event.shiftKey && !hasPrimaryModifier && !event.altKey && key === "s") {
        event.preventDefault();
        setSelectedGroupId(null);
        setCanvasTool("section");
        return;
      }

      if (event.key === "Escape" && canvasTool === "section") {
        event.preventDefault();
        setCanvasTool("select");
        setSectionDraft(null);
        return;
      }

      if (project && !hasPrimaryModifier && !event.altKey && !event.shiftKey) {
        if (key === "v") {
          event.preventDefault();
          setCanvasTool("select");
          return;
        }

        if (key === "h") {
          event.preventDefault();
          setCanvasTool("pan");
          return;
        }
      }

      if (event.key !== "Backspace" && event.key !== "Delete") return;

      const hasSelectedNodes = nodes.some((node) => node.selected);
      if (hasSelectedNodes) {
        event.preventDefault();
        deleteSelectedNodes();
        return;
      }

      if (selectedNodeId && nodes.some((node) => node.id === selectedNodeId)) {
        event.preventDefault();
        deleteNode(selectedNodeId);
        return;
      }

      if (selectedEdgeIds.length) {
        event.preventDefault();
        deleteSelectedEdges();
        return;
      }

      if (!selectedGroupId) return;

      event.preventDefault();
      ungroupSelection();
    }

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [
    accessibilityPermissionOpen,
    addNode,
    assistantProviderPreferenceOpen,
    canvasTool,
    createProject,
    deleteNode,
    deleteSelectedEdges,
    deleteSelectedNodes,
    edges,
    resetCanvas,
    groupSelection,
    historyPreviewActive,
    isCanvasView,
    nodes,
    openSettingsDialog,
    pasteCopiedNodes,
    project,
    redo,
    runActiveNode,
    searchOpen,
    shortcutsOpen,
    selectedEdgeIds,
    selectedNodeId,
    selectedGroupId,
    selectedGroupIds,
    groups,
    commitCanvasChange,
    normalizeReferenceNodes,
    setSelectedGroupIds,
    settingsOpen,
    toggleAutoLayout,
    toggleMarkdownDrawer,
    toggleTasksDrawer,
    undo,
    ungroupSelection
  ]);

  const generationRuns = useMemo(() => nodes
    .flatMap((node) => node.data.generationRunHistory || [])
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt)), [nodes]);
  const workflowNodeMenuOptions = useMemo<Array<[WorkflowNodeKind, string]>>(() => [
    ["task", t("startupBlank.task")],
    ["model-call", t("workflow.modelCallNode")],
    ["text-output", t("workflow.modelCallOutputNode")],
    ["seedance-generation", t("workflow.seedanceGenerationNode")],
    ["audio-reference", t("workflow.audioNode")],
    ["role-binding", t("workflow.roleBindingNode")],
    ["reference-binding", t("workflow.referenceBindingNode")],
    ["depth-conversion", t("workflow.depthNode")],
    ["audio-extract", t("workflow.audioExtractNode")],
    ["video-processing", t("workflow.videoProcessingNode")],
    ["multitrack-editor", t("workflow.multitrackEditorNode")],
    ["video-first-frame-replace", t("workflow.firstFrameReplaceNode")],
    ["pixverse-image-generation", t("workflow.pixverseImageGenerationNode")],
    ["pixverse-video-generation", t("workflow.pixverseVideoGenerationNode")],
    ["viggle-remake", t("workflow.viggleRemakeNode")],
    ["viggle-image-generation", t("workflow.viggleImageGenerationNode")],
    ["viggle-swap-demo", t("workflow.viggleSwapDemoNode")],
    ["viggle-swap-demo2", t("workflow.viggleSwapDemo2Node")],
    ["director-desk", t("workflow.directorDeskNode")]
  ], [t]);
  const existingOutputNodeIds = useMemo(() => nodes.map((node) => node.id), [nodes]);
  const existingOutputAttachmentIds = useMemo(() => nodes.flatMap((node) => node.data.attachments.map((attachment) => attachment.id)), [nodes]);
  const selectGenerationRunOutput = useCallback((nodeId: string): void => {
    const current = useScatterStore.getState();
    const target = current.nodes.find((node) => node.id === nodeId);
    if (!target) return;
    handleHistoryOpenChange(false);
    setSelectedGroupIds([]);
    setSelectedEdgeIds([]);
    setSelectedNodeId(nodeId);
    replaceCanvasLive({ nodes: current.nodes.map((node) => ({ ...node, selected: node.id === nodeId })) });
    const bounds = nodeBounds(target);
    window.requestAnimationFrame(() => {
      void flowInstanceRef.current?.setCenter(target.position.x + bounds.width / 2, target.position.y + bounds.height / 2, {
        duration: 240,
        zoom: canvasViewportRef.current.zoom
      });
    });
  }, [handleHistoryOpenChange, nodeBounds, replaceCanvasLive, setSelectedEdgeIds, setSelectedGroupIds, setSelectedNodeId]);

  const focusCanvasNode = useCallback(
    (nodeId: string, mode: RunMode) => {
      setTaskRunModeOverride({ nodeId, mode });
      setSelectedNodeId(nodeId);
      replaceCanvasLive({ nodes: nodes.map((node) => ({ ...node, selected: node.id === nodeId })) });

      const target = nodes.find((node) => node.id === nodeId);
      if (!target) return;
      const bounds = nodeBounds(target);
      void flowInstanceRef.current?.setCenter(target.position.x + bounds.width / 2, target.position.y + bounds.height / 2, {
        duration: 240,
        zoom: viewportZoom
      });
    },
    [nodes, replaceCanvasLive, setSelectedNodeId, viewportZoom]
  );

  if (isSplashWindow) {
    return (
      <I18nProvider language={language}>
        <main className="startup-shell" data-theme={theme}>
          <section className="startup-panel" aria-label={t("startup.loading")}>
            <div className="startup-copy">
              <div className="startup-title-group">
                <h1>Scatter</h1>
                <p>{t("startup.tagline")}</p>
              </div>
              <p className="startup-status">{t("startup.version", { version: appVersion })}</p>
            </div>
            <div className="startup-visual" aria-hidden="true">
              <div className="startup-image-frame">
                <img src={startupBulbImage} alt="" />
              </div>
            </div>
          </section>
        </main>
      </I18nProvider>
    );
  }

  const rightDrawer = (
    <RightDrawer
      drawer={drawer}
      nodes={nodes}
      edges={edges}
      selectedNodeId={selectedNodeId}
      markdown={markdownResult.markdown}
      currentRunMode={selectedRunMode}
      onSelectNode={focusCanvasNode}
      onOpenPresets={(nodeId) => { setPresetsNodeId(nodeId); setPresetsOpen(true); }}
      onPickMediaNode={pickMediaNodeForSelected}
      onGetEagleBridgeStatus={getEagleBridgeStatus}
      onOpenEagleSelection={openEagleSelection}
      onImportEagleSelected={importEagleSelectionForSelectedNode}
      onClose={() => setDrawer(null)}
    />
  );
  const mediaPickerTarget = mediaPickerTargetNodeId ? nodes.find((node) => node.id === mediaPickerTargetNodeId) : null;
  const canvasOverlayDrawer =
    isCanvasView && (drawer === "node" || drawer === "markdown") && canvasOverlayHost
      ? createPortal(rightDrawer, canvasOverlayHost)
      : rightDrawer;
  const startupQuickNodes: Array<{ kind: QuickCreateKind; icon: string; title: string; description: string }> = [
    { kind: "task", icon: "tasks", title: t("startupBlank.task"), description: t("startupBlank.taskDescription") },
    { kind: "model-call", icon: "sparkles", title: t("startupBlank.modelCall"), description: t("startupBlank.modelCallDescription") },
    { kind: "image-reference", icon: "image-square", title: t("startupBlank.image"), description: t("startupBlank.imageDescription") },
    { kind: "video-reference", icon: "video", title: t("startupBlank.video"), description: t("startupBlank.videoDescription") },
    { kind: "audio-reference", icon: "voice-5-bars, soundwave.svg", title: t("startupBlank.audio"), description: t("startupBlank.audioDescription") },
    { kind: "pixverse-image-generation", icon: "image-square", title: t("startupBlank.pixverseImage"), description: t("startupBlank.pixverseImageDescription") },
    { kind: "pixverse-video-generation", icon: "video", title: t("startupBlank.pixverseVideo"), description: t("startupBlank.pixverseVideoDescription") },
    { kind: "viggle-image-generation", icon: "image-square", title: t("workflow.viggleImageGenerationNode"), description: t("workflow.viggleImageStartupDescription") }
  ];

  return (
    <I18nProvider language={language}>
      <main
        className={`app-shell ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}
        onPaste={handlePaste}
        onDrop={handleDrop}
        onDragOver={(event) => event.preventDefault()}
        onMouseMove={(event) => {
          latestMouseRef.current = { x: event.clientX, y: event.clientY };
        }}
      >
      <Sidebar
        recentProjects={recentProjects}
        activePath={isCanvasView ? project?.path : undefined}
        activeCanvasId={isCanvasView ? project?.canvasId : undefined}
        achievementsActive={isAchievementsView}
        resultsActive={isResultsView}
        collapsed={sidebarCollapsed}
        onCreateProject={createProject}
        onOpenAchievements={openAchievements}
        onOpenResults={openResultsView}
        onOpenRecent={(projectPath, canvasId) => void openRecentProject(projectPath, canvasId)}
        onCreateCanvas={(projectPath) => void createCanvasForProject(projectPath)}
        onRenameProject={renameProjectFromSidebar}
        onRenameCanvas={renameCanvasFromSidebar}
        onReorderCanvases={reorderCanvasesFromSidebar}
        onMoveCanvas={moveCanvasFromSidebar}
        onDeleteCanvas={deleteCanvasFromSidebar}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={openSettingsDialog}
        onRemoveRecent={(projectPath) => void removeRecentProject(projectPath)}
        onReorderRecent={(projectPaths) => void reorderRecentProjects(projectPaths)}
      />
      <section className="workspace">
        <Topbar
          activeDrawer={isCanvasView ? (drawer === "node" ? null : drawer) : null}
          canOpenMarkdown={isCanvasView && Boolean(selectedNode)}
          sidebarCollapsed={sidebarCollapsed}
          updateState={updateState}
          disabled={!project || !isCanvasView}
          onCreateProject={createProject}
          onUpdate={() => void runTopbarUpdateAction()}
          onOpenTasks={toggleTasksDrawer}
          onOpenMarkdown={toggleMarkdownDrawer}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onToggleSidebar={() => setSidebarCollapsed((collapsed) => !collapsed)}
        />
        <div
          className={`workspace-content ${isCanvasView && drawer === "tasks" ? "has-right-sidebar" : ""}`}
        >
          {isAchievementsView ? (
            <Suspense fallback={null}><AchievementsWall achievementState={achievementState} /></Suspense>
          ) : isResultsView && project ? (
            <Suspense fallback={null}><ResultsLibrary nodes={nodes} savedMedia={modelLibrary} onReuseNew={reuseResultNew} onReuseCurrent={reuseResultCurrent} /></Suspense>
          ) : project ? (
            <>
              <div
                className={`canvas-shell ${canvasRevealActive ? "is-revealing" : ""} ${isConnecting ? "is-connecting" : ""} ${connectionPreview ? "has-connection-preview" : ""} ${historyPreviewActive ? "is-history-preview" : ""}`}
                ref={setCanvasShellElement}
                style={{
                  "--canvas-viewport-x": `${displayViewport.x}px`,
                  "--canvas-viewport-y": `${displayViewport.y}px`,
                  "--canvas-viewport-zoom": String(displayViewport.zoom),
                  "--canvas-viewport-inverse-zoom": String(1 / Math.max(displayViewport.zoom, 0.01))
                } as CSSProperties}
                onAnimationEnd={(event) => {
                  if (event.animationName === "canvas-project-reveal") setCanvasRevealActive(false);
                }}
              >
                <header className="canvas-fixed-header nodrag" onPointerDown={(event) => event.stopPropagation()}>
                  <div className="canvas-fixed-title">
                    {canvasTitleEditing ? (
                      <input
                        className="canvas-fixed-title-input"
                        aria-label={t("canvas.rename")}
                        autoFocus
                        value={canvasTitleDraft}
                        onChange={(event) => setCanvasTitleDraft(event.currentTarget.value)}
                        onBlur={() => {
                          const name = canvasTitleDraft.trim();
                          if (project.canvasId && name) void renameCanvasFromSidebar(project.path, project.canvasId, name);
                          setCanvasTitleEditing(false);
                        }}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.key === "Enter") event.currentTarget.blur();
                          if (event.key === "Escape") {
                            event.preventDefault();
                            setCanvasTitleDraft(project.canvasName || project.name);
                            setCanvasTitleEditing(false);
                          }
                        }}
                      />
                    ) : (
                      <>
                        <strong
                          className="canvas-fixed-title-text"
                          title={project.canvasName || project.name}
                          onDoubleClick={() => {
                            if (historyPreviewActive) return;
                            setCanvasTitleDraft(project.canvasName || project.name);
                            setCanvasTitleEditing(true);
                          }}
                        >
                          {project.canvasName || project.name}
                        </strong>
                      </>
                    )}
                    <div className="xyq-canvas-view-toggle" role="group" aria-label={t("canvas.viewMode")}>
                      <button type="button" className={!canvasListView ? "is-active" : ""} aria-pressed={!canvasListView} onClick={() => setCanvasListView(false)}>{t("canvas.canvasView")}</button>
                      <button type="button" className={canvasListView ? "is-active" : ""} aria-pressed={canvasListView} onClick={() => setCanvasListView(true)}>{t("canvas.listView")}</button>
                    </div>
                  </div>
                  <div className="canvas-fixed-actions">
                    {historyPreview ? (
                      <div className="history-preview-actions" role="status">
                        <span className="history-preview-label" title={historyPreview.label}>
                          <Icon name="eye" size={15} />
                          <span>{t("history.previewing")}: {historyPreview.kind === "manual" ? historyPreview.label : new Date(historyPreview.createdAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                        </span>
                        <button className="history-preview-restore" type="button" onClick={() => void restorePreviewedHistoryVersion()}>
                          <Icon name="arrow-rotate-ccw" size={15} />
                          <span>{t("history.restore")}</span>
                        </button>
                        <button className="history-preview-close" type="button" onClick={closeHistoryPreview}>
                          <Icon name="x" size={15} />
                          <span>{t("history.closePreview")}</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className={`canvas-fixed-save-status ${isSaving ? "is-saving" : "is-saved"}`} role="status">
                          <i aria-hidden="true" />{isSaving ? t("canvas.saving") : t("canvas.saved")}
                        </span>
                        <button
                          className="canvas-fixed-run"
                          type="button"
                          title={previewOnly ? t("status.previewOnly") : t("canvas.run")}
                          aria-label={previewOnly ? t("status.previewOnly") : t("canvas.run")}
                          disabled={!selectedNode || previewOnly || selectedNode.data.viggleStatus === "running" || selectedNode.data.pixverseStatus === "running" || selectedNode.data.depthStatus === "converting"}
                          onClick={(event) => { event.stopPropagation(); runActiveNode(); }}
                        >
                          <Icon name="play-1" size={15} />
                          <span>{t("canvas.run")}</span>
                        </button>
                        <RadixDropdownMenu.Root>
                          <RadixDropdownMenu.Trigger asChild>
                            <IconButton className="canvas-fixed-more-trigger" filled={false} icon="dots-horizontal" size="lg" aria-label={t("canvas.moreActions")} title={t("canvas.moreActions")} disabled={canvasTitleEditing} />
                          </RadixDropdownMenu.Trigger>
                          <RadixDropdownMenu.Portal>
                            <RadixDropdownMenu.Content className="dropdown-content workflow-node-menu canvas-fixed-more-menu" sideOffset={8} align="end">
                              <RadixDropdownMenu.Item
                                className="workflow-node-menu-item"
                                onSelect={() => {
                                  setCanvasTitleDraft(project.canvasName || project.name);
                                  setCanvasTitleEditing(true);
                                }}
                              >
                                <Icon name="canvas-rename" size={16} />
                                <span>{t("canvas.rename")}</span>
                              </RadixDropdownMenu.Item>
                              <RadixDropdownMenu.Item
                                className="workflow-node-menu-item"
                                onSelect={() => window.requestAnimationFrame(() => setHistoryOpen(true))}
                              >
                                <Icon name="canvas-history" size={16} />
                                <span>{t("history.title")}</span>
                              </RadixDropdownMenu.Item>
                              <RadixDropdownMenu.Item
                                className="workflow-node-menu-item"
                                onSelect={() => window.requestAnimationFrame(() => setPresetsOpen(true))}
                              >
                                <Icon name="book-bookmark" size={16} />
                                <span>{t("presets.title")}</span>
                              </RadixDropdownMenu.Item>
                              <RadixDropdownMenu.Item
                                className="workflow-node-menu-item"
                                disabled={!project}
                                onSelect={() => window.requestAnimationFrame(() => setGithubCanvasDialogOpen(true))}
                              >
                                <Icon name="share" size={16} />
                                <span>{t("canvas.share")}</span>
                              </RadixDropdownMenu.Item>
                            </RadixDropdownMenu.Content>
                          </RadixDropdownMenu.Portal>
                        </RadixDropdownMenu.Root>
                      </>
                    )}
                  </div>
                </header>
                {previewOnly ? (
                  <div className="canvas-preview-only-banner" role="status">
                    <strong>{t("canvas.previewOnlyTitle")}</strong>
                    <span>{t("canvas.previewOnlyDescription")}</span>
                  </div>
                ) : null}
                {!historyPreviewActive && !selectedGroupId && activeLayoutGroup?.layout && (
                  <div
                    className="canvas-layout-controls-panel"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <CanvasGroupLayoutControls
                      layout={activeLayoutGroup.layout}
                      onChange={updateActiveGroupLayout}
                    />
                  </div>
                )}
                {!historyPreviewActive && selectedGroup && selectedGroupBounds ? (
                  <CanvasGroupInspector
                    group={selectedGroup}
                    bounds={selectedGroupBounds}
                    onClose={() => setSelectedGroupId(null)}
                    onRename={(name) => commitGroupRename(selectedGroup.id, name)}
                    onResize={(width, height, dimension) => resizeGroupFrame(selectedGroup.id, width, height, dimension)}
                    onSetSizing={(dimension, mode) => setGroupSizing(selectedGroup.id, dimension, mode)}
                    onToggleLayout={() => toggleAutoLayout(selectedGroup.id)}
                    onLayoutChange={(patch) => updateActiveGroupLayout(patch, selectedGroup.id)}
                    onAppearanceChange={(patch) => updateGroupAppearance(selectedGroup.id, patch)}
                  />
                ) : null}
                <div
                  className="canvas-section-layer"
                  style={{
                    transform: "translate(var(--canvas-viewport-x, 0px), var(--canvas-viewport-y, 0px)) scale(var(--canvas-viewport-zoom, 1))",
                    pointerEvents: historyPreviewActive ? "none" : undefined
                  }}
                >
                  {renderedGroups.map((group) => {
                    const memberIds = collectGroupMemberIds(group.id, displayGroups);
                    const appearance = group.appearance;
                    const fill = appearance?.fill || "#d9d9d9";
                    const fillOpacity = appearance?.fillOpacity ?? 8;
                    const stroke = appearance?.stroke || "#818181";
                    const strokeWidth = appearance?.strokeWidth ?? 1;
                    const radius = appearance?.radius ?? 16;
                    const corners = appearance?.cornerRadii;
                    const cornerRadius = corners
                      ? `calc(${corners.topLeft}px * var(--canvas-viewport-inverse-zoom, 1)) calc(${corners.topRight}px * var(--canvas-viewport-inverse-zoom, 1)) calc(${corners.bottomRight}px * var(--canvas-viewport-inverse-zoom, 1)) calc(${corners.bottomLeft}px * var(--canvas-viewport-inverse-zoom, 1))`
                      : `calc(${radius}px * var(--canvas-viewport-inverse-zoom, 1))`;
                    const fillVisible = appearance?.fillVisible ?? true;
                    const strokeVisible = appearance?.strokeVisible ?? true;
                    const isSelected = !historyPreviewActive && (selectedGroupId === group.id || (selectedGroupId === null
                      && memberIds.length > 0
                      && memberIds.every((id) => selectedCanvasNodes.some((node) => node.id === id))));
                    const runState = groupExecutionStates[group.id];
                    const runStatusLabel = runState?.status === "running"
                      ? t("canvas.groupRunProgress", { done: runState.completedNodeIds.length, total: runState.totalNodeCount })
                      : runState?.status === "completed" ? t("canvas.groupRunCompleted")
                        : runState?.status === "partial-failure" ? t("canvas.groupRunFailed")
                          : runState?.status === "cancelled" ? t("canvas.groupRunCancelled") : "";
                    return (
                      <div
                        key={group.id}
                        className={`canvas-section-frame ${group.layout ? "has-autolayout" : ""} ${isSelected ? "is-selected" : ""}`}
                        style={{
                          left: group.x,
                          top: group.y,
                          width: group.width,
                          height: group.height,
                          borderWidth: isSelected ? "calc(1.5px * var(--canvas-viewport-inverse-zoom, 1))" : strokeVisible ? `calc(${strokeWidth}px * var(--canvas-viewport-inverse-zoom, 1))` : 0,
                          borderColor: isSelected ? "var(--color-primary)" : stroke,
                          borderRadius: cornerRadius,
                          backgroundColor: fillVisible ? `color-mix(in srgb, ${fill} ${fillOpacity}%, transparent)` : "transparent",
                          opacity: (appearance?.opacity ?? 100) / 100
                        }}
                        role="group"
                        aria-label={group.name}
                      >
                        <span
                          className="canvas-section-label"
                          style={{
                            top: "calc(-28px * var(--canvas-viewport-inverse-zoom, 1))",
                            left: 0,
                            transform: "scale(var(--canvas-viewport-inverse-zoom, 1))",
                            transformOrigin: "top left"
                          }}
                          onPointerDown={(event) => onGroupFramePointerDown(group.id, event)}
                          onDoubleClick={(event) => {
                            event.stopPropagation();
                            setRenamingGroupId(group.id);
                            setRenamingGroupName(group.name);
                          }}
                        >
                          {renamingGroupId === group.id ? (
                            <input
                              className="canvas-section-name-input"
                              aria-label={t("canvas.renameSection")}
                              autoFocus
                              value={renamingGroupName}
                              style={{ width: `calc(${Math.max(100, renamingGroupName.length * 9)}px * var(--canvas-viewport-inverse-zoom, 1))` }}
                              onPointerDown={(event) => event.stopPropagation()}
                              onDoubleClick={(event) => event.stopPropagation()}
                              onChange={(event) => setRenamingGroupName(event.target.value)}
                              onBlur={(event) => commitGroupRename(group.id, event.currentTarget.value)}
                              onKeyDown={(event) => {
                                event.stopPropagation();
                                if (event.key === "Enter") event.currentTarget.blur();
                                if (event.key === "Escape") {
                                  event.preventDefault();
                                  event.currentTarget.value = group.name;
                                  event.currentTarget.blur();
                                }
                              }}
                            />
                          ) : group.name}
                          {runStatusLabel ? <span className={`canvas-section-run-status is-${runState?.status}`} title={runStatusLabel}>{runStatusLabel}</span> : null}
                          <button
                            className="canvas-section-collapse-toggle nodrag nopan"
                            type="button"
                            aria-label={group.collapsed ? t("canvas.groupExpand") : t("canvas.groupCollapse")}
                            title={group.collapsed ? t("canvas.groupExpand") : t("canvas.groupCollapse")}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => { event.stopPropagation(); toggleGroupCollapsed(group.id); }}
                          >
                            <Icon className={group.collapsed ? "is-collapsed" : ""} name="chevron-down" size={13} />
                          </button>
                        </span>
                        {isSelected && !group.collapsed ? (
                          <RadixDropdownMenu.Root>
                            <RadixDropdownMenu.Trigger asChild>
                              <button
                                className="canvas-section-add-node nodrag nopan"
                                type="button"
                                aria-label={t("canvas.groupAddNode")}
                                title={t("canvas.groupAddNode")}
                                style={{ right: "calc(-14px * var(--canvas-viewport-inverse-zoom, 1))", top: "50%", transform: "translateY(-50%) scale(var(--canvas-viewport-inverse-zoom, 1))" }}
                                onPointerDown={(event) => event.stopPropagation()}
                              >
                                <Icon name="plus-lg" size={15} />
                              </button>
                            </RadixDropdownMenu.Trigger>
                            <RadixDropdownMenu.Portal>
                              <RadixDropdownMenu.Content className="dropdown-content workflow-node-menu" side="right" sideOffset={8} align="center">
                                <div className="canvas-group-add-menu-heading">{t("canvas.groupAddNode")}</div>
                                {workflowNodeMenuOptions.map(([kind, label]) => (
                                  <RadixDropdownMenu.Item key={kind} className="workflow-node-menu-item" onSelect={() => addNode(kind, group.id)}>{label}</RadixDropdownMenu.Item>
                                ))}
                              </RadixDropdownMenu.Content>
                            </RadixDropdownMenu.Portal>
                          </RadixDropdownMenu.Root>
                        ) : null}
                        {isSelected && !group.collapsed && (["nw", "n", "ne", "e", "se", "s", "sw", "w"] as GroupResizeHandle[]).map((handle) => (
                          <span
                            key={handle}
                            className={`canvas-section-resize-handle is-${handle}`}
                            style={{ width: "calc(8px * var(--canvas-viewport-inverse-zoom, 1))", height: "calc(8px * var(--canvas-viewport-inverse-zoom, 1))", borderWidth: "calc(1px * var(--canvas-viewport-inverse-zoom, 1))", borderRadius: "calc(2px * var(--canvas-viewport-inverse-zoom, 1))" }}
                            aria-hidden="true"
                            onPointerDown={(event) => onGroupResizePointerDown(group.id, handle, event)}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
                {!historyPreviewActive && selectionToolbarBounds && (selectedGroup || selectedCanvasNodes.length > 0) ? (
                  <div
                    className="canvas-selection-toolbar-layer"
                    style={{ transform: "translate(var(--canvas-viewport-x, 0px), var(--canvas-viewport-y, 0px)) scale(var(--canvas-viewport-zoom, 1))" }}
                  >
                    <div
                      className="canvas-selection-toolbar"
                      ref={selectionToolbarRef}
                      style={{
                        left: selectionToolbarBounds.x,
                        top: selectionToolbarBounds.y * displayViewport.zoom + displayViewport.y < 68
                          ? `calc(${selectionToolbarBounds.y + selectionToolbarBounds.height}px + 12px * var(--canvas-viewport-inverse-zoom, 1))`
                          : `calc(${selectionToolbarBounds.y}px - 54px * var(--canvas-viewport-inverse-zoom, 1))`,
                        transform: "scale(var(--canvas-viewport-inverse-zoom, 1))",
                        visibility: viewportZoom >= 0.35 ? "visible" : "hidden",
                        transformOrigin: "bottom left"
                      }}
                      role="toolbar"
                      aria-label={t("canvas.arrange")}
                      onPointerDown={(event) => event.stopPropagation()}
                    >
                      {selectedGroup ? (
                        <>
                          <button type="button" onClick={() => duplicateCanvasGroup(selectedGroup.id)}>
                            <Icon name="copy" size={14} />
                            <span>{t("canvas.groupDuplicate")}</span>
                          </button>
                          <button type="button" onClick={() => toggleAutoLayout(selectedGroup.id)}>
                            <Icon name="section-frame" size={14} />
                            <span>{t("canvas.groupLayout")}</span>
                          </button>
                          <button type="button" onClick={() => { setGroupToolboxTargetId(selectedGroup.id); setGroupToolboxOpen(true); }}>
                            <Icon name="folder-plus" size={14} />
                            <span>{t("canvas.groupAddToToolbox")}</span>
                          </button>
                          <button type="button" onClick={() => ungroupSelection()}>
                            <Icon name="section-frame" size={14} />
                            <span>{t("canvas.ungroup")}</span>
                          </button>
                          {groupExecutionStates[selectedGroup.id]?.status === "running" ? (
                            <button type="button" onClick={() => cancelCanvasGroupRun(selectedGroup.id)}>
                              <Icon name="x" size={14} />
                              <span>{t("canvas.groupCancel")}</span>
                            </button>
                          ) : (
                            <button type="button" onClick={() => void runCanvasGroup(selectedGroup.id)}>
                              <Icon name="play" size={14} />
                              <span>{groupExecutionStates[selectedGroup.id]?.status === "partial-failure" || groupExecutionStates[selectedGroup.id]?.status === "cancelled" ? t("canvas.groupResume") : t("canvas.groupRun")}</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <button type="button" onClick={() => groupSelection()}>
                          <Icon name="section-frame" size={14} />
                          <span>{t("canvas.group")}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : null}
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  onlyRenderVisibleElements
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  connectionLineComponent={ScatterConnectionLine}
                  onNodesChange={onNodesChange as any}
                  onEdgesChange={onEdgesChange as any}
                  deleteKeyCode={null}
                  onConnect={onConnect}
                  onReconnect={handleReconnect}
                  onReconnectStart={handleReconnectStart}
                  onReconnectEnd={handleReconnectEnd}
                  nodesConnectable={!historyPreviewActive}
                  edgesReconnectable={!historyPreviewActive}
                  elementsSelectable={!historyPreviewActive}
                  reconnectRadius={16}
                  onNodeClick={handleNodeClick}
                  onNodeDoubleClick={handleNodeDoubleClick}
                  onPaneClick={handlePaneClick}
                  onSelectionStart={handleSelectionStart}
                  onSelectionEnd={handleSelectionEnd}
                  selectionKeyCode={null}
                  selectionOnDrag={!historyPreviewActive && !panModeActive}
                  selectionMode={SelectionMode.Partial}
                  multiSelectionKeyCode="Shift"
                  panOnDrag={historyPreviewActive || panModeActive ? true : [1]}
                  panActivationKeyCode={null}
                  panOnScroll={canvasToolPreferences.touchpadMode}
                  panOnScrollMode={PanOnScrollMode.Free}
                  zoomOnScroll={!canvasToolPreferences.touchpadMode}
                  zoomOnPinch
                  zoomOnDoubleClick={false}
                  zoomActivationKeyCode={canvasToolPreferences.touchpadMode ? "Meta" : null}
                  snapToGrid={canvasToolPreferences.snapToGrid}
                  snapGrid={[20, 20]}
                  nodesDraggable={!historyPreviewActive && !panModeActive && !shiftSelectionActive}
                  disableKeyboardA11y
                  onConnectStart={handleConnectStart}
                  onConnectEnd={handleConnectEnd}
                  onNodeMouseEnter={handleNodeMouseEnter}
                  onNodeMouseLeave={handleNodeMouseLeave}
                  onEdgeMouseEnter={(_event, edge) => setHoveredEdgeId(edge.id)}
                  onEdgeMouseLeave={(_event, edge) => setHoveredEdgeId((current) => current === edge.id ? null : current)}
                  onEdgeDoubleClick={handleEdgeDoubleClick}
                  onNodeDragStart={handleNodeDragStart}
                  onNodeDragStop={handleNodeDragStop}
                  connectOnClick={false}
                  isValidConnection={isValidConnection}
                  onInit={(instance) => {
                    flowInstanceRef.current = instance;
                    if (historyPreview) {
                      void instance.setViewport(historyPreviewViewport ?? historyPreview.document.viewport, { duration: 0 });
                    } else if (isReplicationDemo) {
                      focusReplicationDemo(instance);
                    } else if (scatterDocument?.viewport) {
                      void instance.setViewport(scatterDocument.viewport, { duration: 0 });
                      setCanvasViewport(scatterDocument.viewport);
                      setViewportZoom(scatterDocument.viewport.zoom);
                    } else {
                      setCanvasViewport(instance.getViewport());
                    }
                  }}
                  onMove={handleMove}
                  onMoveEnd={handleMoveEnd}
                  minZoom={0.2}
                  maxZoom={2}
                  proOptions={proOptions}
                  defaultEdgeOptions={defaultEdgeOptions}
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={40}
                    size={1}
                    color="var(--canvas-workspace-dot)"
                  />
                  {canvasToolPreferences.showMinimap ? <MiniMap pannable zoomable /> : null}
                </ReactFlow>
                {canvasListView ? (
                  <div className="xyq-canvas-list-view" role="list" aria-label={t("canvas.listView")}>
                    {nodes.map((node) => {
                      const kind = node.data.nodeKind || "task";
                      const kindLabel = kind === "image-reference" ? t("workflow.imageNode")
                        : kind === "video-reference" ? t("workflow.videoNode")
                          : kind === "audio-reference" ? t("workflow.audioNode")
                            : kind === "image-generation" ? t("workflow.imageGenerationNode")
                              : kind === "video-generation" ? t("workflow.videoGenerationNode")
                                : kind === "audio-generation" ? t("workflow.audioGenerationNode")
                                  : kind === "text-note" ? t("workflow.textNoteNode")
                                    : kind === "multitrack-editor" ? t("workflow.multitrackEditorNode")
                                      : kind === "director-desk" ? t("workflow.directorDeskNode")
                                        : node.data.title || t("canvas.unnamedNode");
                      return (
                        <button className="xyq-canvas-list-row" role="listitem" key={node.id} type="button" onClick={() => { focusCanvasNodeInView(node.id); setCanvasListView(false); }}>
                          <span className="xyq-canvas-list-kind">{kindLabel}</span>
                          <strong>{node.data.title || t("canvas.unnamedNode")}</strong>
                          {node.data.body ? <span className="xyq-canvas-list-description">{node.data.body}</span> : null}
                          <small>{t("canvas.listRowMeta", { x: Math.round(node.position.x), y: Math.round(node.position.y), attachments: node.data.attachments.length })}</small>
                        </button>
                      );
                    })}
                    {!nodes.length ? <p className="xyq-canvas-list-empty">{t("canvas.listEmpty")}</p> : null}
                  </div>
                ) : null}
                {connectionNodePicker ? (
                  <div className="connection-node-picker-scrim" onPointerDown={() => setConnectionNodePicker(null)}>
                    <div
                      className="connection-node-picker"
                      role="dialog"
                      aria-label={t("workflow.chooseConnectedNode")}
                      style={{ left: connectionNodePicker.left, top: connectionNodePicker.top }}
                      onPointerDown={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          setConnectionNodePicker(null);
                        }
                      }}
                    >
                      <div className="connection-node-picker-header">
                        <strong>{t("workflow.chooseConnectedNode")}</strong>
                      </div>
                      <div className="connection-node-picker-options">
                        {connectionNodeOptions.length ? connectionNodeOptions.map((option) => (
                          <button
                            className="connection-node-picker-option"
                            key={option.kind}
                            type="button"
                            onClick={() => createNodeFromConnectionPicker(option.kind)}
                          >
                            <Icon name={option.icon} size={16} />
                            <span>{option.label}</span>
                          </button>
                        )) : <div className="connection-node-picker-empty">{t("workflow.noCompatibleNodes")}</div>}
                      </div>
                    </div>
                  </div>
                ) : null}
                {!historyPreviewActive && canvasTool === "section" && !spacePanActive && (
                  <div className="canvas-section-draw-overlay" onPointerDown={onSectionDrawPointerDown} aria-label={t("canvas.sectionToolHelp")}>
                    {sectionDraft && (
                      <div
                        className="canvas-section-draft-layer"
                        style={{ transform: "translate(var(--canvas-viewport-x, 0px), var(--canvas-viewport-y, 0px)) scale(var(--canvas-viewport-zoom, 1))" }}
                      >
                        <div
                          className="canvas-section-draft"
                          style={{
                            left: sectionDraft.x,
                            top: sectionDraft.y,
                            width: sectionDraft.width,
                            height: sectionDraft.height,
                            borderWidth: "calc(1px * var(--canvas-viewport-inverse-zoom, 1))",
                            borderRadius: "calc(16px * var(--canvas-viewport-inverse-zoom, 1))"
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
                <XyqToolbar
                  canvasTool={canvasTool}
                  spacePanActive={spacePanActive}
                  onSelectTool={() => setCanvasTool("select")}
                  onResetCanvas={resetCanvas}
                  zoomPercent={zoomPercent}
                  zoomPercentLabelRef={zoomPercentLabelRef}
                  viewportZoom={viewportZoom}
                  onZoomChange={(value) => {
                    setViewportZoom(value);
                    void flowInstanceRef.current?.zoomTo(value);
                  }}
                  onAddNode={(kind) => addNode(kind)}
                  onAddCanvasAsset={(category) => addNode("image-reference", undefined, category)}
                  nodeMenuOptions={workflowNodeMenuOptions}
                  onOpenToolbox={() => setCanvasToolboxOpen(true)}
                  hideEdges={canvasToolPreferences.hideEdges}
                  onToggleHideEdges={() => toggleCanvasToolPreference("hideEdges")}
                  onArrangeCanvas={arrangeCanvas}
                  showRoleScene={canvasToolPreferences.showRoleScene}
                  onToggleRoleScene={() => toggleCanvasToolPreference("showRoleScene")}
                  showMinimap={canvasToolPreferences.showMinimap}
                  onToggleMinimap={() => toggleCanvasToolPreference("showMinimap")}
                  snapToGrid={canvasToolPreferences.snapToGrid}
                  onToggleSnapToGrid={() => toggleCanvasToolPreference("snapToGrid")}
                  touchpadMode={canvasToolPreferences.touchpadMode}
                  onSetTouchpadMode={(enabled) => setCanvasToolPreferences((current) => ({ ...current, touchpadMode: enabled }))}
                  onOpenShortcuts={() => setShortcutsOpen(true)}
                  labels={{
                    selectTool: t("canvas.selectTool"),
                    resetCanvas: t("canvas.resetCanvas"),
                    zoom: t("canvas.zoom"),
                    toolbox: t("canvas.presetToolboxTitle"),
                    tutorial: t("canvas.tutorial.title"),
                    shortcuts: t("canvas.keyboardShortcuts"),
                    hideEdges: t(canvasToolPreferences.hideEdges ? "canvas.showEdges" : "canvas.hideEdges"),
                    arrangeCanvas: t("canvas.arrangeCanvas"),
                    roleSceneVisibility: t(canvasToolPreferences.showRoleScene ? "canvas.hideRoleScene" : "canvas.showRoleScene"),
                    minimap: t(canvasToolPreferences.showMinimap ? "canvas.hideMinimap" : "canvas.showMinimap"),
                    snapToGrid: t(canvasToolPreferences.snapToGrid ? "canvas.disableGridSnap" : "canvas.enableGridSnap"),
                    touchpadMode: t("canvas.touchpadMode"),
                    mouseMode: t("canvas.mouseMode")
                  }}
                />
              </div>
              {canvasNodeReturnId ? <div className="xyq-canvas-return-toast" role="status" aria-live="polite">
                <span>{t("workflow.focusedNode")}</span>
                <button type="button" onClick={() => { const returnId = canvasNodeReturnId; setCanvasNodeReturnId(null); focusCanvasNodeInView(returnId); }}>{t("workflow.returnToNode")}</button>
                <button className="xyq-canvas-return-dismiss" type="button" aria-label={t("workflow.dismissFocusToast")} onClick={() => setCanvasNodeReturnId(null)}>×</button>
              </div> : null}
              {canvasOverlayDrawer}
            </>
          ) : (
            <div className="startup-blank-page" aria-label={t("startupBlank.ariaLabel")}>
              <div className="startup-blank-content">
                <div className="startup-blank-heading">
                  <div className="startup-blank-mark" aria-hidden="true"><Icon name="plus-lg" size={18} /></div>
                  <h1>{t("startupBlank.title")}</h1>
                  <p>{t("startupBlank.description")}</p>
                </div>
                <div className="startup-blank-grid">
                  {startupQuickNodes.map((item) => (
                    <button className="startup-blank-option" key={item.kind} type="button" onClick={() => quickCreateNode(item.kind)}>
                      <span className="startup-blank-option-icon" aria-hidden="true"><Icon name={item.icon} size={18} /></span>
                      <span className="startup-blank-option-copy">
                        <strong>{item.title}</strong>
                        <small>{item.description}</small>
                      </span>
                      <Icon className="startup-blank-option-arrow" name="arrow-top-right-sm" size={15} />
                    </button>
                  ))}
                </div>
                <p className="startup-blank-hint">{t("startupBlank.hint")}</p>
              </div>
            </div>
          )}
        </div>
      </section>
      {timelineEditorNode && project ? createPortal(
        <Suspense fallback={null}>
          <MultitrackEditor
            key={timelineEditorNode.id}
            node={timelineEditorNode}
            connectedAttachments={timelineConnectedAttachments}
            projectPath={project.path}
            onClose={closeTimelineEditor}
            onAddMedia={() => addMediaToTimelineNode(timelineEditorNode.id)}
            onCompositionChange={(composition: TimelineComposition) => updateNodeData(timelineEditorNode.id, { timelineComposition: composition })}
            onNodePatch={(patch) => updateNodeData(timelineEditorNode.id, patch)}
            onExportComplete={(attachment) => handleTimelineExportComplete(timelineEditorNode.id, attachment)}
          />
        </Suspense>,
        document.body
      ) : null}
      {directorDeskNode && project ? createPortal(
        <Suspense fallback={null}>
          <DirectorDesk
            key={directorDeskNode.id}
            nodeId={directorDeskNode.id}
            initialScene={directorDeskNode.data.directorScene}
            onClose={() => useDirectorDeskStore.getState().closeDirectorDesk()}
          />
        </Suspense>,
        document.body
      ) : null}
      <SettingsDialog
        open={settingsOpen}
        themePreference={themePreference}
        language={language}
        translucentBackground={translucentBackground}
        assistantProvider={assistantProvider}
        assistantProviderOnboardingCompleted={assistantProviderOnboardingCompleted}
        modelCallDefaultProvider={modelCallDefaultProvider}
        modelCallDefaultModel={modelCallDefaultModel}
        modelCallDefaultBaseUrl={modelCallDefaultBaseUrl}
        pixverseImageDefaultModel={pixverseImageDefaultModel}
        pixverseHiddenModels={pixverseHiddenModels}
        showTranslucentBackground={!isWindows}
        onOpenChange={handleSettingsOpenChange}
        onPreview={previewSettingsValues}
        onSave={handleSaveSettings}
      />
      <GitHubCanvasDialog
        open={githubCanvasDialogOpen}
        onOpenChange={setGithubCanvasDialogOpen}
        projectPath={project?.path ?? null}
        document={project ? toDocument(project.canvasName || project.name, nodes, edges, groups, scatterDocument?.executionMode, modelLibrary, project.canvasId, canvasViewport) : null}
        onImported={handleGitHubCanvasImported}
      />
      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <HistoryDialog
        open={historyOpen}
        projectPath={project?.path ?? null}
        canvasId={project?.canvasId}
        refreshKey={historyRefreshKey}
        generationRuns={generationRuns}
        existingOutputNodeIds={existingOutputNodeIds}
        existingOutputAttachmentIds={existingOutputAttachmentIds}
        previewingVersionId={historyPreview?.id ?? null}
        onOpenChange={handleHistoryOpenChange}
        onPreview={previewHistoryVersionById}
        onRestore={restoreHistoryVersionById}
        onCreateVersion={createNamedHistoryVersion}
        onSelectOutput={selectGenerationRunOutput}
        onRestoreRun={(run) => { restoreGenerationRunConfiguration(run); }}
        onRerun={restoreAndRerunGenerationRun}
        onDeleteRun={deleteGenerationRun}
      />
      <CanvasGroupToolboxDialog
        open={groupToolboxOpen}
        projectPath={project?.path ?? null}
        saveGroupName={groups.find((group) => group.id === groupToolboxTargetId)?.name}
        onOpenChange={setGroupToolboxOpen}
        onSaveGroup={saveSelectedGroupToToolbox}
        onInsert={insertGroupFromToolbox}
      />
      <CanvasToolboxDialog
        open={canvasToolboxOpen}
        onOpenChange={setCanvasToolboxOpen}
        onApplyPreset={applyCanvasToolboxPreset}
        onInsertPersonal={insertGroupFromToolbox}
        selectedNodeCount={selectedCanvasNodes.length}
        onSaveSelection={saveSelectedNodesToToolbox}
      />
      <VigglePresetsDialog
        open={presetsOpen}
        currentSettings={{
          enhanceMode: nodes.find((n) => n.id === presetsNodeId)?.data.viggleEnhanceMode || "planner",
          prompt: nodes.find((n) => n.id === presetsNodeId)?.data.vigglePrompt || "",
          watermark: Boolean(nodes.find((n) => n.id === presetsNodeId)?.data.viggleWatermark)
        }}
        onOpenChange={setPresetsOpen}
        onApply={applyVigglePreset}
        onApplyNew={applyVigglePresetNew}
      />
      <AssistantProviderPreferenceDialog
        assistantProvider={assistantProvider}
        open={assistantProviderPreferenceOpen}
        onDismiss={dismissAssistantProviderPreference}
        onSave={saveAssistantProviderPreference}
      />
      <AccessibilityPermissionDialog
        open={supportsMacAutomation && accessibilityPermissionOpen && accessibilityTrusted !== true}
        onDismiss={dismissAccessibilityPermission}
        onOpenGuide={openAccessibilityGuide}
      />
      <SearchDialog
        open={searchOpen}
        projects={recentProjects}
        onOpenChange={setSearchOpen}
        onOpenProject={(projectPath) => void openRecentProject(projectPath)}
      />
      {mediaPickerTarget && project ? (
        <MediaPicker
          key={mediaPickerTarget.id}
          nodes={nodes}
          onPickMediaNode={() => undefined}
          initialOpen
          hideTrigger
          onDismiss={() => setMediaPickerTargetNodeId(null)}
          targetNodeId={mediaPickerTarget.id}
          mediaKind={mediaPickerTarget.data.nodeKind === "image-reference" ? "image" : mediaPickerTarget.data.nodeKind === "video-reference" ? "video" : mediaPickerTarget.data.nodeKind === "audio-reference" ? "audio" : "visual"}
          onReplaceMedia={(sourceNodeId, attachmentId) => replaceNodeMediaFromAsset(mediaPickerTarget.id, sourceNodeId, attachmentId)}
          onUploadMedia={(files) => replaceFilesForNode(mediaPickerTarget.id, files, "upload", mediaPickerTarget.data.nodeKind === "image-reference" ? "image" : mediaPickerTarget.data.nodeKind === "video-reference" ? "video" : mediaPickerTarget.data.nodeKind === "audio-reference" ? "audio" : "visual")}
        />
      ) : null}
      {viggleRunFeedback ? (
        <ToastViewport>
          <Toast tone={viggleRunFeedback.tone} message={viggleRunFeedback.message} onClose={() => setViggleRunFeedback(null)} />
        </ToastViewport>
      ) : null}
      {achievementToastQueue[0] ? (
        <AchievementToast achievement={achievementToastQueue[0]} onClose={closeAchievementToast} onView={viewAchievementToast} />
      ) : null}
      </main>
    </I18nProvider>
  );
}

export default App;
