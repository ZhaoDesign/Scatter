import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { Handle, Position } from "@xyflow/react";
import { useShallow } from "zustand/react/shallow";
import type { Attachment, GenerationRunRecord, ModelCallProvider, ModelCallReasoningEffort, PixverseCapabilityValue, PixverseCreateCapabilities, PixverseCreateMode, PixverseGenerationError, PixverseParameterCapability, PixverseTaskStatus, ScatterNode, ScatterNodeData, ViggleProgressPhase, ViggleSwapDemoStage, WorkflowNodeKind } from "../../../shared/types";
import { isPixverseGenerationKind, seedanceReferenceFields } from "../domain/seedanceWorkflow";
import { canUseGenerationMedia, depthOutputVideoIds, isImageMediaNode, isLegacyTargetMediaTitle, isMediaNode, isVideoMediaNode, mediaKindOf, mediaKindOfAttachment } from "../domain/referenceAssignments";
import { replicationScopeSectionSpecs } from "../domain/replicationSections";
import { useI18n } from "../lib/i18n";
import type { TranslationKey } from "../lib/translations";
import { viggleCostCredits, viggleImageCostCredits, viggleProgressPercent } from "../../../shared/vigglePricing";
import { useScatterStore } from "../store/scatterStore";
import { hasIncomingCanvasEdge, hasOutgoingCanvasEdge, selectConnectedSourceEntriesByHandle, selectConnectedSourceNodes, selectConnectedSourceNodesForHandle, selectConnectedTargetNodes } from "../store/canvasGraphIndex";
import { shortcuts } from "../lib/shortcuts";
import { taskNodeActions, filterMediaFiles, mediaAcceptMime, firstMediaAttachment, type ConnectedNodeSide } from "./nodeRuntimeActions";
import { ActionMenuItem } from "./ui/action-menu-item";
import { Icon } from "./ui/icon";
import { XyqGenNode } from "./XyqGenNode";
import { XyqTextNode } from "./XyqTextNode";
import { IconButton } from "./ui/icon-button";
import { TooltipAnchor } from "./ui/tooltip";
import { Switch } from "./ui/switch";
import { TaskSkillPicker } from "./TaskSkillPicker";
import { EagleSaveDialog } from "./EagleSaveDialog";
import { AutoResizeTextarea } from "./ui/auto-resize-textarea";
import { Toast, ToastViewport } from "./ui/toast";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";

type Props = { id: string; data: ScatterNodeData; selected?: boolean };
type NodeContextMenuState = { x: number; y: number; submenu: "tags" | "incoming" | "outgoing" | null };
type MediaNodeMenuActions = {
  onSaveToEagle: () => void;
  onDownload: () => void;
  onToggleAudio?: () => void;
  audioEnabled?: boolean;
  audioBusy?: boolean;
  downloadLabel: "workflow.downloadVideo" | "workflow.downloadMedia";
  saveDisabled: boolean;
  downloadDisabled: boolean;
};

function formatElapsedTime(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

const kindLabel: Record<WorkflowNodeKind, string> = {
  task: "文本输入节点",
  "model-call": "大模型推理",
  "text-output": "模型输出",
  "generic-prompt": "通用提示词",
  "replication-analysis": "复刻分析",
  "replication-section": "复刻分类",
  "replication-scope": "复刻范围组",
  "replication-comparison": "结果对比",
  "seedance-generation": "Seedance 生成",
  "media-reference": "媒体节点",
  "image-reference": "图片素材",
  "video-reference": "视频素材",
  "audio-reference": "音频素材",
  "reference-binding": "参考绑定",
  "role-binding": "角色绑定",
  "depth-conversion": "深度图转换",
  "video-frame-extract": "首帧提取",
  "audio-extract": "音频提取",
  "video-processing": "视频预处理",
  "video-first-frame-replace": "视频首帧替换",
  "pixverse-generation": "PixVerse 生成",
  "pixverse-image-generation": "PixVerse 图像生成",
  "pixverse-video-generation": "PixVerse 视频生成",
  "viggle-remake": "Viggle Remake",
  "viggle-image-generation": "Viggle Image 生图",
  "viggle-swap-demo": "视频换人 Demo",
  "viggle-swap-demo2": "视频换人 Demo2",
  "multitrack-editor": "多轨编辑器",
  "image-generation": "图片生成",
  "video-generation": "视频生成",
  "audio-generation": "音频生成",
  "text-note": "文本节点",
  "director-desk": "3D 导演台"
};

const kindLabelKeys: Partial<Record<WorkflowNodeKind, TranslationKey>> = {
  task: "startupBlank.task",
  "model-call": "workflow.modelCallNode",
  "text-output": "workflow.modelCallOutputNode",
  "image-reference": "workflow.imageNode",
  "video-reference": "workflow.videoNode",
  "audio-reference": "workflow.audioNode",
  "role-binding": "workflow.roleBindingNode",
  "reference-binding": "workflow.referenceBindingNode",
  "depth-conversion": "workflow.depthNode",
  "video-frame-extract": "workflow.frameExtractNode",
  "audio-extract": "workflow.audioExtractNode",
  "video-processing": "workflow.videoProcessingNode",
  "video-first-frame-replace": "workflow.firstFrameReplaceNode",
  "pixverse-image-generation": "workflow.pixverseImageGenerationNode",
  "pixverse-video-generation": "workflow.pixverseVideoGenerationNode",
  "viggle-remake": "workflow.viggleRemakeNode",
  "viggle-image-generation": "workflow.viggleImageGenerationNode",
  "viggle-swap-demo": "workflow.viggleSwapDemoNode",
  "viggle-swap-demo2": "workflow.viggleSwapDemo2Node",
  "multitrack-editor": "workflow.multitrackEditorNode",
  "image-generation": "workflow.imageGenerationNode",
  "video-generation": "workflow.videoGenerationNode",
  "audio-generation": "workflow.audioGenerationNode",
  "text-note": "workflow.textNoteNode"
};

function ReplicationWorkflowNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const isComparison = data.nodeKind === "replication-comparison";
  const isPhoto = data.replicationMode === "photo";
  const comparisonSources = useConnectedSourceNodes(id, false);
  const analysisSources = useConnectedSourceNodes(data.replicationAnalysisNodeId || "", false);
  const categoryFields = data.replicationCategoryFields || [];
  const categoryGroups = Array.from(categoryFields.reduce((groups, field) => {
    const group = groups.get(field.groupId) || { title: field.groupTitle, fields: [] as typeof categoryFields };
    group.fields.push(field);
    groups.set(field.groupId, group);
    return groups;
  }, new Map<string, { title: string; fields: typeof categoryFields }>()));
  const status = data.replicationStatus === "running" ? "处理中"
    : data.replicationStatus === "ready" ? "已完成"
      : data.replicationStatus === "error" ? "需要重试" : undefined;
  const differences = data.replicationDifferences || [];
  const comparisonInputs = isComparison
    ? comparisonSources
      .filter((node): node is ScatterNode => Boolean(node
        && (node.data.nodeKind === "image-reference" || node.data.nodeKind === "video-reference")
        && node.data.attachments.some((attachment) => attachment.kind === "image" || attachment.kind === "video")))
    : [];
  const analysisSourceIds = new Set(analysisSources.map((node) => node.id));
  const assignedTargetIds = Object.entries(data.referenceAssignments || {})
    .filter(([, assignment]) => /target|目标/i.test(assignment.purpose))
    .map(([sourceId]) => sourceId);
  const targetSourceIds = new Set([...analysisSourceIds, ...assignedTargetIds]);
  const comparisonTargets = comparisonInputs.filter((node) => targetSourceIds.has(node.id));
  const comparisonCandidates = comparisonInputs.filter((node) => !targetSourceIds.has(node.id));
  const renderComparisonMedia = (mediaNode: ScatterNode): ReactElement | null => {
    const attachment = mediaNode.data.attachments.find((item) => item.kind === "image" || item.kind === "video");
    if (!attachment) return null;
    const label = typeof mediaNode.data.pixverseRunNumber === "number"
      ? t("workflow.pixverseRoundLabel", { round: mediaNode.data.pixverseRunNumber }) + " · " + (mediaNode.data.pixverseResultIndex || 1)
      : mediaNode.data.title;
    return (
      <div className="replication-media-card" key={mediaNode.id + ":" + attachment.id}>
        <div className="replication-media-preview">
          {attachment.kind === "image"
            ? <img src={attachment.fileUrl} alt={attachment.originalName} draggable={false} />
            : <video className="nodrag nopan" controls muted preload="metadata" playsInline><source src={attachment.fileUrl} type={attachment.mime} /></video>}
        </div>
        <span className="replication-media-card-title" title={label}>{label}</span>
      </div>
    );
  };
  const updateDifference = (differenceId: string, patch: Partial<NonNullable<ScatterNodeData["replicationDifferences"]>[number]>): void => {
    taskNodeActions?.updateNodeData(id, {
      replicationDifferences: differences.map((difference) => difference.id === differenceId ? { ...difference, ...patch } : difference)
    });
  };

  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon={isPhoto ? (isComparison ? "image-square" : "camera") : "tasks"}
      status={status}
      onRun={() => void taskNodeActions?.runReplicationNode?.(id)}
      runDisabled={data.replicationStatus === "running"}
      runLabel={isComparison ? "分析差异" : "开始分析"}
    >
      <div className="replication-node-content nodrag">
        {isPhoto
          ? <ReplicationInstructionsDisclosure body={data.body} className="replication-photo-instructions" />
          : <p className="workflow-node-intro">{data.body}</p>}
        {data.replicationError ? <p className="replication-node-error">{data.replicationError}</p> : null}
        {isComparison ? (
          <>
            {comparisonTargets.length || comparisonCandidates.length ? (
              <div className="replication-comparison-gallery">
                {comparisonTargets.length ? (
                  <section className="replication-media-section">
                    <strong>{t("workflow.replicationTargetMedia")}</strong>
                    <div className="replication-media-grid">{comparisonTargets.map(renderComparisonMedia)}</div>
                  </section>
                ) : null}
                {comparisonCandidates.length ? (
                  <section className="replication-media-section">
                    <strong>{t("workflow.replicationCandidateMedia", { count: comparisonCandidates.length })}</strong>
                    <div className="replication-media-grid">{comparisonCandidates.map(renderComparisonMedia)}</div>
                  </section>
                ) : null}
              </div>
            ) : null}
            <div className="replication-difference-list">
              {differences.map((difference, index) => (
                <section className="replication-difference-card" key={difference.id}>
                  <div className="replication-difference-heading">
                    <strong>{difference.timeRange || `差异 ${index + 1}`}{difference.category ? ` · ${difference.category}` : ""}</strong>
                    <IconButton className="nodrag" filled={false} icon="trash" size="sm" aria-label={`删除差异 ${index + 1}`} onClick={() => {
                      taskNodeActions?.beginNodeEdit();
                      taskNodeActions?.updateNodeData(id, { replicationDifferences: differences.filter((item) => item.id !== difference.id) });
                      taskNodeActions?.commitNodeEdit();
                    }} />
                  </div>
                  {difference.target ? <p><b>目标：</b>{difference.target}</p> : null}
                  {difference.generated ? <p><b>生成：</b>{difference.generated}</p> : null}
                  <AutoResizeTextarea
                    nodeId={id}
                    className="replication-correction-input nodrag nowheel"
                    aria-label={`差异 ${index + 1} 的修改要求`}
                    value={difference.correction}
                    placeholder="写明这一项希望怎么改"
                    onFocus={() => taskNodeActions?.beginNodeEdit()}
                    onChange={(event) => updateDifference(difference.id, { correction: event.currentTarget.value })}
                    onBlur={() => taskNodeActions?.commitNodeEdit()}
                  />
                </section>
              ))}
            </div>
            <button className="replication-add-difference nodrag" type="button" onClick={() => {
              taskNodeActions?.beginNodeEdit();
              taskNodeActions?.updateNodeData(id, {
                replicationDifferences: [...differences, { id: globalThis.crypto?.randomUUID?.() || `diff-${Date.now()}`, timeRange: "", category: "", target: "", generated: "", correction: "", manual: true }]
              });
              taskNodeActions?.commitNodeEdit();
            }}>＋ 添加一项差异</button>
            <label className="replication-supplement-label">
              总体补充
              <AutoResizeTextarea
                nodeId={id}
                className="replication-correction-input nodrag nowheel"
                value={data.replicationSupplement || ""}
                placeholder="补充差异清单之外的整体修改要求"
                onFocus={() => taskNodeActions?.beginNodeEdit()}
                onChange={(event) => taskNodeActions?.updateNodeData(id, { replicationSupplement: event.currentTarget.value })}
                onBlur={() => taskNodeActions?.commitNodeEdit()}
              />
            </label>
            {data.replicationOutputText ? <details className="replication-raw-output"><summary>查看本轮对比报告</summary><pre>{data.replicationOutputText}</pre></details> : null}
          </>
        ) : isPhoto && categoryFields.length ? (
          <section className="replication-analysis-output replication-photo-category-board" aria-label="写真反推分类">
            <header className="replication-photo-category-summary">
              <strong>写真分析</strong>
              <span>{categoryFields.length} 个分类 · 展开后可编辑并单独连线</span>
            </header>
            {data.replicationOutputText ? <p className="replication-photo-summary">{data.replicationOutputText}</p> : null}
            <div className="replication-category-groups">
              {categoryGroups.map(([groupId, group]) => (
                <details className="replication-category-group" key={groupId} open>
                  <summary className="replication-category-group-summary">
                    <strong>{group.title}</strong>
                    <span>{group.fields.length} 项</span>
                  </summary>
                  <div className="replication-category-list">
                    {group.fields.map((field) => (
                      <details className="replication-category-item" key={field.id}>
                        <summary className="replication-category-item-summary">
                          <span className="replication-category-item-copy">
                            <strong>{field.title}</strong>
                            <span>{field.body?.trim() ? "已填写 · 点击展开修改" : "待补充 · 点击展开填写"}</span>
                          </span>
                          <Handle
                            type="source"
                            position={Position.Right}
                            id={`category:${field.id}`}
                            className="workflow-field-handle workflow-field-handle-right replication-category-handle"
                            title={`单独连接：${field.title}`}
                          />
                        </summary>
                        <AutoResizeTextarea
                          nodeId={id}
                          className="replication-category-editor nodrag nowheel"
                          aria-label={`${group.title}：${field.title}`}
                          value={field.body}
                          placeholder="填写或修订这一分类的观察结果"
                          onFocus={() => taskNodeActions?.beginNodeEdit()}
                          onChange={(event) => taskNodeActions?.updateNodeData(id, {
                            replicationCategoryFields: categoryFields.map((item) => item.id === field.id
                              ? { ...item, body: event.currentTarget.value, edited: true }
                              : item)
                          })}
                          onBlur={() => taskNodeActions?.commitNodeEdit()}
                        />
                      </details>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          </section>
        ) : (
          <section className="replication-analysis-output" aria-label="反推分析结果">
            <strong>反推分析结果</strong>
            <div>{data.replicationOutputText || "尚未分析。运行后，结构化结果会显示在这里并传给下游提示词节点。"}</div>
          </section>
        )}
      </div>
    </NodeShell>
  );
}

function ReplicationScopeNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const kind = data.replicationScopeKind === "photo" ? "photo" : data.replicationScopeKind === "video" ? "video" : data.replicationScopeKind === "segment" ? "segment" : "role";
  const sectionCount = replicationScopeSectionSpecs[kind].length;
  const label = kind === "photo" ? t("workflow.replicationScopePhoto") : kind === "video" ? t("workflow.replicationScopeVideo") : kind === "segment" ? t("workflow.replicationScopeSegment") : t("workflow.replicationScopeRole");
  const help = kind === "photo" ? t("workflow.replicationScopePhotoHelp") : kind === "video" ? t("workflow.replicationScopeVideoHelp") : kind === "segment" ? t("workflow.replicationScopeSegmentHelp") : data.replicationMode === "photo" ? t("workflow.replicationScopeRolePhotoHelp") : t("workflow.replicationScopeRoleVideoHelp");
  const isPhoto = data.replicationMode === "photo";
  const scopeInstructions = data.body?.trim() || help;

  return (
    <NodeShell id={id} data={data} selected={selected} icon={isPhoto ? (kind === "role" ? "user" : "image-square") : "tasks"} status={data.replicationScopeStale ? t("workflow.replicationScopeStale") : kind === "segment" && data.replicationTimeRangeValid === false ? t("workflow.replicationTimelineNeedsCorrection") : label}>
      <div className="replication-scope-content nodrag">
        <label className="replication-scope-field">
          <span>{t("workflow.replicationScopeName")}</span>
          <input
            className="nodrag"
            value={data.replicationScopeName || data.title}
            aria-label={t("workflow.replicationScopeName")}
            onFocus={() => taskNodeActions?.beginNodeEdit()}
            onChange={(event) => taskNodeActions?.updateReplicationScope?.(id, { replicationScopeName: event.currentTarget.value, title: event.currentTarget.value })}
            onBlur={() => taskNodeActions?.commitNodeEdit()}
          />
        </label>
        {kind === "segment" ? (
          <label className="replication-scope-field">
            <span>{t("workflow.replicationTimeRange")}</span>
            <input
              className="nodrag"
              value={data.replicationTimeRange || ""}
              placeholder="00:00.000–00:02.000"
              aria-label={t("workflow.replicationTimeRange")}
              onFocus={() => taskNodeActions?.beginNodeEdit()}
              onChange={(event) => taskNodeActions?.updateReplicationScope?.(id, { replicationTimeRange: event.currentTarget.value })}
              onBlur={() => taskNodeActions?.commitNodeEdit()}
            />
          </label>
        ) : null}
        {kind === "segment" && data.replicationTimeRangeValid === false ? <p className="workflow-error" role="alert">{t("workflow.replicationTimelineNeedsCorrection")}</p> : null}
        {data.replicationScopeStale ? <p className="workflow-node-intro">{t("workflow.replicationScopeStaleHelp")}</p> : null}
        {isPhoto
          ? <ReplicationInstructionsDisclosure body={scopeInstructions} className="replication-photo-instructions" />
          : <p className="workflow-node-intro">{help}</p>}
        <span className="replication-scope-count">{t("workflow.replicationScopeCategories", { count: sectionCount })}</span>
      </div>
    </NodeShell>
  );
}

function ReplicationSectionNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const isPhoto = data.replicationMode === "photo";
  const sectionTitle = isPhoto ? photoSectionHeader(data) : null;
  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon={isPhoto ? "image-square" : "tasks"}
      displayTitle={sectionTitle?.title}
      titleSubtitle={sectionTitle?.subtitle}
      status={data.replicationScopeStale ? t("workflow.replicationScopeStale") : data.replicationSectionEdited ? t("workflow.replicationSectionEdited") : t("workflow.replicationSectionReview")}
    >
      <div className="replication-section-content nodrag">
        {data.replicationScopeStale
          ? <p className="workflow-node-intro" role="status">{t("workflow.replicationSectionStaleHelp")}</p>
          : !isPhoto
            ? <p className="workflow-node-intro">{data.body ? t("workflow.replicationSectionReadyHelp") : t("workflow.replicationSectionEmptyHelp")}</p>
            : null}
        <AutoResizeTextarea
          nodeId={id}
          className="replication-section-editor nodrag nowheel"
          aria-label={t("workflow.replicationSectionContentLabel", { title: data.title })}
          value={data.body || ""}
          placeholder={t("workflow.replicationSectionPlaceholder")}
          onFocus={() => taskNodeActions?.beginNodeEdit()}
          onChange={(event) => taskNodeActions?.updateNodeData(id, { body: event.currentTarget.value, replicationSectionEdited: true })}
          onBlur={() => taskNodeActions?.commitNodeEdit()}
        />
      </div>
    </NodeShell>
  );
}

function photoSectionHeader(data: ScatterNodeData): { title: string; subtitle: string } | null {
  const scopeName = data.replicationScopeName?.trim();
  if (!scopeName) return null;
  const prefix = `${scopeName} · `;
  if (!data.title.startsWith(prefix)) return null;
  const title = data.title.slice(prefix.length).trim();
  return title ? { title, subtitle: scopeName } : null;
}

function ReplicationInstructionsDisclosure({ body, className }: { body: string; className?: string }): ReactElement | null {
  const { language } = useI18n();
  const text = body.trim();
  if (!text) return null;
  const summary = summarizePhotoInstructions(text);
  const expandLabel = language === "zh" ? "展开说明" : "Show details";
  const collapseLabel = language === "zh" ? "收起说明" : "Hide details";
  return (
    <details className={`replication-instructions ${className || ""}`}>
      <summary>
        <span className="replication-instructions-summary">{summary}</span>
        <span className="replication-instructions-action replication-instructions-action-closed">{expandLabel}</span>
        <span className="replication-instructions-action replication-instructions-action-open">{collapseLabel}</span>
      </summary>
      <div className="replication-instructions-full">{text}</div>
    </details>
  );
}

function summarizePhotoInstructions(text: string): string {
  const firstParagraph = text.split(/\n\s*\n/, 1)[0].trim() || text;
  const firstSentence = firstParagraph.split(/[。！？!?]/, 1)[0].trim();
  const candidate = Array.from(firstSentence).length >= 12 ? firstSentence : firstParagraph;
  const characters = Array.from(candidate);
  const maxLength = 72;
  if (characters.length <= maxLength) return candidate;

  const head = characters.slice(0, maxLength);
  const clauseBoundary = Math.max(head.lastIndexOf("，"), head.lastIndexOf(","), head.lastIndexOf("；"), head.lastIndexOf(";"));
  const end = clauseBoundary >= 48 ? clauseBoundary + 1 : maxLength;
  return `${head.slice(0, end).join("").trimEnd()}…`;
}

function isMediaKind(kind: WorkflowNodeKind): kind is "media-reference" | "image-reference" | "video-reference" | "audio-reference" {
  return kind === "media-reference" || kind === "image-reference" || kind === "video-reference" || kind === "audio-reference";
}

function mediaAccept(kind: WorkflowNodeKind): "image" | "video" | "audio" | "visual" | "any" {
  return kind === "image-reference" ? "image" : kind === "video-reference" ? "video" : kind === "audio-reference" ? "audio" : "visual";
}

function useConnectedSourceNodes(nodeId: string, includeTargetHandles = true): ScatterNode[] {
  return useScatterStore(useShallow((state) => {
    return selectConnectedSourceNodes(state.nodes, state.edges, nodeId, includeTargetHandles);
  }));
}

function useConnectedSourcesByHandle(nodeId: string): Map<string, ScatterNode> {
  const flatEntries = useScatterStore(useShallow((state) => {
    return selectConnectedSourceEntriesByHandle(state.nodes, state.edges, nodeId);
  }));
  return useMemo(() => {
    const sources = new Map<string, ScatterNode>();
    for (let index = 0; index + 1 < flatEntries.length; index += 2) {
      const handle = flatEntries[index];
      const source = flatEntries[index + 1];
      if (typeof handle === "string" && typeof source === "object") sources.set(handle, source as ScatterNode);
    }
    return sources;
  }, [flatEntries]);
}

function useConnectedSourceNodesForHandle(nodeId: string, targetHandleId: string): ScatterNode[] {
  return useScatterStore(useShallow((state) => selectConnectedSourceNodesForHandle(state.nodes, state.edges, nodeId, targetHandleId)));
}

const EMPTY_NODES: ScatterNode[] = [];

function useConnectedTargetNodes(nodeId: string): ScatterNode[] {
  return useScatterStore(useShallow((state) => {
    if (!nodeId) return EMPTY_NODES;
    return selectConnectedTargetNodes(state.nodes, state.edges, nodeId);
  }));
}

function GenerationOutputTray({ runs, outputNodes, currentNodeId, currentAttachments }: { runs: GenerationRunRecord[]; outputNodes: ScatterNode[]; currentNodeId: string; currentAttachments: Attachment[] }): ReactElement | null {
  const { t } = useI18n();
  const outputCount = runs.reduce((count, run) => count + run.outputs.length, 0);
  if (!outputCount) return null;
  const outputsById = new Map(outputNodes.map((node) => [node.id, node]));
  return (
    <details className="workflow-generation-output-tray">
      <summary>{t("history.generationOutputs", { count: outputCount })}</summary>
      <div className="workflow-generation-output-tray-list">
        {[...runs].sort((left, right) => left.runNumber - right.runNumber).map((run) => (
          <section className="workflow-generation-output-round" key={run.runId}>
            <strong>{t("history.runNumber", { number: run.runNumber })}</strong>
            <div className="workflow-generation-output-items">
              {run.outputs.map((output) => {
                const outputNode = output.outputNodeId ? outputsById.get(output.outputNodeId) : undefined;
                const exists = Boolean(outputNode?.data.attachments.some((attachment) => attachment.id === output.attachment.id)
                  || output.outputNodeId === currentNodeId && currentAttachments.some((attachment) => attachment.id === output.attachment.id));
                return (
                  <button
                    className={`workflow-generation-output-item ${exists ? "" : "is-deleted"}`}
                    type="button"
                    key={`${run.runId}-${output.index}-${output.attachment.id}`}
                    disabled={!exists || !output.outputNodeId}
                    onClick={() => output.outputNodeId && taskNodeActions?.selectCanvasNode?.(output.outputNodeId)}
                    title={exists ? output.attachment.originalName : t("history.runOutputDeleted")}
                  >
                    {output.attachment.kind === "image" ? <img src={output.attachment.fileUrl} alt="" loading="lazy" />
                      : output.attachment.kind === "video" ? <video src={output.attachment.fileUrl} muted playsInline preload="metadata" />
                        : <Icon name="voice-5-bars, soundwave.svg" size={18} />}
                    <span>{output.attachment.originalName}</span>
                    {!exists ? <small>{t("history.runOutputDeleted")}</small> : null}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </details>
  );
}

export function NodeShell({ id, data, selected, children, icon = "tasks", status, onRun, runDisabled = false, runLabel, onOpenModelDirectory, displayTitle, titleSubtitle, isRunning = false, hideDefaultInput = false, mediaActions, rootStyle, resizer, onRootMouseEnter, onRootMouseLeave, onRootClick, floatingContent, headerContent, headerClassName }: Props & { children: ReactNode; icon?: string; status?: string; onRun?: () => void; runDisabled?: boolean; runLabel?: string; onOpenModelDirectory?: () => void | Promise<void>; displayTitle?: string; titleSubtitle?: string; isRunning?: boolean; hideDefaultInput?: boolean; mediaActions?: MediaNodeMenuActions; rootStyle?: CSSProperties; resizer?: ReactNode; onRootMouseEnter?: () => void; onRootMouseLeave?: () => void; onRootClick?: (event: ReactMouseEvent<HTMLDivElement>) => void; floatingContent?: ReactNode; headerContent?: ReactNode; headerClassName?: string }): ReactElement {
  const { t } = useI18n();
  const kind = data.nodeKind || "task";
  const [contextMenu, setContextMenu] = useState<NodeContextMenuState | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const outputNodes = useConnectedTargetNodes(data.generationRunHistory?.length ? id : "");
  const referencedNodes = useConnectedSourceNodes(id);
  const referencingNodes = useConnectedTargetNodes(id);
  const nodeTags = Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === "string") : [];
  const kindLabelKey = kindLabelKeys[kind];
  const localizedKindLabel = kindLabelKey ? t(kindLabelKey) : kindLabel[kind];
  const previewOnly = useScatterStore((state) => state.document?.executionMode === "preview-only");
  const connectedSources = referencedNodes;
  const recoveryOutputMode = kind === "pixverse-image-generation" ? "image"
    : kind === "pixverse-video-generation" ? "video" : data.pixverseMode || "video";
  const recoveryMode = recoveryOutputMode === "image" ? "image" : data.pixverseVideoMethod === "reference" ? "reference" : "video";
  const canRecoverPixverseTask = isPixverseGenerationKind(kind)
    && Boolean(data.pixverseTaskIds?.length)
    && data.pixverseRecoveryMode === recoveryMode;
  const hasUnfilledMediaInput = !canRecoverPixverseTask && connectedSources.some((source) => isMediaNode(source) && source.data.attachments.length === 0);
  const suppressConnectButtonClickRef = useRef(false);
  const storeIsRunning = useScatterStore((state) => state.runningNodeId === id);
  const hasParent = useScatterStore((state) => hasIncomingCanvasEdge(state.edges, id));
  const hasChild = useScatterStore((state) => hasOutgoingCanvasEdge(state.edges, id));
  const nodeIsRunning = isRunning
    || storeIsRunning
    || data.genericPromptStatus === "generating"
    || data.replicationStatus === "running"
    || data.depthStatus === "preparing"
    || data.depthStatus === "converting"
    || data.depthStatus === "cpu-fallback"
    || data.videoFrameExtractionStatus === "extracting"
    || data.audioExtractionStatus === "extracting"
    || data.videoProcessingStatus === "processing"
    || data.videoFirstFrameReplaceStatus === "replacing"
    || data.pixverseStatus === "running"
    || data.viggleStatus === "running"
    || data.viggleImageStatus === "running"
    || data.viggleSwapDemoStatus === "running"
    || data.viggleSwapDemo2Status === "running"
    || data.modelStatus === "running";
  const visibleStatus = nodeIsRunning ? status : hasUnfilledMediaInput ? t("workflow.mediaInputPending") : status;
  const acceptsMultipleInputs = data.nodeKind === "model-call" || isPixverseGenerationKind(data.nodeKind) || data.nodeKind === "viggle-remake" || data.nodeKind === "viggle-image-generation" || data.nodeKind === "replication-comparison" || data.nodeKind === "video-first-frame-replace" || data.nodeKind === "multitrack-editor" || data.nodeKind === "image-generation" || data.nodeKind === "video-generation" || data.nodeKind === "audio-generation" || data.nodeKind === "text-note";
  const handleConnectButtonMouseDown = (side: ConnectedNodeSide, targetHandleId?: string) => (event: ReactMouseEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragged = false;

    const removeListeners = (): void => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    const handleMouseMove = (moveEvent: MouseEvent): void => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      if (deltaX * deltaX + deltaY * deltaY > 16) dragged = true;
    };
    const handleMouseUp = (upEvent: MouseEvent): void => {
      removeListeners();
      suppressConnectButtonClickRef.current = true;
      if (dragged) return;
      upEvent.preventDefault();
      taskNodeActions?.createConnectedNode(id, side, targetHandleId);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };
  const handleConnectButtonClick = (side: ConnectedNodeSide, targetHandleId?: string) => (event: ReactMouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    if (suppressConnectButtonClickRef.current) {
      suppressConnectButtonClickRef.current = false;
      event.preventDefault();
      return;
    }
    taskNodeActions?.createConnectedNode(id, side, targetHandleId);
  };
  useEffect(() => {
    if (!contextMenu) return;
    const dismissOnOutsidePointer = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest(".xyq-node-context-menu")) return;
      setContextMenu(null);
    };
    const dismissOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setContextMenu(null);
    };
    document.addEventListener("pointerdown", dismissOnOutsidePointer, true);
    document.addEventListener("keydown", dismissOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOnOutsidePointer, true);
      document.removeEventListener("keydown", dismissOnEscape, true);
    };
  }, [contextMenu]);
  const updateNodeTags = (nextTags: string[]): void => taskNodeActions?.updateNodeData(id, { tags: [...new Set(nextTags)] });
  const referenceTitle = (node: ScatterNode): string => {
    const referenceKind = (node.data.nodeKind || "task") as WorkflowNodeKind;
    const labelKey = kindLabelKeys[referenceKind];
    return node.data.title || (labelKey ? t(labelKey) : kindLabel[referenceKind]);
  };
  const renderReferenceItems = (items: ScatterNode[]): ReactNode => items.length ? items.map((node) => {
    const referenceKind = node.data.nodeKind || "task";
    const referenceIcon = referenceKind === "text-note" || referenceKind === "generic-prompt" ? "文"
      : referenceKind === "multitrack-editor" ? "多"
        : <Icon name={referenceKind.includes("video") ? "video" : referenceKind.includes("image") ? "image-square" : referenceKind.includes("audio") ? "voice-5-bars, soundwave.svg" : "tasks"} size={17} />;
    return <button className="xyq-node-context-reference" key={node.id} type="button" role="menuitem" onClick={() => { setContextMenu(null); taskNodeActions?.navigateToCanvasNode?.(node.id, id); }}>
      <span className="xyq-node-context-reference-icon">{referenceIcon}</span><span>{referenceTitle(node)}</span>
    </button>;
  }) : <div className="xyq-node-context-empty">{t("workflow.noReferences")}</div>;
  const contextMenuLeft = contextMenu ? Math.max(8, Math.min(contextMenu.x, window.innerWidth - 232 - (contextMenu.submenu ? 232 : 0))) : 0;
  const contextMenuTop = contextMenu ? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 328)) : 0;
  return (
    <div className={`task-node workflow-node workflow-node-${data.nodeKind || "task"} ${data.replicationMode === "photo" ? "is-replication-photo" : ""} ${selected ? "is-selected" : ""} ${nodeIsRunning ? "is-running" : ""}`} data-node-id={id} style={rootStyle} onMouseEnter={onRootMouseEnter} onMouseLeave={onRootMouseLeave} onClick={onRootClick} onContextMenu={(event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setContextMenu({ x: event.clientX, y: event.clientY, submenu: null });
    }}>
      {resizer}
      {!hideDefaultInput ? (
        <Handle type="target" position={Position.Left} className="node-handle" isConnectableStart={!hasParent} isConnectableEnd={!hasParent || acceptsMultipleInputs}>
          {hasParent || nodeIsRunning ? <span className="node-edge-cap" aria-hidden="true" /> : null}
          {!hasParent || acceptsMultipleInputs ? <button className="node-connect-button" type="button" aria-label={t("task.connectLeft")} onMouseDown={handleConnectButtonMouseDown("left")} onClick={handleConnectButtonClick("left")}><Icon name="plus-lg" size={16} /></button> : null}
        </Handle>
      ) : null}
      <div className={`task-node-header workflow-node-header ${headerClassName || ""}`}>
        {headerContent !== undefined ? headerContent : (
          <>
            <div className={`workflow-node-title ${titleSubtitle ? "workflow-node-title-stacked" : ""}`}>
              <Icon name={icon} size={17} />
              <span className="workflow-node-title-copy">
                <strong>{displayTitle || data.title || localizedKindLabel}</strong>
                {titleSubtitle ? <small className="workflow-node-subtitle">{titleSubtitle}</small> : null}
              </span>
            </div>
            {visibleStatus ? <span className={`workflow-node-status ${nodeIsRunning ? "is-running" : ""} ${hasUnfilledMediaInput ? "is-pending" : ""} ${data.nodeKind === "viggle-remake" && status === t("workflow.viggleNotConfigured") ? "is-not-configured" : ""}`}>{visibleStatus}</span> : null}
            {onRun ? <TooltipAnchor className="nodrag" label={previewOnly ? t("status.previewOnly") : nodeIsRunning ? visibleStatus || runLabel || t("workflow.runDepth") : visibleStatus || runLabel || t("workflow.runDepth")} shortcut={shortcuts.runCurrentTask}><IconButton className="nodrag" filled={false} icon="play-1" loading={nodeIsRunning} size="lg" aria-label={previewOnly ? t("status.previewOnly") : nodeIsRunning ? visibleStatus || runLabel || t("workflow.runDepth") : visibleStatus || runLabel || t("workflow.runDepth")} disabled={previewOnly || runDisabled || nodeIsRunning || hasUnfilledMediaInput} onClick={onRun} /></TooltipAnchor> : null}
            <RadixDropdownMenu.Root>
              <RadixDropdownMenu.Trigger asChild>
                <IconButton className="nodrag" filled={false} icon="dots-horizontal" size="lg" aria-label={t("workflow.nodeMenu")} />
              </RadixDropdownMenu.Trigger>
              <RadixDropdownMenu.Portal>
                <RadixDropdownMenu.Content className="dropdown-content node-action-menu" sideOffset={8} align="end">
                  {onOpenModelDirectory ? <RadixDropdownMenu.Item asChild onSelect={() => void onOpenModelDirectory()}><ActionMenuItem icon="folder-open" label={t("workflow.openModelDirectory")} /></RadixDropdownMenu.Item> : null}
                  <RadixDropdownMenu.Item asChild><ActionMenuItem icon="copy" label={t("workflow.copyNode")} onClick={() => taskNodeActions?.duplicateNode(id)} /></RadixDropdownMenu.Item>
                  <RadixDropdownMenu.Item asChild onSelect={() => taskNodeActions?.deleteNode(id)}><ActionMenuItem className="is-destructive" icon="trash" label={t("workflow.deleteNode")} /></RadixDropdownMenu.Item>
                  {mediaActions?.onToggleAudio ? (
                    <RadixDropdownMenu.Item asChild disabled={mediaActions.audioBusy}>
                      <ActionMenuItem icon="voice-5-bars, soundwave.svg" label={t(mediaActions.audioEnabled ? "workflow.videoAudioRemove" : "workflow.videoAudioRestore")} onClick={mediaActions.onToggleAudio} />
                    </RadixDropdownMenu.Item>
                  ) : null}
                  {mediaActions ? (
                    <>
                      <RadixDropdownMenu.Item asChild disabled={mediaActions.saveDisabled}>
                        <ActionMenuItem icon="folder" label={t("workflow.saveToEagle")} onClick={mediaActions.onSaveToEagle} />
                      </RadixDropdownMenu.Item>
                      <RadixDropdownMenu.Item asChild disabled={mediaActions.downloadDisabled}>
                        <ActionMenuItem icon="download" label={t(mediaActions.downloadLabel)} onClick={mediaActions.onDownload} />
                      </RadixDropdownMenu.Item>
                    </>
                  ) : null}
                </RadixDropdownMenu.Content>
              </RadixDropdownMenu.Portal>
            </RadixDropdownMenu.Root>
          </>
        )}
      </div>
      <div className="task-node-card workflow-node-card">
        {children}
        {data.generationRunHistory?.length ? <GenerationOutputTray runs={data.generationRunHistory} outputNodes={outputNodes} currentNodeId={id} currentAttachments={data.attachments} /> : null}
      </div>
      {floatingContent}
      <Handle type="source" position={Position.Right} className="node-handle">
        {hasChild || nodeIsRunning ? <span className="node-edge-cap" aria-hidden="true" /> : null}
        <button className="node-connect-button" type="button" aria-label={t("task.connectRight")} onMouseDown={handleConnectButtonMouseDown("right")} onClick={handleConnectButtonClick("right")}><Icon name="plus-lg" size={16} /></button>
      </Handle>
      {contextMenu ? createPortal(
        <div className="xyq-node-context-menu" role="menu" aria-label={t("workflow.nodeMenu")} data-submenu={contextMenu.submenu || undefined} style={{ left: contextMenuLeft, top: contextMenuTop }} onContextMenu={(event) => event.preventDefault()}>
          <button className="xyq-node-context-item" type="button" role="menuitem" onClick={() => { taskNodeActions?.copyNodeToClipboard?.(id); setContextMenu(null); }}><span>{t("workflow.copyNode")}</span><kbd>⌘C</kbd></button>
          <button className="xyq-node-context-item" type="button" role="menuitem" onClick={() => { taskNodeActions?.duplicateNode(id); setContextMenu(null); }}>{t("workflow.createDuplicate")}</button>
          <button className="xyq-node-context-item" type="button" role="menuitem" aria-haspopup="menu" aria-expanded={contextMenu.submenu === "tags"} onMouseEnter={() => setContextMenu((current) => current ? { ...current, submenu: "tags" } : current)} onClick={() => setContextMenu((current) => current ? { ...current, submenu: "tags" } : current)}><span>{t("workflow.nodeTags")}</span><span className="xyq-node-context-chevron">›</span></button>
          <button className="xyq-node-context-item" type="button" role="menuitem" aria-haspopup="menu" aria-expanded={contextMenu.submenu === "incoming"} onMouseEnter={() => setContextMenu((current) => current ? { ...current, submenu: "incoming" } : current)} onClick={() => setContextMenu((current) => current ? { ...current, submenu: "incoming" } : current)}><span>{t("workflow.nodeUses")}</span><span className="xyq-node-context-chevron">›</span></button>
          <button className="xyq-node-context-item" type="button" role="menuitem" aria-haspopup="menu" aria-expanded={contextMenu.submenu === "outgoing"} onMouseEnter={() => setContextMenu((current) => current ? { ...current, submenu: "outgoing" } : current)} onClick={() => setContextMenu((current) => current ? { ...current, submenu: "outgoing" } : current)}><span>{t("workflow.nodeUsedBy")}</span><span className="xyq-node-context-chevron">›</span></button>
          <button className="xyq-node-context-item" type="button" role="menuitem" disabled={!data.attachments.some((attachment) => attachment.kind === "image")} onClick={() => { taskNodeActions?.addNodeToAssets?.(id, "role"); setContextMenu(null); }}><span>{t("workflow.addToRoleAssets")}</span><span className="xyq-node-context-chevron">›</span></button>
          <button className="xyq-node-context-item" type="button" role="menuitem" disabled={!data.attachments.some((attachment) => attachment.kind === "image" || attachment.kind === "video")} onClick={() => { taskNodeActions?.addNodeToAssets?.(id); setContextMenu(null); }}><span>{t("workflow.addToAssets")}</span><span className="xyq-node-context-chevron">›</span></button>
          <button className="xyq-node-context-item is-destructive" type="button" role="menuitem" onClick={() => { taskNodeActions?.deleteNode(id); setContextMenu(null); }}><span>{t("workflow.deleteNode")}</span><kbd>Delete</kbd></button>
          {contextMenu.submenu ? <div className="xyq-node-context-submenu" role="menu" aria-label={contextMenu.submenu === "tags" ? t("workflow.nodeTags") : contextMenu.submenu === "incoming" ? t("workflow.nodeUses") : t("workflow.nodeUsedBy")}>
            {contextMenu.submenu === "tags" ? <>
              {nodeTags.map((tag) => <button className="xyq-node-context-tag" key={tag} type="button" role="menuitemcheckbox" aria-checked="true" onClick={() => updateNodeTags(nodeTags.filter((item) => item !== tag))}><span>{tag}</span><span>✓</span></button>)}
              <form className="xyq-node-context-tag-form" onSubmit={(event) => { event.preventDefault(); const tag = tagDraft.trim(); if (tag) updateNodeTags([...nodeTags, tag]); setTagDraft(""); }}><input value={tagDraft} onChange={(event) => setTagDraft(event.currentTarget.value)} onKeyDown={(event) => event.stopPropagation()} placeholder={t("workflow.addTagPlaceholder")} aria-label={t("workflow.addTagPlaceholder")} /><button type="submit" disabled={!tagDraft.trim()}>{t("workflow.addTag")}</button></form>
            </> : contextMenu.submenu === "incoming" ? renderReferenceItems(referencedNodes) : renderReferenceItems(referencingNodes)}
          </div> : null}
        </div>, document.body
      ) : null}
    </div>
  );
}

const audioWaveformLevels = Array.from({ length: 72 }, (_, index) => 0.22 + Math.abs(Math.sin(index * 1.37) * Math.cos(index * 0.43)) * 0.72);

function AudioWaveformPlayer({ attachment, onContextMenu, onDurationChange }: {
  attachment: Attachment;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onDurationChange?: (durationMs: number) => void;
}): ReactElement {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(attachment.durationMs ? attachment.durationMs / 1000 : 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const displayDuration = (seconds: number): string => formatElapsedTime(Math.max(0, seconds) * 1000);
  const handleMetadata = (): void => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    setDuration(audio.duration);
    onDurationChange?.(Math.round(audio.duration * 1000));
  };
  const togglePlayback = (): void => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().then(() => setPlaying(true)).catch(() => setUnavailable(true));
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  return (
    <div className="workflow-audio-player nodrag nopan" onContextMenu={onContextMenu}>
      <div className="workflow-audio-heading">
        <span><Icon name="voice-5-bars, soundwave.svg" size={15} />{attachment.originalName}</span>
        <small>{duration ? displayDuration(duration) : "--:--"}</small>
      </div>
      <div className="workflow-audio-waveform" style={{ "--audio-progress": `${progress * 100}%` } as CSSProperties}>
        <div className="workflow-audio-bars" aria-hidden="true">
          {audioWaveformLevels.map((level, index) => <i className={index / audioWaveformLevels.length <= progress ? "is-played" : ""} key={index} style={{ height: `${Math.round(level * 100)}%` }} />)}
        </div>
        <input
          className="workflow-audio-seek"
          type="range"
          min={0}
          max={duration || 0}
          step={0.01}
          value={Math.min(currentTime, duration || 0)}
          aria-label={t("workflow.audioSeek")}
          disabled={!duration || unavailable}
          onChange={(event) => {
            const time = Number(event.currentTarget.value);
            if (audioRef.current) audioRef.current.currentTime = time;
            setCurrentTime(time);
          }}
        />
        <span className="workflow-audio-playhead" aria-hidden="true" />
      </div>
      <div className="workflow-audio-controls">
        <span>{displayDuration(currentTime)} <i>/</i> {displayDuration(duration)}</span>
        <button className="workflow-audio-play-button" type="button" aria-label={t(playing ? "workflow.audioPause" : "workflow.audioPlay")} disabled={unavailable} onClick={togglePlayback}>
          {playing ? <span className="workflow-audio-pause-glyph" aria-hidden="true" /> : <Icon name="play-1" size={18} />}
        </button>
      </div>
      {unavailable ? <small className="workflow-audio-error">{t("workflow.audioPreviewUnavailable")}</small> : null}
      <audio
        ref={audioRef}
        className="workflow-audio-element"
        src={attachment.fileUrl}
        preload="metadata"
        onLoadedMetadata={handleMetadata}
        onDurationChange={handleMetadata}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setUnavailable(true)}
      />
    </div>
  );
}

function MediaPreview({ data, accept, nodeId, onVideoMetadata, onAudioMetadata, actionsInNodeMenu = false, activeAttachmentId, onActiveAttachmentChange }: { data: ScatterNodeData; accept: "image" | "video" | "audio" | "visual" | "any"; nodeId?: string; onVideoMetadata?: (durationMs: number) => void; onAudioMetadata?: (durationMs: number) => void; actionsInNodeMenu?: boolean; activeAttachmentId?: string; onActiveAttachmentChange?: (attachmentId: string) => void }): ReactElement {
  const { t } = useI18n();
  const attachments = data.attachments.filter((item) => {
    const kind = mediaKindOfAttachment(item);
    return accept === "any" || accept === "visual" ? accept === "any" || kind === "image" || kind === "video" : kind === accept;
  });
  const [internalAttachmentId, setInternalAttachmentId] = useState<string | undefined>();
  const attachment = attachments.find((item) => item.id === activeAttachmentId)
    || attachments.find((item) => item.id === internalAttachmentId)
    || attachments[0]
    || null;
  const selectAttachment = (attachmentId: string): void => {
    setInternalAttachmentId(attachmentId);
    onActiveAttachmentChange?.(attachmentId);
  };
  const projectPath = useScatterStore((state) => state.project?.path);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [mediaContextMenu, setMediaContextMenu] = useState<{ left: number; top: number } | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<"success" | "error" | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<"success" | "error" | null>(null);
  const [eagleFeedback, setEagleFeedback] = useState<"success" | "error" | null>(null);
  const [eagleSaveOpen, setEagleSaveOpen] = useState(false);
  const [videoAudioBusy, setVideoAudioBusy] = useState(false);
  const [videoAudioFeedback, setVideoAudioFeedback] = useState<"success" | "error" | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const downloadFeedbackTimerRef = useRef<number | null>(null);
  const eagleFeedbackTimerRef = useRef<number | null>(null);
  const videoAudioFeedbackTimerRef = useRef<number | null>(null);
  useEffect(() => setAspectRatio(null), [attachment?.id]);
  useEffect(() => {
    if (!mediaContextMenu) return undefined;
    const dismiss = (event: PointerEvent): void => {
      if (contextMenuRef.current?.contains(event.target as Node)) return;
      setMediaContextMenu(null);
    };
    const dismissOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setMediaContextMenu(null);
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismissOnEscape);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", dismissOnEscape);
    };
  }, [mediaContextMenu]);
  useEffect(() => () => {
    if (copyFeedbackTimerRef.current !== null) window.clearTimeout(copyFeedbackTimerRef.current);
    if (downloadFeedbackTimerRef.current !== null) window.clearTimeout(downloadFeedbackTimerRef.current);
    if (eagleFeedbackTimerRef.current !== null) window.clearTimeout(eagleFeedbackTimerRef.current);
    if (videoAudioFeedbackTimerRef.current !== null) window.clearTimeout(videoAudioFeedbackTimerRef.current);
  }, []);
  if (!attachment) return <div className="workflow-upload-empty"><Icon name="plus-lg" size={22} /><strong>{t(accept === "image" ? "workflow.uploadImage" : accept === "video" ? "workflow.uploadVideo" : accept === "audio" ? "workflow.uploadAudio" : "workflow.uploadMedia")}</strong><span>{t("workflow.dropMedia")}</span><small>{t(accept === "visual" ? "workflow.imageVideoOnly" : accept === "any" ? "workflow.imageVideoOrAudio" : accept === "image" ? "workflow.onlyImage" : accept === "audio" ? "workflow.onlyAudio" : "workflow.onlyVideo")}</small></div>;
  const attachmentKind = mediaKindOfAttachment(attachment);
  const videoAudioEnabled = data.videoAudioEnabled !== false;
  const frameStyle = aspectRatio ? { aspectRatio: String(aspectRatio) } : undefined;
  const handleMediaContextMenu = (event: ReactMouseEvent<HTMLElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    setMediaContextMenu({
      left: Math.max(8, Math.min(event.clientX, window.innerWidth - 216)),
      top: Math.max(8, Math.min(event.clientY, window.innerHeight - 60))
    });
  };
  const handleCopyImage = async (): Promise<void> => {
    setMediaContextMenu(null);
    try {
      const copied = projectPath
        ? await window.scatter.copyImageToClipboard(projectPath, attachment.relativePath, attachment.storedPath, attachment.remoteUrl)
        : false;
      setCopyFeedback(copied ? "success" : "error");
    } catch {
      setCopyFeedback("error");
    }
    if (copyFeedbackTimerRef.current !== null) window.clearTimeout(copyFeedbackTimerRef.current);
    copyFeedbackTimerRef.current = window.setTimeout(() => setCopyFeedback(null), 2200);
  };
  const setImageRatio = (event: SyntheticEvent<HTMLImageElement>): void => {
    const image = event.currentTarget;
    if (image.naturalWidth && image.naturalHeight) setAspectRatio(image.naturalWidth / image.naturalHeight);
  };
  const setVideoRatio = (event: SyntheticEvent<HTMLVideoElement>): void => {
    const video = event.currentTarget;
    if (video.videoWidth && video.videoHeight) setAspectRatio(video.videoWidth / video.videoHeight);
    if (Number.isFinite(video.duration) && video.duration > 0) onVideoMetadata?.(Math.round(video.duration * 1_000));
  };
  const handleShowMediaInFolder = async (): Promise<void> => {
    setMediaContextMenu(null);
    await window.scatter.showInFolder(attachment.storedPath);
  };
  const handleOpenRemoteMedia = async (): Promise<void> => {
    setMediaContextMenu(null);
    if (attachment.remoteUrl) await window.scatter.openRemoteMediaUrl(attachment.remoteUrl);
  };
  const handleSaveToEagle = (): void => {
    setMediaContextMenu(null);
    if (projectPath) setEagleSaveOpen(true);
  };
  const handleEagleSaved = (): void => {
    setEagleFeedback("success");
    if (eagleFeedbackTimerRef.current !== null) window.clearTimeout(eagleFeedbackTimerRef.current);
    eagleFeedbackTimerRef.current = window.setTimeout(() => setEagleFeedback(null), 2200);
  };
  const handleVideoAudioToggle = async (): Promise<void> => {
    if (!nodeId || videoAudioBusy) return;
    setVideoAudioBusy(true);
    setVideoAudioFeedback(null);
    try {
      const action = taskNodeActions?.setVideoAudioEnabled;
      if (!action) throw new Error("video audio toggle unavailable");
      await action(nodeId, !videoAudioEnabled);
      setVideoAudioFeedback("success");
    } catch {
      setVideoAudioFeedback("error");
    } finally {
      setVideoAudioBusy(false);
      if (videoAudioFeedbackTimerRef.current !== null) window.clearTimeout(videoAudioFeedbackTimerRef.current);
      videoAudioFeedbackTimerRef.current = window.setTimeout(() => setVideoAudioFeedback(null), 2200);
    }
  };
  const preventMediaFileDrag = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
  };
  return (
    <div className="workflow-media-preview">
      <div className={`workflow-media-frame ${attachmentKind === "audio" ? "workflow-audio-frame" : aspectRatio ? "has-ratio" : "is-loading"}`} style={attachmentKind === "audio" ? undefined : frameStyle} draggable={false} onDragStart={preventMediaFileDrag}>
        {attachmentKind === "video" ? <video key={attachment.id} className="nodrag nopan" draggable={false} controls controlsList="nodownload" preload="metadata" playsInline onLoadedMetadata={setVideoRatio} onContextMenu={handleMediaContextMenu}><source src={attachment.fileUrl} type={attachment.mime} /></video> : attachmentKind === "audio" ? <AudioWaveformPlayer key={attachment.id} attachment={attachment} onContextMenu={handleMediaContextMenu} onDurationChange={onAudioMetadata} /> : <img key={attachment.id} draggable={false} src={attachment.fileUrl} alt={attachment.originalName} onLoad={setImageRatio} onContextMenu={handleMediaContextMenu} />}
      </div>
      {attachments.length > 1 ? (
        <div className="workflow-media-attachment-switcher nodrag" role="tablist" aria-label={t("workflow.mediaAttachments", { count: attachments.length })}>
          {attachments.map((item, index) => (
            <button
              className={item.id === attachment.id ? "is-active" : ""}
              type="button"
              role="tab"
              aria-selected={item.id === attachment.id}
              aria-label={t("workflow.mediaAttachmentSwitch", { index: index + 1, name: item.originalName })}
              title={item.originalName}
              key={item.id}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => { event.stopPropagation(); selectAttachment(item.id); }}
            >
              {item.kind === "image" ? <img src={item.fileUrl} alt="" loading="lazy" />
                : item.kind === "video" ? <video src={item.fileUrl} muted playsInline preload="metadata" />
                  : <Icon name="voice-5-bars, soundwave.svg" size={15} />}
              <span>{index + 1}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className={`workflow-media-meta ${attachmentKind === "audio" ? "is-audio" : ""}`}>
        {attachmentKind !== "audio" ? <span title={attachment.originalName}>{attachment.originalName}</span> : null}
        {!actionsInNodeMenu ? <button
          className="workflow-media-save-eagle nodrag"
          type="button"
          disabled={!projectPath}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => { event.stopPropagation(); void handleSaveToEagle(); }}
        >
          {t("workflow.saveToEagle")}
        </button> : null}
        {!actionsInNodeMenu && (attachmentKind === "video" || attachmentKind === "audio" || attachment.remoteUrl) ? (
          <IconButton
            className="workflow-media-download nodrag"
            filled={false}
            icon="download"
            size="sm"
            aria-label={t("workflow.downloadMedia")}
            title={t("workflow.downloadMedia")}
            disabled={!projectPath}
            onClick={async () => {
              if (!projectPath) return;
              try {
                const saved = await window.scatter.exportProjectAttachment(projectPath, attachment.relativePath, attachment.originalName, attachment.remoteUrl, attachment.storedPath, attachment.externalPath);
                if (!saved) return;
                setDownloadFeedback("success");
              } catch {
                setDownloadFeedback("error");
              }
              if (downloadFeedbackTimerRef.current !== null) window.clearTimeout(downloadFeedbackTimerRef.current);
              downloadFeedbackTimerRef.current = window.setTimeout(() => setDownloadFeedback(null), 2200);
            }}
          />
        ) : null}
      </div>
      {!actionsInNodeMenu && attachmentKind === "video" && nodeId ? (
        <div className="workflow-video-audio-control nodrag" aria-busy={videoAudioBusy}>
          <span>{t("workflow.videoAudioTrack")}</span>
          <button
            type="button"
            role="switch"
            className="workflow-video-audio-switch"
            data-state={videoAudioEnabled ? "checked" : "unchecked"}
            aria-checked={videoAudioEnabled}
            aria-label={t("workflow.videoAudioTrack")}
            disabled={videoAudioBusy}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => { event.stopPropagation(); void handleVideoAudioToggle(); }}
          >
            <span className="workflow-video-audio-switch-thumb" />
          </button>
          <small>{t(videoAudioBusy ? "workflow.videoAudioProcessing" : videoAudioEnabled ? "workflow.videoAudioOn" : "workflow.videoAudioOff")}</small>
        </div>
      ) : null}
      {mediaContextMenu ? createPortal(
        <div
          ref={contextMenuRef}
          className="dropdown-content workflow-media-context-menu"
          role="menu"
          style={{ left: mediaContextMenu.left, top: mediaContextMenu.top }}
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          {attachmentKind === "image" ? <ActionMenuItem icon="copy" label={t("workflow.copyImage")} role="menuitem" onClick={() => void handleCopyImage()} /> : null}
          {!actionsInNodeMenu ? <ActionMenuItem icon="download" label={t("workflow.saveToEagle")} role="menuitem" onClick={() => void handleSaveToEagle()} /> : null}
          {attachment.remoteUrl ? <ActionMenuItem icon="external-link" label={t("workflow.openGeneratedLink")} role="menuitem" onClick={() => void handleOpenRemoteMedia()} /> : attachmentKind === "video" || attachmentKind === "audio" ? <ActionMenuItem icon="folder-open" label={t("workflow.showInFolder")} role="menuitem" onClick={() => void handleShowMediaInFolder()} /> : null}
        </div>,
        document.body
      ) : null}
      {copyFeedback ? <ToastViewport><Toast tone={copyFeedback === "success" ? "positive" : "negative"} message={t(copyFeedback === "success" ? "workflow.imageCopied" : "workflow.imageCopyFailed")} onClose={() => setCopyFeedback(null)} /></ToastViewport> : null}
      {downloadFeedback ? <ToastViewport><Toast tone={downloadFeedback === "success" ? "positive" : "negative"} message={t(downloadFeedback === "success" ? "workflow.mediaSaved" : "workflow.mediaSaveFailed")} onClose={() => setDownloadFeedback(null)} /></ToastViewport> : null}
      {eagleFeedback ? <ToastViewport><Toast tone={eagleFeedback === "success" ? "positive" : "negative"} message={t(eagleFeedback === "success" ? "workflow.eagleSaved" : "workflow.eagleSaveFailed")} onClose={() => setEagleFeedback(null)} /></ToastViewport> : null}
      {eagleSaveOpen && projectPath ? <EagleSaveDialog attachment={attachment} projectPath={projectPath} onClose={() => setEagleSaveOpen(false)} onSaved={handleEagleSaved} /> : null}
      {videoAudioFeedback ? <ToastViewport><Toast tone={videoAudioFeedback === "success" ? "positive" : "negative"} message={t(videoAudioFeedback === "success" ? videoAudioEnabled ? "workflow.videoAudioOn" : "workflow.videoAudioOff" : "workflow.videoAudioToggleFailed")} onClose={() => setVideoAudioFeedback(null)} /></ToastViewport> : null}
    </div>
  );
}

function MediaNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const projectPath = useScatterStore((state) => state.project?.path);
  const connectedSources = useConnectedSourceNodes(id, false);
  const isDepthConversionOutput = connectedSources.some((node) => node.data.nodeKind === "depth-conversion");
  const acceptedKind = mediaAccept(data.nodeKind || "media-reference");
  const attachmentKind = data.attachments.map(mediaKindOfAttachment).find((kind) => kind !== null) || undefined;
  const kind: "image" | "video" | "audio" | "any" = acceptedKind === "visual" ? data.mediaKind || attachmentKind || "any" : acceptedKind;
  const [activeAttachmentId, setActiveAttachmentId] = useState<string | undefined>();
  const attachment = data.attachments.find((item) => item.id === activeAttachmentId && (kind === "any" || mediaKindOfAttachment(item) === kind))
    || firstMediaAttachment(data, kind);
  const menuAttachment = attachment || data.attachments.find((item) => mediaKindOfAttachment(item) === "video") || null;
  const nodeHasVideo = data.attachments.some((item) => mediaKindOfAttachment(item) === "video");
  const [eagleSaveOpen, setEagleSaveOpen] = useState(false);
  const [eagleFeedback, setEagleFeedback] = useState<"success" | "error" | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<"success" | "error" | null>(null);
  const [videoAudioBusy, setVideoAudioBusy] = useState(false);
  const [videoAudioFeedback, setVideoAudioFeedback] = useState<"success" | "error" | null>(null);
  const mediaFeedbackTimerRef = useRef<number | null>(null);
  const audioFeedbackTimerRef = useRef<number | null>(null);
  const videoAudioEnabled = data.videoAudioEnabled !== false;
  useEffect(() => () => {
    if (mediaFeedbackTimerRef.current !== null) window.clearTimeout(mediaFeedbackTimerRef.current);
    if (audioFeedbackTimerRef.current !== null) window.clearTimeout(audioFeedbackTimerRef.current);
  }, []);
  const showMediaFeedback = (kind: "eagle" | "download", value: "success" | "error"): void => {
    if (kind === "eagle") setEagleFeedback(value);
    else setDownloadFeedback(value);
    if (mediaFeedbackTimerRef.current !== null) window.clearTimeout(mediaFeedbackTimerRef.current);
    mediaFeedbackTimerRef.current = window.setTimeout(() => {
      setEagleFeedback(null);
      setDownloadFeedback(null);
    }, 2200);
  };
  const handleSaveToEagle = (): void => {
    if (projectPath && menuAttachment) setEagleSaveOpen(true);
  };
  const handleEagleSaved = (): void => showMediaFeedback("eagle", "success");
  const handleDownload = async (): Promise<void> => {
    if (!projectPath || !menuAttachment) return;
    try {
      const saved = await window.scatter.exportProjectAttachment(projectPath, menuAttachment.relativePath, menuAttachment.originalName, menuAttachment.remoteUrl, menuAttachment.storedPath, menuAttachment.externalPath);
      if (saved) showMediaFeedback("download", "success");
    } catch {
      showMediaFeedback("download", "error");
    }
  };
  const handleToggleVideoAudio = async (): Promise<void> => {
    if (videoAudioBusy) return;
    setVideoAudioBusy(true);
    setVideoAudioFeedback(null);
    try {
      const action = taskNodeActions?.setVideoAudioEnabled;
      if (!action) throw new Error("video audio toggle unavailable");
      await action(id, !videoAudioEnabled);
      setVideoAudioFeedback("success");
    } catch {
      setVideoAudioFeedback("error");
    } finally {
      setVideoAudioBusy(false);
      if (audioFeedbackTimerRef.current !== null) window.clearTimeout(audioFeedbackTimerRef.current);
      audioFeedbackTimerRef.current = window.setTimeout(() => setVideoAudioFeedback(null), 2200);
    }
  };
  const mediaActions: MediaNodeMenuActions | undefined = menuAttachment ? {
    onSaveToEagle: handleSaveToEagle,
    onDownload: () => void handleDownload(),
    ...(nodeHasVideo ? {
      onToggleAudio: () => void handleToggleVideoAudio(),
      audioEnabled: videoAudioEnabled,
      audioBusy: videoAudioBusy
    } : {}),
    downloadLabel: nodeHasVideo ? "workflow.downloadVideo" : "workflow.downloadMedia",
    saveDisabled: !projectPath,
    downloadDisabled: !projectPath
  } : undefined;
  const isTarget = useScatterStore((state) => {
    const node = { id, data };
    if (!isMediaNode(node)) return false;
    if (data.mediaRole === "target") return true;
    if (data.mediaRole === "reference") return false;
    const mediaKind = mediaKindOf(node);
    if (!mediaKind || mediaKind === "audio") return false;
    if (isLegacyTargetMediaTitle(data.title, mediaKind)) return true;
    return mediaKind === "video" && state.edges.some((edge) => {
      if (edge.source !== id || edge.targetHandle) return false;
      const target = state.nodes.find((item) => item.id === edge.target);
      return target?.data.nodeKind === "replication-analysis" || target?.data.nodeKind === "replication-comparison";
    });
  });
  const legacyTargetTitle = (kind === "image" || kind === "video") && isLegacyTargetMediaTitle(data.title, kind);
  const rememberVideoDuration = (durationMs: number): void => {
    const currentAttachment = data.attachments.find((item) => item.id === attachment?.id);
    if (!currentAttachment || currentAttachment.kind !== "video" || currentAttachment.durationMs === durationMs) return;
    taskNodeActions?.updateNodeData(id, {
      attachments: data.attachments.map((item) => item.id === currentAttachment.id ? { ...item, durationMs } : item)
    });
  };
  const rememberAudioDuration = (durationMs: number): void => {
    const currentAttachment = data.attachments.find((item) => item.id === attachment?.id);
    if (!currentAttachment || mediaKindOfAttachment(currentAttachment) !== "audio" || currentAttachment.durationMs === durationMs) return;
    taskNodeActions?.updateNodeData(id, {
      attachments: data.attachments.map((item) => item.id === currentAttachment.id ? { ...item, durationMs } : item)
    });
  };
  const handleFiles = (files: FileList | File[], source: "drop"): void => {
    const filtered = filterMediaFiles(files, acceptedKind).slice(0, 1);
    if (!filtered.length) return;
    void taskNodeActions?.replaceFilesForNode(id, filtered, source, acceptedKind);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    handleFiles(event.dataTransfer.files, "drop");
  };
  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      mediaActions={mediaActions}
      icon={kind === "image" ? "image-square, picture, library.svg" : kind === "video" ? "video" : kind === "audio" ? "voice-5-bars, soundwave.svg" : "image-square"}
      displayTitle={isTarget || legacyTargetTitle ? t(kind === "image" ? "workflow.imageNode" : kind === "video" ? "workflow.videoNode" : "workflow.audioNode") : undefined}
    >
      <div className="workflow-upload-zone nodrag" onClick={() => { if (!attachment) taskNodeActions?.openMediaPickerForNode?.(id); }} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
        <MediaPreview data={data} accept={kind === "any" ? acceptedKind : kind} nodeId={kind === "video" && !isDepthConversionOutput ? id : undefined} onVideoMetadata={kind === "video" ? rememberVideoDuration : undefined} onAudioMetadata={kind === "audio" ? rememberAudioDuration : undefined} actionsInNodeMenu={Boolean(attachment)} activeAttachmentId={attachment?.id} onActiveAttachmentChange={setActiveAttachmentId} />
      </div>
      {attachment ? <button className="workflow-replace-button nodrag" type="button" onClick={() => taskNodeActions?.openMediaPickerForNode?.(id)}>{t("workflow.replaceMedia")}</button> : null}
      {eagleSaveOpen && projectPath && menuAttachment ? <EagleSaveDialog attachment={menuAttachment} projectPath={projectPath} onClose={() => setEagleSaveOpen(false)} onSaved={handleEagleSaved} /> : null}
      {downloadFeedback ? <ToastViewport><Toast tone={downloadFeedback === "success" ? "positive" : "negative"} message={t(downloadFeedback === "success" ? "workflow.mediaSaved" : "workflow.mediaSaveFailed")} onClose={() => setDownloadFeedback(null)} /></ToastViewport> : null}
      {eagleFeedback ? <ToastViewport><Toast tone={eagleFeedback === "success" ? "positive" : "negative"} message={t(eagleFeedback === "success" ? "workflow.eagleSaved" : "workflow.eagleSaveFailed")} onClose={() => setEagleFeedback(null)} /></ToastViewport> : null}
      {videoAudioFeedback ? <ToastViewport><Toast tone={videoAudioFeedback === "success" ? "positive" : "negative"} message={t(videoAudioFeedback === "success" ? videoAudioEnabled ? "workflow.videoAudioOn" : "workflow.videoAudioOff" : "workflow.videoAudioToggleFailed")} onClose={() => setVideoAudioFeedback(null)} /></ToastViewport> : null}
    </NodeShell>
  );
}

function AudioReferenceNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const [activeAttachmentId, setActiveAttachmentId] = useState<string | undefined>();
  const attachment = data.attachments.find((item) => item.id === activeAttachmentId && mediaKindOfAttachment(item) === "audio")
    || firstMediaAttachment(data, "audio");
  const rememberDuration = (durationMs: number): void => {
    const current = data.attachments.find((item) => item.id === attachment?.id);
    if (!current || current.durationMs === durationMs) return;
    taskNodeActions?.updateNodeData(id, {
      attachments: data.attachments.map((item) => item.id === current.id ? { ...item, durationMs } : item)
    });
  };
  const handleFiles = (files: FileList | File[], source: "drop"): void => {
    const filtered = filterMediaFiles(files, "audio").slice(0, 1);
    if (!filtered.length) return;
    void taskNodeActions?.replaceFilesForNode(id, filtered, source, "audio");
  };
  return (
    <NodeShell id={id} data={data} selected={selected} icon="voice-5-bars, soundwave.svg" displayTitle={t("workflow.audioNode")}>
      <div className={`workflow-audio-node-zone nodrag ${attachment ? "has-audio" : "is-empty"}`} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        handleFiles(event.dataTransfer.files, "drop");
      }}>
        {attachment ? <MediaPreview data={data} accept="audio" onAudioMetadata={rememberDuration} activeAttachmentId={attachment.id} onActiveAttachmentChange={setActiveAttachmentId} /> : (
          <button className="workflow-audio-empty" type="button" onClick={() => taskNodeActions?.openMediaPickerForNode?.(id)}>
            <span className="workflow-audio-empty-upload"><Icon name="voice-5-bars, soundwave.svg" size={20} /><strong>{t("picker.uploadLocal")}</strong></span>
            <span className="workflow-audio-empty-suggestions">
              <small>{t("workflow.audioTryLabel")}</small>
              <span><Icon name="voice-5-bars, soundwave.svg" size={14} />{t("workflow.audioTrySoundEffect")}</span>
              <span><Icon name="microphone" size={14} />{t("workflow.audioTryVoiceover")}</span>
              <span><Icon name="music" size={14} />{t("workflow.audioTryBackgroundMusic")}</span>
            </span>
          </button>
        )}
      </div>
      {attachment ? <button className="workflow-replace-button nodrag" type="button" onClick={() => taskNodeActions?.openMediaPickerForNode?.(id)}>{t("workflow.replaceMedia")}</button> : null}
    </NodeShell>
  );
}

function ConnectedMediaCard({ attachment, label, className = "" }: { attachment?: Attachment; label: string; className?: string }): ReactElement {
  const { t } = useI18n();
  return attachment ? (
    <div className={`video-frame-extract-source workflow-node-media-input-card ${className}`.trim()}>
      <div className="video-frame-extract-preview workflow-node-media-input-preview">
        {attachment.kind === "image"
          ? <img src={attachment.fileUrl} alt={attachment.originalName} />
          : attachment.kind === "audio"
            ? <Icon name="voice-5-bars, soundwave.svg" size={24} />
            : <><video src={attachment.fileUrl} muted playsInline preload="metadata" /><span aria-hidden="true"><Icon name="play-1" size={12} /></span></>}
      </div>
      <span className="video-frame-extract-copy">
        <strong>{label}</strong>
        <small title={attachment.originalName}>{attachment.originalName}{attachment.durationMs ? ` · ${formatElapsedTime(attachment.durationMs)}` : ""}</small>
      </span>
    </div>
  ) : (
    <div className={`video-frame-extract-empty workflow-node-input-empty ${className}`.trim()}>
      <span>{t("workflow.frameExtractUnconnected")}</span>
    </div>
  );
}

function ReferenceBindingNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  return (
    <NodeShell id={id} data={data} selected={selected} icon="connectors, connected-apps.svg" status={t("workflow.bindingStatus")}>
      <p className="workflow-node-intro">{t("workflow.bindingIntro")}</p>
      <div className="workflow-reference-fields">
        {seedanceReferenceFields.map((field) => (
          <div className="workflow-reference-row" key={field.id}>
            <Handle type="target" position={Position.Left} id={`field:${field.id}`} className="workflow-field-handle workflow-field-handle-left" />
            <span>{field.label}</span>
            <input className="nodrag" value={data.referenceFields?.[field.id] || t("workflow.followTarget")} onChange={(event) => taskNodeActions?.updateNodeData(id, { referenceFields: { ...(data.referenceFields || {}), [field.id]: event.currentTarget.value } })} />
            <Handle type="source" position={Position.Right} id={`field:${field.id}`} className="workflow-field-handle workflow-field-handle-right" />
          </div>
        ))}
      </div>
    </NodeShell>
  );
}

function DepthConversionNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const project = useScatterStore((state) => state.project);
  const source = useConnectedSourceNodes(id, false)[0];
  const input = source?.data.attachments.find((attachment) => attachment.kind === "image" || attachment.kind === "video");
  const status = data.depthStatus === "completed" ? t("workflow.depthReady") : data.depthStatus === "preparing" ? t("workflow.depthPreparingModel", { progress: data.depthProgress || 0 }) : data.depthStatus === "cpu-fallback" ? t("workflow.depthCpuFallback") : data.depthStatus === "converting" ? t("workflow.depthConverting", { progress: data.depthProgress || 0 }) : data.depthStatus === "error" ? t("workflow.depthFailed") : undefined;
  const openModelDirectory = async (): Promise<void> => {
    if (!project) return;
    const modelStatus = await window.scatter.getDepthModelStatus(project.path, data.depthModel || "small");
    await window.scatter.showInFolder(modelStatus.directory);
  };
  return (
    <NodeShell id={id} data={data} selected={selected} icon={input?.kind === "image" ? "image-square" : "video"} status={status} isRunning={data.depthStatus === "preparing" || data.depthStatus === "converting" || data.depthStatus === "cpu-fallback"} onRun={() => void taskNodeActions?.runDepthConversion?.(id)} runDisabled={!input || data.depthStatus === "converting" || data.depthStatus === "preparing" || data.depthStatus === "cpu-fallback"} onOpenModelDirectory={openModelDirectory}>
      <div className="workflow-node-standard-content nodrag">
        {input ? <ConnectedMediaCard attachment={input} label={t(input.kind === "image" ? "workflow.imageNode" : "workflow.videoNode")} /> : (
          <div className="video-frame-extract-empty workflow-node-input-empty"><span>{t("workflow.depthInputHint")}</span></div>
        )}
        <section className="video-processing-section workflow-node-standard-section">
          <div className="video-processing-section-heading"><strong>{t("workflow.processingMode")}</strong></div>
          <div className="node-parameter-preview">
            <span>{data.depthProcessingMode === "speed" ? t("workflow.speedFirst") : t("workflow.qualityFirst")}</span>
            <span>{t("workflow.model")}: {data.depthModel || "small"} · {data.depthResolution || "original"}</span>
          </div>
        </section>
        {data.depthError ? <p className="workflow-error" role="alert">{data.depthError}</p> : null}
      </div>
    </NodeShell>
  );
}

function VideoFrameExtractionNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const source = useConnectedSourceNodes(id, false)[0];
  const video = source?.data.attachments.find((attachment) => attachment.kind === "video");
  const isRunning = data.videoFrameExtractionStatus === "extracting";
  const status = data.videoFrameExtractionStatus === "extracting" ? t("workflow.frameExtracting")
    : data.videoFrameExtractionStatus === "completed" ? t("workflow.frameExtractReady")
      : data.videoFrameExtractionStatus === "error" ? t("workflow.frameExtractFailed") : undefined;
  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon="image-square"
      status={status}
      isRunning={isRunning}
      onRun={() => void taskNodeActions?.runVideoFrameExtraction?.(id)}
      runDisabled={!video || data.videoFrameExtractionStatus === "extracting"}
      runLabel={t("workflow.frameExtractRun")}
    >
      <div className="video-frame-extract-content nodrag">
        {video ? (
          <ConnectedMediaCard attachment={video} label={t("workflow.frameExtractDrivingVideo")} />
        ) : (
          <div className="video-frame-extract-empty">
            <span>{t("workflow.frameExtractUnconnected")}</span>
            <button type="button" className="video-frame-extract-connect" onClick={() => taskNodeActions?.createVideoInputForFrameExtraction(id)}>
              <Icon name="plus-lg" size={14} />{t("workflow.frameExtractConnectVideo")}
            </button>
          </div>
        )}
        {data.videoFrameExtractionError ? <p className="workflow-error" role="alert">{data.videoFrameExtractionError}</p> : null}
      </div>
    </NodeShell>
  );
}

function AudioExtractionNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const source = useConnectedSourceNodes(id, false)[0];
  const video = source?.data.attachments.find((attachment) => attachment.kind === "video");
  const isRunning = data.audioExtractionStatus === "extracting";
  const status = isRunning ? t("workflow.audioExtracting")
    : data.audioExtractionStatus === "completed" ? t("workflow.audioExtractReady")
      : data.audioExtractionStatus === "error" ? t("workflow.audioExtractFailed") : undefined;
  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon="voice-5-bars, soundwave.svg"
      status={status}
      isRunning={isRunning}
      onRun={() => void taskNodeActions?.runAudioExtraction?.(id)}
      runDisabled={!video || isRunning}
      runLabel={t("workflow.audioExtractRun")}
    >
      <div className="video-frame-extract-content nodrag">
        {video ? <ConnectedMediaCard attachment={video} label={t("workflow.audioExtractInputVideo")} /> : (
          <div className="video-frame-extract-empty">
            <span>{t("workflow.audioExtractMissingVideo")}</span>
            <button type="button" className="video-frame-extract-connect" onClick={() => taskNodeActions?.createVideoInputForFrameExtraction(id)}>
              <Icon name="plus-lg" size={14} />{t("workflow.frameExtractConnectVideo")}
            </button>
          </div>
        )}
        <p className="workflow-node-intro">{t("workflow.audioExtractDescription")}</p>
        {data.audioExtractionError ? <p className="workflow-error" role="alert">{data.audioExtractionError}</p> : null}
      </div>
    </NodeShell>
  );
}

function VideoProcessingNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const source = useConnectedSourceNodes(id, false)[0];
  const video = source?.data.attachments.find((attachment) => attachment.kind === "video");
  const outputVideo = data.videoProcessingOutputVideo !== false;
  const outputCover = data.videoProcessingOutputCover !== false;
  const compressCover = data.videoProcessingCompressCover !== false;
  const isProcessing = data.videoProcessingStatus === "processing";
  const status = isProcessing ? t("workflow.videoProcessingRunning")
    : data.videoProcessingStatus === "completed" ? t("workflow.videoProcessingReady")
      : data.videoProcessingStatus === "error" ? t("workflow.videoProcessingFailed") : undefined;
  const update = (patch: Partial<ScatterNodeData>): void => taskNodeActions?.updateNodeData(id, patch);
  const selectedSize = `${data.videoProcessingWidth || 900}x${data.videoProcessingHeight || 1600}`;

  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon="video"
      status={status}
      isRunning={isProcessing}
      onRun={() => void taskNodeActions?.runVideoProcessing?.(id)}
      runDisabled={!video || (!outputVideo && !outputCover) || isProcessing}
      runLabel={t("workflow.videoProcessingRun")}
    >
      <div className="video-processing-content nodrag">
        {video ? (
          <ConnectedMediaCard attachment={video} label={t("workflow.videoProcessingInput")} />
        ) : (
          <div className="video-frame-extract-empty">
            <span>{t("workflow.videoProcessingMissingVideo")}</span>
            <button type="button" className="video-frame-extract-connect" onClick={() => taskNodeActions?.createVideoInputForVideoProcessing?.(id)}>
              <Icon name="plus-lg" size={14} />{t("workflow.frameExtractConnectVideo")}
            </button>
          </div>
        )}
        <section className="video-processing-section">
          <div className="video-processing-section-heading"><strong>{t("workflow.videoProcessingOutputs")}</strong></div>
          <div className="video-processing-toggles">
            <Switch checked={outputVideo} label={t("workflow.videoProcessingOutputVideo")} onCheckedChange={(checked) => update({ videoProcessingOutputVideo: checked })} />
            <Switch checked={outputCover} label={t("workflow.videoProcessingOutputCover")} onCheckedChange={(checked) => update({ videoProcessingOutputCover: checked })} />
            <Switch checked={compressCover} label={t("workflow.videoProcessingCompressCover")} onCheckedChange={(checked) => update({ videoProcessingCompressCover: checked })} />
          </div>
        </section>
        <section className="video-processing-section">
          <div className="video-processing-section-heading"><strong>{t("workflow.videoProcessingExportSettings")}</strong></div>
          <div className="video-processing-settings">
            <label><span>{t("workflow.resolution")}</span><select className="nodrag" value={selectedSize} onChange={(event) => {
              const [width, height] = event.currentTarget.value.split("x").map(Number);
              update({ videoProcessingWidth: width, videoProcessingHeight: height });
            }}>
              <option value="900x1600">900 × 1600</option>
              <option value="900x1200">900 × 1200</option>
              <option value="720x1280">720 × 1280</option>
              <option value="720x960">720 × 960</option>
            </select></label>
            <label><span>{t("workflow.videoProcessingQuality")}</span><select className="nodrag" value={data.videoProcessingQuality || "high"} onChange={(event) => update({ videoProcessingQuality: event.currentTarget.value as "high" | "medium" | "small" })}>
              <option value="high">{t("workflow.videoProcessingHighQuality")}</option>
              <option value="medium">{t("workflow.videoProcessingMediumQuality")}</option>
              <option value="small">{t("workflow.videoProcessingSmallFile")}</option>
            </select></label>
          </div>
        </section>
        {data.videoProcessingError ? <p className="workflow-error" role="alert">{data.videoProcessingError}</p> : null}
      </div>
    </NodeShell>
  );
}

function VideoFirstFrameReplaceNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const connectedMedia = useConnectedSourceNodes(id).filter((node) => isMediaNode(node));
  const imageNodes = connectedMedia.filter((node) => mediaKindOf(node) === "image");
  const videoNodes = connectedMedia.filter((node) => mediaKindOf(node) === "video");
  const unclassifiedNodes = connectedMedia.filter((node) => mediaKindOf(node) === null);
  const imageOrder = data.videoFirstFrameReplaceImageOrder || [];
  const orderedImageNodes = [...imageNodes].sort((a, b) => {
    const ai = imageOrder.indexOf(a.id);
    const bi = imageOrder.indexOf(b.id);
    return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
  });
  const imageNode = orderedImageNodes[0];
  const endImageNode = orderedImageNodes[1];
  const videoNode = videoNodes.length === 1 ? videoNodes[0] : undefined;
  const image = imageNode?.data.attachments.find((item) => item.kind === "image");
  const endImage = endImageNode?.data.attachments.find((item) => item.kind === "image");
  const video = videoNode?.data.attachments.find((item) => item.kind === "video");
  const hasInvalidInputCount = imageNodes.length > 2 || videoNodes.length > 1 || connectedMedia.length > 3;
  const needsEndImage = Boolean(data.videoFirstFrameReplaceEndFrame);
  const readyInputs = !hasInvalidInputCount && unclassifiedNodes.length === 0 && imageNodes.length >= 1
    && (!needsEndImage || imageNodes.length === 2) && Boolean(video);
  const isRunning = data.videoFirstFrameReplaceStatus === "replacing";
  const status = isRunning ? t("workflow.firstFrameReplaceRunning")
    : data.videoFirstFrameReplaceStatus === "completed" ? t("workflow.firstFrameReplaceReady")
      : data.videoFirstFrameReplaceStatus === "error" ? t("workflow.firstFrameReplaceFailed") : undefined;
  const renderSlot = (labelKey: "workflow.firstFrameReplaceImageInput" | "workflow.firstFrameReplaceEndImageInput" | "workflow.firstFrameReplaceVideoInput", sourceNode?: ScatterNode, attachment?: Attachment): ReactElement => {
    const label = t(labelKey);
    const mediaKind = labelKey === "workflow.firstFrameReplaceVideoInput" ? "video" : "image";
    return (
      <section className="video-processing-section workflow-first-frame-slot" key={labelKey}>
        <div className="video-processing-section-heading"><strong>{label}</strong><span>{mediaKind === "image" ? t("workflow.imageNode") : t("workflow.videoNode")}</span></div>
        {attachment ? <ConnectedMediaCard attachment={attachment} label={label} /> : (
          <div className="video-frame-extract-empty workflow-node-input-empty">
            <span>{sourceNode ? t("workflow.mediaInputPending") : t(labelKey === "workflow.firstFrameReplaceEndImageInput" ? "workflow.firstFrameReplaceMissingEndImage" : mediaKind === "image" ? "workflow.firstFrameReplaceMissingImage" : "workflow.firstFrameReplaceMissingVideo")}</span>
          </div>
        )}
      </section>
    );
  };

  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon="video"
      status={status}
      isRunning={isRunning}
      onRun={() => void taskNodeActions?.runVideoFirstFrameReplace?.(id)}
      runDisabled={!readyInputs || isRunning}
      runLabel={t("workflow.firstFrameReplaceRun")}
    >
      <div className="workflow-node-standard-content nodrag">
        {renderSlot("workflow.firstFrameReplaceImageInput", imageNode, image)}
        {needsEndImage || endImageNode ? renderSlot("workflow.firstFrameReplaceEndImageInput", endImageNode, endImage) : null}
        {renderSlot("workflow.firstFrameReplaceVideoInput", videoNode, video)}
        {unclassifiedNodes.length ? <p className="workflow-node-intro workflow-first-frame-help">{t("workflow.firstFrameReplaceUnclassifiedInput", { count: unclassifiedNodes.length })}</p> : null}
        {hasInvalidInputCount ? <p className="workflow-error" role="alert">{t("workflow.firstFrameReplaceInputLimit")}</p> : null}
        <p className="workflow-node-intro workflow-first-frame-help">{t("workflow.firstFrameReplaceDescription")}</p>
        {data.videoFirstFrameReplaceError ? <p className="workflow-error" role="alert">{data.videoFirstFrameReplaceError}</p> : null}
      </div>
    </NodeShell>
  );
}

function automaticPixverseDuration(spec?: PixverseParameterCapability): PixverseCapabilityValue | undefined {
  if (!spec || spec.supported === false || !spec.flag) return undefined;
  const autoOption = spec.enum?.find((value) => value === 0 || String(value).trim().toLowerCase() === "auto");
  if (autoOption !== undefined) return autoOption;
  return spec.default === 0 || String(spec.default ?? "").trim().toLowerCase() === "auto" ? spec.default : undefined;
}

function pixverseDurationForInput(spec: PixverseParameterCapability | undefined, durationMs?: number): PixverseCapabilityValue | undefined {
  if (!spec || spec.supported === false || !spec.flag || !durationMs || !Number.isFinite(durationMs)) return undefined;
  const requestedSeconds = Math.max(1, Math.round(durationMs / 1000));
  const numericOptions = (spec.enum || [])
    .map((value) => ({ value, seconds: Number(value) }))
    .filter((option) => Number.isFinite(option.seconds) && option.seconds > 0);
  if (numericOptions.length) {
    const exact = numericOptions.find((option) => option.seconds === requestedSeconds);
    if (exact) return exact.value;
    const nearest = numericOptions.reduce((best, option) => Math.abs(option.seconds - requestedSeconds) < Math.abs(best.seconds - requestedSeconds) ? option : best);
    return nearest.value;
  }
  const automatic = automaticPixverseDuration(spec);
  if (automatic !== undefined) return automatic;
  const minimum = spec.min === undefined ? requestedSeconds : Math.max(spec.min, requestedSeconds);
  const bounded = spec.max === undefined ? minimum : Math.min(spec.max, minimum);
  return Math.max(1, Math.round(bounded));
}

function PixverseGenerationNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const connectedSources = useConnectedSourceNodes(id, false);
  const pixverseImageDefaultModel = useScatterStore((state) => state.pixverseImageDefaultModel);
  const pixverseImageDefaultModelReady = useScatterStore((state) => state.pixverseImageDefaultModelReady);
  const setPixverseImageCliDefaultModel = useScatterStore((state) => state.setPixverseImageCliDefaultModel);
  const photoOnly = data.replicationMode === "photo";
  const mode = photoOnly || data.nodeKind === "pixverse-image-generation"
    ? "image"
    : data.nodeKind === "pixverse-video-generation" ? "video" : data.pixverseMode || "video";
  const videoMethod = data.pixverseVideoMethod || "create";
  const createMode: PixverseCreateMode = mode === "image" ? "image" : videoMethod === "reference" ? "reference" : "video";
  const [capabilities, setCapabilities] = useState<PixverseCreateCapabilities | null>(null);
  const [capabilitiesMode, setCapabilitiesMode] = useState<PixverseCreateMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [capabilityFailed, setCapabilityFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setCapabilityFailed(false);
    setCapabilities(null);
    setCapabilitiesMode(null);
    void window.scatter.getPixverseCapabilities(createMode).then((result) => {
      if (!current) return;
      if (!result.capabilities) {
        setCapabilityFailed(true);
        return;
      }
      setCapabilities(result.capabilities);
      setCapabilitiesMode(createMode);
      if (createMode === "image") setPixverseImageCliDefaultModel(result.capabilities.defaultModel);
    }).catch(() => {
      if (current) setCapabilityFailed(true);
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [createMode, setPixverseImageCliDefaultModel]);

  useEffect(() => {
    if (!capabilities || capabilitiesMode !== createMode) return;
    if (createMode === "image" && !pixverseImageDefaultModelReady) return;

    const state = useScatterStore.getState();
    const currentNode = state.nodes.find((item) => item.id === id);
    if (!currentNode) return;

    const currentModel = currentNode.data.pixverseModel;
    const currentSource = currentNode.data.pixverseModelSource;
    const followsDefault = currentSource === "default"
      || (currentSource !== "custom" && (!currentModel || currentModel === capabilities.defaultModel));
    if (!followsDefault) return;

    const preferredImageModelExists = capabilities.models.some((item) => item.id === pixverseImageDefaultModel);
    const defaultModel = createMode === "image" && preferredImageModelExists
      ? pixverseImageDefaultModel
      : capabilities.defaultModel;
    if (currentModel === defaultModel) return;

    state.replaceCanvasLive({
      nodes: state.nodes.map((item) => item.id === id
        ? {
            ...item,
            data: {
              ...item.data,
              pixverseModel: defaultModel,
              pixverseModelSource: "default",
              ...(currentModel !== defaultModel ? { pixverseSettings: {} } : {})
            }
          }
        : item)
    });
  }, [capabilities, capabilitiesMode, createMode, id, pixverseImageDefaultModel, pixverseImageDefaultModelReady]);

  const referenceAssignments = data.referenceAssignments || {};
  const connectedMediaNodes = connectedSources.filter((node) => mediaKindOf(node) === "image" || mediaKindOf(node) === "video" || mediaKindOf(node) === "audio")
    .map((node, index) => ({ node, order: referenceAssignments[node.id]?.order ?? index }))
    .sort((a, b) => a.order - b.order)
    .map(({ node }) => node);
  const hasConnectedVideoOrAudio = connectedMediaNodes.some((node) => {
    const kind = mediaKindOf(node);
    return (kind === "video" || kind === "audio") && node.data.attachments.some((attachment) => mediaKindOfAttachment(attachment) === kind);
  });
  const connectedVideoDurationMs = connectedMediaNodes
    .filter((node) => mediaKindOf(node) === "video")
    .flatMap((node) => node.data.attachments)
    .find((attachment) => mediaKindOfAttachment(attachment) === "video" && Number(attachment.durationMs) > 0)?.durationMs;
  const videoAliasIndexById = new Map<string, number>();
  const imageAliasIndexById = new Map<string, number>();
  const audioAliasIndexById = new Map<string, number>();
  connectedMediaNodes.filter((node) => mediaKindOf(node) === "video").forEach((node, index) => videoAliasIndexById.set(node.id, index + 1));
  connectedMediaNodes.filter((node) => mediaKindOf(node) === "image").forEach((node, index) => imageAliasIndexById.set(node.id, index + 1));
  connectedMediaNodes.filter((node) => mediaKindOf(node) === "audio").forEach((node, index) => audioAliasIndexById.set(node.id, index + 1));
  const promptCandidates = connectedSources.filter((node) => (node.data.nodeKind === "generic-prompt" && (node.data.genericPromptText?.trim() || node.data.body?.trim()))
    || (node.data.nodeKind === "model-call" && node.data.modelOutputText?.trim())
    || (node.data.nodeKind === "text-output" && node.data.body?.trim()));
  const taskPromptCandidates = connectedSources.filter((node) => (node.data.nodeKind === "task" || !node.data.nodeKind) && node.data.body?.trim());
  const connectedPrompt = promptCandidates.find((node) => node.data.replicationAnalysisNodeId === data.replicationAnalysisNodeId)
    || (data.replicationAnalysisNodeId ? undefined : promptCandidates[0])
    || (promptCandidates.length === 0 && taskPromptCandidates.length === 1 ? taskPromptCandidates[0] : undefined)
    || undefined;
  const requiresDepthVideo = (data.replicationMode === "video"
    || connectedPrompt?.data.replicationMode === "video")
    && data.pixverseVideoMethod !== "reference";
  const depthOutputIdList = useScatterStore(useShallow((state) => [...depthOutputVideoIds(state.nodes, state.edges)].sort()));
  const depthOutputIds = useMemo(() => new Set(depthOutputIdList), [depthOutputIdList]);
  const generationMediaNodes = connectedMediaNodes.filter((node) => {
    return canUseGenerationMedia(
      referenceAssignments[node.id],
      mediaKindOf(node) === "video",
      false,
      depthOutputIds.has(node.id),
      requiresDepthVideo,
      true
    );
  });
  const hasMissingAssignedImage = connectedMediaNodes.some((node) => {
    const assignment = referenceAssignments[node.id];
    return assignment?.kind === "image"
      && !assignment.analysisOnly
      && Boolean(assignment.alias?.trim())
      && !node.data.attachments.some((attachment) => mediaKindOfAttachment(attachment) === "image");
  });
  const promptFromConnection = connectedPrompt?.data.modelOutputText?.trim() || connectedPrompt?.data.genericPromptText?.trim() || connectedPrompt?.data.body?.trim() || "";
  const prompt = promptFromConnection;
  const isFollowingDefault = data.pixverseModelSource === "default"
    || (data.pixverseModelSource !== "custom" && (!data.pixverseModel || data.pixverseModel === capabilities?.defaultModel));
  const preferredImageModelExists = Boolean(capabilities?.models.some((item) => item.id === pixverseImageDefaultModel));
  const effectiveDefaultModel = mode === "image" && pixverseImageDefaultModelReady && preferredImageModelExists
    ? pixverseImageDefaultModel
    : capabilities?.defaultModel || "";
  const modelId = mode === "image" && isFollowingDefault
    ? effectiveDefaultModel
    : data.pixverseModel || capabilities?.defaultModel || "";
  const selectedModel = capabilities?.models.find((model) => model.id === modelId);
  const durationSpec = useMemo(() => ({
    ...(capabilities?.parameters.duration || {}),
    ...(selectedModel?.parameters.duration || {})
  }), [capabilities, selectedModel]);
  useEffect(() => {
    if (mode !== "video" || !capabilities || capabilitiesMode !== createMode) return;
    const current = useScatterStore.getState().nodes.find((item) => item.id === id);
    if (!current || current.data.pixverseStatus === "running") return;
    const desiredMethod = hasConnectedVideoOrAudio ? "reference" : "create";
    const duration = hasConnectedVideoOrAudio && connectedVideoDurationMs
      ? pixverseDurationForInput(durationSpec, connectedVideoDurationMs)
      : automaticPixverseDuration(durationSpec);
    const nextSettings = { ...(current.data.pixverseSettings || {}) };
    if (duration === undefined) delete nextSettings.duration;
    else nextSettings.duration = duration;
    const currentDuration = current.data.pixverseSettings?.duration;
    const durationChanged = duration === undefined
      ? currentDuration !== undefined
      : String(currentDuration) !== String(duration);
    const methodChanged = current.data.pixverseVideoMethod !== desiredMethod;
    if (!durationChanged && !methodChanged) return;
    taskNodeActions?.updateNodeData(id, {
      ...(methodChanged ? { pixverseVideoMethod: desiredMethod } : {}),
      ...(durationChanged ? { pixverseSettings: nextSettings } : {}),
      pixverseStatus: "idle",
      pixverseError: undefined
    });
  }, [capabilities, capabilitiesMode, connectedVideoDurationMs, createMode, data.pixverseSettings, data.pixverseVideoMethod, hasConnectedVideoOrAudio, id, mode, durationSpec]);
  const connectedAudioNodes = connectedMediaNodes.filter((node) => mediaKindOf(node) === "audio");
  // The CLI exposes the media-list flag globally and model-specific support/counts
  // on each model. Merge them just like the main-process argument builder does.
  const audioReferenceCapability = {
    ...(capabilities?.parameters.audios || {}),
    ...(selectedModel?.parameters.audios || {})
  };
  const supportsAudioReferences = createMode === "reference"
    && audioReferenceCapability?.supported !== false
    && audioReferenceCapability?.type === "media_list"
    && Boolean(audioReferenceCapability.flag);
  const hasUnsupportedAudioReferences = connectedAudioNodes.length > 0 && !supportsAudioReferences;
  const status = data.pixverseStatus === "running"
    ? data.pixverseProgress === "submitting" ? t("workflow.pixverseProgressSubmitting")
      : data.pixverseProgress === "waiting" ? t("workflow.pixverseProgressWaiting")
        : data.pixverseProgress === "collecting-results"
          ? (data.pixverseTotalCount || 0) > 1
            ? t("workflow.pixverseProgressCollectingCount", { completed: data.pixverseCompletedCount || 0, total: data.pixverseTotalCount || 0 })
            : t("workflow.pixverseProgressCollecting")
          : t("workflow.pixverseProgressPreparing")
    : data.pixverseStatus === "completed" ? t("workflow.pixverseCompletedShort")
      : data.pixverseStatus === "error" ? t("workflow.pixverseFailed") : undefined;
  const errorText = (() => {
    switch (data.pixverseError as PixverseGenerationError | undefined) {
      case "cli-not-found": return t("workflow.pixverseError.cli-not-found");
      case "capabilities-failed": return t("workflow.pixverseError.capabilities-failed");
      case "not-authenticated": return t("workflow.pixverseError.not-authenticated");
      case "insufficient-credits": return t("workflow.pixverseError.insufficient-credits");
      case "timeout": return t("workflow.pixverseError.timeout");
      case "invalid-request": return t("workflow.pixverseError.invalid-request");
      case "prompt-required": return t("workflow.pixverseError.prompt-required");
      case "reference-required": return t("workflow.pixverseError.reference-required");
      case "generation-failed": return t("workflow.pixverseError.generation-failed");
      case "download-failed": return t("workflow.pixverseError.download-failed");
      case "result-link-missing": return t("workflow.pixverseError.result-link-missing");
      case "generation-response-missing-id": return t("workflow.pixverseError.generation-response-missing-id");
      case "reference-video-review-uncertain": return t("workflow.pixverseError.reference-video-review-uncertain");
      case "reference-video-rejected": return t("workflow.pixverseError.reference-video-rejected");
      default: return "";
    }
  })();
  const recoveryMode = mode === "image" ? "image" : videoMethod === "reference" ? "reference" : "video";
  const canRecoverPixverseTask = Boolean(data.pixverseActiveRunId && data.pixverseStatus !== "completed"
    || data.pixverseTaskIds?.length && data.pixverseRecoveryMode === recoveryMode);
  const reportedProgress = (data.pixverseTaskStatuses || [])
    .map((task) => task.progress)
    .filter((value): value is number => typeof value === "number");
  const actualProgressPercent = reportedProgress.length
    ? Math.round(reportedProgress.reduce((sum, value) => sum + value, 0) / reportedProgress.length)
    : undefined;
  const taskStatusLabel = (task: PixverseTaskStatus): string => {
    const label = task.status === "queued" ? t("workflow.pixverseTaskQueued")
      : task.status === "generating" ? t("workflow.pixverseTaskGenerating")
        : task.status === "completed" ? t("workflow.pixverseTaskCompleted")
          : task.status === "failed" ? t("workflow.pixverseTaskFailed")
            : t("workflow.pixverseTaskUnknown");
    return `${label}${typeof task.progress === "number" ? ` · ${Math.round(task.progress)}%` : ""}`;
  };

  const canRun = (canRecoverPixverseTask || Boolean(capabilities && modelId && prompt.trim()))
    && data.pixverseStatus !== "running"
    && (canRecoverPixverseTask || !hasMissingAssignedImage)
    && (canRecoverPixverseTask || !hasUnsupportedAudioReferences)
    && (canRecoverPixverseTask || !(createMode === "reference" && generationMediaNodes.length === 0));

  return (
    <NodeShell id={id} data={data} selected={selected} icon={mode === "image" ? "image-square, picture, library.svg" : "video"} status={status} runLabel={canRecoverPixverseTask ? t("workflow.pixverseRecover") : t("workflow.pixverseRun")} onRun={() => void taskNodeActions?.runPixverseGeneration?.(id)} runDisabled={!canRun}>
      <div className="workflow-pixverse-settings nodrag">
        <div className="node-parameter-preview">
          <span>{mode === "image" ? t("workflow.pixverseImageMode") : t("workflow.pixverseVideoMode")}</span>
          {mode === "video" ? <span>{videoMethod === "reference" ? t("workflow.pixverseVideoReference") : t("workflow.pixverseVideoCreate")}</span> : null}
          <span>{selectedModel?.displayName || (loading ? t("workflow.pixverseModelLoading") : modelId || t("workflow.pixverseModelUnavailable"))}</span>
        </div>
        {data.pixverseStatus === "running" ? (
          <div className="workflow-pixverse-run-progress" role="status" aria-live="polite">
            <strong>{status}</strong>
            <span className={`workflow-pixverse-run-progress-track ${actualProgressPercent === undefined ? "" : "is-determinate"}`} aria-hidden="true">
              <i style={actualProgressPercent === undefined ? undefined : { width: `${actualProgressPercent}%` }} />
            </span>
            {data.pixverseTaskStatuses?.length ? (
              <div className="workflow-pixverse-task-status-list">
                {data.pixverseTaskStatuses.map((task, index) => (
                  <small key={task.taskId}>{t("workflow.pixverseTaskProgressItem", { index: index + 1, status: taskStatusLabel(task) })}</small>
                ))}
              </div>
            ) : null}
            {data.pixverseTaskIds?.length ? <small>{t("workflow.pixverseTaskId")}: {data.pixverseTaskIds.join(", ")}</small> : null}
          </div>
        ) : null}
        <div className={`workflow-pixverse-prompt-link ${prompt ? "is-connected" : "is-missing"}`} role="status">
          <span aria-hidden="true" />
          {prompt ? t("workflow.pixversePromptConnected") : t("workflow.pixversePromptRequired")}
        </div>
        <section className="workflow-pixverse-inputs workflow-viggle-inputs" aria-label={t("workflow.pixverseInputs")}>
          <div className="workflow-viggle-material-section">
            <strong className="workflow-viggle-material-heading">{t("workflow.pixverseVideoInputs")}</strong>
            {connectedMediaNodes.flatMap((node) => mediaKindOf(node) === "video"
              ? node.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "video").map((attachment, attachmentIndex) => ({ node, attachment, attachmentIndex }))
              : []).map(({ node, attachment, attachmentIndex }) => {
                const alias = referenceAssignments[node.id]?.alias || `@视频${videoAliasIndexById.get(node.id) || 1}`;
                return <div className="workflow-viggle-asset-row" key={`${node.id}:${attachment.id}`}>
                  <span className="workflow-viggle-asset-preview"><video src={attachment.fileUrl} muted playsInline preload="metadata" /></span>
                  <span className="workflow-viggle-asset-copy"><strong>{attachmentIndex ? `${alias} · ${attachmentIndex + 1}` : alias}</strong><small title={attachment.originalName}>{attachment.originalName}</small></span>
                </div>;
              })}
            {!connectedMediaNodes.some((node) => mediaKindOf(node) === "video" && node.data.attachments.some((attachment) => mediaKindOfAttachment(attachment) === "video"))
              ? <small>{t("workflow.pixverseNoVideoInputs")}</small> : null}
          </div>
          <div className="workflow-viggle-material-section">
            <strong className="workflow-viggle-material-heading">{t("workflow.pixverseImageInputs")}</strong>
            {connectedMediaNodes.flatMap((node) => mediaKindOf(node) === "image"
              ? node.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "image").map((attachment, attachmentIndex) => ({ node, attachment, attachmentIndex }))
              : []).map(({ node, attachment, attachmentIndex }) => {
                const alias = referenceAssignments[node.id]?.alias || `@图${imageAliasIndexById.get(node.id) || 1}`;
                return <div className="workflow-viggle-asset-row" key={`${node.id}:${attachment.id}`}>
                  <span className="workflow-viggle-asset-preview"><img src={attachment.fileUrl} alt="" /></span>
                  <span className="workflow-viggle-asset-copy"><strong>{attachmentIndex ? `${alias} · ${attachmentIndex + 1}` : alias}</strong><small title={attachment.originalName}>{attachment.originalName}</small></span>
                </div>;
              })}
            {!connectedMediaNodes.some((node) => mediaKindOf(node) === "image" && node.data.attachments.some((attachment) => mediaKindOfAttachment(attachment) === "image"))
              ? <small>{t("workflow.pixverseNoImageInputs")}</small> : null}
          </div>
          {connectedAudioNodes.length ? (
            <div className="workflow-viggle-material-section">
              <strong className="workflow-viggle-material-heading">{t("workflow.pixverseAudioInputs")}</strong>
              {connectedAudioNodes.flatMap((node) => node.data.attachments.filter((attachment) => mediaKindOfAttachment(attachment) === "audio").map((attachment) => ({ node, attachment })))
                .map(({ node, attachment }) => (
                  <div className="workflow-viggle-asset-row" key={`${node.id}:${attachment.id}`}>
                    <span className="workflow-viggle-asset-preview workflow-pixverse-audio-asset"><Icon name="voice-5-bars, soundwave.svg" size={18} /></span>
                    <span className="workflow-viggle-asset-copy"><strong>@音频{audioAliasIndexById.get(node.id) || 1}</strong><small title={attachment.originalName}>{attachment.originalName}</small></span>
                  </div>
                ))}
            </div>
          ) : null}
        </section>
        {hasUnsupportedAudioReferences ? <p className="workflow-node-intro workflow-pixverse-audio-warning" role="alert">{t("workflow.pixverseAudioReferenceUnsupported")}</p> : null}
        {hasMissingAssignedImage ? <p className="workflow-error" role="alert">{t("workflow.pixverseError.reference-required")}</p> : null}
        {capabilityFailed ? <p className="workflow-error" role="alert">{t("workflow.pixverseModelUnavailable")}</p> : null}
        {data.pixverseError ? <p className="workflow-error" role="alert">{errorText}</p> : null}
        {data.pixverseStatus === "error" && data.pixverseTaskStatuses?.length ? (
          <div className="workflow-pixverse-task-ids" role="status">
            <strong>{t("workflow.pixverseTaskId")}</strong>
            {data.pixverseTaskStatuses.map((task, index) => (
              <code key={task.taskId}>{t("workflow.pixverseTaskProgressItem", { index: index + 1, status: taskStatusLabel(task) })} · {task.taskId}</code>
            ))}
          </div>
        ) : canRecoverPixverseTask && data.pixverseTaskIds?.length ? (
          <div className="workflow-pixverse-task-ids" role="status"><strong>{t("workflow.pixverseTaskId")}</strong><code>{data.pixverseTaskIds.join(", ")}</code></div>
        ) : null}
      </div>
    </NodeShell>
  );
}

function ViggleRemakeNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const [clockNow, setClockNow] = useState(Date.now());
  const connectedSources = useConnectedSourceNodes(id, false);
  const referenceAssignments = data.referenceAssignments || {};
  const connectedMediaNodes = connectedSources
    .filter((node) => mediaKindOf(node) !== null)
    .map((node, index) => ({ node, order: referenceAssignments[node.id]?.order ?? index }))
    .sort((a, b) => a.order - b.order)
    .map(({ node }) => node);
  const drivingNode = connectedMediaNodes.find((node) => mediaKindOf(node) === "video" && node.data.attachments.some((a) => a.kind === "video"));
  const characterNodes = connectedMediaNodes.filter((node) => mediaKindOf(node) === "image" && node.data.attachments.some((a) => a.kind === "image"));
  const drivingAttachment = drivingNode?.data.attachments.find((attachment) => attachment.kind === "video");
  const characterAttachments = characterNodes.flatMap((node) => node.data.attachments
    .filter((attachment) => attachment.kind === "image")
    .map((attachment) => ({ node, attachment })));
  const hasInputMaterials = Boolean(drivingAttachment || characterAttachments.length);
  const enhanceMode = data.viggleEnhanceMode || "planner";
  const drivingDurationMs = drivingNode?.data.attachments.find((a) => a.kind === "video")?.durationMs;
  const cost = drivingDurationMs ? viggleCostCredits(enhanceMode, drivingDurationMs) : null;
  const drivingVideoTooShort = typeof drivingDurationMs === "number" && drivingDurationMs < 5000;
  const isRunning = data.viggleStatus === "running";
  useEffect(() => {
    if (!isRunning) return undefined;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [data.viggleRunStartedAt, isRunning]);
  const progressPhase: ViggleProgressPhase = data.viggleProgressPhase || "preparing";
  const phaseLabel = t(`workflow.viggleProgress.${progressPhase}` as "workflow.viggleProgress.preparing");
  const elapsed = t("workflow.viggleElapsed", { time: formatElapsedTime(clockNow - (data.viggleRunStartedAt || clockNow)) });
  const progressPercent = viggleProgressPercent(data.viggleProgressPercent);
  const status = isRunning
    ? `${phaseLabel}${typeof data.viggleQueuePosition === "number" ? ` · ${t("workflow.viggleQueuePosition", { position: data.viggleQueuePosition })}` : ""} · ${elapsed}`
    : data.viggleStatus === "completed" ? t("workflow.viggleCompleted") : data.viggleStatus === "error" ? t("workflow.viggleFailed") : !drivingAttachment || !characterAttachments.length ? t("workflow.viggleNotConfigured") : undefined;
  const errorKey = data.viggleError
    ? (`workflow.viggleError.${data.viggleError}` as "workflow.viggleError.generation-failed")
    : drivingVideoTooShort ? "workflow.viggleError.driving-video-too-short" : null;
  return (
    <NodeShell id={id} data={data} selected={selected} icon="video" status={status} onRun={() => void taskNodeActions?.runViggleRemake?.(id)} runDisabled={data.viggleStatus === "running" || drivingVideoTooShort} runLabel={t("workflow.viggleRun")}>
      <div className="workflow-pixverse-content workflow-viggle-content nodrag">
        {isRunning ? (
          <div className="workflow-viggle-progress" role="status" aria-live="polite">
            <div className="workflow-viggle-progress-copy"><strong>{phaseLabel}</strong><span>{elapsed}</span></div>
            <div className="workflow-viggle-progress-track" aria-hidden="true"><span style={progressPercent !== undefined ? { width: `${progressPercent}%`, animation: "none" } : undefined} /></div>
            {progressPercent !== undefined ? <span className="workflow-viggle-queue-meta">{t("workflow.viggleReportedProgress", { progress: progressPercent })}</span> : null}
            {data.viggleJobId ? <code className="workflow-viggle-job-id">{t("workflow.viggleJobId")}: {data.viggleJobId}</code> : null}
            {data.viggleServiceStatus ? <span className="workflow-viggle-queue-meta">{t("workflow.viggleServiceStatus", { status: data.viggleServiceStatus })}</span> : null}
            {typeof data.viggleQueuePosition === "number" ? <span className="workflow-viggle-queue-meta">{t("workflow.viggleQueuePosition", { position: data.viggleQueuePosition })}</span> : null}
            {typeof data.viggleEstimatedWaitSeconds === "number" ? <span className="workflow-viggle-queue-meta">{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(data.viggleEstimatedWaitSeconds * 1000) })}</span> : null}
          </div>
        ) : null}
        {!hasInputMaterials ? (
          <button
            className="workflow-viggle-empty-zone nodrag nopan"
            type="button"
            onClick={() => void taskNodeActions?.chooseViggleMaterialsForNode(id)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (event.dataTransfer.files.length) void taskNodeActions?.addViggleMaterialsForNode(id, event.dataTransfer.files, "drop");
            }}
          >
            <Icon name="folder-plus" size={44} className="workflow-viggle-empty-icon" />
            <strong>{t("workflow.viggleEmptyTitle")}</strong>
            <span>{t("workflow.viggleEmptyHint")}</span>
            <span className="workflow-viggle-add-materials"><Icon name="plus-lg" size={16} />{t("workflow.viggleAddMaterials")}</span>
          </button>
        ) : (
          <section className="workflow-pixverse-inputs workflow-viggle-inputs" aria-label={t("workflow.viggleInputMaterials")}>
            <div className="workflow-viggle-material-section">
              <strong className="workflow-viggle-material-heading">{t("workflow.viggleDrivingVideo")}</strong>
              {drivingAttachment ? (
                <div className="workflow-viggle-asset-row">
                  <span className="workflow-viggle-asset-preview"><video src={drivingAttachment.fileUrl} muted playsInline preload="metadata" /></span>
                  <span className="workflow-viggle-asset-copy"><strong>{t("workflow.viggleDrivingVideo")}</strong><small title={drivingAttachment.originalName}>{drivingAttachment.originalName}</small></span>
                </div>
              ) : <small className="workflow-viggle-missing">{t("workflow.viggleNoDrivingVideo")}</small>}
            </div>
            <div className="workflow-viggle-material-section">
              <strong className="workflow-viggle-material-heading">{t("workflow.viggleCharacters")} ({characterAttachments.length}/10)</strong>
              {characterAttachments.length ? characterAttachments.map(({ node, attachment }, index) => (
                <div className="workflow-viggle-asset-row" key={`${node.id}:${attachment.id}`}>
                  <span className="workflow-viggle-asset-preview"><img src={attachment.fileUrl} alt="" /></span>
                  <span className="workflow-viggle-asset-copy"><strong>{t("workflow.viggleCharacterIndex", { index: index + 1 })}</strong><small title={attachment.originalName}>{attachment.originalName}</small></span>
                </div>
              )) : <small className="workflow-viggle-missing">{t("workflow.viggleNoCharacter")}</small>}
            </div>
          </section>
        )}
        <section className="workflow-viggle-settings" aria-label={t("workflow.viggleTaskSettings")}>
          <h3><Icon name="settings-slider" size={17} />{t("workflow.viggleTaskSettings")}</h3>
          <div className="workflow-viggle-settings-grid">
            <label className="workflow-viggle-setting-control">
              <span>{t("workflow.viggleEnhanceMode")}</span>
              <select
                className="nodrag nopan"
                value={enhanceMode}
                aria-label={t("workflow.viggleEnhanceMode")}
                onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleEnhanceMode: event.currentTarget.value as "normal" | "planner" | "agent", viggleStatus: "idle", viggleError: undefined })}
              >
                <option value="normal">{t("workflow.viggleEnhanceNormal")}</option>
                <option value="planner">{t("workflow.viggleEnhancePlanner")}</option>
                <option value="agent">{t("workflow.viggleEnhanceAgent")}</option>
              </select>
            </label>
            <Switch
              label={`${t("workflow.viggleWatermark")}: ${data.viggleWatermark ? t("workflow.viggleEnabled") : t("workflow.viggleDisabled")}`}
              checked={Boolean(data.viggleWatermark)}
              onCheckedChange={(checked) => taskNodeActions?.updateNodeData(id, { viggleWatermark: checked, viggleStatus: "idle", viggleError: undefined })}
            />
          </div>
        </section>
        <div className="workflow-viggle-cost-estimate">
          <Icon name="stack" size={17} />
          <span>{cost !== null ? t("workflow.viggleCostEstimate", { credits: cost }) : t("workflow.viggleCostEstimateUnknown")}</span>
        </div>
        {data.viggleJobId ? <p className="workflow-node-intro">{t("workflow.viggleJobId")}: {data.viggleJobId}</p> : null}
        {data.viggleStatus === "completed" && data.viggleCostCredits !== undefined ? <p className="workflow-node-intro">{t("workflow.viggleCost", { credits: data.viggleCostCredits })}</p> : null}
        {errorKey ? <p className="workflow-error" role="alert">{t(errorKey)}</p> : null}
      </div>
    </NodeShell>
  );
}

function isLocalCompatibleModelEndpoint(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

function ModelCallNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const projectPath = useScatterStore((state) => state.project?.path);
  const incomingNodes = useScatterStore(useShallow((state) => state.edges
    .filter((edge) => edge.target === id && !edge.targetHandle)
    .map((edge) => state.nodes.find((node) => node.id === edge.source))
    .filter((node): node is ScatterNode => Boolean(node))));
  const provider: ModelCallProvider = data.modelProvider || "codex";
  const apiBaseUrl = data.modelApiBaseUrl || (provider === "anthropic" ? "https://api.anthropic.com/v1" : "https://api.openai.com/v1");
  const endpointPresets = [
    { id: "openai", label: "OpenAI", url: "https://api.openai.com/v1" },
    { id: "deepseek", label: "DeepSeek", url: "https://api.deepseek.com/v1" },
    { id: "qwen", label: "Qwen / DashScope", url: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
    { id: "openrouter", label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
    { id: "siliconflow", label: "SiliconFlow", url: "https://api.siliconflow.cn/v1" },
    { id: "moonshot", label: "Moonshot AI", url: "https://api.moonshot.cn/v1" },
    { id: "zhipu", label: "Zhipu AI", url: "https://open.bigmodel.cn/api/paas/v4" },
    { id: "ollama", label: "Ollama (local)", url: "http://localhost:11434/v1" }
  ];
  const [baseUrlDraft, setBaseUrlDraft] = useState(apiBaseUrl);
  const [models, setModels] = useState<Array<{ id: string; displayName: string; reasoningEfforts?: ModelCallReasoningEffort[] }>>([]);
  const [catalogError, setCatalogError] = useState<string | undefined>();
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [keyStatus, setKeyStatus] = useState<{ configured: boolean; encryptionAvailable: boolean } | null>(null);

  useEffect(() => setBaseUrlDraft(apiBaseUrl), [apiBaseUrl, provider]);
  useEffect(() => {
    let current = true;
    if (provider === "codex") {
      setKeyStatus(null);
      return () => { current = false; };
    }
    setKeyStatus(null);
    void window.scatter.getModelProviderKeyStatus(provider).then((status) => {
      if (current) setKeyStatus(status);
    }).catch(() => {
      if (current) setKeyStatus({ configured: false, encryptionAvailable: false });
    });
    return () => { current = false; };
  }, [provider]);
  useEffect(() => {
    let current = true;
    setCatalogLoading(true);
    setCatalogError(undefined);
    void window.scatter.getModelCallCatalog({ provider, baseUrl: apiBaseUrl }).then((result) => {
      if (!current) return;
      setModels(result.models);
      setCatalogError(result.error);
      if (result.models.length && !result.models.some((model) => model.id === data.modelName)) {
        taskNodeActions?.updateNodeData(id, { modelName: result.models[0].id });
      }
    }).catch(() => {
      if (current) {
        setModels([]);
        setCatalogError("request-failed");
      }
    }).finally(() => {
      if (current) setCatalogLoading(false);
    });
    return () => { current = false; };
  }, [apiBaseUrl, catalogRevision, data.modelName, id, provider]);

  const textInputs = incomingNodes.flatMap((node) => {
    if (node.data.nodeKind === "media-reference" || node.data.nodeKind === "image-reference" || node.data.nodeKind === "video-reference") return [];
    const content = node.data.nodeKind === "model-call"
      ? node.data.modelOutputText?.trim() || ""
      : node.data.nodeKind === "generic-prompt"
        ? node.data.genericPromptText?.trim() || node.data.body?.trim() || ""
        : node.data.nodeKind === "replication-analysis" || node.data.nodeKind === "replication-comparison"
          ? node.data.replicationOutputText?.trim() || node.data.body?.trim() || ""
          : node.data.nodeKind === "replication-section"
            ? node.data.replicationCategoryFields?.map((field) => `【${field.title}】\n${field.body}`).join("\n\n") || node.data.body?.trim() || ""
            : node.data.body?.trim() || "";
    return content ? [{ title: node.data.title, content }] : [];
  });
  const prompt = textInputs.map((input) => `【${input.title}】\n${input.content}`).join("\n\n");
  const imageInputs = incomingNodes.flatMap((node) => node.data.attachments
    .filter((attachment) => attachment.kind === "image")
    .map((attachment) => ({ nodeId: node.id, attachmentId: attachment.id, title: attachment.originalName })));
  const selectedModel = models.find((model) => model.id === data.modelName);
  const efforts = selectedModel?.reasoningEfforts?.length
    ? selectedModel.reasoningEfforts
    : ["low", "medium", "high", "xhigh", "max", "ultra"] as ModelCallReasoningEffort[];
  const effortLabels: Record<ModelCallReasoningEffort, string> = {
    low: t("workflow.modelCallEffort.low"),
    medium: t("workflow.modelCallEffort.medium"),
    high: t("workflow.modelCallEffort.high"),
    xhigh: t("workflow.modelCallEffort.xhigh"),
    max: t("workflow.modelCallEffort.max"),
    ultra: t("workflow.modelCallEffort.ultra")
  };
  const status = data.modelStatus === "running" ? t("workflow.modelCallRunning")
    : data.modelStatus === "completed" ? t("workflow.modelCallCompleted")
      : data.modelStatus === "error" ? t("workflow.modelCallFailed") : undefined;
  const catalogErrorText = catalogError === "key-not-configured" ? t("workflow.modelCallKeyMissing")
    : catalogError === "bridge-unavailable" ? t("workflow.modelCallBridgeUnavailable")
      : catalogError === "invalid-base-url" ? t("workflow.modelCallInvalidBaseUrl")
        : catalogError ? t("workflow.modelCallModelsFailed") : "";
  const errorText = data.modelError ? (() => {
    switch (data.modelError) {
      case "key-not-configured": return t("workflow.modelCallKeyMissing");
      case "encryption-unavailable": return t("workflow.modelCallKeyStorageUnavailable");
      case "auth-failed": return t("workflow.modelCallAuthFailed");
      case "rate-limited": return t("workflow.modelCallRateLimited");
      case "model-unavailable": return t("workflow.modelCallModelUnavailable");
      case "service-error": return t("workflow.modelCallServiceError");
      case "timeout": return t("workflow.modelCallTimeout");
      case "empty-response": return t("workflow.modelCallEmptyResponse");
      case "bridge-unavailable": return t("workflow.modelCallBridgeUnavailable");
      default: return t("workflow.modelCallFailed");
    }
  })() : "";

  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon="ai-model"
      status={status}
      isRunning={data.modelStatus === "running"}
      onRun={() => void taskNodeActions?.runModelCallNode?.(id)}
      runDisabled={data.modelStatus === "running" || catalogLoading || !data.modelName || (!prompt && imageInputs.length === 0)}
      runLabel={t("workflow.modelCallRun")}
    >
      <div className="model-call-node-content nodrag">
        <div className="model-call-section-heading">
          <strong>{t("workflow.modelCallConfiguration")}</strong>
          <span>{provider === "codex" ? t("workflow.modelCallProvider.codex") : provider === "gemini" ? t("workflow.modelCallProvider.gemini") : provider === "anthropic" ? t("workflow.modelCallProvider.anthropic") : t("workflow.modelCallProvider.compatible")}</span>
        </div>
        <label className="model-call-control">
          <span>{t("workflow.modelCallProvider")}</span>
          <select className="nodrag" value={provider} onChange={(event) => {
            const nextProvider = event.currentTarget.value as ModelCallProvider;
            taskNodeActions?.updateNodeData(id, {
              modelProvider: nextProvider,
              ...(nextProvider === "anthropic" ? { modelApiBaseUrl: "https://api.anthropic.com/v1" } : nextProvider === "openai-compatible" ? { modelApiBaseUrl: "https://api.openai.com/v1" } : {}),
              modelName: "",
              modelStatus: "idle",
              modelError: undefined
            });
          }}>
            <option value="codex">{t("workflow.modelCallProvider.codex")}</option>
            <option value="gemini">{t("workflow.modelCallProvider.gemini")}</option>
            <option value="openai-compatible">{t("workflow.modelCallProvider.compatible")}</option>
            <option value="anthropic">{t("workflow.modelCallProvider.anthropic")}</option>
          </select>
        </label>
        {provider === "openai-compatible" ? (
          <>
            <label className="model-call-control">
              <span>{t("workflow.modelCallProviderPreset")}</span>
              <select className="nodrag" value={endpointPresets.find((preset) => preset.url === apiBaseUrl)?.id || "custom"} onChange={(event) => {
                const preset = endpointPresets.find((item) => item.id === event.currentTarget.value);
                if (!preset) return;
                setBaseUrlDraft(preset.url);
                taskNodeActions?.updateNodeData(id, { modelApiBaseUrl: preset.url, modelName: "", modelStatus: "idle" });
              }}>
                {endpointPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
                <option value="custom">{t("workflow.modelCallCustomEndpoint")}</option>
              </select>
            </label>
            <label className="model-call-control model-call-base-url">
              <span>{t("workflow.modelCallBaseUrl")}</span>
              <input className="nodrag" value={baseUrlDraft} placeholder="https://api.openai.com/v1" onChange={(event) => setBaseUrlDraft(event.currentTarget.value)} onBlur={() => taskNodeActions?.updateNodeData(id, { modelApiBaseUrl: baseUrlDraft.trim(), modelName: "", modelStatus: "idle" })} />
            </label>
          </>
        ) : null}
        {provider === "anthropic" ? (
          <label className="model-call-control model-call-base-url">
            <span>{t("workflow.modelCallBaseUrl")}</span>
            <input className="nodrag" value={baseUrlDraft} placeholder="https://api.anthropic.com/v1" onChange={(event) => setBaseUrlDraft(event.currentTarget.value)} onBlur={() => taskNodeActions?.updateNodeData(id, { modelApiBaseUrl: baseUrlDraft.trim(), modelName: "", modelStatus: "idle" })} />
          </label>
        ) : null}
        <label className="model-call-control">
          <span>{t("workflow.modelCallModel")}</span>
          <select className="nodrag" value={data.modelName || ""} disabled={catalogLoading || models.length === 0} onChange={(event) => taskNodeActions?.updateNodeData(id, { modelName: event.currentTarget.value, modelStatus: "idle", modelError: undefined, modelErrorDetail: undefined })}>
            {!models.length ? <option value="">{catalogLoading ? t("workflow.modelCallModelsLoading") : t("workflow.modelCallModelsUnavailable")}</option> : null}
            {models.map((model) => <option key={model.id} value={model.id}>{model.displayName}</option>)}
          </select>
          <IconButton className="model-call-refresh nodrag" filled={false} icon="arrow-rotate-cw" size="sm" aria-label={t("workflow.modelCallRefreshModels")} title={t("workflow.modelCallRefreshModels")} loading={catalogLoading} onClick={() => setCatalogRevision((revision) => revision + 1)} disabled={catalogLoading} />
        </label>
        {provider === "codex" ? (
          <>
            <label className="model-call-control">
              <span>{t("workflow.modelCallReasoning")}</span>
              <select className="nodrag" value={data.modelEffort || "xhigh"} onChange={(event) => taskNodeActions?.updateNodeData(id, { modelEffort: event.currentTarget.value as ModelCallReasoningEffort })}>
                {efforts.map((effort) => <option key={effort} value={effort}>{effortLabels[effort]}</option>)}
              </select>
            </label>
            <div className="model-call-plan-mode"><Switch checked={Boolean(data.planMode)} label={t("task.planMode")} onCheckedChange={(checked) => taskNodeActions?.updateNodeData(id, { planMode: checked })} /></div>
          </>
        ) : null}
        {provider !== "codex" ? (
          <section className="model-call-key-section">
            <div className="model-call-key-heading"><span>{t("workflow.modelCallApiKey")}</span><small>{keyStatus?.configured ? t("workflow.modelCallKeyConfigured") : provider === "openai-compatible" && isLocalCompatibleModelEndpoint(apiBaseUrl) ? t("workflow.modelCallKeyOptionalLocal") : t("workflow.modelCallKeyMissing")}</small></div>
            <small className="model-call-settings-hint">{t("workflow.modelCallKeySettingsHint")}</small>
            {keyStatus && !keyStatus.encryptionAvailable ? <small className="model-call-error">{t("workflow.modelCallKeyStorageUnavailable")}</small> : null}
          </section>
        ) : null}
        <div className="model-call-skills"><span>{t("workflow.modelCallSkills")}</span><TaskSkillPicker nodeId={id} selectedSkills={data.skills || []} /></div>
        <section className="model-call-inputs">
          <strong>{t("workflow.modelCallInputs")}</strong>
          {!incomingNodes.length ? <span className="model-call-empty">{t("workflow.modelCallConnectHint")}</span> : incomingNodes.map((node) => <div className="model-call-input-chip" key={node.id}><span>{node.data.title}</span><small>{node.data.attachments.some((attachment) => attachment.kind === "image") ? t("workflow.modelCallImageInput") : t("workflow.modelCallTextInput")}</small></div>)}
          {catalogErrorText ? <small className="model-call-error">{catalogErrorText}</small> : null}
        </section>
        {errorText ? <p className="model-call-error">{errorText}</p> : null}
        {data.modelStatus === "error" && data.modelErrorDetail ? <p className="model-call-error-detail" role="status">{data.modelErrorDetail}</p> : null}
      </div>
    </NodeShell>
  );
}

function ModelCallOutputNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const output = data.body || "";
  const copyOutput = async (): Promise<void> => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };
  return (
    <NodeShell id={id} data={data} selected={selected} icon="file-presentation" status={output.trim() ? t("workflow.modelCallOutputReadyStatus") : t("workflow.modelCallOutputNoResult")}>
      <section className="text-output-content nodrag">
        <div className="text-output-heading">
          <strong>{t("workflow.modelCallOutput")}</strong>
          <TooltipAnchor className="nodrag" label={copied ? t("task.copiedText") : t("task.copyText")}>
            <IconButton className="nodrag" filled={false} icon={copied ? "check-md" : "copy"} size="sm" aria-label={copied ? t("task.copiedText") : t("task.copyText")} disabled={!output.trim()} onClick={() => void copyOutput()} />
          </TooltipAnchor>
        </div>
        {output.trim() ? <pre>{output}</pre> : <p>{t("workflow.modelCallOutputWaiting")}</p>}
      </section>
    </NodeShell>
  );
}

function RoleBindingNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  return <NodeShell id={id} data={data} selected={selected} icon="members"><p className="workflow-node-intro">{t("workflow.roleIntro")}</p><div className="workflow-role-fields"><label>{t("workflow.roleName")}<input className="nodrag" value={data.title} onChange={(event) => taskNodeActions?.updateNodeData(id, { title: event.currentTarget.value })} /></label><label className="workflow-field-row"><Handle type="target" position={Position.Left} id="field:appearance" className="workflow-field-handle workflow-field-handle-left" />{t("workflow.appearance")}<input className="nodrag" value={data.referenceFields?.appearance || t("workflow.followTarget")} onChange={(event) => taskNodeActions?.updateNodeData(id, { referenceFields: { ...(data.referenceFields || {}), appearance: event.currentTarget.value } })} /><Handle type="source" position={Position.Right} id="field:appearance" className="workflow-field-handle workflow-field-handle-right" /></label><label className="workflow-field-row"><Handle type="target" position={Position.Left} id="field:outfit" className="workflow-field-handle workflow-field-handle-left" />{t("workflow.outfit")}<input className="nodrag" value={data.referenceFields?.outfit || t("workflow.followTarget")} onChange={(event) => taskNodeActions?.updateNodeData(id, { referenceFields: { ...(data.referenceFields || {}), outfit: event.currentTarget.value } })} /><Handle type="source" position={Position.Right} id="field:outfit" className="workflow-field-handle workflow-field-handle-right" /></label></div></NodeShell>;
}

const viggleSwapDemoStages: ViggleSwapDemoStage[] = ["three-view", "source-frame", "replaced-frame", "animate"];

function promptTextOf(node: ScatterNode | undefined): string {
  if (!node) return "";
  if (node.data.nodeKind === "model-call") return node.data.modelOutputText?.trim() || node.data.body?.trim() || "";
  if (node.data.nodeKind === "generic-prompt") return node.data.genericPromptText?.trim() || node.data.body?.trim() || "";
  return node.data.body?.trim() || "";
}

function ViggleImageGenerationNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const [clockNow, setClockNow] = useState(Date.now());
  const promptSources = useConnectedSourceNodesForHandle(id, "prompt");
  const referenceSources = useConnectedSourceNodesForHandle(id, "reference-image");
  const promptSource = promptSources[promptSources.length - 1];
  const connectedPrompt = promptTextOf(promptSource);
  const prompt = connectedPrompt || data.viggleImagePrompt?.trim() || "";
  const imageReferences = referenceSources.flatMap((source) => source.data.attachments
    .filter((attachment) => mediaKindOfAttachment(attachment) === "image")
    .map((attachment) => ({ source, attachment })));
  const running = data.viggleImageStatus === "running";
  const phase = data.viggleImageProgressPhase;
  const progressPercent = viggleProgressPercent(data.viggleImageProgressPercent);
  const estimatedCost = viggleImageCostCredits(data.viggleImageResolution);
  const status = running
    ? t(phase ? `workflow.viggleProgress.${phase}` as "workflow.viggleProgress.preparing" : "workflow.viggleRunning")
    : data.viggleImageStatus === "completed" ? t("workflow.viggleImageCompleted")
      : data.viggleImageStatus === "error" ? data.viggleImageError === "workflow-stopped" ? t("workflow.viggleImageCancelled") : t("workflow.viggleImageFailed")
        : t("workflow.viggleImageReady");
  const records = data.viggleImageRunHistory || [];
  useEffect(() => {
    if (!running) return undefined;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [data.viggleImageRunStartedAt, running]);
  const addInput = (handle: "prompt" | "reference-image"): void => taskNodeActions?.createConnectedNode(id, "left", handle);
  const inputHandle = (handle: "prompt" | "reference-image", label: string, connected: boolean, disabled = false): ReactElement => (
    <Handle type="target" position={Position.Left} id={handle} className="node-handle workflow-viggle-image-handle" isConnectableEnd={!disabled}>
      {connected ? <span className="node-edge-cap" aria-hidden="true" /> : null}
      {!disabled ? <button className="node-connect-button" type="button" aria-label={label} onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => {
        event.stopPropagation();
        addInput(handle);
      }}><Icon name="plus-lg" size={16} /></button> : null}
    </Handle>
  );

  return (
    <NodeShell id={id} data={data} selected={selected} icon="image-square" status={status} onRun={() => void taskNodeActions?.runViggleImageGeneration?.(id)} runDisabled={running || !prompt || imageReferences.length === 0 || imageReferences.length > 8} hideDefaultInput>
      <div className="workflow-viggle-image-content nodrag">
        <div className="workflow-viggle-image-row">
          {inputHandle("prompt", t("workflow.viggleImagePromptInput"), Boolean(promptSource))}
          <strong>{t("workflow.viggleImagePromptInput")}</strong>
          {promptSource ? <span title={connectedPrompt}>{promptSource.data.title || t("workflow.viggleImageConnectedPrompt")}</span> : <span>{t("workflow.viggleImageInlinePrompt")}</span>}
        </div>
        <label className="workflow-viggle-image-prompt">
          <textarea
            className="nodrag"
            rows={4}
            value={connectedPrompt || data.viggleImagePrompt || ""}
            readOnly={Boolean(connectedPrompt)}
            disabled={running}
            placeholder={t("workflow.viggleImagePromptPlaceholder")}
            onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleImagePrompt: event.currentTarget.value })}
          />
        </label>
        <div className="workflow-viggle-image-row">
          {inputHandle("reference-image", t("workflow.viggleImageReferences"), imageReferences.length > 0, imageReferences.length >= 8)}
          <strong>{t("workflow.viggleImageReferences")}</strong>
          <span>{t("workflow.viggleImageReferenceCount", { count: imageReferences.length })}</span>
        </div>
        {imageReferences.length ? (
          <ul className="workflow-viggle-image-reference-list">
            {imageReferences.map(({ source, attachment }, index) => (
              <li key={`${source.id}-${attachment.id}`}>
                <span>{index + 1}</span>
                <strong title={attachment.originalName}>{attachment.originalName}</strong>
                <button type="button" aria-label={t("workflow.viggleImageRemoveReference", { name: attachment.originalName })} onClick={() => taskNodeActions?.unlinkReference(id, source.id)}><Icon name="close" size={13} /></button>
              </li>
            ))}
          </ul>
        ) : <p className="workflow-viggle-image-empty">{t("workflow.viggleImageConnectReference")}</p>}
        <div className="workflow-viggle-image-settings">
          <label><span>{t("workflow.viggleImageAspectRatio")}</span>
            <select className="nodrag" value={data.viggleImageAspectRatio || "1:1"} disabled={running} onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleImageAspectRatio: event.currentTarget.value as ScatterNodeData["viggleImageAspectRatio"] })}>
              {["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"].map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
            </select>
          </label>
          <label><span>{t("workflow.viggleImageResolution")}</span>
            <select className="nodrag" value={data.viggleImageResolution || "1K"} disabled={running} onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleImageResolution: event.currentTarget.value as "1K" | "2K" })}>
              <option value="1K">1K</option><option value="2K">2K</option>
            </select>
          </label>
        </div>
        {running ? <section className="workflow-viggle-progress" role="status" aria-live="polite">
          <div className="workflow-viggle-progress-copy">
            <strong>{phase ? t(`workflow.viggleProgress.${phase}` as "workflow.viggleProgress.preparing") : t("workflow.viggleImageRunning")}</strong>
            <span>{data.viggleImageRunStartedAt ? t("workflow.viggleElapsed", { time: formatElapsedTime(clockNow - data.viggleImageRunStartedAt) }) : ""}</span>
          </div>
          <div className="workflow-viggle-progress-track" aria-hidden="true">
            <span style={progressPercent !== undefined ? { width: `${progressPercent}%`, animation: "none" } : undefined} />
          </div>
          {progressPercent !== undefined ? <small>{t("workflow.viggleReportedProgress", { progress: progressPercent })}</small> : null}
          {data.viggleImageServiceStatus ? <small>{t("workflow.viggleServiceStatus", { status: data.viggleImageServiceStatus })}</small> : null}
          {typeof data.viggleImageQueuePosition === "number" ? <small>{t("workflow.viggleQueuePosition", { position: data.viggleImageQueuePosition })}</small> : null}
          {typeof data.viggleImageEstimatedWaitSeconds === "number" ? <small>{t("workflow.viggleEstimatedWait", { time: formatElapsedTime(data.viggleImageEstimatedWaitSeconds * 1000) })} · {t("workflow.viggleEstimatedFinish", { time: new Date(Date.now() + data.viggleImageEstimatedWaitSeconds * 1000).toLocaleTimeString() })}</small> : null}
          {data.viggleImageJobId ? <code className="workflow-viggle-job-id">{t("workflow.viggleJobId")}: {data.viggleImageJobId}</code> : null}
          {phase === "preparing" && !data.viggleImageJobId ? <button className="workflow-viggle-cancel-preparation" type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
            event.stopPropagation();
            taskNodeActions?.stopViggleImageGeneration?.(id);
          }}>{t("workflow.viggleCancelPreparation")}</button> : null}
          {phase === "preparing" && !data.viggleImageJobId ? <small>{t("workflow.viggleAutoCancelNote")}</small> : null}
        </section> : <div className="workflow-viggle-cost-estimate"><Icon name="stack" size={16} /><span>{t("workflow.viggleCostEstimate", { credits: estimatedCost })}</span></div>}
        {data.viggleImageJobId ? <code>{t("workflow.viggleJobId")}: {data.viggleImageJobId}</code> : null}
        {data.viggleImageError ? <small className="workflow-error">{t(`workflow.viggleSwapDemoError.${data.viggleImageError}` as "workflow.viggleSwapDemoError.request-failed")}</small> : null}
        {records.length ? (
          <details className="workflow-viggle-image-records">
            <summary>{t("workflow.viggleImageRunRecords", { count: records.length })}</summary>
            {records.slice().reverse().map((record) => (
              <details key={record.runId}>
                <summary>{record.jobId || record.runId} · {t(record.status === "ready" ? "workflow.viggleImageCompleted" : record.status === "cancelled" ? "workflow.viggleTraceStatus.cancelled" : record.status === "failed" ? "workflow.viggleImageFailed" : "workflow.viggleRunning")}</summary>
                <pre>{JSON.stringify({ prompt: record.generationSnapshot?.prompt, request: record.request, responses: record.responses, error: record.error }, null, 2)}</pre>
              </details>
            ))}
          </details>
        ) : null}
        <small className="workflow-viggle-image-model">{t("workflow.viggleImageModelLabel")}</small>
      </div>
    </NodeShell>
  );
}

function ViggleSwapDemoNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const sources = useConnectedSourcesByHandle(id);
  const getSource = (handleId: string): ScatterNode | undefined => sources.get(handleId);
  const triPrompt = getSource("tri-view-prompt");
  const photo = getSource("person-photo");
  const keyframePrompt = getSource("keyframe-prompt");
  const sourceVideo = getSource("source-video");
  const triPromptText = promptTextOf(triPrompt);
  const keyframePromptText = promptTextOf(keyframePrompt);
  const inputs = [
    { handle: "tri-view-prompt", label: t("workflow.viggleSwapDemoInput.three-view-prompt"), value: triPromptText.slice(0, 54) },
    { handle: "person-photo", label: t("workflow.viggleSwapDemoInput.person-photo"), value: photo?.data.attachments.find((item) => item.kind === "image")?.originalName || "" },
    { handle: "keyframe-prompt", label: t("workflow.viggleSwapDemoInput.keyframe-prompt"), value: keyframePromptText.slice(0, 54) },
    { handle: "source-video", label: t("workflow.viggleSwapDemoInput.source-video"), value: sourceVideo?.data.attachments.find((item) => item.kind === "video")?.originalName || "" }
  ];
  const stage = data.viggleSwapDemoStage || "three-view";
  const stageIndex = Math.max(0, viggleSwapDemoStages.indexOf(stage));
  const running = data.viggleSwapDemoStatus === "running";
  const readyInputs = Boolean(triPromptText && keyframePromptText
    && photo?.data.attachments.some((item) => item.kind === "image")
    && sourceVideo?.data.attachments.some((item) => item.kind === "video"));
  const phaseLabel = data.viggleSwapDemoPhase
    ? t(`workflow.viggleSwapDemoPhase.${data.viggleSwapDemoPhase}` as "workflow.viggleSwapDemoPhase.preparing")
    : "";
  const stageLabel = t(`workflow.viggleSwapDemoStage.${stage}` as "workflow.viggleSwapDemoStage.three-view");
  const runLabel = data.viggleSwapDemoStatus === "stopped"
    ? t("workflow.viggleSwapDemoResume")
    : data.viggleSwapDemoStatus === "idle" || data.viggleSwapDemoStatus === "error"
      ? t("workflow.viggleSwapDemoStart", { stage: stageLabel })
      : t("workflow.viggleSwapDemoContinue", { stage: stageLabel });
  const status = running
    ? `${phaseLabel || t("workflow.viggleSwapDemoRunning")} · ${stageLabel}`
    : data.viggleSwapDemoStatus === "completed" ? t("workflow.viggleSwapDemoCompleted")
      : data.viggleSwapDemoStatus === "stopped" ? t("workflow.viggleSwapDemoStopped")
        : data.viggleSwapDemoStatus === "review" ? t("workflow.viggleSwapDemoReview")
          : data.viggleSwapDemoStatus === "error" ? t("workflow.viggleSwapDemoFailed") : t("workflow.viggleSwapDemoReady");
  const videoDuration = sourceVideo?.data.attachments.find((item) => item.kind === "video")?.durationMs;
  const mode = data.viggleSwapDemoEnhanceMode || "normal";
  const rate = mode === "normal" ? 1 : mode === "agent" ? 10 : 5;
  const estimatedCredits = typeof videoDuration === "number" ? Math.max(1, Math.ceil(videoDuration / 1000)) * rate : undefined;
  const records = data.viggleSwapDemoRecords || [];

  return (
    <NodeShell id={id} data={data} selected={selected} icon="video" status={status} onRun={() => void taskNodeActions?.runViggleSwapDemo?.(id)} runDisabled={running || !readyInputs || data.viggleSwapDemoStatus === "completed"} runLabel={runLabel} hideDefaultInput>
      <div className="workflow-swap-demo-content nodrag">
        <section className="workflow-swap-demo-inputs" aria-label={t("workflow.viggleSwapDemoInputs")}>
          {inputs.map((item) => (
            <div className={`workflow-swap-demo-input ${item.value ? "is-connected" : "is-missing"}`} key={item.handle}>
              <Handle type="target" position={Position.Left} id={item.handle} className="node-handle workflow-swap-demo-input-handle" style={{ left: -24, top: "50%", transform: "translate(-50%, -50%)" }}>
                {sources.get(item.handle)
                  ? <span className="node-edge-cap" aria-hidden="true" />
                  : <button className="node-connect-button" type="button" aria-label={item.label} onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => {
                    event.stopPropagation();
                    taskNodeActions?.createConnectedNode(id, "left", item.handle);
                  }}><Icon name="plus-lg" size={16} /></button>}
              </Handle>
              <span>{item.label}</span>
              <strong title={item.value || t("workflow.viggleSwapDemoMissing")}>{item.value || t("workflow.viggleSwapDemoMissing")}</strong>
            </div>
          ))}
        </section>
        <section className="workflow-swap-demo-current">
          <div className="workflow-swap-demo-stepline">
            <span>{t("workflow.viggleSwapDemoStep", { current: stageIndex + 1, total: 4 })}</span>
            {typeof data.viggleSwapDemoPercent === "number" ? <span>{Math.round(data.viggleSwapDemoPercent)}%</span> : null}
          </div>
          <strong>{stageLabel}</strong>
          {data.viggleSwapDemoJobId ? <code>{t("workflow.viggleJobId")}: {data.viggleSwapDemoJobId}</code> : null}
          {stage === "animate" && estimatedCredits ? <small>{t("workflow.viggleSwapDemoCost", { credits: estimatedCredits })}</small> : null}
          {stage === "three-view" || stage === "replaced-frame" ? <small>{t("workflow.viggleSwapDemoImageCost")}</small> : null}
          {stage === "source-frame" ? <small>{t("workflow.viggleSwapDemoLocalCost")}</small> : null}
          {stage === "animate" ? (
            <>
              <label className="workflow-swap-demo-mode">
                <span>{t("workflow.viggleEnhanceMode")}</span>
                <select className="nodrag" value={mode} disabled={running} onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleSwapDemoEnhanceMode: event.currentTarget.value as "normal" | "planner" | "agent" })}>
                  <option value="normal">{t("workflow.viggleEnhanceNormal")} · {t("workflow.viggleEnhanceNormalHint")}</option>
                  <option value="planner">{t("workflow.viggleEnhancePlanner")} · {t("workflow.viggleEnhancePlannerHint")}</option>
                  <option value="agent">{t("workflow.viggleEnhanceAgent")} · {t("workflow.viggleEnhanceAgentHint")}</option>
                </select>
              </label>
              <label className="workflow-swap-demo-animate-prompt">
                <span>{t("workflow.viggleSwapDemoAnimatePrompt")}</span>
                <textarea
                  className="nodrag"
                  rows={3}
                  value={data.viggleSwapDemoAnimatePrompt || ""}
                  disabled={running}
                  placeholder={t("workflow.viggleSwapDemoAnimatePromptPlaceholder")}
                  onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleSwapDemoAnimatePrompt: event.currentTarget.value })}
                />
                <small>{t("workflow.viggleSwapDemoAnimatePromptHint")}</small>
              </label>
            </>
          ) : null}
          {data.viggleSwapDemoStopRequested ? <small className="workflow-swap-demo-stop-note">{t("workflow.viggleSwapDemoStopAfterCurrent")}</small> : null}
          {data.viggleSwapDemoError ? <small className="workflow-error">{t(`workflow.viggleSwapDemoError.${data.viggleSwapDemoError}` as "workflow.viggleSwapDemoError.request-failed")}</small> : null}
        </section>
        {records.length ? (
          <details className="workflow-swap-demo-records">
            <summary>{t("workflow.viggleSwapDemoRecords", { count: records.length })}</summary>
            {records.slice().reverse().map((record, index) => (
              <details key={`${record.createdAt}-${index}`}>
                <summary>{t(`workflow.viggleSwapDemoStage.${record.stage}` as "workflow.viggleSwapDemoStage.three-view")} · {record.jobId || t("workflow.viggleSwapDemoLocal")}</summary>
                <pre>{JSON.stringify({ prompt: record.prompt, request: record.request, response: record.response, error: record.error }, null, 2)}</pre>
              </details>
            ))}
          </details>
        ) : null}
        {data.viggleSwapDemoStatus !== "completed" ? (
          <button className="workflow-swap-demo-stop" type="button" disabled={data.viggleSwapDemoStatus === "stopped" && !running} onClick={() => taskNodeActions?.stopViggleSwapDemo?.(id)}>
            {running ? t("workflow.viggleSwapDemoStopAfterCurrentButton") : t("workflow.viggleSwapDemoStop")}
          </button>
        ) : null}
        <p className="workflow-swap-demo-notice">{t("workflow.viggleSwapDemoCancelLimit")}</p>
      </div>
    </NodeShell>
  );
}

function ViggleSwapDemo2Node({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const sources = useConnectedSourcesByHandle(id);
  const frameNode = sources.get("replaced-frame");
  const videoNode = sources.get("source-video");
  const frame = frameNode?.data.attachments.find((attachment) => attachment.kind === "image");
  const video = videoNode?.data.attachments.find((attachment) => attachment.kind === "video");
  const running = data.viggleSwapDemo2Status === "running";
  const readyInputs = Boolean(frame && video);
  const mode = data.viggleSwapDemo2EnhanceMode || "normal";
  const phaseLabel = data.viggleSwapDemo2Phase
    ? t(`workflow.viggleSwapDemoPhase.${data.viggleSwapDemo2Phase}` as "workflow.viggleSwapDemoPhase.preparing")
    : "";
  const status = running
    ? `${phaseLabel || t("workflow.viggleSwapDemo2Running")}`
    : data.viggleSwapDemo2Status === "completed" ? t("workflow.viggleSwapDemo2Completed")
      : data.viggleSwapDemo2Status === "error" ? t("workflow.viggleSwapDemo2Failed")
        : !readyInputs ? t("workflow.viggleSwapDemo2InputsPending") : t("workflow.viggleSwapDemo2Ready");
  const inputs = [
    { handle: "replaced-frame", label: t("workflow.viggleSwapDemo2Input.frame"), node: frameNode, attachment: frame },
    { handle: "source-video", label: t("workflow.viggleSwapDemo2Input.video"), node: videoNode, attachment: video }
  ];

  return (
    <NodeShell id={id} data={data} selected={selected} icon="video" status={status} onRun={() => void taskNodeActions?.runViggleSwapDemo2?.(id)} runDisabled={running || !readyInputs} runLabel={t("workflow.viggleSwapDemo2Run")} hideDefaultInput>
      <div className="workflow-swap-demo-content nodrag">
        <section className="workflow-swap-demo-inputs" aria-label={t("workflow.viggleSwapDemo2Inputs")}>
          {inputs.map((item) => (
            <div className={`workflow-swap-demo-input ${item.attachment ? "is-connected" : "is-missing"}`} key={item.handle}>
              <Handle type="target" position={Position.Left} id={item.handle} className="node-handle workflow-swap-demo-input-handle" style={{ left: -24, top: "50%", transform: "translate(-50%, -50%)" }}>
                {item.node
                  ? <span className="node-edge-cap" aria-hidden="true" />
                  : <button className="node-connect-button" type="button" aria-label={item.label} onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => {
                    event.stopPropagation();
                    taskNodeActions?.createConnectedNode(id, "left", item.handle);
                  }}><Icon name="plus-lg" size={16} /></button>}
              </Handle>
              <span>{item.label}</span>
              <ConnectedMediaCard attachment={item.attachment} label={item.attachment ? item.label : t("workflow.viggleSwapDemo2InputsPending")} />
            </div>
          ))}
        </section>
        <section className="workflow-swap-demo-current">
          <strong>{t("workflow.viggleSwapDemo2DirectAction")}</strong>
          <small>{t("workflow.viggleSwapDemo2DirectHelp")}</small>
          <label className="workflow-swap-demo-animate-prompt">
            <span>{t("workflow.viggleSwapDemo2Prompt")}</span>
            <textarea
              className="nodrag"
              rows={3}
              value={data.viggleSwapDemo2Prompt || ""}
              disabled={running}
              placeholder={t("workflow.viggleSwapDemo2PromptPlaceholder")}
              onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleSwapDemo2Prompt: event.currentTarget.value })}
            />
            <small>{t("workflow.viggleSwapDemo2PromptHint")}</small>
          </label>
          {data.viggleSwapDemo2JobId ? <code>{t("workflow.viggleJobId")}: {data.viggleSwapDemo2JobId}</code> : null}
          <label className="workflow-swap-demo-mode">
            <span>{t("workflow.viggleEnhanceMode")}</span>
            <select className="nodrag" value={mode} disabled={running} onChange={(event) => taskNodeActions?.updateNodeData(id, { viggleSwapDemo2EnhanceMode: event.currentTarget.value as "normal" | "planner" | "agent" })}>
              <option value="normal">{t("workflow.viggleEnhanceNormal")} · {t("workflow.viggleEnhanceNormalHint")}</option>
              <option value="planner">{t("workflow.viggleEnhancePlanner")} · {t("workflow.viggleEnhancePlannerHint")}</option>
              <option value="agent">{t("workflow.viggleEnhanceAgent")} · {t("workflow.viggleEnhanceAgentHint")}</option>
            </select>
          </label>
          {data.viggleSwapDemo2Error ? <small className="workflow-error">{t(`workflow.viggleSwapDemoError.${data.viggleSwapDemo2Error}` as "workflow.viggleSwapDemoError.request-failed")}</small> : null}
        </section>
        {data.viggleSwapDemo2RequestSnapshot || data.viggleSwapDemo2ResponseSnapshot ? (
          <details className="workflow-swap-demo-records">
            <summary>{t("workflow.viggleSwapDemo2RequestResponse")}</summary>
            <pre>{JSON.stringify({ request: data.viggleSwapDemo2RequestSnapshot, response: data.viggleSwapDemo2ResponseSnapshot }, null, 2)}</pre>
          </details>
        ) : null}
        <p className="workflow-swap-demo-notice">{t("workflow.viggleSwapDemoCancelLimit")}</p>
      </div>
    </NodeShell>
  );
}

function MultitrackEditorNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const sources = useConnectedSourceNodes(id, false);
  const mediaCount = new Set([
    ...(data.attachments || []),
    ...sources.flatMap((source) => source.data.attachments || [])
  ].filter((attachment) => attachment.kind === "video" || attachment.kind === "audio").map((attachment) => attachment.id)).size;
  const status = data.timelineStatus === "exporting"
    ? `${t("workflow.timelineExporting")} ${data.timelineProgress || 0}%`
    : data.timelineStatus === "completed" ? t("workflow.timelineExportComplete")
      : data.timelineStatus === "error" ? data.timelineError || t("workflow.timelineExportFailed") : undefined;
  return (
    <NodeShell id={id} data={data} selected={selected} icon="video" status={status}>
      <div className="workflow-node-standard-content multitrack-editor-node-content nodrag">
        <div className="multitrack-editor-node-summary">
          <span>{t("workflow.timelineTracks")}</span>
          <strong>V1 · V2 · A1 · A2 · T1</strong>
          <small>{t("workflow.timelineMediaCount", { count: mediaCount })}</small>
        </div>
        <button className="multitrack-editor-node-open" type="button" onClick={() => taskNodeActions?.openTimelineEditor?.(id)}>
          {t("workflow.timelineOpenEditor")}
        </button>
      </div>
    </NodeShell>
  );
}

function DirectorDeskNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const scene = data.directorScene;
  const characterCount = scene?.characters.length ?? 0;
  const cameraCount = scene?.cameras.length ?? 0;
  const frameCount = scene?.storyboardFrames.length ?? 0;
  return (
    <NodeShell id={id} data={data} selected={selected} icon="video">
      <div className="workflow-node-standard-content multitrack-editor-node-content nodrag">
        <div className="multitrack-editor-node-summary">
          <span>{t("workflow.directorDeskCharacters", { count: characterCount })}</span>
          <strong>{t("workflow.directorDeskCameras", { count: cameraCount })}</strong>
          <small>{t("directorDesk.storyboardCount", { count: frameCount })}</small>
        </div>
        <button className="multitrack-editor-node-open" type="button" onClick={() => taskNodeActions?.openDirectorDesk?.(id)}>
          {t("workflow.openDirectorDesk")}
        </button>
      </div>
    </NodeShell>
  );
}

function WorkflowNodeComponent(props: Props): ReactElement {
  const kind = props.data.nodeKind || "task";
  if (kind === "audio-reference") return <AudioReferenceNode {...props} />;
  if (isMediaKind(kind)) return <MediaNode {...props} />;
  if (kind === "replication-analysis" || kind === "replication-comparison") return <ReplicationWorkflowNode {...props} />;
  if (kind === "replication-section") return <ReplicationSectionNode {...props} />;
  if (kind === "replication-scope") return <ReplicationScopeNode {...props} />;
  if (kind === "model-call") return <ModelCallNode {...props} />;
  if (kind === "text-output") return <ModelCallOutputNode {...props} />;
  if (kind === "reference-binding") return <ReferenceBindingNode {...props} />;
  if (kind === "role-binding") return <RoleBindingNode {...props} />;
  if (kind === "depth-conversion") return <DepthConversionNode {...props} />;
  if (kind === "video-frame-extract") return <VideoFrameExtractionNode {...props} />;
  if (kind === "audio-extract") return <AudioExtractionNode {...props} />;
  if (kind === "video-processing") return <VideoProcessingNode {...props} />;
  if (kind === "video-first-frame-replace") return <VideoFirstFrameReplaceNode {...props} />;
  if (kind === "image-generation" || kind === "video-generation" || kind === "audio-generation") return <XyqGenNode {...props} genKind={kind} />;
  if (isPixverseGenerationKind(kind)) return <PixverseGenerationNode {...props} />;
  if (kind === "viggle-remake") return <ViggleRemakeNode {...props} />;
  if (kind === "viggle-image-generation") return <ViggleImageGenerationNode {...props} />;
  if (kind === "viggle-swap-demo") return <ViggleSwapDemoNode {...props} />;
  if (kind === "viggle-swap-demo2") return <ViggleSwapDemo2Node {...props} />;
  if (kind === "multitrack-editor") return <MultitrackEditorNode {...props} />;
  if (kind === "text-note") return <XyqTextNode {...props} />;
  if (kind === "director-desk") return <DirectorDeskNode {...props} />;
  return <MediaNode {...props} />;
}

export const WorkflowNode = memo(WorkflowNodeComponent);
