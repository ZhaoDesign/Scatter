import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import type {
  ModelCallReasoningEffort,
  PixverseCapabilityValue,
  PixverseCreateCapabilities,
  PixverseCreateMode,
  PixverseParameterCapability,
  ScatterEdge,
  ScatterNode,
  ViggleApiExchange,
  ViggleGenerationTrace,
  VideoGenerationReferenceSnapshot,
  VideoGenerationSnapshot
} from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { useScatterStore } from "../store/scatterStore";
import { isMediaNode, isTargetMediaNode, mediaKindOf, mediaKindOfAttachment } from "../domain/referenceAssignments";
import { mediaAcceptMime, taskNodeActions } from "./nodeRuntimeActions";
import { DropdownMenu, DropdownMenuItem } from "./ui/dropdown-menu";
import { DropdownTrigger } from "./ui/dropdown-trigger";
import { Icon } from "./ui/icon";
import { Switch } from "./ui/switch";
import { Toast, ToastViewport } from "./ui/toast";

type Option = { value: string; label: string; disabled?: boolean };

function PixverseSegmentedControl({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <section className="workflow-pixverse-visual-control">
      <span className="workflow-pixverse-visual-label">{label}</span>
      <div className="workflow-pixverse-segments" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`workflow-pixverse-segment${option.value === value ? " is-active" : ""}`}
            aria-pressed={option.value === value}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function PixverseAspectRatioControl({ label, value, options, onChange, autoLabel }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  autoLabel: string;
}): ReactElement {
  const preferredOrder = ["auto", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9", "3:2", "2:3"];
  const sortedOptions = [...options].sort((a, b) => {
    const rankA = preferredOrder.indexOf(a.value);
    const rankB = preferredOrder.indexOf(b.value);
    return (rankA < 0 ? preferredOrder.length : rankA) - (rankB < 0 ? preferredOrder.length : rankB);
  });
  return (
    <section className="workflow-pixverse-visual-control">
      <span className="workflow-pixverse-visual-label">{label}</span>
      <div className="workflow-pixverse-ratios" role="group" aria-label={label}>
        {sortedOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`workflow-pixverse-ratio${option.value === value ? " is-active" : ""}`}
            aria-pressed={option.value === value}
            aria-label={option.value === "auto" ? autoLabel : option.value}
            onClick={() => onChange(option.value)}
          >
            <span className="workflow-pixverse-ratio-shape" data-ratio={option.value} aria-hidden="true" />
            <span>{option.value === "auto" ? autoLabel : option.value}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function PixverseDurationControl({ label, value, options, onChange, autoLabel }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  autoLabel: string;
}): ReactElement {
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selectedOption = options[selectedIndex];
  return (
    <section className="workflow-pixverse-visual-control">
      <div className="workflow-pixverse-duration-heading">
        <span className="workflow-pixverse-visual-label">{label}</span>
        <strong>{selectedOption?.label || value}</strong>
      </div>
      <input
        className="workflow-pixverse-duration-slider nodrag"
        type="range"
        min={0}
        max={Math.max(0, options.length - 1)}
        step={1}
        value={selectedIndex}
        aria-label={label}
        aria-valuetext={selectedOption?.label === autoLabel ? autoLabel : selectedOption?.label}
        disabled={options.length < 2}
        onChange={(event) => {
          const nextOption = options[Number(event.currentTarget.value)];
          if (nextOption) onChange(nextOption.value);
        }}
      />
      <div className="workflow-pixverse-duration-ticks" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {options.map((option, index) => <i key={`${option.value}-${index}`} className={index <= selectedIndex ? "is-active" : ""} />)}
      </div>
    </section>
  );
}

function ParameterSelect({ label, value, options, onChange, displayLabel, disabled = false }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  displayLabel?: string;
  disabled?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value) || options[0];
  const triggerLabel = displayLabel || selected?.label || value;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="workflow-depth-select-row node-parameter-select-row" role="group" aria-label={label}>
      <span className="workflow-depth-select-label">{label}</span>
      <div className="workflow-depth-select-picker" ref={rootRef}>
        <DropdownTrigger
          className="workflow-depth-select-control nodrag"
          label={triggerLabel}
          aria-label={`${label}: ${triggerLabel}`}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={disabled || options.length === 0}
          onClick={() => setOpen((current) => !current)}
        />
        {open ? (
          <DropdownMenu className="workflow-depth-select-menu node-parameter-select-menu nodrag nopan nowheel" role="menu" aria-label={label}>
            {options.map((option) => (
              <DropdownMenuItem
                key={option.value}
                className="workflow-depth-select-option nodrag nopan nowheel"
                label={option.label}
                selected={option.value === value}
                disabled={option.disabled}
                role="menuitemradio"
                aria-checked={option.value === value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              />
            ))}
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  );
}

function updateNode(nodeId: string, patch: Record<string, unknown>): void {
  taskNodeActions?.updateNodeData(nodeId, patch);
}

function DepthParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const [modelNotice, setModelNotice] = useState(false);
  const timerRef = useRef<number | null>(null);
  const model = node.data.depthModel || "small";
  const smoothing = node.data.temporalSmoothing ?? 60;
  const sourceId = edges.find((edge) => edge.target === node.id && !edge.targetHandle)?.source;
  const source = nodes.find((item) => item.id === sourceId);
  const input = source?.data.attachments.find((item) => item.kind === "image" || item.kind === "video");

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const changeModel = (value: string): void => {
    if (value === model) return;
    updateNode(node.id, { depthModel: value, depthStatus: "idle", depthError: undefined });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setModelNotice(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setModelNotice(false);
    }, 7000);
  };

  return (
    <>
      <section className="node-parameter-section">
        <h3>{t("workflow.depthInputMedia")}</h3>
        {input ? (
          <>
            <div className="node-parameter-media-preview">
              {input.kind === "image" ? <img src={input.fileUrl} alt={input.originalName} /> : <video controls preload="metadata" playsInline><source src={input.fileUrl} type={input.mime} /></video>}
            </div>
            <p className="node-parameter-media-filename" title={input.originalName}>{input.originalName}</p>
          </>
        ) : <p className="node-parameter-hint">{t("workflow.depthInputHint")}</p>}
      </section>
      <section className="node-parameter-section">
        <h3>{t("workflow.generationParameters")}</h3>
        <ParameterSelect
          label={t("workflow.processingMode")}
          value={node.data.depthProcessingMode || "quality"}
          options={[{ value: "quality", label: t("workflow.qualityFirst") }, { value: "speed", label: t("workflow.speedFirst") }]}
          onChange={(value) => updateNode(node.id, { depthProcessingMode: value, depthStatus: "idle" })}
        />
        <ParameterSelect
          label={t("workflow.model")}
          value={model}
          options={[{ value: "small", label: t("workflow.modelSmallShort") }, { value: "base", label: t("workflow.modelBaseShort") }, { value: "large", label: t("workflow.modelLargeShort") }]}
          onChange={changeModel}
        />
        <ParameterSelect
          label={t("workflow.resolution")}
          value={node.data.depthResolution || "original"}
          options={[{ value: "original", label: t("workflow.followInput") }, { value: "480p", label: "480p" }, { value: "720p", label: "720p" }, { value: "1080p", label: "1080p" }]}
          onChange={(value) => updateNode(node.id, { depthResolution: value, depthStatus: "idle" })}
        />
        {input?.kind === "video" ? <>
          <label className="workflow-depth-smoothing node-parameter-smoothing">
            <span>{t("workflow.temporalSmoothing")}</span>
            <input
              type="range"
              min="0"
              max="100"
              aria-label={t("workflow.temporalSmoothing")}
              value={smoothing}
              style={{ background: `linear-gradient(to right, var(--color-primary) ${smoothing}%, var(--color-primary-subtle) ${smoothing}%)` }}
              onChange={(event) => updateNode(node.id, { temporalSmoothing: Number(event.currentTarget.value) })}
            />
            <span className="workflow-depth-smoothing-value">{smoothing}%</span>
          </label>
          <small className="workflow-node-intro">{t("workflow.smoothingParityNote")}</small>
        </> : null}
        <div className="node-parameter-switches">
          <Switch label={t("workflow.invert")} checked={Boolean(node.data.invertDepth)} onCheckedChange={(checked) => updateNode(node.id, { invertDepth: checked })} />
        </div>
      </section>
      {modelNotice ? <ToastViewport><Toast className="workflow-depth-model-toast" message={t("workflow.modelDownloadOnDemand")} onClose={() => setModelNotice(false)} /></ToastViewport> : null}
    </>
  );
}

function ViggleParameters({ node }: { node: ScatterNode }): ReactElement {
  const { t } = useI18n();
  const mode = node.data.viggleEnhanceMode || "planner";
  return (
    <section className="node-parameter-section">
      <h3>{t("workflow.generationParameters")}</h3>
      <ParameterSelect
        label={t("workflow.viggleEnhanceMode")}
        value={mode}
        options={[
          { value: "normal", label: `${t("workflow.viggleEnhanceNormal")} · ${t("workflow.viggleEnhanceNormalHint")}` },
          { value: "planner", label: `${t("workflow.viggleEnhancePlanner")} · ${t("workflow.viggleEnhancePlannerHint")}` },
          { value: "agent", label: `${t("workflow.viggleEnhanceAgent")} · ${t("workflow.viggleEnhanceAgentHint")}` }
        ]}
        onChange={(value) => updateNode(node.id, { viggleEnhanceMode: value, viggleStatus: "idle", viggleError: undefined })}
      />
      <Switch
        label={t("workflow.viggleWatermark")}
        checked={Boolean(node.data.viggleWatermark)}
        onCheckedChange={(checked) => updateNode(node.id, { viggleWatermark: checked, viggleStatus: "idle", viggleError: undefined })}
      />
      <p className="node-parameter-hint">
        {mode === "normal" ? t("workflow.viggleEnhanceNormalHint") : mode === "agent" ? t("workflow.viggleEnhanceAgentHint") : t("workflow.viggleEnhancePlannerHint")}
      </p>
    </section>
  );
}

const pixverseParameterLabelKeys = {
  quality: "workflow.pixverseQuality",
  aspect_ratio: "workflow.pixverseAspectRatio",
  relax_mode: "workflow.pixverseRelaxMode",
  duration: "workflow.pixverseDuration",
  audio: "workflow.pixverseAudio",
  multi_shot: "workflow.pixverseMultiShot",
  off_peak: "workflow.pixverseOffPeak",
  detail_level: "workflow.pixverseDetailLevel",
  task_type: "workflow.pixverseTaskType",
  count: "workflow.pixverseCount",
  seed: "workflow.pixverseSeed"
} as const;

const pixverseExcludedParameters = new Set(["prompt", "model", "image", "images", "videos", "audios", "wait", "timeout", "json", "idempotency_key"]);

function PixverseParameters({ node }: { node: ScatterNode }): ReactElement {
  const { t } = useI18n();
  const imageDefaultModel = useScatterStore((state) => state.pixverseImageDefaultModel);
  const imageDefaultReady = useScatterStore((state) => state.pixverseImageDefaultModelReady);
  const hiddenModels = useScatterStore((state) => state.pixverseHiddenModels);
  const setImageDefaultModel = useScatterStore((state) => state.setPixverseImageCliDefaultModel);
  const photoOnly = node.data.replicationMode === "photo";
  const fixedMode = node.data.nodeKind === "pixverse-image-generation" ? "image"
    : node.data.nodeKind === "pixverse-video-generation" ? "video" : undefined;
  const canSwitchMode = node.data.nodeKind === "pixverse-generation" && !photoOnly;
  const mode = photoOnly ? "image" : fixedMode || node.data.pixverseMode || "video";
  const videoMethod = node.data.pixverseVideoMethod || "create";
  const createMode: PixverseCreateMode = mode === "image" ? "image" : videoMethod === "reference" ? "reference" : "video";
  const [capabilities, setCapabilities] = useState<PixverseCreateCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setCapabilities(null);
    setLoading(true);
    setFailed(false);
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

  const modelOptions = useMemo(() => capabilities?.models.map((model) => ({ value: model.id, label: model.displayName })) || [], [capabilities]);
  const visibleModelOptions = useMemo(() => modelOptions.filter((model) => !hiddenModels.includes(model.value)), [hiddenModels, modelOptions]);
  const followingDefault = node.data.pixverseModelSource === "default"
    || (node.data.pixverseModelSource !== "custom" && (!node.data.pixverseModel || node.data.pixverseModel === capabilities?.defaultModel));
  const preferredImageModelExists = Boolean(capabilities?.models.some((model) => model.id === imageDefaultModel));
  const defaultModel = mode === "image" && imageDefaultReady && preferredImageModelExists ? imageDefaultModel : capabilities?.defaultModel || "";
  const modelId = followingDefault ? defaultModel : node.data.pixverseModel || capabilities?.defaultModel || "";
  const selectedModel = capabilities?.models.find((model) => model.id === modelId);
  const selectedModelLabel = selectedModel?.displayName || modelId;
  const currentModelIsHidden = hiddenModels.includes(modelId);
  const parameterSpecs: Record<string, PixverseParameterCapability> = {};
  if (capabilities) {
    for (const [name, spec] of Object.entries({ ...capabilities.parameters, ...(selectedModel?.parameters || {}) })) {
      parameterSpecs[name] = { ...(capabilities.parameters[name] || {}), ...spec };
    }
  }
  const settingsDefaults = Object.fromEntries(Object.entries(parameterSpecs)
    .filter(([name, spec]) => !pixverseExcludedParameters.has(name) && spec.supported !== false && spec.default !== undefined)
    .map(([name, spec]) => [name, spec.default!])) as Record<string, PixverseCapabilityValue>;
  const aspectRatioSpec = parameterSpecs.aspect_ratio;
  if (aspectRatioSpec?.supported !== false
    && aspectRatioSpec?.flag
    && (!aspectRatioSpec.enum?.length || aspectRatioSpec.enum.some((option) => String(option) === "9:16"))) {
    settingsDefaults.aspect_ratio = "9:16";
  }
  const relaxModeEntry = Object.entries(parameterSpecs).find(([name, spec]) =>
    name.toLowerCase().replaceAll("_", " ").replaceAll("-", " ").trim() === "relax mode"
      && spec.type === "boolean"
      && spec.supported !== false
      && Boolean(spec.flag));
  if (relaxModeEntry) settingsDefaults[relaxModeEntry[0]] = true;
  const settings: Record<string, PixverseCapabilityValue> = { ...settingsDefaults, ...(node.data.pixverseSettings || {}) };

  const changeMode = (value: "image" | "video"): void => {
    if (!canSwitchMode) return;
    updateNode(node.id, { pixverseMode: value, pixverseSettings: {}, pixverseStatus: "idle", pixverseError: undefined });
  };
  const changeMethod = (value: "create" | "reference"): void => updateNode(node.id, { pixverseVideoMethod: value, pixverseSettings: {}, pixverseStatus: "idle", pixverseError: undefined });
  const changeModel = (value: string): void => updateNode(node.id, { pixverseModel: value, pixverseModelSource: "custom", pixverseSettings: {}, pixverseStatus: "idle", pixverseError: undefined });
  const changeSetting = (name: string, value: PixverseCapabilityValue): void => updateNode(node.id, {
    pixverseSettings: { ...(node.data.pixverseSettings || {}), [name]: value },
    pixverseStatus: "idle",
    pixverseError: undefined
  });

  return (
    <section className="node-parameter-section">
      <h3>{t("workflow.generationParameters")}</h3>
      {canSwitchMode ? (
        <div className="workflow-pixverse-mode-row" role="group" aria-label={t("workflow.pixverseMode")}>
          <button type="button" className={`workflow-pixverse-mode ${mode === "image" ? "is-active" : ""}`} aria-pressed={mode === "image"} onClick={() => changeMode("image")}>{t("workflow.pixverseImageMode")}</button>
          <button type="button" className={`workflow-pixverse-mode ${mode === "video" ? "is-active" : ""}`} aria-pressed={mode === "video"} onClick={() => changeMode("video")}>{t("workflow.pixverseVideoMode")}</button>
        </div>
      ) : null}
      {mode === "video" ? (
        <div className="workflow-pixverse-method-row" role="group" aria-label={t("workflow.pixverseVideoMode")}>
          <button type="button" className={`workflow-pixverse-method ${videoMethod === "create" ? "is-active" : ""}`} aria-pressed={videoMethod === "create"} onClick={() => changeMethod("create")}>{t("workflow.pixverseVideoCreate")}</button>
          <button type="button" className={`workflow-pixverse-method ${videoMethod === "reference" ? "is-active" : ""}`} aria-pressed={videoMethod === "reference"} onClick={() => changeMethod("reference")}>{t("workflow.pixverseVideoReference")}</button>
        </div>
      ) : null}
      {loading ? <p className="workflow-node-intro">{t("workflow.pixverseModelLoading")}</p> : failed || !capabilities ? <p className="workflow-error" role="alert">{t("workflow.pixverseModelUnavailable")}</p> : (
        <div className="node-parameter-fields">
          {modelOptions.length ? (
            <>
              <ParameterSelect
                label={t("workflow.model")}
                value={modelId}
                options={visibleModelOptions}
                displayLabel={currentModelIsHidden ? selectedModelLabel : undefined}
                disabled={!visibleModelOptions.length}
                onChange={changeModel}
              />
              {!visibleModelOptions.length ? <p className="workflow-node-intro">{t("workflow.pixverseAllModelsHidden")}</p> : null}
            </>
          ) : null}
          {[...Object.entries(parameterSpecs).filter(([name]) => ["quality", "aspect_ratio", "duration", "count"].includes(name)), ...Object.entries(parameterSpecs).filter(([name]) => !["quality", "aspect_ratio", "duration", "count"].includes(name))].map(([name, spec]) => {
            if (spec.supported === false || !spec.flag || pixverseExcludedParameters.has(name)) return null;
            const labelKey = pixverseParameterLabelKeys[name as keyof typeof pixverseParameterLabelKeys];
            const label = labelKey ? t(labelKey) : name.replaceAll("_", " ");
            const value = settings[name];
            if (spec.type === "boolean" || typeof spec.default === "boolean") {
              return <Switch key={name} label={label} checked={typeof value === "boolean" ? value : Boolean(spec.default)} onCheckedChange={(checked) => changeSetting(name, checked)} />;
            }
            if (name === "count") {
              const min = Math.max(1, Math.floor(spec.min ?? 1));
              const max = Math.max(min, Math.floor(spec.max ?? spec.max_count ?? 4));
              const options = spec.enum?.length
                ? spec.enum.filter((option) => typeof option === "number").map((option) => ({ value: String(option), label: String(option) }))
                : Array.from({ length: Math.min(max - min + 1, 8) }, (_, index) => {
                  const count = min + index;
                  return { value: String(count), label: String(count) };
                });
              return <PixverseSegmentedControl
                key={name}
                label={label}
                value={String(value ?? spec.default ?? min)}
                options={options}
                onChange={(next) => changeSetting(name, Number(next))}
              />;
            }
            if (spec.enum?.length) {
              const defaultValue = spec.default ?? spec.enum[0];
              const selectedValue = String(value ?? defaultValue);
              const options = spec.enum.map((option) => ({
                value: String(option),
                label: name === "quality" ? String(option).toUpperCase() : name === "duration" && (option === 0 || String(option).toLowerCase() === "auto") ? t("workflow.pixverseAuto") : String(option)
              }));
              const changeOption = (next: string): void => changeSetting(name, spec.enum?.find((option) => String(option) === next) ?? next);
              if (name === "quality") {
                return <PixverseSegmentedControl key={name} label={label} value={selectedValue} options={options} onChange={changeOption} />;
              }
              if (name === "aspect_ratio") {
                return <PixverseAspectRatioControl key={name} label={label} value={selectedValue} options={options} onChange={changeOption} autoLabel={t("workflow.pixverseAuto")} />;
              }
              if (name === "duration") {
                return <PixverseDurationControl key={name} label={label} value={selectedValue} options={options} onChange={changeOption} autoLabel={t("workflow.pixverseAuto")} />;
              }
              return <ParameterSelect key={name} label={label} value={selectedValue} onChange={changeOption} options={options} />;
            }
            if (spec.type === "integer" || name === "count" || name === "seed") {
              return <label className="workflow-pixverse-number-row node-parameter-number-row" key={name}>
                <span>{label}</span>
                <input
                  className="workflow-pixverse-number nodrag"
                  type="number"
                  min={spec.min}
                  max={spec.max}
                  value={typeof value === "number" ? value : ""}
                  onChange={(event) => {
                    if (event.currentTarget.value === "") return;
                    changeSetting(name, Number(event.currentTarget.value));
                  }}
                />
              </label>;
            }
            return null;
          })}
        </div>
      )}
    </section>
  );
}

function ModelCallParameters({ node }: { node: ScatterNode }): ReactElement {
  const { t } = useI18n();
  const effortOptions: Array<{ value: ModelCallReasoningEffort; label: string }> = [
    { value: "low", label: t("workflow.modelCallEffort.low") },
    { value: "medium", label: t("workflow.modelCallEffort.medium") },
    { value: "high", label: t("workflow.modelCallEffort.high") },
    { value: "xhigh", label: t("workflow.modelCallEffort.xhigh") },
    { value: "max", label: t("workflow.modelCallEffort.max") },
    { value: "ultra", label: t("workflow.modelCallEffort.ultra") }
  ];
  const isCodex = node.data.modelProvider === "codex" || !node.data.modelProvider;
  return (
    <section className="node-parameter-section">
      <h3>{t("workflow.generationParameters")}</h3>
      {isCodex ? <>
        <ParameterSelect
          label={t("workflow.modelCallReasoning")}
          value={node.data.modelEffort || "xhigh"}
          options={effortOptions}
          onChange={(value) => updateNode(node.id, { modelEffort: value as ModelCallReasoningEffort })}
        />
        <Switch label={t("task.planMode")} checked={Boolean(node.data.planMode)} onCheckedChange={(checked) => updateNode(node.id, { planMode: checked })} />
      </> : <p className="node-parameter-empty">{t("workflow.modelCallReasoningUnavailable")}</p>}
    </section>
  );
}

function VideoProcessingParameters({ node }: { node: ScatterNode }): ReactElement {
  const { t } = useI18n();
  const outputVideo = node.data.videoProcessingOutputVideo !== false;
  const outputCover = node.data.videoProcessingOutputCover !== false;
  const compressCover = node.data.videoProcessingCompressCover !== false;
  const selectedSize = `${node.data.videoProcessingWidth || 900}x${node.data.videoProcessingHeight || 1600}`;

  return (
    <section className="node-parameter-section">
      <h3>{t("workflow.generationParameters")}</h3>
      <div className="node-parameter-switches">
        <Switch
          label={t("workflow.videoProcessingOutputVideo")}
          checked={outputVideo}
          onCheckedChange={(checked) => updateNode(node.id, { videoProcessingOutputVideo: checked })}
        />
        <Switch
          label={t("workflow.videoProcessingOutputCover")}
          checked={outputCover}
          onCheckedChange={(checked) => updateNode(node.id, { videoProcessingOutputCover: checked })}
        />
        <Switch
          label={t("workflow.videoProcessingCompressCover")}
          checked={compressCover}
          onCheckedChange={(checked) => updateNode(node.id, { videoProcessingCompressCover: checked })}
        />
      </div>
      <ParameterSelect
        label={t("workflow.resolution")}
        value={selectedSize}
        options={[
          { value: "900x1600", label: "900 × 1600" },
          { value: "900x1200", label: "900 × 1200" },
          { value: "720x1280", label: "720 × 1280" },
          { value: "720x960", label: "720 × 960" }
        ]}
        onChange={(value) => {
          const [width, height] = value.split("x").map(Number);
          updateNode(node.id, { videoProcessingWidth: width, videoProcessingHeight: height });
        }}
      />
      <ParameterSelect
        label={t("workflow.videoProcessingQuality")}
        value={node.data.videoProcessingQuality || "high"}
        options={[
          { value: "high", label: t("workflow.videoProcessingHighQuality") },
          { value: "medium", label: t("workflow.videoProcessingMediumQuality") },
          { value: "small", label: t("workflow.videoProcessingSmallFile") }
        ]}
        onChange={(value) => updateNode(node.id, { videoProcessingQuality: value })}
      />
    </section>
  );
}

function AudioExtractionParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const inputEdge = edges.find((edge) => edge.target === node.id && !edge.targetHandle);
  const input = inputEdge ? nodes.find((item) => item.id === inputEdge.source) : undefined;
  const output = nodes.find((item) => item.id === node.data.audioExtractionOutputNodeId);
  return (
    <section className="node-parameter-section">
      <h3>{t("workflow.audioExtractNode")}</h3>
      <p className="node-parameter-hint">{t("workflow.audioExtractDescription")}</p>
      <div className="node-parameter-preview">
        <span>{t("workflow.audioExtractInputVideo")}</span>
        <span>{input?.data.attachments.find((item) => item.kind === "video")?.originalName || t("workflow.audioExtractMissingVideo")}</span>
      </div>
      <div className="node-parameter-preview">
        <span>{t("results.audios")}</span>
        <span>{output?.data.attachments.find((item) => item.kind === "audio")?.originalName || t("workflow.audioExtractOutputPending")}</span>
      </div>
      {node.data.audioExtractionError ? <p className="workflow-error" role="alert">{node.data.audioExtractionError}</p> : null}
    </section>
  );
}

function MediaParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const mediaKind = mediaKindOf(node);
  const isImage = mediaKind === "image";
  const isTarget = isTargetMediaNode(node, nodes, edges);
  const attachment = mediaKind ? node.data.attachments.find((item) => mediaKindOfAttachment(item) === mediaKind) : undefined;
  if (!mediaKind) {
    return <>
      <section className="node-parameter-section"><h3>{t("workflow.mediaPreview")}</h3><button className="node-parameter-media-action nodrag" type="button" onClick={() => taskNodeActions?.openMediaPickerForNode?.(node.id)}><Icon name="plus-lg" size={14} />{t("workflow.uploadMedia")}</button></section>
      <GenerationSnapshotDetails node={node} />
    </>;
  }
  return (
    <>
      {mediaKind !== "audio" ? <section className="node-parameter-section node-parameter-purpose-section">
        <h3>{t("workflow.mediaPurpose")}</h3>
        <div className="node-parameter-purpose-control" role="radiogroup" aria-label={t("workflow.mediaPurpose")}>
          <button
            className={`node-parameter-purpose-option ${!isTarget ? "is-selected" : ""}`}
            type="button"
            role="radio"
            aria-checked={!isTarget}
            onClick={() => updateNode(node.id, { mediaRole: "reference" })}
          >
            {t("workflow.ordinaryMedia")}
          </button>
          <button
            className={`node-parameter-purpose-option ${isTarget ? "is-selected" : ""}`}
            type="button"
            role="radio"
            aria-checked={isTarget}
            onClick={() => updateNode(node.id, { mediaRole: "target" })}
          >
            {t(isImage ? "workflow.targetPhotoOption" : "workflow.targetVideoOption")}
          </button>
        </div>
        <p className="node-parameter-hint">
          {isTarget
            ? t(isImage ? "workflow.targetPhotoHint" : "workflow.targetVideoHint")
            : t(isImage ? "workflow.referencePhotoHint" : "workflow.referenceVideoHint")}
        </p>
      </section> : null}
      <section className="node-parameter-section node-parameter-media-section">
        <div className="node-parameter-media-heading">
          <h3>{t("workflow.mediaPreview")}</h3>
          <button className="node-parameter-media-action nodrag" type="button" onClick={() => taskNodeActions?.openMediaPickerForNode?.(node.id)}>
            {!attachment ? <Icon name="plus-lg" size={14} /> : null}
            {t(attachment ? "workflow.replaceMedia" : isImage ? "workflow.uploadImage" : mediaKind === "audio" ? "workflow.uploadAudio" : "workflow.uploadVideo")}
          </button>
        </div>
        {attachment ? (
          <>
            <div className={`node-parameter-media-preview${isImage ? " is-compact node-detail-asset-card" : ""}`}>
              {isImage
                ? <img className="node-detail-asset-thumb" src={attachment.fileUrl} alt={attachment.originalName} />
                : mediaKind === "audio"
                  ? <audio controls preload="metadata"><source src={attachment.fileUrl} type={attachment.mime} /></audio>
                  : <video controls preload="metadata" playsInline><source src={attachment.fileUrl} type={attachment.mime} /></video>}
              {isImage ? (
                <span className="node-detail-asset-copy">
                  <strong title={attachment.originalName}>{attachment.originalName}</strong>
                </span>
              ) : null}
            </div>
            {!isImage ? <p className="node-parameter-media-filename" title={attachment.originalName}>{attachment.originalName}</p> : null}
          </>
        ) : (
          <div className="node-parameter-media-empty">
            <Icon name={isImage ? "image-square" : mediaKind === "audio" ? "voice-5-bars, soundwave.svg" : "video"} size={20} />
            <span>{t("workflow.mediaPreviewMissing")}</span>
          </div>
        )}
      </section>
      <GenerationSnapshotDetails node={node} />
    </>
  );
}

function generationReferenceRoleLabel(t: ReturnType<typeof useI18n>["t"], role: VideoGenerationReferenceSnapshot["role"]): string {
  const labels: Record<VideoGenerationReferenceSnapshot["role"], string> = {
    "reference-image": t("workflow.generationReferenceImage"),
    "reference-video": t("workflow.generationReferenceVideo"),
    "reference-audio": t("workflow.generationReferenceAudio"),
    "driving-video": t("workflow.generationDrivingVideo"),
    "character-image": t("workflow.generationCharacterImage")
  };
  return labels[role];
}

function GenerationReferenceCard({ reference, t }: {
  reference: VideoGenerationReferenceSnapshot;
  t: ReturnType<typeof useI18n>["t"];
}): ReactElement {
  const { attachment } = reference;
  const attachmentKind = mediaKindOfAttachment(attachment);
  const [previewOpen, setPreviewOpen] = useState(false);
  useEffect(() => {
    if (!previewOpen) return undefined;
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setPreviewOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewOpen]);
  return (
    <>
      <article className="node-generation-reference-card">
        <button
          className="node-generation-reference-preview"
          type="button"
          aria-label={`${t("workflow.generationPreviewOpen")} · ${attachment.originalName}`}
          title={t("workflow.generationPreviewOpen")}
          onClick={() => setPreviewOpen(true)}
        >
          {attachmentKind === "image"
            ? <img src={attachment.fileUrl} alt="" />
            : attachmentKind === "audio"
              ? <span className="node-generation-reference-audio-icon"><Icon name="voice-5-bars, soundwave.svg" size={24} /></span>
              : <video muted preload="metadata" playsInline><source src={attachment.fileUrl} type={attachment.mime} /></video>}
          <span className="node-generation-reference-preview-hint">{t("workflow.generationPreviewOpen")}</span>
        </button>
        <div className="node-generation-reference-copy">
          <div className="node-generation-reference-role">
            <strong>{generationReferenceRoleLabel(t, reference.role)}</strong>
            {reference.alias ? <span>{reference.alias}</span> : null}
          </div>
          <span className="node-generation-reference-name" title={attachment.originalName}>{attachment.originalName}</span>
          <span className="node-generation-reference-source" title={reference.sourceTitle}>{reference.sourceTitle}</span>
          {reference.purpose ? <span className="node-generation-reference-purpose">{reference.purpose}</span> : null}
        </div>
      </article>
      {previewOpen ? createPortal(
        <div className="generation-reference-lightbox" role="presentation" onMouseDown={() => setPreviewOpen(false)}>
          <section className="generation-reference-lightbox-dialog" role="dialog" aria-modal="true" aria-label={attachment.originalName} onMouseDown={(event) => event.stopPropagation()}>
            <header className="generation-reference-lightbox-header">
              <strong title={attachment.originalName}>{attachment.originalName}</strong>
              <button type="button" className="generation-reference-lightbox-close" aria-label={t("workflow.generationPreviewClose")} onClick={() => setPreviewOpen(false)}>×</button>
            </header>
            {attachmentKind === "image"
              ? <img className="generation-reference-lightbox-media" src={attachment.fileUrl} alt={attachment.originalName} />
              : attachmentKind === "audio"
                ? <audio className="generation-reference-lightbox-audio" src={attachment.fileUrl} controls autoPlay preload="metadata" />
                : <video className="generation-reference-lightbox-media" src={attachment.fileUrl} controls autoPlay playsInline />}
          </section>
        </div>,
        document.body
      ) : null}
    </>
  );
}

function GenerationSnapshotDetails({ node }: { node: ScatterNode }): ReactElement | null {
  const { t } = useI18n();
  const snapshot = node.data.generationSnapshot as VideoGenerationSnapshot | undefined;
  const isGeneratedResult = Boolean(node.data.pixverseGenerationNodeId || node.data.viggleGenerationNodeId || node.data.viggleTrace);
  if (!snapshot && !isGeneratedResult) return null;

  const providerLabel = snapshot?.provider === "pixverse-cli"
    ? t("workflow.pixverseGenerationNode")
    : snapshot?.provider === "viggle-image"
      ? t("workflow.viggleImageGenerationNode")
      : snapshot?.provider === "viggle-remake"
        ? node.data.viggleTrace
          ? t(`workflow.viggleTraceKind.${node.data.viggleTrace.kind}` as "workflow.viggleTraceKind.remake")
          : t("workflow.viggleRemakeNode")
        : "";
  const modeLabel = snapshot?.mode === "image"
    ? t("workflow.generationModeImage")
    : snapshot?.mode === "video"
      ? t("workflow.generationModeVideo")
      : snapshot?.mode === "reference"
        ? t("workflow.generationModeReference")
        : snapshot?.mode === "remake"
          ? t("workflow.generationModeRemake")
          : snapshot?.mode;
  const parameterLabelKeys = {
    quality: "workflow.pixverseQuality",
    resolution: "workflow.pixverseQuality",
    aspect_ratio: "workflow.pixverseAspectRatio",
    aspectRatio: "workflow.pixverseAspectRatio",
    duration: "workflow.pixverseDuration",
    count: "workflow.pixverseCount",
    seed: "workflow.pixverseSeed",
    generate_audio: "workflow.pixverseAudio",
    watermark: "workflow.viggleWatermark",
    enhanceMode: "workflow.viggleEnhanceMode",
    drivingVideoDurationMs: "workflow.generationDrivingVideoDuration"
  } as const;

  return (
    <section className="node-parameter-section node-generation-snapshot-section">
      <h3>{t("workflow.generationRecord")}</h3>
      {snapshot ? (
        <>
          <dl className="node-generation-metadata">
            <div><dt>{t("workflow.generationProvider")}</dt><dd>{providerLabel}</dd></div>
            {snapshot.model ? <div><dt>{t("workflow.generationModel")}</dt><dd>{snapshot.model}</dd></div> : null}
            {modeLabel ? <div><dt>{t("workflow.generationMode")}</dt><dd>{modeLabel}</dd></div> : null}
            <div><dt>{t("workflow.generationTime")}</dt><dd>{new Date(snapshot.createdAt).toLocaleString()}</dd></div>
          </dl>
          <div className="node-generation-prompt">
            <strong>{t("workflow.generationPrompt")}</strong>
            <p>{snapshot.prompt || t("workflow.mediaPreviewMissing")}</p>
          </div>
          {Object.keys(snapshot.parameters).length ? (
            <div className="node-generation-parameters">
              <strong>{t("workflow.generationParameters")}</strong>
              <dl>
                {Object.entries(snapshot.parameters).map(([key, value]) => {
                  const labelKey = parameterLabelKeys[key as keyof typeof parameterLabelKeys];
                  const label = labelKey ? t(labelKey) : key.replaceAll("_", " ");
                  const displayValue = typeof value === "boolean"
                    ? t(value ? "workflow.generationOn" : "workflow.generationOff")
                    : String(value);
                  return <div key={key}><dt>{label}</dt><dd>{displayValue}</dd></div>;
                })}
              </dl>
            </div>
          ) : null}
          <div className="node-generation-references">
            <strong>{t("workflow.generationMaterials")}</strong>
            {snapshot.references === undefined ? (
              <p className="node-parameter-hint">{t("workflow.generationMaterialsUnavailable")}</p>
            ) : snapshot.references.length ? (
              <div className="node-generation-reference-list">
                {snapshot.references.map((reference, index) => <GenerationReferenceCard key={`${reference.attachment.id}-${index}`} reference={reference} t={t} />)}
              </div>
            ) : (
              <p className="node-parameter-hint">{t("workflow.generationMaterialsEmpty")}</p>
            )}
          </div>
          <button
            className="node-generation-retry-button"
            type="button"
            onClick={() => void taskNodeActions?.restoreAndRetryGeneration?.(node.id)}
          >
            <Icon name="arrow-rotate-cw" size={15} />
            {t("workflow.generationRetry")}
          </button>
          {node.data.viggleTrace ? <ViggleTraceDetails trace={node.data.viggleTrace} /> : null}
        </>
      ) : (
        <p className="node-parameter-hint">{t("workflow.generationRecordUnavailable")}</p>
      )}
    </section>
  );
}

function JsonDisclosure({ label, value }: { label: string; value: unknown }): ReactElement | null {
  if (value === undefined) return null;
  return (
    <details className="node-generation-api-details">
      <summary>{label}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

export function ViggleRequestResponseDetails({ request, responses, response }: {
  request?: Record<string, unknown>;
  responses?: ViggleApiExchange[];
  response?: Record<string, unknown>;
}): ReactElement | null {
  const { t } = useI18n();
  const [visibleExchangeCount, setVisibleExchangeCount] = useState(20);
  const exchanges = responses || [];
  if (!request && !response && !exchanges.length) return null;
  const olderExchangeCount = Math.max(0, exchanges.length - visibleExchangeCount);
  const visibleExchanges = exchanges.slice(-visibleExchangeCount);
  return (
    <div className="node-generation-api-log">
      <JsonDisclosure label={t("workflow.viggleRequestParameters")} value={request} />
      {olderExchangeCount ? <button className="node-generation-api-older" type="button" onClick={() => setVisibleExchangeCount((count) => count + 20)}>{t("workflow.viggleShowOlderExchanges", { count: Math.min(20, olderExchangeCount) })}</button> : null}
      {visibleExchanges.map((exchange, index) => (
        <details className="node-generation-api-details" key={`${exchange.at}-${index}`}>
          <summary>{`${exchange.endpoint || "API"} · ${exchange.httpStatus ?? "—"} · ${new Date(exchange.at).toLocaleString()}`}</summary>
          {exchange.request ? <pre><strong>{t("workflow.viggleRequestParameters")}</strong>{"\n"}{JSON.stringify(exchange.request, null, 2)}</pre> : null}
          {exchange.response ? <pre><strong>{t("workflow.viggleResponseData")}</strong>{"\n"}{JSON.stringify(exchange.response, null, 2)}</pre> : null}
        </details>
      ))}
      {!exchanges.length ? <JsonDisclosure label={t("workflow.viggleResponseData")} value={response} /> : null}
    </div>
  );
}

function ViggleTraceDetails({ trace }: { trace: ViggleGenerationTrace }): ReactElement {
  const { t } = useI18n();
  return (
    <section className="node-parameter-section node-generation-trace-section">
      <h3>{t("workflow.viggleApiTrace")}</h3>
      <dl className="node-generation-metadata">
        <div><dt>{t("workflow.viggleRunId")}</dt><dd>{trace.runId}</dd></div>
        {trace.jobId ? <div><dt>{t("workflow.viggleJobId")}</dt><dd>{trace.jobId}</dd></div> : null}
        {trace.stage ? <div><dt>{t("workflow.viggleStageLabel")}</dt><dd>{t(`workflow.viggleSwapDemoStage.${trace.stage}` as "workflow.viggleSwapDemoStage.animate")}</dd></div> : null}
        <div><dt>{t("workflow.viggleStatusLabel")}</dt><dd>{t(`workflow.viggleTraceStatus.${trace.status}` as "workflow.viggleTraceStatus.completed")}</dd></div>
        {trace.costCredits !== undefined ? <div><dt>{t("workflow.viggleCostLabel")}</dt><dd>{trace.costCredits}</dd></div> : null}
      </dl>
      {trace.error ? <p className="workflow-error">{trace.error}</p> : null}
      <ViggleRequestResponseDetails request={trace.request} responses={trace.responses} />
    </section>
  );
}

function ViggleSwapDemoParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const connected = edges.filter((edge) => edge.target === node.id)
    .map((edge) => ({ edge, node: nodes.find((item) => item.id === edge.source) }))
    .filter((item): item is { edge: ScatterEdge; node: ScatterNode } => Boolean(item.node));
  return (
    <>
      <section className="node-parameter-section">
        <h3>{t("workflow.viggleConnectedInputs")}</h3>
        {connected.length ? connected.map(({ edge, node: source }) => {
          const attachment = source.data.attachments[0];
          const text = source.data.nodeKind === "generic-prompt" ? source.data.genericPromptText || source.data.body
            : source.data.nodeKind === "model-call" ? source.data.modelOutputText || source.data.body
              : source.data.body;
          return <div className="node-parameter-connected-media" key={edge.id}>
            {attachment?.kind === "image" ? <img src={attachment.fileUrl} alt="" />
              : attachment?.kind === "video" ? <video src={attachment.fileUrl} muted preload="metadata" playsInline />
                : <span className="node-parameter-connected-media-empty">T</span>}
            <span className="node-parameter-connected-media-copy">
              <strong>{edge.targetHandle || source.data.title}</strong>
              <span title={attachment?.originalName || text}>{attachment?.originalName || text || t("workflow.mediaInputPending")}</span>
            </span>
          </div>;
        }) : <p className="node-parameter-hint">{t("workflow.mediaInputPending")}</p>}
      </section>
      <section className="node-parameter-section">
        <h3>{t("workflow.generationParameters")}</h3>
        <ParameterSelect
          label={t("workflow.viggleEnhanceMode")}
          value={node.data.viggleSwapDemoEnhanceMode || "normal"}
          options={[
            { value: "normal", label: t("workflow.viggleEnhanceNormal") },
            { value: "planner", label: t("workflow.viggleEnhancePlanner") },
            { value: "agent", label: t("workflow.viggleEnhanceAgent") }
          ]}
          onChange={(value) => updateNode(node.id, { viggleSwapDemoEnhanceMode: value })}
        />
        <Switch label={t("workflow.viggleWatermark")} checked={Boolean(node.data.viggleSwapDemoWatermark)} onCheckedChange={(checked) => updateNode(node.id, { viggleSwapDemoWatermark: checked })} />
      </section>
      {node.data.viggleSwapDemoRecords?.map((record) => <section className="node-parameter-section" key={record.runId || `${record.stage}-${record.createdAt}`}>
        <h3>{t(`workflow.viggleSwapDemoStage.${record.stage}` as "workflow.viggleSwapDemoStage.animate")} · {t(`workflow.viggleTraceStatus.${record.status === "ready" ? "completed" : record.status === "failed" ? "failed" : "running"}` as "workflow.viggleTraceStatus.completed")}</h3>
        {record.jobId ? <p className="node-parameter-hint">{t("workflow.viggleJobId")}: {record.jobId}</p> : null}
        {record.error ? <p className="workflow-error">{record.error}</p> : null}
        <ViggleRequestResponseDetails request={record.request} responses={record.responses} response={record.response} />
      </section>)}
    </>
  );
}

function ViggleSwapDemo2Parameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const connected = edges.filter((edge) => edge.target === node.id)
    .map((edge) => ({ edge, node: nodes.find((item) => item.id === edge.source) }))
    .filter((item): item is { edge: ScatterEdge; node: ScatterNode } => Boolean(item.node));
  const record = node.data.viggleSwapDemo2Record;
  return (
    <>
      <section className="node-parameter-section">
        <h3>{t("workflow.viggleConnectedInputs")}</h3>
        {connected.map(({ edge, node: source }) => {
          const attachment = source.data.attachments.find((item) => item.kind === (edge.targetHandle === "source-video" ? "video" : "image"));
          return <div className="node-parameter-connected-media" key={edge.id}>
            {attachment?.kind === "image" ? <img src={attachment.fileUrl} alt="" />
              : attachment?.kind === "video" ? <video src={attachment.fileUrl} muted preload="metadata" playsInline />
                : <span className="node-parameter-connected-media-empty">＋</span>}
            <span className="node-parameter-connected-media-copy"><strong>{edge.targetHandle}</strong><span>{attachment?.originalName || t("workflow.mediaInputPending")}</span></span>
          </div>;
        })}
      </section>
      <section className="node-parameter-section">
        <h3>{t("workflow.generationParameters")}</h3>
        <label className="workflow-swap-demo-animate-prompt">
          <span>{t("workflow.viggleSwapDemo2Prompt")}</span>
          <textarea
            className="nodrag"
            rows={4}
            value={node.data.viggleSwapDemo2Prompt || ""}
            onChange={(event) => updateNode(node.id, { viggleSwapDemo2Prompt: event.currentTarget.value })}
            placeholder={t("workflow.viggleSwapDemo2PromptPlaceholder")}
          />
          <small>{t("workflow.viggleSwapDemo2PromptHint")}</small>
        </label>
        <ParameterSelect label={t("workflow.viggleEnhanceMode")} value={node.data.viggleSwapDemo2EnhanceMode || "normal"} options={[
          { value: "normal", label: t("workflow.viggleEnhanceNormal") },
          { value: "planner", label: t("workflow.viggleEnhancePlanner") },
          { value: "agent", label: t("workflow.viggleEnhanceAgent") }
        ]} onChange={(value) => updateNode(node.id, { viggleSwapDemo2EnhanceMode: value })} />
        <Switch label={t("workflow.viggleWatermark")} checked={Boolean(node.data.viggleSwapDemo2Watermark)} onCheckedChange={(checked) => updateNode(node.id, { viggleSwapDemo2Watermark: checked })} />
      </section>
      {record ? <section className="node-parameter-section">
        <h3>{t("workflow.viggleRunRecordTitle")} · {t(`workflow.viggleTraceStatus.${record.status === "ready" ? "completed" : record.status === "failed" ? "failed" : "running"}` as "workflow.viggleTraceStatus.completed")}</h3>
        {record.jobId ? <p className="node-parameter-hint">{t("workflow.viggleJobId")}: {record.jobId}</p> : null}
        {record.error ? <p className="workflow-error">{record.error}</p> : null}
        <ViggleRequestResponseDetails request={record.request} responses={record.responses} response={record.response} />
      </section> : null}
    </>
  );
}

function ViggleImageParameters({ node }: { node: ScatterNode }): ReactElement {
  const { t } = useI18n();
  const records = node.data.viggleImageRunHistory || [];
  return (
    <>
      <section className="node-parameter-section">
        <h3>{t("workflow.generationModel")}</h3>
        <p className="node-parameter-hint">{t("workflow.viggleImageModelLabel")}</p>
        <p className="node-parameter-hint">{t("workflow.viggleImageConnectReference")}</p>
      </section>
      <section className="node-parameter-section">
        <h3>{t("workflow.viggleImageRunHistory")}</h3>
        {records.length ? records.slice().reverse().map((record) => (
          <article className="node-generation-trace-section" key={record.runId}>
            <dl className="node-generation-metadata">
              <div><dt>{t("workflow.viggleRunId")}</dt><dd>{record.runId}</dd></div>
              {record.jobId ? <div><dt>{t("workflow.viggleJobId")}</dt><dd>{record.jobId}</dd></div> : null}
              <div><dt>{t("workflow.viggleStatusLabel")}</dt><dd>{t(`workflow.viggleTraceStatus.${record.status === "ready" ? "completed" : record.status === "failed" ? "failed" : "running"}` as "workflow.viggleTraceStatus.completed")}</dd></div>
              <div><dt>{t("workflow.generationTime")}</dt><dd>{new Date(record.createdAt).toLocaleString()}</dd></div>
            </dl>
            {record.generationSnapshot ? <div className="node-generation-prompt"><strong>{t("workflow.generationPrompt")}</strong><p>{record.generationSnapshot.prompt}</p></div> : null}
            {record.error ? <p className="workflow-error">{record.error}</p> : null}
            <ViggleRequestResponseDetails request={record.request} responses={record.responses} />
          </article>
        )) : <p className="node-parameter-hint">{t("workflow.viggleNoRuns")}</p>}
      </section>
    </>
  );
}

function VideoFrameExtractionParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const sourceId = edges.find((edge) => edge.target === node.id && !edge.targetHandle)?.source;
  const source = nodes.find((item) => item.id === sourceId);
  const video = source?.data.attachments.find((item) => item.kind === "video");
  const output = nodes.find((item) => item.id === node.data.videoFrameExtractionOutputNodeId);
  const image = output?.data.attachments.find((item) => item.kind === "image");
  return (
    <>
      <section className="node-parameter-section">
        <h3>{t("workflow.frameExtractInput")}</h3>
        {video ? <div className="node-parameter-media-preview"><video controls preload="metadata" playsInline><source src={video.fileUrl} type={video.mime} /></video></div> : <p className="node-parameter-hint">{t("workflow.frameExtractMissingVideo")}</p>}
        {video ? <p className="node-parameter-media-filename" title={video.originalName}>{video.originalName}</p> : null}
      </section>
      <section className="node-parameter-section">
        <h3>{t("workflow.frameExtractOutputNode")}</h3>
        {image ? <><div className="node-parameter-media-preview is-compact"><img src={image.fileUrl} alt={image.originalName} /></div><p className="node-parameter-media-filename">{image.originalName}</p></> : <p className="node-parameter-hint">{t("workflow.frameExtractOutputMissing")}</p>}
        <p className="node-parameter-hint">{t("workflow.frameExtractDescription")}</p>
      </section>
    </>
  );
}

function VideoFirstFrameReplaceParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  const connectedMedia = [...new Set(edges.filter((edge) => edge.target === node.id).map((edge) => edge.source))]
    .map((sourceId) => nodes.find((item) => item.id === sourceId))
    .filter((item): item is ScatterNode => Boolean(item && isMediaNode(item)))
    .sort((a, b) => (mediaKindOf(a) === "video" ? 1 : 0) - (mediaKindOf(b) === "video" ? 1 : 0));
  const imageNodes = connectedMedia.filter((item) => mediaKindOf(item) === "image");
  const savedOrder = node.data.videoFirstFrameReplaceImageOrder || [];
  const orderedImages = [...imageNodes].sort((a, b) => {
    const ai = savedOrder.indexOf(a.id);
    const bi = savedOrder.indexOf(b.id);
    return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
  });
  const orderedMedia = [...orderedImages, ...connectedMedia.filter((item) => mediaKindOf(item) !== "image")];
  const reorderImages = (sourceId: string, targetId: string): void => {
    if (sourceId === targetId) return;
    const ids = orderedImages.map((item) => item.id);
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    updateNode(node.id, { videoFirstFrameReplaceImageOrder: ids, videoFirstFrameReplaceStatus: "idle", videoFirstFrameReplaceError: undefined });
  };
  const handleImageDragStart = (event: DragEvent<HTMLDivElement>, imageId: string): void => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", imageId);
  };
  const handleImageDrop = (event: DragEvent<HTMLDivElement>, targetId: string): void => {
    event.preventDefault();
    const sourceId = event.dataTransfer.getData("text/plain");
    reorderImages(sourceId, targetId);
  };
  const replaceAtSeconds = node.data.videoFirstFrameReplaceAtSeconds ?? 0;
  const videoNode = connectedMedia.find((item) => mediaKindOf(item) === "video");
  const video = videoNode?.data.attachments.find((item) => item.kind === "video");
  const status = node.data.videoFirstFrameReplaceStatus;
  return (
    <>
      <section className="node-parameter-section">
        <h3>{t("workflow.firstFrameReplaceInputs")}</h3>
        <div className="node-parameter-connected-media-list">
          {orderedMedia.length ? orderedMedia.map((mediaNode, index) => {
            const kind = mediaKindOf(mediaNode);
            const attachment = kind ? mediaNode.data.attachments.find((item) => item.kind === kind) : undefined;
            const imageIndex = orderedImages.findIndex((item) => item.id === mediaNode.id);
            const label = kind === "image" ? t(imageIndex === 1 ? "workflow.firstFrameReplaceEndImageInput" : "workflow.firstFrameReplaceImageInput")
              : kind === "video" ? t("workflow.firstFrameReplaceVideoInput")
                : t("workflow.mediaInputPending");
            return (
              <div
                className={`node-parameter-connected-media ${kind === "image" ? "is-draggable" : ""}`}
                key={mediaNode.id}
                draggable={kind === "image"}
                onDragStart={kind === "image" ? (event) => handleImageDragStart(event, mediaNode.id) : undefined}
                onDragOver={kind === "image" ? (event) => event.preventDefault() : undefined}
                onDrop={kind === "image" ? (event) => handleImageDrop(event, mediaNode.id) : undefined}
                title={kind === "image" ? t("workflow.firstFrameReplaceDragImageHint") : undefined}
              >
                <span className="node-parameter-connected-media-order">{kind === "image" ? imageIndex + 1 : index + 1}</span>
                {attachment?.kind === "image" ? <img src={attachment.fileUrl} alt={attachment.originalName} />
                  : attachment?.kind === "video" ? <video src={attachment.fileUrl} muted preload="metadata" playsInline />
                    : <span className="node-parameter-connected-media-empty">＋</span>}
                <span className="node-parameter-connected-media-copy">
                  <strong>{label}</strong>
                  <span title={attachment?.originalName || mediaNode.data.title}>{attachment?.originalName || mediaNode.data.title || t("workflow.mediaInputPending")}</span>
                </span>
              </div>
            );
          }) : <p className="node-parameter-hint">{t("workflow.firstFrameReplaceMissingImage")} {t("workflow.firstFrameReplaceMissingVideo")}</p>}
        </div>
      </section>
      <section className="node-parameter-section">
        <h3>{t("workflow.generationParameters")}</h3>
        <label className="workflow-pixverse-number-row node-parameter-number-row">
          <span>{t("workflow.firstFrameReplaceAtSeconds")}</span>
          <input
            className="workflow-pixverse-number nodrag"
            type="number"
            min="0"
            max={video?.durationMs ? Math.max(0, video.durationMs / 1000 - 0.001) : undefined}
            step="0.1"
            value={replaceAtSeconds}
            onChange={(event) => {
              const value = Number(event.currentTarget.value);
              if (!Number.isFinite(value) || value < 0) return;
              updateNode(node.id, { videoFirstFrameReplaceAtSeconds: value, videoFirstFrameReplaceStatus: "idle", videoFirstFrameReplaceError: undefined });
            }}
          />
        </label>
        <Switch
          label={t("workflow.firstFrameReplaceEndFrame")}
          checked={Boolean(node.data.videoFirstFrameReplaceEndFrame)}
          onCheckedChange={(checked) => updateNode(node.id, { videoFirstFrameReplaceEndFrame: checked, videoFirstFrameReplaceStatus: "idle", videoFirstFrameReplaceError: undefined })}
        />
        <p className="node-parameter-hint">{t("workflow.firstFrameReplaceParameterHint")}</p>
      </section>
      {status === "replacing" ? <p className="node-parameter-run-status is-running" role="status" aria-live="polite">{t("workflow.firstFrameReplaceRunning")}</p> : null}
      {status === "completed" ? <p className="node-parameter-run-status is-completed" role="status">{t("workflow.firstFrameReplaceReady")}</p> : null}
      {node.data.videoFirstFrameReplaceError ? <p className="workflow-error" role="alert">{node.data.videoFirstFrameReplaceError}</p> : null}
    </>
  );
}

function XyqAudioParameters({ node }: { node: ScatterNode }): ReactElement {
  const { t } = useI18n();
  const duration = node.data.genAudioDuration ?? 15;
  return (
    <section className="node-parameter-section">
      <h3>{t("workflow.generationParameters")}</h3>
      <label className="node-parameter-field">
        <span>{t("xyqGen.model")}</span>
        <input
          className="nodrag"
          value={node.data.genAudioModel || ""}
          placeholder={t("xyqGen.audioNotConnected")}
          onChange={(event) => updateNode(node.id, { genAudioModel: event.currentTarget.value || undefined })}
        />
      </label>
      <ParameterSelect
        label={t("xyqGen.duration")}
        value={String(duration)}
        options={[5, 10, 15, 30, 60].map((seconds) => ({ value: String(seconds), label: t("xyqGen.durationSeconds", { seconds }) }))}
        onChange={(value) => updateNode(node.id, { genAudioDuration: Number(value) })}
      />
      <p className="node-parameter-hint">{t("xyqGen.audioHint")}</p>
    </section>
  );
}

export function NodeParameters({ node, nodes, edges }: { node: ScatterNode; nodes: ScatterNode[]; edges: ScatterEdge[] }): ReactElement {
  const { t } = useI18n();
  switch (node.data.nodeKind) {
    case "image-reference":
    case "video-reference":
    case "media-reference":
      return <MediaParameters node={node} nodes={nodes} edges={edges} />;
    case "depth-conversion": return <DepthParameters node={node} nodes={nodes} edges={edges} />;
    case "video-frame-extract": return <VideoFrameExtractionParameters node={node} nodes={nodes} edges={edges} />;
    case "audio-extract": return <AudioExtractionParameters node={node} nodes={nodes} edges={edges} />;
    case "video-processing": return <VideoProcessingParameters node={node} />;
    case "video-first-frame-replace": return <VideoFirstFrameReplaceParameters node={node} nodes={nodes} edges={edges} />;
    case "pixverse-generation":
    case "pixverse-image-generation":
    case "pixverse-video-generation":
    case "image-generation":
    case "video-generation": return <PixverseParameters node={node} />;
    case "audio-generation": return <XyqAudioParameters node={node} />;
    case "text-note": return <ModelCallParameters node={node} />;
    case "viggle-remake": return <ViggleParameters node={node} />;
    case "viggle-image-generation": return <ViggleImageParameters node={node} />;
    case "viggle-swap-demo": return <ViggleSwapDemoParameters node={node} nodes={nodes} edges={edges} />;
    case "viggle-swap-demo2": return <ViggleSwapDemo2Parameters node={node} nodes={nodes} edges={edges} />;
    case "model-call": return <ModelCallParameters node={node} />;
    case undefined:
    case "task":
    case "generic-prompt":
    case "seedance-generation":
      return <p className="node-parameter-empty">{t("drawer.noNodeParameters")}</p>;
    default:
      return <p className="node-parameter-empty">{t("drawer.noNodeParameters")}</p>;
  }
}
