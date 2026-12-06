import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactElement, type RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import type {
  PixverseCapabilityValue,
  PixverseCreateCapabilities,
  PixverseCreateMode,
  PixverseParameterCapability,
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
import { Switch } from "./ui/switch";
import { NodeShell } from "./WorkflowNode";

export type XyqGenKind = "image-generation" | "video-generation" | "audio-generation";

type Props = { id: string; data: ScatterNodeData; selected?: boolean };

const FALLBACK_ASPECT_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const FALLBACK_QUALITIES = ["720p", "1080p"];
const FALLBACK_DURATIONS = [5, 8];
const AUDIO_DURATIONS = [5, 10, 15, 30, 60];
const EMPTY_REFERENCE_ASSIGNMENTS: Record<string, TaskReferenceAssignment> = {};
const PIXVERSE_MODEL_DISPLAY_NAME_FALLBACKS: Record<string, string> = {
  v6: "PixVerse V6"
};

function pixverseModelDisplayName(
  modelId: string,
  models?: readonly { id: string; displayName: string }[]
): string {
  return models?.find((model) => model.id === modelId)?.displayName
    || PIXVERSE_MODEL_DISPLAY_NAME_FALLBACKS[modelId]
    || modelId;
}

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
  const referenceAssignments = useScatterStore((state) => state.nodes.find((item) => item.id === nodeId)?.data.referenceAssignments ?? EMPTY_REFERENCE_ASSIGNMENTS);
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

/** Try-row icons for the video card (Figma 5014-5314): image-to-video, first/last frame, reference remake. */
const VIDEO_TRY_ICONS = ["image-square, picture, library.svg", "video", "arrow-rotate-cw"];

type VideoReferenceThumb = {
  key: string;
  label: string;
  title: string;
  kind: "image" | "video";
  fileUrl?: string;
};

type VideoFloatingMenu = "model" | "params" | null;

type VideoModelMenuItem = {
  id: string;
  displayName: string;
  description?: string;
};

/** 画幅小图标：按比例画的 20px 描边矩形（设计稿 icon/比例/* 的等价画法，不编图标路径）。 */
function RatioTileIcon({ ratio }: { ratio: string }): ReactElement {
  const [width, height] = ratio.split(":").map(Number);
  const valid = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
  const scale = valid ? 16 / Math.max(width, height) : 1;
  const rectWidth = valid ? Math.max(2, Math.round(width * scale)) : 14;
  const rectHeight = valid ? Math.max(2, Math.round(height * scale)) : 14;
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x={(20 - rectWidth) / 2} y={(20 - rectHeight) / 2} width={rectWidth} height={rectHeight} rx="1.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * 模型选择浮层（Figma 5061-10103，Model menu 5052:8106）。
 * 416×322、圆角 35px、毛玻璃白底；头 "模型选择" 12px #a9a9aa；行 384px、
 * 图标盒 40px #eeeeef、名称 14px Medium、说明 11px #a2a2a4；选中行底
 * rgba(0,0,0,0.02) + 12px ✓。行来自 PixVerse 能力里的模型（不是设计稿的
 * Seedance 列表）；说明只有 CLI 给了才显示，否则显示与名称不同的模型 id，
 * 都没有时只显示名称，不编文案。
 */
function VideoModelMenu(props: {
  models: VideoModelMenuItem[];
  selectedId: string;
  loading: boolean;
  onSelect: (id: string) => void;
}): ReactElement {
  const { t } = useI18n();
  const { models, selectedId, loading, onSelect } = props;
  return (
    <div className="xyq-video-float-menu xyq-video-model-menu nodrag nopan nowheel" role="menu" aria-label={t("xyqGen.modelSelect")}>
      <div className="xyq-video-float-menu-header">
        <p>{t("xyqGen.modelSelect")}</p>
      </div>
      <div className="xyq-video-model-menu-list">
        {loading ? (
          <p className="xyq-video-float-menu-empty" role="status">{t("xyqGen.modelLoading")}</p>
        ) : !models.length ? (
          <p className="xyq-video-float-menu-empty" role="status">{t("xyqGen.modelUnavailable")}</p>
        ) : models.map((model) => (
          <button
            type="button"
            key={model.id}
            className={`xyq-video-model-row ${model.id === selectedId ? "is-selected" : ""}`}
            role="menuitemradio"
            aria-checked={model.id === selectedId}
            onClick={() => onSelect(model.id)}
          >
            <span className="xyq-video-model-row-icon"><Icon name="xyq-cube" size={16} /></span>
            <span className="xyq-video-model-row-text">
              <span className="xyq-video-model-row-name">{model.displayName}</span>
              {model.description ? <span className="xyq-video-model-row-desc">{model.description}</span> : null}
            </span>
            {model.id === selectedId ? <Icon name="xyq-check" size={12} /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * 时长滑杆（Figma 5061-10584 参数调整 · 时长）：黑色填充条 + 刻度 + 右侧
 * "{n}s" 数值 pill。范围取能力 duration 枚举的最小/最大值，拖动时按
 * 1 秒步进，松开后吸附到最近的枚举值再提交；只有一个可选值时禁用。
 */
function VideoDurationSlider(props: {
  value: number;
  options: number[];
  disabled: boolean;
  onCommit: (value: number) => void;
}): ReactElement {
  const { t } = useI18n();
  const { value, options, disabled, onCommit } = props;
  const sorted = [...options].sort((a, b) => a - b);
  const min = sorted[0] ?? 5;
  const max = sorted[sorted.length - 1] ?? 5;
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  const snap = (next: number): number =>
    sorted.reduce((best, option) => Math.abs(option - next) < Math.abs(best - next) ? option : best, sorted[0] ?? next);
  const percent = max > min ? ((draft - min) / (max - min)) * 100 : 100;
  const commitDraft = (): void => {
    const snapped = snap(draft);
    if (snapped !== value) onCommit(snapped);
  };
  return (
    <div className="xyq-video-duration-row">
      <input
        type="range"
        className="xyq-video-duration-slider nodrag"
        min={min}
        max={max}
        step={1}
        value={draft}
        disabled={disabled || sorted.length < 2}
        aria-label={t("xyqGen.duration")}
        style={{ "--xyq-duration-fill": `${percent}%` } as CSSProperties}
        onChange={(event) => setDraft(Number(event.currentTarget.value))}
        onPointerUp={commitDraft}
        onKeyUp={commitDraft}
        onBlur={commitDraft}
      />
      <span className="xyq-video-duration-value">{`${snap(draft)}s`}</span>
    </div>
  );
}

/**
 * 其他参数选择浮层（Figma 5061-10584，参数调整 5054:10013）。
 * 416px、圆角 35px、毛玻璃白底；四组：分辨率 pill 行、宽高比 4 列格、
 * 时长滑杆 + 数值 pill、创建数量 4 列格。组标题 12px #a9a9aa；选中项底
 * rgba(0,0,0,0.02) + #333 Semibold，未选中 #a2a2a4。选项全部来自 PixVerse
 * 能力枚举（设计稿里三格都写 "480P" 只是占位重复，不照抄）；"自动"表示
 * 不存画幅值、走能力默认值。
 */
function VideoParamsPanel(props: {
  quality: string;
  qualityOptions: string[];
  onQualityChange: (value: string) => void;
  aspectRatioAuto: boolean;
  aspectRatio: string;
  aspectRatioOptions: string[];
  onAspectRatioChange: (value: string | null) => void;
  duration: number;
  durationOptions: number[];
  onDurationChange: (value: number) => void;
  count: number;
  countOptions: number[];
  onCountChange: (value: number) => void;
  disabled: boolean;
}): ReactElement {
  const { t } = useI18n();
  const {
    quality, qualityOptions, onQualityChange,
    aspectRatioAuto, aspectRatio, aspectRatioOptions, onAspectRatioChange,
    duration, durationOptions, onDurationChange,
    count, countOptions, onCountChange, disabled
  } = props;
  return (
    <div className="xyq-video-float-menu xyq-video-params-panel nodrag nopan nowheel" role="dialog" aria-label={t("xyqGen.promptOpenParams")}>
      <section className="xyq-video-params-section">
        <h4 className="xyq-video-params-section-title">{t("xyqGen.resolution")}</h4>
        <div className="xyq-video-params-row">
          {qualityOptions.map((option) => (
            <button
              type="button"
              key={option}
              className={`xyq-video-params-pill ${option === quality ? "is-selected" : ""}`}
              disabled={disabled}
              aria-pressed={option === quality}
              onClick={() => onQualityChange(option)}
            >
              {option.toUpperCase()}
            </button>
          ))}
        </div>
      </section>
      <section className="xyq-video-params-section">
        <h4 className="xyq-video-params-section-title">{t("xyqGen.aspectRatio")}</h4>
        <div className="xyq-video-params-grid">
          <button
            type="button"
            className={`xyq-video-params-tile ${aspectRatioAuto ? "is-selected" : ""}`}
            disabled={disabled}
            aria-pressed={aspectRatioAuto}
            onClick={() => onAspectRatioChange(null)}
          >
            <Icon name="xyq-fit" size={20} />
            <span>{t("xyqGen.styleAuto")}</span>
          </button>
          {aspectRatioOptions.map((option) => (
            <button
              type="button"
              key={option}
              className={`xyq-video-params-tile ${!aspectRatioAuto && option === aspectRatio ? "is-selected" : ""}`}
              disabled={disabled}
              aria-pressed={!aspectRatioAuto && option === aspectRatio}
              onClick={() => onAspectRatioChange(option)}
            >
              <RatioTileIcon ratio={option} />
              <span>{option}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="xyq-video-params-section">
        <h4 className="xyq-video-params-section-title">{t("xyqGen.duration")}</h4>
        <div className="xyq-video-params-row">
          <VideoDurationSlider value={duration} options={durationOptions} disabled={disabled} onCommit={onDurationChange} />
        </div>
      </section>
      <section className="xyq-video-params-section">
        <h4 className="xyq-video-params-section-title">{t("xyqGen.createCount")}</h4>
        <div className="xyq-video-params-grid">
          {countOptions.map((option) => (
            <button
              type="button"
              key={option}
              className={`xyq-video-params-tile ${option === count ? "is-selected" : ""}`}
              disabled={disabled}
              aria-pressed={option === count}
              onClick={() => onCountChange(option)}
            >
              <span>{option}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * Floating prompt panel below the video card (Figma 5014-5268 / 5361 / 5433).
 * The Figma input box is 844px wide as a standalone instance, wider than the
 * 416px card, so it lives outside the node card as an absolutely positioned
 * panel that floats over the canvas instead of being squeezed into the node.
 * ✦200 from the design is intentionally omitted: there is no real
 * cost/credits data source in the code, so no number is invented.
 * 模型选择（5061-10103）与参数调整（5061-10584）是工具栏上的两个浮层：
 * 点模型名开模型菜单，点参数摘要开参数面板，都浮在提示词面板上方。
 */
function VideoPromptPanel(props: {
  promptDraft: string;
  promptRef: RefObject<HTMLTextAreaElement | null>;
  placeholder: string;
  disabled: boolean;
  onPromptChange: (next: string) => void;
  onCompositionStart: () => void;
  onCompositionEnd: () => void;
  onFocus: () => void;
  onBlur: () => void;
  references: VideoReferenceThumb[];
  onAddReference: () => void;
  onMention: () => void;
  modelId: string;
  modelDisplayName: string;
  models: VideoModelMenuItem[];
  modelLoading: boolean;
  onModelChange: (value: string) => void;
  summaryLabel: string;
  onOpenConfig: () => void;
  menu: VideoFloatingMenu;
  onToggleMenu: (menu: Exclude<VideoFloatingMenu, null>) => void;
  quality: string;
  qualityOptions: string[];
  onQualityChange: (value: string) => void;
  aspectRatioAuto: boolean;
  aspectRatio: string;
  aspectRatioOptions: string[];
  onAspectRatioChange: (value: string | null) => void;
  durationSeconds: number;
  durationOptions: number[];
  onDurationChange: (value: number) => void;
  count: number;
  countOptions: number[];
  onCountChange: (value: number) => void;
  cameraValue: string;
  cameraOptions: string[];
  cameraSupported: boolean;
  onCameraChange: (value: string) => void;
  audio: boolean;
  onAudioChange: (checked: boolean) => void;
  relax: boolean;
  onRelaxChange: (checked: boolean) => void;
  canRun: boolean;
  hasPrompt: boolean;
  onRun: () => void;
}): ReactElement {
  const { t } = useI18n();
  const {
    promptDraft, promptRef, placeholder, disabled,
    onPromptChange, onCompositionStart, onCompositionEnd, onFocus, onBlur,
    references, onAddReference, onMention,
    modelId, modelDisplayName, models, modelLoading, onModelChange,
    summaryLabel, onOpenConfig,
    menu, onToggleMenu,
    quality, qualityOptions, onQualityChange,
    aspectRatioAuto, aspectRatio, aspectRatioOptions, onAspectRatioChange,
    durationSeconds, durationOptions, onDurationChange,
    count, countOptions, onCountChange,
    cameraValue, cameraOptions, cameraSupported, onCameraChange,
    audio, onAudioChange, relax, onRelaxChange,
    canRun, hasPrompt, onRun
  } = props;
  return (
    <div className={`xyq-video-prompt-panel nodrag nopan nowheel ${hasPrompt ? "is-filled" : ""}`}>
      {references.length ? (
        <div className="xyq-video-references" role="status">
          {references.map((reference) => (
            <span className="xyq-video-reference-thumb" key={reference.key} title={reference.title}>
              {reference.fileUrl
                ? reference.kind === "image"
                  ? <img src={reference.fileUrl} alt="" />
                  : <video src={reference.fileUrl} muted playsInline preload="metadata" />
                : <span className="xyq-video-reference-thumb-empty"><Icon name="image-square" size={16} /></span>}
              <span className="xyq-video-reference-thumb-label">{reference.label}</span>
            </span>
          ))}
        </div>
      ) : null}
      <textarea
        ref={promptRef}
        className="xyq-gen-prompt nodrag"
        rows={3}
        value={promptDraft}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onPromptChange(event.currentTarget.value)}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      <div className="xyq-video-toolbar">
        <button type="button" className="xyq-video-toolbar-button" title={t("xyqGen.promptAddReference")} aria-label={t("xyqGen.promptAddReference")} onClick={onAddReference}>
          <Icon name="xyq-plus" size={16} />
        </button>
        <button type="button" className="xyq-video-toolbar-button" title={t("xyqGen.promptMention")} aria-label={t("xyqGen.promptMention")} onClick={onMention}>
          <Icon name="xyq-at" size={16} />
        </button>
        <button
          type="button"
          className={`xyq-video-toolbar-model-button ${menu === "model" ? "is-open" : ""}`}
          disabled={disabled || modelLoading || !models.length}
          aria-label={t("xyqGen.modelSelect")}
          aria-expanded={menu === "model"}
          onClick={() => onToggleMenu("model")}
        >
          <span className="xyq-video-toolbar-model-label">
            {modelDisplayName || (modelLoading ? t("xyqGen.modelLoading") : t("xyqGen.modelUnavailable"))}
          </span>
          <Icon name="xyq-chevron-down" size={12} />
        </button>
        <button type="button" className={`xyq-video-toolbar-summary ${menu === "params" ? "is-open" : ""}`} onClick={() => onToggleMenu("params")} aria-label={t("xyqGen.promptOpenParams")} aria-expanded={menu === "params"}>
          {summaryLabel.split(" · ").map((segment, index) => (
            <span className="xyq-video-toolbar-segment" key={`${index}:${segment}`}>
              {index ? <span className="xyq-video-toolbar-dot" aria-hidden="true" /> : null}
              {segment}
            </span>
          ))}
          <Icon name="xyq-chevron-down" size={12} />
        </button>
        {references.length ? (
          <select
            className="xyq-video-toolbar-camera nodrag"
            value={cameraValue}
            disabled={disabled || !cameraSupported}
            aria-label={t("xyqGen.cameraMovement")}
            onChange={(event) => onCameraChange(event.currentTarget.value)}
          >
            <option value="">{t("xyqGen.cameraMovement")}</option>
            {cameraOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        ) : null}
        <span className="xyq-video-toolbar-switch" title={t("workflow.pixverseAudio")}>
          <Icon name="voice-5-bars, soundwave.svg" size={16} />
          <Switch label={t("workflow.pixverseAudio")} checked={audio} onCheckedChange={onAudioChange} />
        </span>
        <span className="xyq-video-toolbar-switch" title={t("workflow.pixverseRelaxMode")}>
          <Switch label={t("workflow.pixverseRelaxMode")} checked={relax} onCheckedChange={onRelaxChange} />
        </span>
        <button type="button" className="xyq-video-toolbar-button xyq-video-toolbar-button--more xyq-video-toolbar-button--large-icon" title={t("xyqGen.promptOpenParams")} aria-label={t("xyqGen.promptOpenParams")} onClick={onOpenConfig}>
          <Icon name="dots-horizontal" size={20} />
        </button>
        <button type="button" className="xyq-video-toolbar-button xyq-video-toolbar-button--large-icon" title={t("xyqGen.promptOpenParams")} aria-label={t("xyqGen.promptOpenParams")} onClick={onOpenConfig}>
          <Icon name="xyq-wand" size={20} />
        </button>
        <button
          type="button"
          className={`xyq-video-send ${hasPrompt ? "is-ready" : ""}`}
          disabled={!canRun}
          aria-label={t("xyqGen.promptSend")}
          onClick={onRun}
        >
          <Icon name="arrow-up-sm" size={16} />
        </button>
      </div>
      {menu === "model" ? (
        <VideoModelMenu
          models={models}
          selectedId={modelId}
          loading={modelLoading}
          onSelect={(id) => { onModelChange(id); onToggleMenu("model"); }}
        />
      ) : null}
      {menu === "params" ? (
        <VideoParamsPanel
          quality={quality}
          qualityOptions={qualityOptions}
          onQualityChange={onQualityChange}
          aspectRatioAuto={aspectRatioAuto}
          aspectRatio={aspectRatio}
          aspectRatioOptions={aspectRatioOptions}
          onAspectRatioChange={onAspectRatioChange}
          duration={durationSeconds}
          durationOptions={durationOptions}
          onDurationChange={onDurationChange}
          count={count}
          countOptions={countOptions}
          onCountChange={onCountChange}
          disabled={disabled}
        />
      ) : null}
    </div>
  );
}

function VideoConfigSelectRow(props: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}): ReactElement {
  const { label, value, options, disabled, onChange } = props;
  return (
    <label className="xyq-video-config-field">
      <span className="xyq-video-config-field-label">{label}</span>
      <select
        className="xyq-video-config-select nodrag"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

/**
 * "视频生成" parameter panel (Figma: the standalone white card directly below
 * the 844px input box, ~495x540px). It floats beside the video node: hover
 * shows it transiently, clicking the node pins it, Esc / clicking elsewhere
 * closes a pinned panel. Every control writes to the same
 * node.data.pixverseSettings the run path reads, so a change here takes
 * effect on the next run exactly when the PixVerse capability spec carries
 * that parameter; multi-shot / off-peak / seed are stored the same way but
 * are badged when the capability spec has no flag for them, instead of
 * pretending the run will honour them.
 */
function VideoGenerationConfigPanel(props: {
  modelId: string;
  modelOptions: Array<{ value: string; label: string }>;
  modelLoading: boolean;
  onModelChange: (value: string) => void;
  quality: string;
  qualityOptions: string[];
  onQualityChange: (value: string) => void;
  count: number;
  countOptions: number[];
  onCountChange: (value: number) => void;
  duration: string;
  durationOptions: string[];
  onDurationChange: (value: string) => void;
  aspectRatio: string;
  aspectRatioOptions: string[];
  onAspectRatioChange: (value: string) => void;
  seedDraft: string;
  onSeedDraftChange: (value: string) => void;
  onSeedCommit: () => void;
  seedSupported: boolean;
  seedSaved: boolean;
  audio: boolean;
  onAudioChange: (checked: boolean) => void;
  relax: boolean;
  onRelaxChange: (checked: boolean) => void;
  multiShot: boolean;
  multiShotSupported: boolean;
  multiShotSaved: boolean;
  onMultiShotChange: (checked: boolean) => void;
  offPeak: boolean;
  offPeakSupported: boolean;
  offPeakSaved: boolean;
  onOffPeakChange: (checked: boolean) => void;
  capabilitiesFailed: boolean;
  videoMethod: string;
  modelDisplayName: string;
  videoItems: Array<{ alias: string; name: string }>;
  imageItems: Array<{ alias: string; name: string }>;
  running: boolean;
  canRun: boolean;
  onRun: () => void;
  runLabel: string;
  onClose: () => void;
}): ReactElement {
  const { t } = useI18n();
  const {
    modelId, modelOptions, modelLoading, onModelChange,
    quality, qualityOptions, onQualityChange,
    count, countOptions, onCountChange,
    duration, durationOptions, onDurationChange,
    aspectRatio, aspectRatioOptions, onAspectRatioChange,
    seedDraft, onSeedDraftChange, onSeedCommit, seedSupported, seedSaved,
    audio, onAudioChange, relax, onRelaxChange,
    multiShot, multiShotSupported, multiShotSaved, onMultiShotChange,
    offPeak, offPeakSupported, offPeakSaved, onOffPeakChange,
    capabilitiesFailed, videoMethod, modelDisplayName,
    videoItems, imageItems,
    running, canRun, onRun, runLabel, onClose
  } = props;
  const connectedCount = videoItems.length + imageItems.length;
  const methodLabel = videoMethod === "reference" ? t("workflow.pixverseVideoReference") : t("workflow.pixverseVideoCreate");
  return (
    <section className="xyq-video-config-panel nodrag nopan nowheel" role="dialog" aria-label={t("xyqGen.videoConfigTitle")}>
      <header className="xyq-video-config-header">
        <Icon name="camera" size={18} />
        <h3>{t("xyqGen.videoConfigTitle")}</h3>
        <span className="xyq-video-config-header-actions">
          <button type="button" className="xyq-video-config-icon-button" onClick={onRun} disabled={!canRun} aria-label={runLabel}>
            <Icon name="play-1" size={16} />
          </button>
          <button type="button" className="xyq-video-config-icon-button" onClick={onClose} aria-label={t("xyqGen.videoConfigClose")}>
            <Icon name="dots-horizontal" size={16} />
          </button>
        </span>
      </header>
      <div className="xyq-video-config-chips">
        <span className="xyq-video-config-chip">{t("xyqGen.videoChip")}</span>
        <span className="xyq-video-config-chip">{methodLabel}</span>
        {modelDisplayName ? <span className="xyq-video-config-chip">{modelDisplayName}</span> : null}
      </div>
      <div className="xyq-video-config-chips">
        <span className="xyq-video-config-chip">{t("xyqGen.videoChip")}</span>
        {modelDisplayName ? <span className="xyq-video-config-chip">{modelDisplayName}</span> : null}
      </div>
      <div className="xyq-video-config-fields">
        {capabilitiesFailed ? <p className="xyq-video-config-note" role="status">{t("xyqGen.capabilitiesFailed")}</p> : null}
        <VideoConfigSelectRow
          label={t("xyqGen.model")}
          value={modelId}
          options={modelOptions}
          disabled={running || modelLoading || !modelOptions.length}
          onChange={onModelChange}
        />
        <VideoConfigSelectRow
          label={t("xyqGen.resolution")}
          value={qualityOptions.includes(quality) ? quality : qualityOptions[0] || ""}
          options={qualityOptions.map((option) => ({ value: option, label: option.toUpperCase() }))}
          disabled={running || !qualityOptions.length}
          onChange={onQualityChange}
        />
        <VideoConfigSelectRow
          label={t("workflow.pixverseCount")}
          value={String(count)}
          options={countOptions.map((option) => ({ value: String(option), label: String(option) }))}
          disabled={running || !countOptions.length}
          onChange={(value) => onCountChange(Number(value))}
        />
        <VideoConfigSelectRow
          label={t("xyqGen.duration")}
          value={durationOptions.includes(duration) ? duration : durationOptions[0] || ""}
          options={durationOptions.map((option) => ({
            value: option,
            label: option === "auto" ? t("workflow.pixverseAuto") : t("xyqGen.durationSeconds", { seconds: Number(option) })
          }))}
          disabled={running || !durationOptions.length}
          onChange={onDurationChange}
        />
        <VideoConfigSelectRow
          label={t("xyqGen.aspectRatio")}
          value={aspectRatioOptions.includes(aspectRatio) ? aspectRatio : aspectRatioOptions[0] || ""}
          options={aspectRatioOptions.map((option) => ({ value: option, label: option }))}
          disabled={running || !aspectRatioOptions.length}
          onChange={onAspectRatioChange}
        />
        <label className="xyq-video-config-field">
          <span className="xyq-video-config-field-label">{t("workflow.pixverseSeed")}</span>
          <input
            className="xyq-video-config-input nodrag"
            type="text"
            inputMode="numeric"
            value={seedDraft}
            disabled={running}
            aria-label={t("workflow.pixverseSeed")}
            onChange={(event) => onSeedDraftChange(event.currentTarget.value)}
            onBlur={onSeedCommit}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
        </label>
        {!seedSupported ? <p className="xyq-video-config-note">{seedSaved ? t("xyqGen.savedNotSupported") : t("xyqGen.notSupportedYet")}</p> : null}
      </div>
      <div className="xyq-video-config-switches">
        <div className="xyq-video-config-switch-row">
          <Switch label={t("workflow.pixverseAudio")} checked={audio} onCheckedChange={onAudioChange} />
        </div>
        <div className="xyq-video-config-switch-row">
          <Switch label={t("workflow.pixverseOffPeak")} checked={offPeak} onCheckedChange={onOffPeakChange} />
          {!offPeakSupported ? <p className="xyq-video-config-note">{offPeakSaved ? t("xyqGen.savedNotSupported") : t("xyqGen.notSupportedYet")}</p> : null}
        </div>
        <div className="xyq-video-config-switch-row">
          <Switch label={t("workflow.pixverseMultiShot")} checked={multiShot} onCheckedChange={onMultiShotChange} />
          {!multiShotSupported ? <p className="xyq-video-config-note">{multiShotSaved ? t("xyqGen.savedNotSupported") : t("xyqGen.notSupportedYet")}</p> : null}
        </div>
        <div className="xyq-video-config-switch-row">
          <Switch label={t("workflow.pixverseRelaxMode")} checked={relax} onCheckedChange={onRelaxChange} />
        </div>
      </div>
      <section className="xyq-video-config-connect">
        <h4 className="xyq-video-config-connect-title">
          {connectedCount ? t("xyqGen.materialsConnected", { count: connectedCount }) : t("xyqGen.connectPromptNode")}
        </h4>
        <div className="xyq-video-config-connect-box">
          <div className="xyq-video-config-connect-group">
            <strong>{t("workflow.pixverseVideoInputs")}</strong>
            {videoItems.length
              ? videoItems.map((item) => <span key={item.alias}>{item.alias} · {item.name}</span>)
              : <span className="xyq-video-config-connect-empty">{t("xyqGen.noVideoMaterials")}</span>}
          </div>
          <div className="xyq-video-config-connect-group">
            <strong>{t("workflow.pixverseImageInputs")}</strong>
            {imageItems.length
              ? imageItems.map((item) => <span key={item.alias}>{item.alias} · {item.name}</span>)
              : <span className="xyq-video-config-connect-empty">{t("xyqGen.noImageMaterials")}</span>}
          </div>
        </div>
      </section>
    </section>
  );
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
  const modelId = followingDefault ? effectiveDefaultModel || data.pixverseModel || "" : data.pixverseModel || capabilities?.defaultModel || "";
  const selectedModel = capabilities?.models.find((model) => model.id === modelId);
  const modelDisplayName = pixverseModelDisplayName(modelId, capabilities?.models);
  const parameterSpecs: Record<string, PixverseParameterCapability> = {};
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

  // --- Video node floating panels (Figma 5014-5268 / 5361 / 5433 + "视频生成" panel) ---
  const [panelPinned, setPanelPinned] = useState(false);
  const [nodeHovered, setNodeHovered] = useState(false);
  const [hoverSuppressed, setHoverSuppressed] = useState(false);
  const configPanelOpen = isVideo && (panelPinned || (nodeHovered && !hoverSuppressed));
  const [floatingMenu, setFloatingMenu] = useState<VideoFloatingMenu>(null);
  const toggleFloatingMenu = (menu: Exclude<VideoFloatingMenu, null>): void => {
    setFloatingMenu((current) => current === menu ? null : menu);
  };

  const clearSetting = (name: string): void => {
    const next = { ...(data.pixverseSettings || {}) };
    delete next[name];
    taskNodeActions?.updateNodeData(id, {
      pixverseSettings: next,
      pixverseStatus: "idle",
      pixverseError: undefined
    });
  };

  const isSpecSupported = (spec: PixverseParameterCapability | undefined): boolean =>
    Boolean(spec && spec.supported !== false && spec.flag);
  const countSpec = parameterSpecs.count;
  const audioSpec = parameterSpecs.audio;
  const relaxEntry = Object.entries(parameterSpecs).find(([name]) =>
    name === "relax_mode" || name.toLowerCase().replaceAll("_", " ").replaceAll("-", " ").trim() === "relax mode");
  const relaxSpec = relaxEntry?.[1];
  const relaxName = relaxEntry?.[0] ?? "relax_mode";
  const multiShotSpec = parameterSpecs.multi_shot;
  const offPeakSpec = parameterSpecs.off_peak;
  const seedSpec = parameterSpecs.seed;
  const cameraEntry = Object.entries(parameterSpecs).find(([name]) => /camera/i.test(name));
  const cameraSpec = cameraEntry?.[1];
  const cameraName = cameraEntry?.[0] ?? "camera_movement";

  const audioValue = typeof settings.audio === "boolean" ? settings.audio : typeof audioSpec?.default === "boolean" ? audioSpec.default : false;
  const relaxSupported = isSpecSupported(relaxSpec);
  // buildCreateArgs defaults relax to true when the capability carries it.
  const relaxValue = typeof settings[relaxName] === "boolean" ? settings[relaxName] as boolean : relaxSupported;
  const multiShotValue = settings.multi_shot === true;
  const offPeakValue = settings.off_peak === true;
  const countValue = typeof settings.count === "number" ? settings.count : typeof countSpec?.default === "number" ? countSpec.default : 1;
  const countOptions: number[] = (() => {
    if (countSpec?.enum?.length) return countSpec.enum.filter((value): value is number => typeof value === "number");
    const min = Math.max(1, Math.floor(countSpec?.min ?? 1));
    const max = Math.max(min, Math.floor(countSpec?.max ?? countSpec?.max_count ?? 4));
    return Array.from({ length: Math.min(max - min + 1, 8) }, (_, index) => min + index);
  })();
  const cameraOptions = cameraSpec?.enum?.length ? cameraSpec.enum.map((value) => String(value)) : [];
  const cameraValue = typeof settings[cameraName] === "string" ? String(settings[cameraName]) : "";
  const storedSeed = settings.seed;
  const [seedDraft, setSeedDraft] = useState(storedSeed === undefined ? "" : String(storedSeed));
  useEffect(() => {
    setSeedDraft(storedSeed === undefined ? "" : String(storedSeed));
  }, [storedSeed]);
  const commitSeed = (): void => {
    const trimmed = seedDraft.trim();
    if (trimmed === "") {
      if (storedSeed !== undefined) clearSetting("seed");
      return;
    }
    if (/^\d+$/.test(trimmed)) {
      if (Number(trimmed) !== storedSeed) changeSetting("seed", Number(trimmed));
      return;
    }
    setSeedDraft(storedSeed === undefined ? "" : String(storedSeed));
  };
  const changeDuration = (value: string): void => {
    const numeric = Number(value);
    changeSetting("duration", value.trim() !== "" && Number.isFinite(numeric) ? numeric : value);
  };
  const changeCamera = (value: string): void => {
    if (value) changeSetting(cameraName, value);
    else clearSetting(cameraName);
  };

  const videoMethod = data.pixverseVideoMethod || "create";
  const videoItems = connectedMedia
    .filter(({ assignment }) => assignment.kind === "video")
    .map(({ node, assignment }) => ({ alias: assignment.alias, name: node.data.attachments[0]?.originalName || node.data.title }));
  const imageItems = connectedMedia
    .filter(({ assignment }) => assignment.kind === "image")
    .map(({ node, assignment }) => ({ alias: assignment.alias, name: node.data.attachments[0]?.originalName || node.data.title }));
  const referenceThumbs: VideoReferenceThumb[] = connectedMedia.map(({ node, assignment }) => {
    const attachment = node.data.attachments[0];
    return {
      key: node.id,
      label: assignment.alias.replace(/^@/, ""),
      title: attachment?.originalName || node.data.title,
      kind: assignment.kind === "video" ? "video" as const : "image" as const,
      fileUrl: attachment?.fileUrl
    };
  });
  const modelSelectOptions = modelOptions.length
    ? modelOptions
    : [{ value: modelId, label: modelDisplayName || (loading ? t("xyqGen.modelLoading") : t("xyqGen.modelUnavailable")) }];
  const summaryLabel = `${aspectRatio} · ${quality.toUpperCase()} · ${duration}s`;
  const modelMenuItems: VideoModelMenuItem[] = (capabilities?.models || [])
    .filter((model) => !hiddenModels.includes(model.id))
    .map((model) => ({
      id: model.id,
      displayName: model.displayName,
      description: model.description ?? (model.id !== model.displayName ? model.id : undefined)
    }));
  const numericDurationOptions = durationOptions
    .map((option) => Number(option))
    .filter((option) => Number.isFinite(option))
    .sort((a, b) => a - b);
  const durationSeconds = Number.isFinite(Number(duration)) ? Number(duration) : numericDurationOptions[0] ?? 5;

  const insertMention = (): void => {
    const element = promptRef.current;
    if (!element) {
      prompt.onChange(`${prompt.draft}@`);
      return;
    }
    element.focus();
    const start = element.selectionStart ?? prompt.draft.length;
    const end = element.selectionEnd ?? start;
    const next = `${prompt.draft.slice(0, start)}@${prompt.draft.slice(end)}`;
    prompt.onChange(next);
    window.requestAnimationFrame(() => element.setSelectionRange(start + 1, start + 1));
  };
  const runGeneration = (): void => {
    void taskNodeActions?.runPixverseGeneration?.(id);
  };
  const handleRootMouseEnter = (): void => {
    setNodeHovered(true);
    setHoverSuppressed(false);
  };
  const handleRootMouseLeave = (): void => {
    setNodeHovered(false);
  };
  const handleRootClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (!isVideo) return;
    if (event.target instanceof HTMLElement && event.target.closest(".xyq-video-prompt-panel, .xyq-video-config-panel")) return;
    setHoverSuppressed(false);
    setPanelPinned(true);
  };
  const openConfigPanel = (): void => {
    setFloatingMenu(null);
    setHoverSuppressed(false);
    setPanelPinned(true);
  };
  const closeConfigPanel = (): void => {
    setPanelPinned(false);
    setHoverSuppressed(true);
  };

  useEffect(() => {
    if (!floatingMenu) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof HTMLElement
        && event.target.closest(".xyq-video-float-menu, .xyq-video-toolbar-model-button, .xyq-video-toolbar-summary")) return;
      setFloatingMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setFloatingMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [floatingMenu]);

  useEffect(() => {
    if (!panelPinned) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof HTMLElement && event.target.closest(`[data-node-id="${id}"]`)) return;
      setPanelPinned(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setPanelPinned(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [panelPinned, id]);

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
      onRun={isAudio ? () => setAudioNotice(true) : runGeneration}
      runDisabled={isAudio ? false : !canRun}
      runLabel={isAudio ? t("xyqGen.audioRun") : t("workflow.pixverseRun")}
      onRootMouseEnter={isVideo ? handleRootMouseEnter : undefined}
      onRootMouseLeave={isVideo ? handleRootMouseLeave : undefined}
      onRootClick={isVideo ? handleRootClick : undefined}
      floatingContent={isVideo ? (
        <>
          <VideoPromptPanel
            promptDraft={prompt.draft}
            promptRef={promptRef}
            placeholder={promptPlaceholder}
            disabled={running}
            onPromptChange={prompt.onChange}
            onCompositionStart={prompt.onCompositionStart}
            onCompositionEnd={prompt.onCompositionEnd}
            onFocus={prompt.onFocus}
            onBlur={prompt.onBlur}
            references={referenceThumbs}
            onAddReference={openUpload}
            onMention={insertMention}
            modelId={modelId}
            modelDisplayName={modelDisplayName}
            models={modelMenuItems}
            modelLoading={loading}
            onModelChange={changeModel}
            summaryLabel={summaryLabel}
            onOpenConfig={openConfigPanel}
            menu={floatingMenu}
            onToggleMenu={toggleFloatingMenu}
            quality={quality}
            qualityOptions={qualityOptions}
            onQualityChange={(value) => changeSetting("quality", value)}
            aspectRatioAuto={settings.aspect_ratio === undefined}
            aspectRatio={aspectRatio}
            aspectRatioOptions={aspectRatioOptions}
            onAspectRatioChange={(value) => {
              if (value === null) clearSetting("aspect_ratio");
              else changeSetting("aspect_ratio", value);
            }}
            durationSeconds={durationSeconds}
            durationOptions={numericDurationOptions}
            onDurationChange={(value) => changeSetting("duration", value)}
            count={countValue}
            countOptions={countOptions}
            onCountChange={(value) => changeSetting("count", value)}
            cameraValue={cameraValue}
            cameraOptions={cameraOptions}
            cameraSupported={isSpecSupported(cameraSpec)}
            onCameraChange={changeCamera}
            audio={audioValue}
            onAudioChange={(checked) => changeSetting("audio", checked)}
            relax={relaxValue}
            onRelaxChange={(checked) => changeSetting(relaxName, checked)}
            canRun={canRun}
            hasPrompt={Boolean(prompt.draft.trim())}
            onRun={runGeneration}
          />
          {configPanelOpen ? (
            <VideoGenerationConfigPanel
              modelId={modelId}
              modelOptions={modelSelectOptions}
              modelLoading={loading}
              onModelChange={changeModel}
              quality={quality}
              qualityOptions={qualityOptions}
              onQualityChange={(value) => changeSetting("quality", value)}
              count={countValue}
              countOptions={countOptions}
              onCountChange={(value) => changeSetting("count", value)}
              duration={duration}
              durationOptions={durationOptions}
              onDurationChange={changeDuration}
              aspectRatio={aspectRatio}
              aspectRatioOptions={aspectRatioOptions}
              onAspectRatioChange={(value) => changeSetting("aspect_ratio", value)}
              seedDraft={seedDraft}
              onSeedDraftChange={setSeedDraft}
              onSeedCommit={commitSeed}
              seedSupported={isSpecSupported(seedSpec)}
              seedSaved={storedSeed !== undefined}
              audio={audioValue}
              onAudioChange={(checked) => changeSetting("audio", checked)}
              relax={relaxValue}
              onRelaxChange={(checked) => changeSetting(relaxName, checked)}
              multiShot={multiShotValue}
              multiShotSupported={isSpecSupported(multiShotSpec)}
              multiShotSaved={settings.multi_shot !== undefined}
              onMultiShotChange={(checked) => changeSetting("multi_shot", checked)}
              offPeak={offPeakValue}
              offPeakSupported={isSpecSupported(offPeakSpec)}
              offPeakSaved={settings.off_peak !== undefined}
              onOffPeakChange={(checked) => changeSetting("off_peak", checked)}
              capabilitiesFailed={failed}
              videoMethod={videoMethod}
              modelDisplayName={modelDisplayName}
              videoItems={videoItems}
              imageItems={imageItems}
              running={running}
              canRun={canRun}
              onRun={runGeneration}
              runLabel={t("workflow.pixverseRun")}
              onClose={closeConfigPanel}
            />
          ) : null}
        </>
      ) : undefined}
    >
      <div className="xyq-gen-node nodrag">
        <div className={`xyq-gen-card ${isAudio ? "is-audio" : ""} ${isVideo ? "is-video" : ""}`}>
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
              {isVideo ? (
                <button type="button" className="xyq-gen-play-button" onClick={openUpload} aria-label={t("xyqGen.upload")}>
                  {/* Figma 5014-5314 播放按钮原形：40px #e6e6e6 圆角方块，三角为镂空 */}
                  <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
                    <path d="M20 3C24.6541 3 26.9814 2.99988 28.8574 3.63672C32.39 4.83591 35.1641 7.60997 36.3633 11.1426C37.0001 13.0186 37 15.3459 37 20C37 24.6541 37.0001 26.9814 36.3633 28.8574C35.1641 32.39 32.39 35.1641 28.8574 36.3633C26.9814 37.0001 24.6541 37 20 37C15.3459 37 13.0186 37.0001 11.1426 36.3633C7.60997 35.1641 4.83591 32.39 3.63672 28.8574C2.99988 26.9814 3 24.6541 3 20C3 15.3459 2.99988 13.0186 3.63672 11.1426C4.83591 7.60997 7.60997 4.83591 11.1426 3.63672C13.0186 2.99988 15.3459 3 20 3ZM19.25 14.3711C17.5833 13.4088 15.5 14.6116 15.5 16.5361V23.4639C15.5 25.3884 17.5833 26.5912 19.25 25.6289L25.25 22.165C26.9167 21.2028 26.9167 18.7972 25.25 17.835L19.25 14.3711Z" fill="#E6E6E6" />
                  </svg>
                </button>
              ) : null}
              <div className="xyq-gen-empty-actions">
                <button type="button" className="xyq-gen-empty-button" onClick={() => void taskNodeActions?.chooseFilesForNode(id)}>
                  <Icon name="upload-documents" size={12} />
                  <span>{t("xyqGen.upload")}</span>
                </button>
                <button type="button" className="xyq-gen-empty-button" onClick={openLibrary}>
                  <Icon name="image-square, picture, library.svg" size={12} />
                  <span>{t("xyqGen.library")}</span>
                </button>
              </div>
              <div className="xyq-gen-try">
                <span>{t("xyqGen.tryTitle")}</span>
                {tryItems.map((key, index) => (
                  <button key={key} type="button" onClick={() => promptRef.current?.focus()}>
                    {isVideo ? <Icon name={VIDEO_TRY_ICONS[index]} size={12} /> : null}
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {isVideo ? null : (
          <>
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
          </>
        )}
      </div>
    </NodeShell>
  );
}

export function XyqGenNode(props: Props & { genKind: XyqGenKind }): ReactElement {
  return <XyqGenNodeComponent {...props} />;
}
