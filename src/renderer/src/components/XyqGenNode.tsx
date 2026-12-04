import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import type {
  PixverseCapabilityValue,
  PixverseCreateCapabilities,
  PixverseCreateMode,
  ScatterNode,
  ScatterNodeData,
  TaskReferenceAssignment
} from "../../../shared/types";
import { mediaKindOf } from "../domain/referenceAssignments";
import { useI18n } from "../lib/i18n";
import type { TranslationKey } from "../lib/translations";
import { useScatterStore } from "../store/scatterStore";
import { taskNodeActions } from "./nodeRuntimeActions";
import { Icon } from "./ui/icon";
import { NodeShell } from "./WorkflowNode";

export type XyqGenKind = "image-generation" | "video-generation" | "audio-generation";

type Props = { id: string; data: ScatterNodeData; selected?: boolean };

const FALLBACK_ASPECT_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const FALLBACK_QUALITIES = ["720p", "1080p"];
const FALLBACK_DURATIONS = [5, 8];
const AUDIO_DURATIONS = [5, 10, 15, 30, 60];

const STYLE_OPTIONS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: "auto", labelKey: "xyqGen.styleAuto" },
  { value: "realistic", labelKey: "xyqGen.styleRealistic" },
  { value: "illustration", labelKey: "xyqGen.styleIllustration" },
  { value: "anime", labelKey: "xyqGen.styleAnime" },
  { value: "cinematic", labelKey: "xyqGen.styleCinematic" }
];

function aliasNumber(alias: string): number {
  const match = alias.match(/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

function nextFreeNumber(used: Set<number>): number {
  let next = 1;
  while (used.has(next)) next += 1;
  return next;
}

/**
 * Connected image/video material nodes for a node, in reference order.
 * App's normalizeReferenceNodes only auto-creates referenceAssignments for the
 * legacy generation kinds, so these nodes bootstrap their own assignments here
 * (same @图N / @视频N numbering) instead of relying on App.tsx.
 */
export function useLocalReferenceMedia(nodeId: string): Array<{ node: ScatterNode; assignment: TaskReferenceAssignment }> {
  const referenceAssignments = useScatterStore((state) => state.nodes.find((item) => item.id === nodeId)?.data.referenceAssignments || {});
  const connected = useScatterStore(useShallow((state) => state.edges
    .filter((edge) => edge.target === nodeId && !edge.targetHandle)
    .map((edge) => state.nodes.find((node) => node.id === edge.source))
    .filter((node): node is ScatterNode => Boolean(node
      && (node.data.nodeKind === "image-reference" || node.data.nodeKind === "video-reference"
        || (node.data.nodeKind === "media-reference" && (mediaKindOf(node) === "image" || mediaKindOf(node) === "video")))))));

  useEffect(() => {
    const state = useScatterStore.getState();
    const node = state.nodes.find((item) => item.id === nodeId);
    if (!node) return;
    const existing = node.data.referenceAssignments || {};
    const connectedIds = new Set(connected.map((item) => item.id));
    let changed = false;
    const next: Record<string, TaskReferenceAssignment> = {};
    for (const [key, value] of Object.entries(existing)) {
      if (connectedIds.has(key)) next[key] = value;
      else changed = true;
    }
    const usedImage = new Set(Object.values(next)
      .filter((item) => item.kind === "image" && !item.analysisOnly)
      .map((item) => aliasNumber(item.alias))
      .filter((item) => item > 0));
    const usedVideo = new Set(Object.values(next)
      .filter((item) => item.kind === "video" && !item.analysisOnly)
      .map((item) => aliasNumber(item.alias))
      .filter((item) => item > 0));
    for (const media of connected) {
      if (next[media.id]) continue;
      const kind = mediaKindOf(media) === "video" ? "video" as const : "image" as const;
      const used = kind === "video" ? usedVideo : usedImage;
      const number = nextFreeNumber(used);
      used.add(number);
      next[media.id] = {
        kind,
        alias: kind === "video" ? `@视频${number}` : `@图${number}`,
        purpose: "",
        order: Object.keys(next).length
      };
      changed = true;
    }
    if (changed) taskNodeActions?.updateNodeData(nodeId, { referenceAssignments: next });
  }, [connected, nodeId]);

  const sorted = [...connected]
    .map((node, index) => ({ node, order: referenceAssignments[node.id]?.order ?? index }))
    .sort((a, b) => a.order - b.order);
  return sorted.map(({ node }, index) => ({
    node,
    assignment: referenceAssignments[node.id] ?? {
      kind: mediaKindOf(node) === "video" ? "video" as const : "image" as const,
      alias: mediaKindOf(node) === "video" ? "@视频?" : "@图?",
      purpose: "",
      order: index
    }
  }));
}

/** IME-safe local draft: store updates never commit raw pinyin mid-composition. */
export function useImeDraft(value: string, onCommit: (next: string) => void): {
  draft: string;
  onChange: (next: string) => void;
  onCompositionStart: () => void;
  onCompositionEnd: () => void;
  onFocus: () => void;
  onBlur: () => void;
} {
  const [draft, setDraft] = useState(value);
  const composingRef = useRef(false);
  const focusedRef = useRef(false);
  const draftRef = useRef(value);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (focusedRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  return {
    draft,
    onChange: (next: string) => {
      draftRef.current = next;
      setDraft(next);
      if (!composingRef.current) onCommit(next);
    },
    onCompositionStart: () => { composingRef.current = true; },
    onCompositionEnd: () => {
      composingRef.current = false;
      if (draftRef.current !== valueRef.current) onCommit(draftRef.current);
    },
    onFocus: () => { focusedRef.current = true; },
    onBlur: () => {
      focusedRef.current = false;
      if (draftRef.current !== valueRef.current) onCommit(draftRef.current);
    }
  };
}

function usePixverseCapabilities(createMode: PixverseCreateMode | null): {
  capabilities: PixverseCreateCapabilities | null;
  loading: boolean;
  failed: boolean;
} {
  const [capabilities, setCapabilities] = useState<PixverseCreateCapabilities | null>(null);
  const [loading, setLoading] = useState(createMode !== null);
  const [failed, setFailed] = useState(false);
  const setImageDefaultModel = useScatterStore((state) => state.setPixverseImageCliDefaultModel);

  useEffect(() => {
    if (!createMode) return;
    let current = true;
    setLoading(true);
    setFailed(false);
    setCapabilities(null);
    void window.scatter.getPixverseCapabilities(createMode).then((result) => {
      if (!current) return;
      if (!result.capabilities) {
        setFailed(true);
        return;
      }
      setCapabilities(result.capabilities);
      if (createMode === "image") setImageDefaultModel(result.capabilities.defaultModel);
    }).catch(() => {
      if (current) setFailed(true);
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [createMode, setImageDefaultModel]);

  return { capabilities, loading, failed };
}

function enumOptions(spec: { enum?: PixverseCapabilityValue[] } | undefined, fallback: Array<string | number>): string[] {
  if (spec?.enum?.length) return spec.enum.map((value) => String(value));
  return fallback.map((value) => String(value));
}

function XyqGenNodeComponent({ id, data, selected, genKind }: Props & { genKind: XyqGenKind }): ReactElement {
  const { t } = useI18n();
  const isImage = genKind === "image-generation";
  const isVideo = genKind === "video-generation";
  const isAudio = genKind === "audio-generation";
  const createMode: PixverseCreateMode | null = isAudio ? null : isImage ? "image" : "video";
  const { capabilities, loading, failed } = usePixverseCapabilities(createMode);
  const hiddenModels = useScatterStore((state) => state.pixverseHiddenModels);
  const imageDefaultModel = useScatterStore((state) => state.pixverseImageDefaultModel);
  const imageDefaultReady = useScatterStore((state) => state.pixverseImageDefaultModelReady);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [audioNotice, setAudioNotice] = useState(false);

  const connectedMedia = useLocalReferenceMedia(id);
  const hasConnectedAudio = useScatterStore((state) => state.edges
    .filter((edge) => edge.target === id && !edge.targetHandle)
    .some((edge) => {
      const source = state.nodes.find((node) => node.id === edge.source);
      return Boolean(source && mediaKindOf(source) === "audio");
    }));
  const hasConnectedVideoOrAudio = hasConnectedAudio || connectedMedia.some(({ node }) => mediaKindOf(node) === "video");

  // New nodes are created without PixVerse fields (defaults live in
  // createWorkflowNode, owned by App); initialise them lazily from the CLI
  // capabilities, mirroring PixverseGenerationNode.
  useEffect(() => {
    if (isAudio) return;
    const current = useScatterStore.getState().nodes.find((item) => item.id === id);
    if (!current || current.data.pixverseMode !== undefined) return;
    taskNodeActions?.updateNodeData(id, {
      pixverseMode: isImage ? "image" : "video",
      pixverseVideoMethod: "create",
      pixverseSettings: {},
      pixverseStatus: "idle"
    });
  }, [id, isAudio, isImage]);

  // Video nodes follow the connected media: a wired video/audio reference
  // means reference mode, otherwise plain creation (same rule as the legacy
  // PixVerse node and App's runPixverseGeneration).
  useEffect(() => {
    if (!isVideo) return;
    const current = useScatterStore.getState().nodes.find((item) => item.id === id);
    if (!current) return;
    const desired = hasConnectedVideoOrAudio ? "reference" : "create";
    if (current.data.pixverseVideoMethod !== desired) {
      taskNodeActions?.updateNodeData(id, { pixverseVideoMethod: desired, pixverseStatus: "idle", pixverseError: undefined });
    }
  }, [hasConnectedVideoOrAudio, id, isVideo]);

  // Follow the CLI default model until the user picks a custom one.
  useEffect(() => {
    if (isAudio || !capabilities) return;
    if (!imageDefaultReady && createMode === "image") return;
    const state = useScatterStore.getState();
    const currentNode = state.nodes.find((item) => item.id === id);
    if (!currentNode) return;
    const currentModel = currentNode.data.pixverseModel;
    const currentSource = currentNode.data.pixverseModelSource;
    const followsDefault = currentSource === "default"
      || (currentSource !== "custom" && (!currentModel || currentModel === capabilities.defaultModel));
    if (!followsDefault) return;
    const preferredExists = capabilities.models.some((item) => item.id === imageDefaultModel);
    const defaultModel = createMode === "image" && preferredExists ? imageDefaultModel : capabilities.defaultModel;
    if (currentModel === defaultModel) return;
    state.replaceCanvasLive({
      nodes: state.nodes.map((item) => item.id === id
        ? { ...item, data: { ...item.data, pixverseModel: defaultModel, pixverseModelSource: "default", ...(currentModel !== defaultModel ? { pixverseSettings: {} } : {}) } }
        : item)
    });
  }, [capabilities, createMode, id, imageDefaultModel, imageDefaultReady, isAudio]);

  const prompt = useImeDraft(data.body, (next) => taskNodeActions?.updateNodeData(id, { body: next }));
  const settings = (data.pixverseSettings || {}) as Record<string, PixverseCapabilityValue>;
  const modelOptions = (capabilities?.models || [])
    .filter((model) => !hiddenModels.includes(model.id))
    .map((model) => ({ value: model.id, label: model.displayName }));
  const followingDefault = data.pixverseModelSource === "default"
    || (data.pixverseModelSource !== "custom" && (!data.pixverseModel || data.pixverseModel === capabilities?.defaultModel));
  const preferredExists = Boolean(capabilities?.models.some((model) => model.id === imageDefaultModel));
  const effectiveDefaultModel = isImage && imageDefaultReady && preferredExists ? imageDefaultModel : capabilities?.defaultModel || "";
  const modelId = followingDefault ? effectiveDefaultModel : data.pixverseModel || capabilities?.defaultModel || "";
  const selectedModel = capabilities?.models.find((model) => model.id === modelId);
  const parameterSpecs: Record<string, { enum?: PixverseCapabilityValue[]; supported?: boolean; default?: PixverseCapabilityValue }> = {};
  if (capabilities) {
    for (const [name, spec] of Object.entries({ ...capabilities.parameters, ...(selectedModel?.parameters || {}) })) {
      parameterSpecs[name] = { ...(capabilities.parameters[name] || {}), ...spec };
    }
  }
  const aspectRatioOptions = enumOptions(parameterSpecs.aspect_ratio, FALLBACK_ASPECT_RATIOS);
  const qualityOptions = enumOptions(parameterSpecs.quality, FALLBACK_QUALITIES);
  const durationOptions = enumOptions(parameterSpecs.duration, FALLBACK_DURATIONS);
  const aspectRatio = String(settings.aspect_ratio ?? parameterSpecs.aspect_ratio?.default ?? "16:9");
  const quality = String(settings.quality ?? parameterSpecs.quality?.default ?? qualityOptions[0] ?? "720p");
  const duration = String(settings.duration ?? parameterSpecs.duration?.default ?? durationOptions[0] ?? "5");
  const style = data.genStyle || "auto";

  const changeSetting = (name: string, value: PixverseCapabilityValue): void => {
    taskNodeActions?.updateNodeData(id, {
      pixverseSettings: { ...(data.pixverseSettings || {}), [name]: value },
      pixverseStatus: "idle",
      pixverseError: undefined
    });
  };
  const changeModel = (value: string): void => {
    taskNodeActions?.updateNodeData(id, {
      pixverseModel: value,
      pixverseModelSource: "custom",
      pixverseSettings: {},
      pixverseStatus: "idle",
      pixverseError: undefined
    });
  };

  const firstAttachment = isImage
    ? data.attachments.find((item) => item.kind === "image")
    : isVideo
      ? data.attachments.find((item) => item.kind === "video")
      : data.attachments.find((item) => item.kind === "audio");
  const running = !isAudio && data.pixverseStatus === "running";
  const status = isAudio
    ? audioNotice ? t("xyqGen.audioNotConnected") : undefined
    : running ? t("workflow.pixverseRunning")
      : data.pixverseStatus === "completed" ? t("workflow.pixverseCompletedShort")
        : data.pixverseStatus === "error" ? t("xyqGen.runFailed") : undefined;
  const canRun = isAudio || (Boolean(capabilities && modelId && prompt.draft.trim()) && !running);
  const tryItems: TranslationKey[] = isImage
    ? ["xyqGen.tryImageTextToImage", "xyqGen.tryImageToImage", "xyqGen.tryImageRepaint"]
    : isVideo
      ? ["xyqGen.tryVideoImageToVideo", "xyqGen.tryVideoFirstLastFrame", "xyqGen.tryVideoReference"]
      : ["xyqGen.tryAudioSfx", "xyqGen.tryAudioVoiceover", "xyqGen.tryAudioMusic"];
  const promptPlaceholder = isImage
    ? t("xyqGen.promptPlaceholder")
    : isVideo ? t("xyqGen.videoPromptPlaceholder") : t("xyqGen.audioPromptPlaceholder");

  const openUpload = (): void => {
    if (taskNodeActions?.openMediaPickerForNode) taskNodeActions.openMediaPickerForNode(id);
    else void taskNodeActions?.chooseFilesForNode(id);
  };
  const openLibrary = (): void => {
    if (taskNodeActions?.openMediaPickerForNode) taskNodeActions.openMediaPickerForNode(id);
    else void taskNodeActions?.chooseFilesForNode(id);
  };

  return (
    <NodeShell
      id={id}
      data={data}
      selected={selected}
      icon={isImage ? "image-square, picture, library.svg" : isVideo ? "video" : "voice-5-bars, soundwave.svg"}
      status={status}
      isRunning={running}
      onRun={isAudio ? () => setAudioNotice(true) : () => void taskNodeActions?.runPixverseGeneration?.(id)}
      runDisabled={isAudio ? false : !canRun}
      runLabel={isAudio ? t("xyqGen.audioRun") : t("workflow.pixverseRun")}
    >
      <div className="xyq-gen-node nodrag">
        <div className={`xyq-gen-card ${isAudio ? "is-audio" : ""}`}>
          {firstAttachment ? (
            <div className="xyq-gen-media">
              {firstAttachment.kind === "image" ? <img src={firstAttachment.fileUrl} alt={firstAttachment.originalName} /> : null}
              {firstAttachment.kind === "video" ? <video src={firstAttachment.fileUrl} muted playsInline preload="metadata" /> : null}
              {firstAttachment.kind === "audio" ? <audio src={firstAttachment.fileUrl} controls preload="metadata" /> : null}
              <div className="xyq-gen-media-actions">
                <button type="button" onClick={openUpload}>{t("xyqGen.replaceMedia")}</button>
                <button type="button" onClick={() => taskNodeActions?.removeAttachment(id, firstAttachment.id)}>{t("xyqGen.removeMedia")}</button>
              </div>
              <span className="xyq-gen-media-name" title={firstAttachment.originalName}>{firstAttachment.originalName}</span>
            </div>
          ) : (
            <div className="xyq-gen-empty">
              <div className="xyq-gen-empty-actions">
                <button type="button" className="xyq-gen-empty-button" onClick={() => void taskNodeActions?.chooseFilesForNode(id)}>
                  <Icon name="upload-documents" size={18} />
                  <span>{t("xyqGen.upload")}</span>
                </button>
                <button type="button" className="xyq-gen-empty-button" onClick={openLibrary}>
                  <Icon name="image-square, picture, library.svg" size={18} />
                  <span>{t("xyqGen.library")}</span>
                </button>
              </div>
              <div className="xyq-gen-try">
                <span>{t("xyqGen.tryTitle")}</span>
                {tryItems.map((key) => (
                  <button key={key} type="button" onClick={() => promptRef.current?.focus()}>{t(key)}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        <textarea
          ref={promptRef as RefObject<HTMLTextAreaElement>}
          className="xyq-gen-prompt nodrag"
          rows={3}
          value={prompt.draft}
          placeholder={promptPlaceholder}
          disabled={running}
          onChange={(event) => prompt.onChange(event.currentTarget.value)}
          onCompositionStart={prompt.onCompositionStart}
          onCompositionEnd={prompt.onCompositionEnd}
          onFocus={prompt.onFocus}
          onBlur={prompt.onBlur}
        />

        {connectedMedia.length ? (
          <div className="xyq-gen-references" role="status">
            <span>{t("xyqGen.references")}</span>
            {connectedMedia.map(({ node, assignment }) => (
              <span className="xyq-gen-reference-chip" key={node.id} title={node.data.title}>
                {assignment.alias} · {node.data.attachments[0]?.originalName || node.data.title}
              </span>
            ))}
          </div>
        ) : null}

        {isAudio ? (
          <div className="xyq-gen-params">
            <label className="xyq-gen-param">
              <span>{t("xyqGen.model")}</span>
              <select
                className="nodrag"
                value={data.genAudioModel || ""}
                onChange={(event) => taskNodeActions?.updateNodeData(id, { genAudioModel: event.currentTarget.value || undefined })}
              >
                <option value="">{t("xyqGen.audioNotConnected")}</option>
              </select>
            </label>
            <label className="xyq-gen-param">
              <span>{t("xyqGen.duration")}</span>
              <select
                className="nodrag"
                value={String(data.genAudioDuration ?? 15)}
                onChange={(event) => taskNodeActions?.updateNodeData(id, { genAudioDuration: Number(event.currentTarget.value) })}
              >
                {AUDIO_DURATIONS.map((seconds) => (
                  <option key={seconds} value={seconds}>{t("xyqGen.durationSeconds", { seconds })}</option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="xyq-gen-params">
            <label className="xyq-gen-param">
              <span>{t("xyqGen.style")}</span>
              <select
                className="nodrag"
                value={style}
                disabled={running}
                onChange={(event) => taskNodeActions?.updateNodeData(id, { genStyle: event.currentTarget.value })}
              >
                {STYLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
                ))}
              </select>
            </label>
            <label className="xyq-gen-param">
              <span>{t("xyqGen.model")}</span>
              <select
                className="nodrag"
                value={modelId}
                disabled={running || loading || !modelOptions.length}
                onChange={(event) => changeModel(event.currentTarget.value)}
              >
                {!modelOptions.length ? <option value="">{loading ? t("xyqGen.modelLoading") : t("xyqGen.modelUnavailable")}</option> : null}
                {modelOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="xyq-gen-param">
              <span>{t("xyqGen.aspectRatio")}</span>
              <select
                className="nodrag"
                value={aspectRatioOptions.includes(aspectRatio) ? aspectRatio : aspectRatioOptions[0]}
                disabled={running}
                onChange={(event) => changeSetting("aspect_ratio", event.currentTarget.value)}
              >
                {aspectRatioOptions.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </label>
            <label className="xyq-gen-param">
              <span>{t("xyqGen.resolution")}</span>
              <select
                className="nodrag"
                value={qualityOptions.includes(quality) ? quality : qualityOptions[0]}
                disabled={running}
                onChange={(event) => changeSetting("quality", event.currentTarget.value)}
              >
                {qualityOptions.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </label>
            {isVideo ? (
              <label className="xyq-gen-param">
                <span>{t("xyqGen.duration")}</span>
                <select
                  className="nodrag"
                  value={durationOptions.includes(duration) ? duration : durationOptions[0]}
                  disabled={running}
                  onChange={(event) => changeSetting("duration", Number(event.currentTarget.value))}
                >
                  {durationOptions.map((option) => (
                    <option key={option} value={option}>{t("xyqGen.durationSeconds", { seconds: Number(option) })}</option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        )}
        {failed && !isAudio ? <p className="xyq-gen-hint" role="status">{t("xyqGen.capabilitiesFailed")}</p> : null}
        {isAudio && audioNotice ? <p className="xyq-gen-hint" role="status">{t("xyqGen.audioHint")}</p> : null}
      </div>
    </NodeShell>
  );
}

export function XyqGenNode(props: Props & { genKind: XyqGenKind }): ReactElement {
  return <XyqGenNodeComponent {...props} />;
}
