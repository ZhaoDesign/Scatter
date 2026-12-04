import { Fragment, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from "react";
import type { EagleBridgeStatus, RunMode, ScatterEdge, ScatterNode } from "../../../shared/types";
import { viggleCostCredits, viggleImageCostCredits, viggleProgressPercent } from "../../../shared/vigglePricing";
import { useI18n } from "../lib/i18n";
import { isPixverseGenerationKind } from "../domain/seedanceWorkflow";
import { isMediaNode, mediaKindOf } from "../domain/referenceAssignments";
import { childCount } from "../lib/markdown";
import type { Translate } from "../lib/translations";
import { IconButton } from "./ui/icon-button";
import { Icon } from "./ui/icon";
import { Segmented, SegmentedItem } from "./ui/segmented";
import { TooltipAnchor } from "./ui/tooltip";
import { TaskItem } from "./ui/task-item";
import { KitButton } from "./ui/kit-button";
import { MediaPicker } from "./MediaPicker";
import { NodeParameters } from "./NodeParameters";
import { taskNodeActions } from "./nodeRuntimeActions";
import { Toast, ToastViewport } from "./ui/toast";

interface RightDrawerProps {
  drawer: "tasks" | "markdown" | "node" | null;
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  selectedNodeId: string | null;
  markdown: string;
  currentRunMode: RunMode;
  onSelectNode: (nodeId: string, mode: RunMode) => void;
  onOpenPresets?: (nodeId: string) => void;
  onPickMediaNode?: (mediaNodeId: string) => void;
  onGetEagleBridgeStatus?: () => Promise<EagleBridgeStatus>;
  onOpenEagleSelection?: () => Promise<EagleBridgeStatus>;
  onImportEagleSelected?: () => Promise<void>;
  onClose?: () => void;
}

type MarkdownView = "source" | "preview";
const FLOATING_DRAWER_DEFAULT_WIDTH = 360;
const FLOATING_DRAWER_MIN_WIDTH = 320;
const FLOATING_DRAWER_MAX_WIDTH = 560;
const FLOATING_DRAWER_WIDTH_KEY = "scatter-floating-drawer-width";

function formatElapsedTime(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function floatingDrawerBounds(hostWidth: number): { min: number; max: number } {
  const max = Math.max(0, Math.min(FLOATING_DRAWER_MAX_WIDTH, hostWidth - 36));
  return { min: Math.min(FLOATING_DRAWER_MIN_WIDTH, max), max };
}

function clampFloatingDrawerWidth(width: number, hostWidth: number): number {
  const bounds = floatingDrawerBounds(hostWidth);
  return Math.min(bounds.max, Math.max(bounds.min, width));
}

function persistFloatingDrawerWidth(width: number): void {
  try {
    window.localStorage.setItem(FLOATING_DRAWER_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Keep resizing available when local storage is disabled.
  }
}

function readFloatingDrawerWidth(): number {
  try {
    const saved = Number(window.localStorage.getItem(FLOATING_DRAWER_WIDTH_KEY));
    if (Number.isFinite(saved) && saved > 0) {
      return Math.min(FLOATING_DRAWER_MAX_WIDTH, Math.max(FLOATING_DRAWER_MIN_WIDTH, saved));
    }
  } catch {
    // Use the default width when local storage is unavailable.
  }
  return FLOATING_DRAWER_DEFAULT_WIDTH;
}

type TaskListEntry = {
  canRun: boolean;
  flow: boolean;
  id: string;
  meta: string;
  mode: RunMode;
  node: ScatterNode;
  nodeCount: number;
};

function taskListEntries(nodes: ScatterNode[], edges: ScatterEdge[], t: Translate): TaskListEntry[] {
  const incomingNodeIds = new Set(edges.map((edge) => edge.target));
  const outgoingNodeIds = new Set(edges.map((edge) => edge.source));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  return nodes.flatMap((node) => {
    const entries: TaskListEntry[] = [];
    const isFlowStart = outgoingNodeIds.has(node.id) && !incomingNodeIds.has(node.id);
    const isStandaloneNode = !incomingNodeIds.has(node.id) && !outgoingNodeIds.has(node.id);
    const hasPrompt = node.data.body.trim().length > 0;

    if (isFlowStart) {
      const downstreamCount = childCount(node.id, edges);
      const nodeCount = downstreamCount + 1;
      const downstreamNodeIds = new Set<string>([node.id]);
      const visit = (nodeId: string): void => {
        for (const edge of edges.filter((item) => item.source === nodeId)) {
          if (downstreamNodeIds.has(edge.target)) continue;
          downstreamNodeIds.add(edge.target);
          visit(edge.target);
        }
      };
      visit(node.id);

      entries.push({
        canRun: Array.from(downstreamNodeIds).some((nodeId) => (nodeById.get(nodeId)?.data.body.trim().length ?? 0) > 0),
        flow: true,
        id: `flow-${node.id}`,
        meta: t("drawer.flowStartMeta", { count: nodeCount }),
        mode: "flow",
        node,
        nodeCount
      });
    }

    if (!isStandaloneNode) return entries;

    entries.push({
      canRun: hasPrompt,
      flow: false,
      id: `node-${node.id}`,
      meta: hasPrompt ? t("drawer.canSend") : t("drawer.notEdited"),
      mode: "node",
      node,
      nodeCount: 1
    });

    return entries;
  });
}

function inlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function isTableLine(line: string): boolean {
  return line.trim().startsWith("|") && line.trim().endsWith("|");
}

function isTableDivider(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]*$/.test(line.trim());
}

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function MarkdownPreview({ markdown }: { markdown: string }): ReactElement {
  const blocks: ReactElement[] = [];
  const lines = markdown.split(/\r?\n/);
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(
        <pre className="markdown-preview-code" key={`code-${index}`}>
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    if (isTableLine(line) && index + 1 < lines.length && isTableDivider(lines[index + 1])) {
      const headers = tableCells(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && isTableLine(lines[index])) {
        rows.push(tableCells(lines[index]));
        index += 1;
      }
      blocks.push(
        <table className="markdown-preview-table" key={`table-${index}`}>
          <thead>
            <tr>
              {headers.map((cell, cellIndex) => (
                <th key={cellIndex}>{inlineMarkdown(cell)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {headers.map((_, cellIndex) => (
                  <td key={cellIndex}>{inlineMarkdown(row[cellIndex] || "")}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
      continue;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      const level = trimmed.match(/^#+/)?.[0].length || 1;
      const content = trimmed.replace(/^#{1,6}\s+/, "");
      const Heading = `h${Math.min(level, 4)}` as "h1" | "h2" | "h3" | "h4";
      blocks.push(<Heading key={`heading-${index}`}>{inlineMarkdown(content)}</Heading>);
      index += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*]\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ul key={`list-${index}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    const paragraphLines = [trimmed];
    index += 1;
    while (index < lines.length) {
      const next = lines[index].trim();
      if (!next || /^#{1,6}\s+/.test(next) || /^[-*]\s+/.test(next) || next.startsWith("```") || isTableLine(next)) break;
      paragraphLines.push(next);
      index += 1;
    }
    blocks.push(<p key={`p-${index}`}>{inlineMarkdown(paragraphLines.join(" "))}</p>);
  }

  return <div className="markdown-preview">{blocks}</div>;
}


type NodeDetailTab = "config" | "result";

function NodeDetail({ node, nodes, edges, currentRunMode, onSelectNode, onPickMediaNode, onGetEagleBridgeStatus, onOpenEagleSelection, onImportEagleSelected, onOpenPresets, onClose }: {
  node: ScatterNode;
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  currentRunMode: RunMode;
  onSelectNode: (nodeId: string, mode: RunMode) => void;
  onPickMediaNode?: (mediaNodeId: string) => void;
  onGetEagleBridgeStatus?: () => Promise<EagleBridgeStatus>;
  onOpenEagleSelection?: () => Promise<EagleBridgeStatus>;
  onImportEagleSelected?: () => Promise<void>;
  onOpenPresets?: (nodeId: string) => void;
  onClose?: () => void;
}): ReactElement {
  const { t } = useI18n();
  const [tab, setTab] = useState<NodeDetailTab>("config");
  const [draggedCharacterId, setDraggedCharacterId] = useState<string | null>(null);
  const [promptCopied, setPromptCopied] = useState(false);
  const [clockNow, setClockNow] = useState(Date.now());
  const lastObservedRunRef = useRef({ nodeId: node.id, runCount: node.data.viggleRunCount || node.data.viggleImageRunCount || 0 });
  useEffect(() => setTab("config"), [node.id]);
  useEffect(() => {
    const previous = lastObservedRunRef.current;
    const runCount = node.data.viggleRunCount || node.data.viggleImageRunCount || 0;
    if (previous.nodeId === node.id && runCount > previous.runCount && (node.data.nodeKind === "viggle-remake" || node.data.nodeKind === "viggle-image-generation")) {
      setTab("result");
    }
    lastObservedRunRef.current = { nodeId: node.id, runCount };
  }, [node.data.nodeKind, node.data.viggleImageRunCount, node.data.viggleRunCount, node.id]);
  useEffect(() => {
    if (!promptCopied) return undefined;
    const timer = window.setTimeout(() => setPromptCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [promptCopied]);
  useEffect(() => {
    if (node.data.nodeKind === "viggle-remake" && node.data.viggleStatus !== "running"
      || node.data.nodeKind === "viggle-image-generation" && node.data.viggleImageStatus !== "running"
      || node.data.nodeKind !== "viggle-remake" && node.data.nodeKind !== "viggle-image-generation") return undefined;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [node.id, node.data.nodeKind, node.data.viggleStatus, node.data.viggleRunStartedAt, node.data.viggleImageStatus, node.data.viggleImageRunStartedAt]);
  const connected = edges.filter((e) => e.target === node.id && !e.targetHandle)
    .map((e) => nodes.find((n) => n.id === e.source)).filter((n): n is ScatterNode => Boolean(n));
  const mediaNodes = connected
    .filter((n) => isMediaNode(n) && (mediaKindOf(n) === "image" || mediaKindOf(n) === "video"))
    .map((mediaNode, index) => ({ mediaNode, order: node.data.referenceAssignments?.[mediaNode.id]?.order ?? index }))
    .sort((a, b) => a.order - b.order)
    .map(({ mediaNode }) => mediaNode);
  const driving = mediaNodes.find((n) => n.data.nodeKind === "video-reference");
  const characters = mediaNodes.filter((n) => n.data.nodeKind === "image-reference");
  const characterItems = characters.flatMap((character) => {
    const attachment = character.data.attachments.find((item) => item.kind === "image");
    return attachment ? [{ character, attachment }] : [];
  });
  const outputNodeId = node.data.viggleOutputNodeId ?? node.data.viggleImageOutputNodeId ?? node.data.pixverseOutputNodeId;
  const outputNode = outputNodeId ? nodes.find((n) => n.id === outputNodeId) : undefined;
  const outputAttachment = outputNode?.data.attachments[0];
  const viggleRunHistory = node.data.viggleRunHistory || [];
  const viggleImageRunHistory = node.data.viggleImageRunHistory || [];
  const viggleImageResults = node.data.nodeKind === "viggle-image-generation" ? viggleImageRunHistory.flatMap((run, index) => {
    if (!run.outputNodeId) return [];
    const resultNode = nodes.find((item) => item.id === run.outputNodeId);
    const attachment = resultNode?.data.attachments.find((item) => item.kind === "image");
    return resultNode && attachment ? [{ outputNode: resultNode, attachment, round: index + 1 }] : [];
  }) : [];
  const viggleOutputResults = node.data.nodeKind === "viggle-remake" ? (() => {
    const historyRoundByNodeId = new Map(viggleRunHistory.flatMap((run, index) => run.outputNodeId ? [[run.outputNodeId, index + 1] as const] : []));
    const outputNodeIds = new Set<string>([
      ...historyRoundByNodeId.keys(),
      ...(node.data.viggleOutputNodeId ? [node.data.viggleOutputNodeId] : []),
      ...edges.filter((edge) => edge.source === node.id).flatMap((edge) => {
        const target = nodes.find((item) => item.id === edge.target);
        return target?.data.nodeKind === "video-reference" && target.data.viggleGenerationNodeId === node.id ? [target.id] : [];
      })
    ]);
    return [...outputNodeIds]
      .map((id) => nodes.find((item) => item.id === id))
      .filter((item): item is ScatterNode => Boolean(item && item.data.nodeKind === "video-reference"))
      .map((outputNode) => ({
        outputNode,
        attachment: outputNode.data.attachments.find((item) => item.kind === "video"),
        round: outputNode.data.viggleRunNumber ?? historyRoundByNodeId.get(outputNode.id) ?? 1
      }))
      .filter((result): result is { outputNode: ScatterNode; attachment: NonNullable<typeof result.attachment>; round: number } => Boolean(result.attachment))
      .sort((a, b) => a.round - b.round || (a.outputNode.data.viggleResultIndex || 0) - (b.outputNode.data.viggleResultIndex || 0));
  })() : [];
  const displayedViggleResults = viggleOutputResults.length
    ? viggleOutputResults
    : node.data.nodeKind === "viggle-remake" && outputNode && outputAttachment
      ? [{ outputNode, attachment: outputAttachment, round: outputNode.data.viggleRunNumber || 1 }]
      : [];
  const isViggleSwapDemo = node.data.nodeKind === "viggle-swap-demo";
  const isViggleSwapDemo2 = node.data.nodeKind === "viggle-swap-demo2";
  const viggleSwapDemoResults = isViggleSwapDemo ? (() => {
    const stages = ["three-view", "source-frame", "replaced-frame", "animate"] as const;
    const candidates = stages.flatMap((stage) => {
      const artifact = node.data.viggleSwapDemoArtifacts?.[stage];
      const record = node.data.viggleSwapDemoRecords?.find((item) => item.stage === stage);
      const resultNodeId = artifact?.outputNodeId || record?.outputNodeId;
      const resultNode = resultNodeId ? nodes.find((item) => item.id === resultNodeId) : undefined;
      const attachment = resultNode?.data.attachments[0];
      return resultNode && attachment ? [{ stage, record, outputNode: resultNode, attachment }] : [];
    });
    return candidates;
  })() : [];
  const demo2OutputNodeId = node.data.viggleSwapDemo2OutputNodeId;
  const demo2OutputNode = demo2OutputNodeId ? nodes.find((item) => item.id === demo2OutputNodeId) : undefined;
  const demo2OutputAttachment = demo2OutputNode?.data.attachments[0];
  const isViggleImage = node.data.nodeKind === "viggle-image-generation";
  const isGeneration = node.data.nodeKind === "viggle-remake" || isViggleImage || isViggleSwapDemo || isViggleSwapDemo2 || isPixverseGenerationKind(node.data.nodeKind);
  const supportsQuickMediaPicker = node.data.nodeKind === "viggle-remake" || isViggleImage || isPixverseGenerationKind(node.data.nodeKind);
  const swapStatus = isViggleSwapDemo ? node.data.viggleSwapDemoStatus : node.data.viggleSwapDemo2Status;
  const swapPhase = isViggleSwapDemo ? node.data.viggleSwapDemoPhase : node.data.viggleSwapDemo2Phase;
  const swapJobId = isViggleSwapDemo ? node.data.viggleSwapDemoJobId : node.data.viggleSwapDemo2JobId;
  useEffect(() => {
    if (!isGeneration) setTab("config");
  }, [isGeneration, node.id]);
  const drivingAttachment = driving?.data.attachments.find((attachment) => attachment.kind === "video");
  const estimatedViggleCredits = node.data.nodeKind === "viggle-remake"
    ? drivingAttachment?.durationMs ? viggleCostCredits(node.data.viggleEnhanceMode || "planner", drivingAttachment.durationMs) : undefined
    : isViggleImage ? viggleImageCostCredits(node.data.viggleImageResolution) : undefined;
  const isPromptNode = node.data.nodeKind === "task" || node.data.nodeKind === "generic-prompt" || !node.data.nodeKind;
  const promptValue = node.data.nodeKind === "generic-prompt"
    ? node.data.genericPromptText ?? node.data.body
    : node.data.body;

  const copyPrompt = async (): Promise<void> => {
    if (!promptValue?.trim()) return;
    try {
      await navigator.clipboard.writeText(promptValue);
      setPromptCopied(true);
    } catch {
      setPromptCopied(false);
    }
  };

  const reorderCharacters = (sourceId: string, targetId: string): void => {
    if (sourceId === targetId) return;
    const characterIds = characterItems.map(({ character }) => character.id);
    const from = characterIds.indexOf(sourceId);
    const to = characterIds.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const reordered = [...characterIds];
    reordered.splice(to, 0, reordered.splice(from, 1)[0]);
    const characterSet = new Set(characterIds);
    let nextCharacterIndex = 0;
    const allMediaIds = mediaNodes.map((mediaNode) => characterSet.has(mediaNode.id) ? reordered[nextCharacterIndex++] : mediaNode.id);
    taskNodeActions?.reorderReferences(node.id, allMediaIds);
  };

  const imageReferenceItems = mediaNodes.filter((mediaNode) => mediaKindOf(mediaNode) === "image");
  const videoReferenceItems = mediaNodes.filter((mediaNode) => mediaKindOf(mediaNode) === "video");
  const reorderImageReferences = (sourceId: string, targetId: string): void => {
    if (sourceId === targetId) return;
    const imageIds = imageReferenceItems.map((mediaNode) => mediaNode.id);
    const from = imageIds.indexOf(sourceId);
    const to = imageIds.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const reordered = [...imageIds];
    reordered.splice(to, 0, reordered.splice(from, 1)[0]);
    const imageSet = new Set(imageIds);
    let imageIndex = 0;
    taskNodeActions?.reorderReferences(node.id, mediaNodes.map((mediaNode) => imageSet.has(mediaNode.id) ? reordered[imageIndex++] : mediaNode.id));
  };

  const moveImageReference = (mediaNodeId: string, direction: -1 | 1): void => {
    const index = imageReferenceItems.findIndex((mediaNode) => mediaNode.id === mediaNodeId);
    const target = imageReferenceItems[index + direction]?.id;
    if (target) reorderImageReferences(mediaNodeId, target);
  };

  const moveCharacter = (mediaNodeId: string, direction: -1 | 1): void => {
    const index = characterItems.findIndex(({ character }) => character.id === mediaNodeId);
    const target = characterItems[index + direction]?.character.id;
    if (target) reorderCharacters(mediaNodeId, target);
  };
  return (
    <div className="task-sidebar node-detail-sidebar">
      <header className="node-detail-header">
        <h2 className="node-detail-title">{node.data.title || t("drawer.unnamedTask")}</h2>
        {onClose ? <IconButton filled={false} icon="x" size="sm" aria-label={t("drawer.closeNodeDetail")} onClick={onClose} /> : null}
      </header>
      {isGeneration ? (
        <Segmented className="node-detail-tabs" aria-label={t("drawer.nodeDetail")}>
          <SegmentedItem icon="marker-code" label={t("drawer.nodeConfig")} selected={tab === "config"} aria-label={t("drawer.nodeConfig")} onClick={() => setTab("config")} />
          <SegmentedItem icon="notebook-narrow" label={t("drawer.nodeResult")} selected={tab === "result"} aria-label={t("drawer.nodeResult")} onClick={() => setTab("result")} />
        </Segmented>
      ) : null}
      <div className="task-list node-detail-scroll">
        {tab === "config" ? (
          <div className="node-detail-pane">
            {node.data.nodeKind === "viggle-remake" && node.data.viggleStatus === "running" ? (
              <section className="node-detail-running-progress" role="status" aria-live="polite">
                <div className="node-detail-running-progress-copy">
                  <strong>{t(`workflow.viggleProgress.${node.data.viggleProgressPhase || "preparing"}` as "workflow.viggleProgress.preparing")}{typeof node.data.viggleQueuePosition === "number" ? ` · ${t("workflow.viggleQueuePosition", { position: node.data.viggleQueuePosition })}` : ""}</strong>
                  <span>{t("workflow.viggleElapsed", { time: formatElapsedTime(clockNow - (node.data.viggleRunStartedAt || clockNow)) })}</span>
                </div>
                <div className="node-detail-progress-track" aria-hidden="true"><span style={viggleProgressPercent(node.data.viggleProgressPercent) !== undefined ? { width: `${viggleProgressPercent(node.data.viggleProgressPercent)}%`, animation: "none" } : undefined} /></div>
                {viggleProgressPercent(node.data.viggleProgressPercent) !== undefined ? <span className="node-detail-running-queue-meta">{t("workflow.viggleReportedProgress", { progress: viggleProgressPercent(node.data.viggleProgressPercent) ?? 0 })}</span> : null}
                {node.data.viggleJobId ? <code className="node-detail-running-job-id">{t("workflow.viggleJobId")}: {node.data.viggleJobId}</code> : null}
                {node.data.viggleServiceStatus ? <span className="node-detail-running-queue-meta">{t("workflow.viggleServiceStatus", { status: node.data.viggleServiceStatus })}</span> : null}
                {typeof node.data.viggleEstimatedWaitSeconds === "number" ? <span className="node-detail-running-queue-meta">{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(node.data.viggleEstimatedWaitSeconds * 1000) })}</span> : null}
              </section>
            ) : null}
            {isViggleImage && node.data.viggleImageStatus === "running" ? (
              <section className="node-detail-running-progress" role="status" aria-live="polite">
                <div className="node-detail-running-progress-copy">
                  <strong>{node.data.viggleImageProgressPhase ? t(`workflow.viggleProgress.${node.data.viggleImageProgressPhase}` as "workflow.viggleProgress.preparing") : t("workflow.viggleImageRunning")}</strong>
                  <span>{t("workflow.viggleElapsed", { time: formatElapsedTime(clockNow - (node.data.viggleImageRunStartedAt || clockNow)) })}</span>
                </div>
                <div className="node-detail-progress-track" aria-hidden="true"><span style={viggleProgressPercent(node.data.viggleImageProgressPercent) !== undefined ? { width: `${viggleProgressPercent(node.data.viggleImageProgressPercent)}%`, animation: "none" } : undefined} /></div>
                {viggleProgressPercent(node.data.viggleImageProgressPercent) !== undefined ? <span className="node-detail-running-queue-meta">{t("workflow.viggleReportedProgress", { progress: viggleProgressPercent(node.data.viggleImageProgressPercent) ?? 0 })}</span> : null}
                {node.data.viggleImageJobId ? <code className="node-detail-running-job-id">{t("workflow.viggleJobId")}: {node.data.viggleImageJobId}</code> : null}
                {node.data.viggleImageServiceStatus ? <span className="node-detail-running-queue-meta">{t("workflow.viggleServiceStatus", { status: node.data.viggleImageServiceStatus })}</span> : null}
                {typeof node.data.viggleImageQueuePosition === "number" ? <span className="node-detail-running-queue-meta">{t("workflow.viggleQueuePosition", { position: node.data.viggleImageQueuePosition })}</span> : null}
                {typeof node.data.viggleImageEstimatedWaitSeconds === "number" ? <span className="node-detail-running-queue-meta">{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(node.data.viggleImageEstimatedWaitSeconds * 1000) })} · {t("workflow.viggleEstimatedFinish", { time: new Date(Date.now() + node.data.viggleImageEstimatedWaitSeconds * 1000).toLocaleTimeString() })}</span> : null}
                {node.data.viggleImageProgressPhase === "preparing" && !node.data.viggleImageJobId ? <>
                  <button className="workflow-viggle-cancel-preparation" type="button" onClick={() => taskNodeActions?.stopViggleImageGeneration?.(node.id)}>{t("workflow.viggleCancelPreparation")}</button>
                  <small>{t("workflow.viggleAutoCancelNote")}</small>
                </> : null}
              </section>
            ) : null}
            {estimatedViggleCredits !== undefined ? <p className="node-detail-cost">{t("workflow.viggleCostEstimate", { credits: estimatedViggleCredits })}</p> : null}
            {(isViggleSwapDemo || isViggleSwapDemo2) && swapStatus === "running" ? (
              <section className="node-detail-running-progress" role="status" aria-live="polite">
                <div className="node-detail-running-progress-copy">
                  <strong>{swapPhase ? t(`workflow.viggleSwapDemoPhase.${swapPhase}` as "workflow.viggleSwapDemoPhase.generating") : t("workflow.viggleSwapDemoRunning")}</strong>
                  {isViggleSwapDemo && node.data.viggleSwapDemoStage ? <span>{t(`workflow.viggleSwapDemoStage.${node.data.viggleSwapDemoStage}` as "workflow.viggleSwapDemoStage.animate")}</span> : null}
                </div>
                <div className="node-detail-progress-track" aria-hidden="true"><span /></div>
                {swapJobId ? <code className="node-detail-running-job-id">{t("workflow.viggleJobId")}: {swapJobId}</code> : null}
                {isViggleSwapDemo && typeof node.data.viggleSwapDemoPercent === "number" ? <span className="node-detail-running-queue-meta">{t("workflow.viggleReportedProgress", { progress: node.data.viggleSwapDemoPercent })}</span> : null}
              </section>
            ) : null}
            {isPromptNode ? (
              <section className="node-detail-section node-detail-prompt-section">
                <div className="node-detail-prompt-heading">
                  <label className="node-detail-section-title" htmlFor={`node-detail-prompt-${node.id}`}>{t("drawer.fullPrompt")}</label>
                  <TooltipAnchor label={promptCopied ? t("workflow.genericPromptCopied") : t("workflow.genericPromptCopy")} side="left">
                    <IconButton
                      className="node-detail-copy-prompt"
                      filled={false}
                      icon={promptCopied ? "check-md" : "copy"}
                      size="sm"
                      aria-label={promptCopied ? t("workflow.genericPromptCopied") : t("workflow.genericPromptCopy")}
                      disabled={!promptValue?.trim()}
                      onClick={() => void copyPrompt()}
                    />
                  </TooltipAnchor>
                </div>
                <textarea
                  id={`node-detail-prompt-${node.id}`}
                  className="node-detail-prompt-editor nodrag nowheel"
                  value={promptValue}
                  placeholder={t("drawer.fullPromptPlaceholder")}
                  rows={16}
                  onFocus={() => taskNodeActions?.beginNodeEdit()}
                  onBlur={() => taskNodeActions?.commitNodeEdit()}
                  onKeyDown={(event) => event.stopPropagation()}
                  onChange={(event) => taskNodeActions?.updateNodeData(node.id, { [node.data.nodeKind === "generic-prompt" ? "genericPromptText" : "body"]: event.currentTarget.value })}
                />
              </section>
            ) : null}
            {node.data.nodeKind === "viggle-remake" ? (
              <>
                <section className="node-detail-section node-detail-section--group">
                  <h3 className="node-detail-section-title">{t("workflow.viggleInputMaterials")}</h3>
                  <div className="node-detail-material-group">
                    <div className="node-detail-section-heading">
                      <h4 className="node-detail-subsection-title">{t("workflow.viggleDrivingVideo")}</h4>
                      <span className={`node-detail-status ${drivingAttachment ? "is-ready" : "is-missing"}`}>{drivingAttachment ? t("workflow.viggleConnected") : t("workflow.viggleMissing")}</span>
                    </div>
                    {drivingAttachment ? (
                      <div className="node-detail-asset-card">
                        <video className="node-detail-asset-thumb" src={drivingAttachment.fileUrl} preload="metadata" muted playsInline />
                        <span className="node-detail-asset-copy">
                          <strong>{drivingAttachment.originalName}</strong>
                          <span>{drivingAttachment.durationMs ? `${(drivingAttachment.durationMs / 1000).toFixed(1)} s` : t("workflow.viggleVideoFile")}</span>
                        </span>
                        <IconButton className="node-detail-asset-remove" filled={false} icon="x" size="sm" aria-label={t("workflow.removeDrivingVideo")} title={t("workflow.removeDrivingVideo")} onClick={() => { if (driving) taskNodeActions?.unlinkReference(node.id, driving.id); }} />
                      </div>
                    ) : (
                      <div className="node-detail-empty-card">
                        <span className="node-detail-empty-icon"><Icon name="video" size={18} /></span>
                        <div>
                          <strong>{t("workflow.viggleDrivingMissingTitle")}</strong>
                          <p>{t("workflow.viggleDrivingMissingBody")}</p>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="node-detail-material-group">
                    <div className="node-detail-section-heading">
                      <h4 className="node-detail-subsection-title">{t("workflow.viggleCharacters")}</h4>
                      <span className="node-detail-count">{t("workflow.viggleCharacterCount", { count: characterItems.length })}</span>
                    </div>
                    {characterItems.length ? (
                      <div className="node-detail-asset-list">
                        {characterItems.map(({ character, attachment }, index) => (
                          <div
                            className={`node-detail-asset-card is-reorderable ${draggedCharacterId === character.id ? "is-dragging" : ""}`}
                            key={character.id}
                            draggable
                            onDragStart={(event) => {
                              setDraggedCharacterId(character.id);
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", character.id);
                              event.stopPropagation();
                            }}
                            onDragOver={(event) => {
                              if (draggedCharacterId) {
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                              }
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              const sourceId = draggedCharacterId || event.dataTransfer.getData("text/plain");
                              if (sourceId) reorderCharacters(sourceId, character.id);
                              setDraggedCharacterId(null);
                            }}
                            onDragEnd={() => setDraggedCharacterId(null)}
                          >
                            <span className="node-detail-asset-drag" aria-hidden="true">⋮⋮</span>
                            <img className="node-detail-asset-thumb" src={attachment.fileUrl} alt="" />
                            <span className="node-detail-asset-copy">
                              <strong>{t("workflow.viggleCharacterIndex", { index: index + 1 })}</strong>
                              <span title={attachment.originalName}>{attachment.originalName}</span>
                            </span>
                            <span className="node-detail-asset-order-actions">
                              <IconButton className="node-detail-asset-order" filled={false} icon="arrow-up-sm" size="sm" aria-label={t("workflow.moveCharacterUp")} title={t("workflow.moveCharacterUp")} disabled={index === 0} onClick={() => moveCharacter(character.id, -1)} />
                              <IconButton className="node-detail-asset-order" filled={false} icon="arrow-down-sm" size="sm" aria-label={t("workflow.moveCharacterDown")} title={t("workflow.moveCharacterDown")} disabled={index === characterItems.length - 1} onClick={() => moveCharacter(character.id, 1)} />
                              <IconButton className="node-detail-asset-remove" filled={false} icon="x" size="sm" aria-label={t("workflow.removeCharacter")} title={t("workflow.removeCharacter")} onClick={() => taskNodeActions?.unlinkReference(node.id, character.id)} />
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="node-detail-empty-card">
                        <span className="node-detail-empty-icon"><Icon name="image-square" size={18} /></span>
                        <div>
                          <strong>{t("workflow.viggleCharacterMissingTitle")}</strong>
                          <p>{t("workflow.viggleCharacterMissingBody")}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </>
            ) : null}
            {supportsQuickMediaPicker && onPickMediaNode ? (
              <MediaPicker
                nodes={nodes}
                mediaKind={isViggleImage ? "image" : undefined}
                onPickMediaNode={onPickMediaNode}
                onGetEagleBridgeStatus={onGetEagleBridgeStatus}
                onOpenEagleSelection={onOpenEagleSelection}
                onImportEagleSelected={onImportEagleSelected}
              />
            ) : null}
            {isPixverseGenerationKind(node.data.nodeKind) && node.data.pixverseStatus === "running" ? (
              <section className="node-detail-running-progress" role="status" aria-live="polite">
                <div className="node-detail-running-progress-copy">
                  <strong>{node.data.pixverseProgress === "submitting" ? t("workflow.pixverseProgressSubmitting")
                    : node.data.pixverseProgress === "waiting" ? t("workflow.pixverseProgressWaiting")
                      : node.data.pixverseProgress === "collecting-results" ? t("workflow.pixverseProgressCollecting")
                        : t("workflow.pixverseProgressPreparing")}</strong>
                  {node.data.pixverseTotalCount ? <span>{node.data.pixverseCompletedCount || 0} / {node.data.pixverseTotalCount}</span> : null}
                </div>
                <div className="node-detail-progress-track" aria-hidden="true"><span /></div>
                {node.data.pixverseTaskIds?.length ? <code className="node-detail-running-job-id">{t("workflow.pixverseTaskId")}: {node.data.pixverseTaskIds.join(", ")}</code> : null}
              </section>
            ) : null}
            <NodeParameters node={node} nodes={nodes} edges={edges} />
            {isPixverseGenerationKind(node.data.nodeKind) ? (
              <section className="node-detail-section node-detail-section--group node-detail-pixverse-materials">
                <div className="node-detail-section-heading">
                  <h3 className="node-detail-section-title">{t("workflow.pixverseInputs")}</h3>
                </div>
                <div className="node-detail-material-group">
                  <div className="node-detail-section-heading">
                    <h4 className="node-detail-subsection-title">{t("workflow.pixverseImageInputs")}</h4>
                    <span className="node-detail-count">{imageReferenceItems.length}</span>
                  </div>
                  {imageReferenceItems.length ? (
                    <div className="node-detail-asset-list">
                      {imageReferenceItems.map((mediaNode, index) => {
                        const attachment = mediaNode.data.attachments.find((item) => item.kind === "image");
                        return (
                          <div
                            className={`node-detail-asset-card is-reorderable ${draggedCharacterId === mediaNode.id ? "is-dragging" : ""}`}
                            key={mediaNode.id}
                            draggable
                            onDragStart={(event) => {
                              setDraggedCharacterId(mediaNode.id);
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", mediaNode.id);
                              event.stopPropagation();
                            }}
                            onDragOver={(event) => {
                              if (draggedCharacterId) {
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                              }
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              const sourceId = draggedCharacterId || event.dataTransfer.getData("text/plain");
                              if (sourceId) reorderImageReferences(sourceId, mediaNode.id);
                              setDraggedCharacterId(null);
                            }}
                            onDragEnd={() => setDraggedCharacterId(null)}
                          >
                            <span className="node-detail-asset-drag" aria-hidden="true">⋮⋮</span>
                            {attachment ? <img className="node-detail-asset-thumb" src={attachment.fileUrl} alt="" /> : <span className="node-detail-asset-thumb node-detail-empty-icon"><Icon name="image-square" size={18} /></span>}
                            <span className="node-detail-asset-copy">
                              <strong>{node.data.referenceAssignments?.[mediaNode.id]?.alias || `@图${index + 1}`}</strong>
                              <span title={attachment?.originalName || mediaNode.data.title}>{attachment?.originalName || t("workflow.mediaInputPending")}</span>
                            </span>
                            <span className="node-detail-asset-order-actions">
                              <IconButton className="node-detail-asset-order" filled={false} icon="arrow-up-sm" size="sm" aria-label={t("workflow.moveReferenceUp")} title={t("workflow.moveReferenceUp")} disabled={index === 0} onClick={() => moveImageReference(mediaNode.id, -1)} />
                              <IconButton className="node-detail-asset-order" filled={false} icon="arrow-down-sm" size="sm" aria-label={t("workflow.moveReferenceDown")} title={t("workflow.moveReferenceDown")} disabled={index === imageReferenceItems.length - 1} onClick={() => moveImageReference(mediaNode.id, 1)} />
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="node-parameter-hint">{t("workflow.pixverseNoImageInputs")}</p>}
                </div>
                <div className="node-detail-material-group">
                  <div className="node-detail-section-heading">
                    <h4 className="node-detail-subsection-title">{t("workflow.pixverseVideoInputs")}</h4>
                    <span className="node-detail-count">{videoReferenceItems.length}</span>
                  </div>
                  {videoReferenceItems.length ? (
                    <div className="node-detail-asset-list">
                      {videoReferenceItems.map((mediaNode, index) => {
                        const attachment = mediaNode.data.attachments.find((item) => item.kind === "video");
                        return <div className="node-detail-asset-card" key={mediaNode.id}>
                          {attachment ? <video className="node-detail-asset-thumb" src={attachment.fileUrl} muted playsInline preload="metadata" /> : <span className="node-detail-asset-thumb node-detail-empty-icon"><Icon name="video" size={18} /></span>}
                          <span className="node-detail-asset-copy">
                            <strong>{node.data.referenceAssignments?.[mediaNode.id]?.alias || `@视频${index + 1}`}</strong>
                            <span title={attachment?.originalName || mediaNode.data.title}>{attachment?.originalName || t("workflow.mediaInputPending")}</span>
                          </span>
                        </div>;
                      })}
                    </div>
                  ) : <p className="node-parameter-hint">{t("workflow.pixverseNoVideoInputs")}</p>}
                </div>
              </section>
            ) : null}
            {drivingAttachment?.durationMs && node.data.nodeKind === "viggle-remake" ? <p className="node-detail-caption">{t("workflow.viggleDrivingVideo")}: {Math.round(drivingAttachment.durationMs / 100) / 10}s</p> : null}
          </div>
        ) : null}
        {tab === "result" ? (
          <div className="node-detail-pane">
            {node.data.nodeKind === "viggle-remake" ? (
              displayedViggleResults.length ? (
                <div className="node-detail-round-results">
                  {displayedViggleResults.map(({ outputNode: resultNode, attachment, round }) => (
                    <section className="node-detail-round-result" key={resultNode.id}>
                      <div className="node-detail-section-heading">
                        <h3 className="node-detail-section-title">{t("results.round", { round })}</h3>
                        <span className="node-detail-status is-completed">{t("workflow.viggleCompletedShort")}</span>
                      </div>
                      <video className="results-detail-media" src={attachment.fileUrl} controls preload="metadata" playsInline />
                      <p className="node-detail-caption">{attachment.originalName}</p>
                    </section>
                  ))}
                  <p className="settings-dialog-pixverse-description">{t("workflow.viggleUrlExpiry")}</p>
                </div>
              ) : <p className="empty-copy">{t("drawer.noTasks")}</p>
            ) : isViggleImage ? (
              <div className="node-detail-round-results">
                {viggleImageResults.map(({ outputNode: resultNode, attachment, round }) => (
                  <section className="node-detail-round-result" key={resultNode.id}>
                    <div className="node-detail-section-heading">
                      <h3 className="node-detail-section-title">{t("results.round", { round })}</h3>
                      <span className="node-detail-status is-completed">{t("workflow.viggleTraceStatus.completed")}</span>
                    </div>
                    <img className="results-detail-media" src={attachment.fileUrl} alt={attachment.originalName} />
                    <p className="node-detail-caption">{attachment.originalName}</p>
                    <button className="node-generation-retry-button" type="button" onClick={() => onSelectNode(resultNode.id, currentRunMode)}>{t("workflow.viggleOpenOutputNode")}</button>
                  </section>
                ))}
                {node.data.viggleImageStatus === "running" ? <section className="node-detail-round-result" role="status" aria-live="polite">
                  <div className="node-detail-section-heading"><h3 className="node-detail-section-title">{t("workflow.viggleImageGenerationNode")}</h3><span className="node-detail-status is-running">{t("workflow.viggleTraceStatus.running")}</span></div>
                  <p className="node-parameter-hint">{node.data.viggleImageProgressPhase ? t(`workflow.viggleProgress.${node.data.viggleImageProgressPhase}` as "workflow.viggleProgress.preparing") : t("workflow.viggleImageRunning")}</p>
                  {viggleProgressPercent(node.data.viggleImageProgressPercent) !== undefined ? <p className="node-detail-caption">{t("workflow.viggleReportedProgress", { progress: viggleProgressPercent(node.data.viggleImageProgressPercent) ?? 0 })}</p> : null}
                  {node.data.viggleImageServiceStatus ? <p className="node-detail-caption">{t("workflow.viggleServiceStatus", { status: node.data.viggleImageServiceStatus })}</p> : null}
                  {typeof node.data.viggleImageQueuePosition === "number" ? <p className="node-detail-caption">{t("workflow.viggleQueuePosition", { position: node.data.viggleImageQueuePosition })}</p> : null}
                  {typeof node.data.viggleImageEstimatedWaitSeconds === "number" ? <p className="node-detail-caption">{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(node.data.viggleImageEstimatedWaitSeconds * 1000) })} · {t("workflow.viggleEstimatedFinish", { time: new Date(Date.now() + node.data.viggleImageEstimatedWaitSeconds * 1000).toLocaleTimeString() })}</p> : null}
                  {node.data.viggleImageJobId ? <code className="node-detail-running-job-id">{t("workflow.viggleJobId")}: {node.data.viggleImageJobId}</code> : null}
                </section> : null}
                {!viggleImageResults.length && !viggleImageRunHistory.length && node.data.viggleImageStatus !== "running" ? <p className="empty-copy">{t("drawer.noTasks")}</p> : null}
              </div>
            ) : isViggleSwapDemo ? (
              viggleSwapDemoResults.length || (node.data.viggleSwapDemoRecords || []).length ? (
                <div className="node-detail-round-results">
                  {(node.data.viggleSwapDemoRecords || []).map((record) => {
                    const result = record.status === "ready"
                      ? viggleSwapDemoResults.find((item) => item.stage === record.stage && item.record?.runId === record.runId)
                        || viggleSwapDemoResults.find((item) => item.stage === record.stage)
                      : undefined;
                    return <section className="node-detail-round-result" key={record.runId || `${record.stage}-${record.createdAt}`}>
                      <div className="node-detail-section-heading">
                        <h3 className="node-detail-section-title">{t(`workflow.viggleSwapDemoStage.${record.stage}` as "workflow.viggleSwapDemoStage.animate")}</h3>
                        <span className={`node-detail-status is-${record.status === "ready" ? "completed" : record.status}`}>{t(`workflow.viggleTraceStatus.${record.status === "ready" ? "completed" : record.status === "failed" ? "failed" : "running"}` as "workflow.viggleTraceStatus.completed")}</span>
                      </div>
                      {result ? <>
                        {result.attachment.kind === "video"
                          ? <video className="results-detail-media" src={result.attachment.fileUrl} controls preload="metadata" playsInline />
                          : <img className="results-detail-media" src={result.attachment.fileUrl} alt={result.attachment.originalName} />}
                        <p className="node-detail-caption">{result.attachment.originalName}</p>
                        <button className="node-generation-retry-button" type="button" onClick={() => onSelectNode(result.outputNode.id, currentRunMode)}>{t("workflow.viggleOpenOutputNode")}</button>
                      </> : record.error ? <p className="workflow-error">{record.error}</p> : <p className="node-parameter-hint">{t("workflow.viggleOutputNotReady")}</p>}
                    </section>;
                  })}
                  <p className="settings-dialog-pixverse-description">{t("workflow.viggleUrlExpiry")}</p>
                </div>
              ) : <p className="empty-copy">{t("drawer.noTasks")}</p>
            ) : isViggleSwapDemo2 ? (
              demo2OutputAttachment ? <section className="node-detail-round-result">
                <div className="node-detail-section-heading"><h3 className="node-detail-section-title">{t("workflow.viggleSwapDemo2Output")}</h3><span className="node-detail-status is-completed">{t("workflow.viggleTraceStatus.completed")}</span></div>
                {demo2OutputAttachment.kind === "video"
                  ? <video className="results-detail-media" src={demo2OutputAttachment.fileUrl} controls preload="metadata" playsInline />
                  : <img className="results-detail-media" src={demo2OutputAttachment.fileUrl} alt={demo2OutputAttachment.originalName} />}
                <p className="node-detail-caption">{demo2OutputAttachment.originalName}</p>
                <button className="node-generation-retry-button" type="button" onClick={() => onSelectNode(demo2OutputNode!.id, currentRunMode)}>{t("workflow.viggleOpenOutputNode")}</button>
              </section> : swapStatus === "running" ? <section className="node-detail-round-result" role="status" aria-live="polite">
                <div className="node-detail-section-heading"><h3 className="node-detail-section-title">{t("workflow.viggleSwapDemo2Output")}</h3><span className="node-detail-status is-running">{t("workflow.viggleTraceStatus.running")}</span></div>
                <p className="node-parameter-hint">{swapPhase ? t(`workflow.viggleSwapDemoPhase.${swapPhase}` as "workflow.viggleSwapDemoPhase.generating") : t("workflow.viggleSwapDemoRunning")}</p>
                {swapJobId ? <code className="node-detail-running-job-id">{t("workflow.viggleJobId")}: {swapJobId}</code> : null}
              </section> : <p className="empty-copy">{t("drawer.noTasks")}</p>
            ) : outputAttachment ? (
              <>
                {outputAttachment.kind === "video"
                  ? <video className="results-detail-media" src={outputAttachment.fileUrl} controls preload="metadata" playsInline />
                  : <img className="results-detail-media" src={outputAttachment.fileUrl} alt={outputAttachment.originalName} />}
                <p className="node-detail-caption">{outputAttachment.originalName}</p>
              </>
            ) : <p className="empty-copy">{t("drawer.noTasks")}</p>}
            {node.data.viggleJobId ? <p className="node-detail-caption">{t("workflow.viggleJobId")}: {node.data.viggleJobId}</p> : null}
            {node.data.viggleImageJobId ? <p className="node-detail-caption">{t("workflow.viggleJobId")}: {node.data.viggleImageJobId}</p> : null}
            {node.data.viggleCostCredits !== undefined ? <p className="node-detail-cost">{t("workflow.viggleCost", { credits: node.data.viggleCostCredits })}</p> : null}
            {node.data.viggleError ? <p className="workflow-error" role="alert">{t(`workflow.viggleError.${node.data.viggleError}` as "workflow.viggleError.generation-failed")}</p> : null}
            {node.data.pixverseError ? <p className="workflow-error" role="alert">{t(`workflow.pixverseError.${node.data.pixverseError}` as "workflow.pixverseError.generation-failed")}</p> : null}
            {node.data.viggleImageError ? <p className="workflow-error" role="alert">{t(`workflow.viggleSwapDemoError.${node.data.viggleImageError}` as "workflow.viggleSwapDemoError.generation-failed")}</p> : null}
            {isGeneration ? (
              <section className="node-detail-section">
                <div className="node-detail-section-heading">
                  <h3 className="node-detail-section-title">{t("workflow.viggleRunHistory")}</h3>
                  <span className={`node-detail-status is-${node.data.viggleStatus || node.data.viggleImageStatus || node.data.pixverseStatus || "idle"}`}>{node.data.viggleStatus || node.data.viggleImageStatus || node.data.pixverseStatus || "idle"}</span>
                </div>
                {(node.data.viggleRunHistory || []).map((run) => (
                  <div className="node-detail-run" key={run.runId || run.jobId || run.createdAt}>
                    <strong>{new Date(run.createdAt).toLocaleString()}</strong>
                    <span>{run.enhanceMode} · {t(`workflow.viggleTraceStatus.${run.status === "ready" ? "completed" : run.status === "failed" ? "failed" : run.status === "cancelled" ? "cancelled" : "running"}` as "workflow.viggleTraceStatus.completed")} · {run.status === "running" ? t("workflow.viggleCostEstimate", { credits: run.estimatedCostCredits ?? run.costCredits }) : t("workflow.viggleCost", { credits: run.costCredits })}</span>
                    {run.jobId ? <code>{t("workflow.viggleJobId")}: {run.jobId}</code> : null}
                    {!run.jobId && run.runId ? <code>{t("workflow.viggleLocalRunId")}: {run.runId}</code> : null}
                    {typeof run.progress === "number" ? <span>{t("workflow.viggleReportedProgress", { progress: viggleProgressPercent(run.progress) ?? 0 })}</span> : null}
                    {typeof run.queuePosition === "number" ? <span>{t("workflow.viggleQueuePosition", { position: run.queuePosition })}</span> : null}
                    {typeof run.estimatedWaitSeconds === "number" ? <span>{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(run.estimatedWaitSeconds * 1000) })}</span> : null}
                  </div>
                ))}
                {!(node.data.viggleRunHistory || []).length ? <p className="empty-copy">{t("workflow.viggleNoRuns")}</p> : null}
                {isViggleImage ? viggleImageRunHistory.map((run) => (
                  <div className="node-detail-run" key={run.runId}>
                    <strong>{new Date(run.createdAt).toLocaleString()}</strong>
                    <span>{t(`workflow.viggleTraceStatus.${run.status === "ready" ? "completed" : run.status === "failed" ? "failed" : run.status === "cancelled" ? "cancelled" : "running"}` as "workflow.viggleTraceStatus.completed")} · {run.costCredits !== undefined ? t("workflow.viggleCost", { credits: run.costCredits }) : t("workflow.viggleCostEstimate", { credits: run.estimatedCostCredits ?? viggleImageCostCredits(node.data.viggleImageResolution) })}</span>
                    {run.jobId ? <code>{t("workflow.viggleJobId")}: {run.jobId}</code> : <code>{t("workflow.viggleLocalRunId")}: {run.runId}</code>}
                    {run.serviceStatus ? <span>{t("workflow.viggleServiceStatus", { status: run.serviceStatus })}</span> : null}
                    {typeof run.progress === "number" ? <span>{t("workflow.viggleReportedProgress", { progress: viggleProgressPercent(run.progress) ?? 0 })}</span> : null}
                    {typeof run.queuePosition === "number" ? <span>{t("workflow.viggleQueuePosition", { position: run.queuePosition })}</span> : null}
                    {typeof run.estimatedWaitSeconds === "number" ? <span>{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(run.estimatedWaitSeconds * 1000) })}</span> : null}
                    {run.error ? <span className="workflow-error">{t(`workflow.viggleSwapDemoError.${run.error}` as "workflow.viggleSwapDemoError.generation-failed")}</span> : null}
                    {run.request || run.responses?.length ? <details><summary>{t("workflow.viggleRequestResponseDetails")}</summary><pre>{JSON.stringify({ prompt: run.generationSnapshot?.prompt, request: run.request, responses: run.responses, error: run.error }, null, 2)}</pre></details> : null}
                  </div>
                )) : null}
                {isViggleImage && !viggleImageRunHistory.length ? <p className="empty-copy">{t("workflow.viggleNoRuns")}</p> : null}
                {isViggleSwapDemo ? (node.data.viggleSwapDemoRecords || []).map((record) => (
                  <div className="node-detail-run" key={record.runId || `${record.stage}-${record.createdAt}`}>
                    <strong>{new Date(record.createdAt).toLocaleString()} · {t(`workflow.viggleSwapDemoStage.${record.stage}` as "workflow.viggleSwapDemoStage.animate")}</strong>
                    <span>{t(`workflow.viggleTraceStatus.${record.status === "ready" ? "completed" : record.status === "failed" ? "failed" : "running"}` as "workflow.viggleTraceStatus.completed")} · {record.costCredits ?? 0} {t("workflow.viggleCreditsUnit")}</span>
                    {record.jobId ? <code>{record.jobId}</code> : null}
                  </div>
                )) : null}
                {isViggleSwapDemo2 && node.data.viggleSwapDemo2Record ? <div className="node-detail-run">
                  <strong>{new Date(node.data.viggleSwapDemo2Record.createdAt).toLocaleString()} · {t("workflow.viggleSwapDemo2Output")}</strong>
                  <span>{t(`workflow.viggleTraceStatus.${node.data.viggleSwapDemo2Record.status === "ready" ? "completed" : node.data.viggleSwapDemo2Record.status === "failed" ? "failed" : "running"}` as "workflow.viggleTraceStatus.completed")} · {node.data.viggleSwapDemo2Record.costCredits ?? 0} {t("workflow.viggleCreditsUnit")}</span>
                  {node.data.viggleSwapDemo2Record.jobId ? <code>{node.data.viggleSwapDemo2Record.jobId}</code> : null}
                </div> : null}
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
      <footer className="node-detail-footer">
        {node.data.nodeKind === "viggle-remake" && onOpenPresets ? <KitButton filled={false} size="md" onClick={() => onOpenPresets(node.id)}>{t("presets.manage")}</KitButton> : null}
      </footer>
    </div>
  );
}

export function RightDrawer({
  drawer,
  nodes,
  edges,
  selectedNodeId,
  markdown,
  currentRunMode,
  onSelectNode,
  onOpenPresets,
  onPickMediaNode,
  onGetEagleBridgeStatus,
  onOpenEagleSelection,
  onImportEagleSelected,
  onClose
}: RightDrawerProps): ReactElement {
  const { t } = useI18n();
  const [copyStatus, setCopyStatus] = useState<"idle" | "success">("idle");
  const [markdownView, setMarkdownView] = useState<MarkdownView>("source");
  const [renderedDrawer, setRenderedDrawer] = useState<Exclude<RightDrawerProps["drawer"], null>>("tasks");
  const [floatingDrawerWidth, setFloatingDrawerWidth] = useState(readFloatingDrawerWidth);
  const [isResizingWidth, setIsResizingWidth] = useState(false);
  const resizeStartRef = useRef<{ pointerId: number; clientX: number; width: number } | null>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (drawer) setRenderedDrawer(drawer);
  }, [drawer]);

  useEffect(() => {
    if (renderedDrawer !== "node" && renderedDrawer !== "markdown") return;
    const host = drawerRef.current?.closest(".canvas-shell");
    if (!host) return;
    const clampToHost = (): void => {
      setFloatingDrawerWidth((width) => clampFloatingDrawerWidth(width, host.getBoundingClientRect().width));
    };
    const observer = new ResizeObserver(clampToHost);
    observer.observe(host);
    clampToHost();
    return () => observer.disconnect();
  }, [renderedDrawer]);

  useEffect(() => {
    if (copyStatus !== "success") return undefined;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  const selectedNode = nodes.find((node) => node.id === selectedNodeId);
  const isOpen = drawer !== null && ((renderedDrawer !== "node" && renderedDrawer !== "markdown") || Boolean(selectedNode));
  const isFloating = renderedDrawer === "node" || renderedDrawer === "markdown";
  const drawerStyle = isFloating ? ({ "--floating-drawer-width": `${floatingDrawerWidth}px` } as CSSProperties) : undefined;
  const taskEntries = taskListEntries(nodes, edges, t);
  const flowStartNodeIds = new Set(taskEntries.filter((entry) => entry.flow).map((entry) => entry.node.id));

  function resizeWidthAt(clientX: number): void {
    const start = resizeStartRef.current;
    const host = drawerRef.current?.closest(".canvas-shell");
    if (!start || !host) return;
    const hostWidth = host.getBoundingClientRect().width;
    setFloatingDrawerWidth(clampFloatingDrawerWidth(start.width + start.clientX - clientX, hostWidth));
  }

  function handleResizePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const hostWidth = drawerRef.current?.closest(".canvas-shell")?.getBoundingClientRect().width ?? window.innerWidth;
    resizeStartRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      width: clampFloatingDrawerWidth(floatingDrawerWidth, hostWidth)
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsResizingWidth(true);
  }

  function handleResizePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (resizeStartRef.current?.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    resizeWidthAt(event.clientX);
  }

  function finishResize(event: ReactPointerEvent<HTMLDivElement>): void {
    if (resizeStartRef.current?.pointerId !== event.pointerId) return;
    event.stopPropagation();
    resizeStartRef.current = null;
    setIsResizingWidth(false);
    persistFloatingDrawerWidth(floatingDrawerWidth);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function handleResizeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const hostWidth = drawerRef.current?.closest(".canvas-shell")?.getBoundingClientRect().width ?? window.innerWidth;
    const bounds = floatingDrawerBounds(hostWidth);
    const step = event.shiftKey ? 48 : 16;
    const next = event.key === "Home"
      ? FLOATING_DRAWER_DEFAULT_WIDTH
      : event.key === "End"
        ? bounds.max
        : floatingDrawerWidth + (event.key === "ArrowLeft" ? step : -step);
    const clamped = clampFloatingDrawerWidth(next, hostWidth);
    setFloatingDrawerWidth(clamped);
    persistFloatingDrawerWidth(clamped);
  }

  function resetFloatingDrawerWidth(): void {
    const hostWidth = drawerRef.current?.closest(".canvas-shell")?.getBoundingClientRect().width ?? window.innerWidth;
    const width = clampFloatingDrawerWidth(FLOATING_DRAWER_DEFAULT_WIDTH, hostWidth);
    setFloatingDrawerWidth(width);
    persistFloatingDrawerWidth(width);
  }
  function downloadMarkdown(): void {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${selectedNode?.data.title || "scatter-prompt"}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function copyMarkdown(): Promise<void> {
    await navigator.clipboard.writeText(markdown);
    setCopyStatus("success");
  }

  return (
    <aside
      ref={drawerRef}
      className={`right-drawer is-${renderedDrawer} ${isFloating ? "is-floating" : ""} ${isResizingWidth ? "is-resizing-width" : ""} ${isOpen ? "is-open" : "is-collapsed"}`}
      style={drawerStyle}
      aria-hidden={!isOpen}
      aria-label={renderedDrawer === "tasks" ? t("drawer.tasks") : renderedDrawer === "node" ? t("drawer.nodeDetail") : t("drawer.markdown")}
      inert={!isOpen}
    >
      {isFloating ? (
        <div
          className={`right-drawer-resize-handle ${isResizingWidth ? "is-active" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("drawer.resizePanel")}
          aria-valuemin={FLOATING_DRAWER_MIN_WIDTH}
          aria-valuemax={FLOATING_DRAWER_MAX_WIDTH}
          aria-valuenow={Math.round(floatingDrawerWidth)}
          title={t("drawer.resizePanel")}
          tabIndex={0}
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={finishResize}
          onPointerCancel={finishResize}
          onLostPointerCapture={() => {
            resizeStartRef.current = null;
            setIsResizingWidth(false);
          }}
          onDoubleClick={resetFloatingDrawerWidth}
          onKeyDown={handleResizeKeyDown}
          onClick={(event) => event.stopPropagation()}
        />
      ) : null}
      {renderedDrawer === "node" && selectedNode ? (
        <NodeDetail
          node={selectedNode}
          nodes={nodes}
          edges={edges}
          currentRunMode={currentRunMode}
          onSelectNode={onSelectNode}
          onPickMediaNode={onPickMediaNode}
          onGetEagleBridgeStatus={onGetEagleBridgeStatus}
          onOpenEagleSelection={onOpenEagleSelection}
          onImportEagleSelected={onImportEagleSelected}
          onOpenPresets={onOpenPresets}
          onClose={onClose}
        />
      ) : renderedDrawer === "tasks" ? (
        <div className="task-sidebar">
          <p className="right-sidebar-title">{t("drawer.tasks")}</p>
          <div className="task-list">
            {nodes.length === 0 ? (
              <p className="empty-copy">{t("drawer.noTasks")}</p>
            ) : (
              taskEntries.map((entry) => {
                const isActive =
                  entry.node.id === selectedNodeId &&
                  (entry.mode === currentRunMode || (!entry.flow && !flowStartNodeIds.has(entry.node.id)));

                return (
                  <TaskItem
                    key={entry.id}
                    canRun={entry.canRun}
                    className={isActive ? "is-active" : undefined}
                    flow={entry.flow}
                    meta={entry.meta}
                    nodeCount={entry.nodeCount}
                    taskName={entry.node.data.title || t("drawer.unnamedTask")}
                    onClick={() => onSelectNode(entry.node.id, entry.mode)}
                    onLocate={() => onSelectNode(entry.node.id, entry.mode)}
                  />
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="markdown-pane">
          <div className="markdown-sidebar-heading">
            <Segmented aria-label={t("drawer.previewMode")}>
              <SegmentedItem
                icon="marker-code"
                selected={markdownView === "source"}
                aria-label={t("drawer.markdownSource")}
                onClick={() => setMarkdownView("source")}
              />
              <SegmentedItem
                icon="notebook-narrow"
                selected={markdownView === "preview"}
                aria-label={t("drawer.markdownPreview")}
                onClick={() => setMarkdownView("preview")}
              />
            </Segmented>
            <div className="markdown-actions">
              <TooltipAnchor label={t("drawer.downloadMarkdown")} side="bottom" align="end">
                <IconButton className="topbar-icon-button" filled={false} icon="download" size="md" aria-label={t("drawer.downloadMarkdown")} disabled={!markdown} onClick={downloadMarkdown} />
              </TooltipAnchor>
              <TooltipAnchor label={copyStatus === "success" ? t("drawer.copiedMarkdown") : t("drawer.copyMarkdown")} side="bottom" align="end">
                <IconButton
                  className="topbar-icon-button"
                  filled={false}
                  icon={copyStatus === "success" ? "check-md" : "copy"}
                  size="md"
                  aria-label={copyStatus === "success" ? t("drawer.copiedMarkdown") : t("drawer.copyMarkdown")}
                  disabled={!markdown}
                  onClick={() => void copyMarkdown()}
                />
              </TooltipAnchor>
            </div>
          </div>
          {markdownView === "source" ? (
            <pre className="markdown-source">{markdown || t("drawer.markdownEmpty")}</pre>
          ) : markdown ? (
            <MarkdownPreview markdown={markdown} />
          ) : (
            <div className="markdown-preview">
            <p>{t("drawer.markdownEmpty")}</p>
            </div>
          )}
          {copyStatus === "success" ? (
            <ToastViewport>
              <Toast tone="positive" message={t("drawer.copiedMarkdown")} onClose={() => setCopyStatus("idle")} />
            </ToastViewport>
          ) : null}
        </div>
      )}
    </aside>
  );
}
