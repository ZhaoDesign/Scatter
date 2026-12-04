import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { NodeResizer } from "@xyflow/react";
import type { ModelCallProvider, ScatterNode, ScatterNodeData, TaskReferenceAssignment } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { useScatterStore } from "../store/scatterStore";
import { taskNodeActions } from "./nodeRuntimeActions";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";
import { TooltipAnchor } from "./ui/tooltip";
import { AutoResizeTextarea } from "./ui/auto-resize-textarea";
import { NodeShell } from "./WorkflowNode";
import { useImeDraft, useLocalReferenceMedia } from "./XyqGenNode";

type Props = { id: string; data: ScatterNodeData; selected?: boolean };

const DEFAULT_WIDTH = 380;
const MIN_WIDTH = 240;
const MIN_HEIGHT = 140;

const ENDPOINT_PRESETS = [
  { id: "openai", label: "OpenAI", url: "https://api.openai.com/v1" },
  { id: "deepseek", label: "DeepSeek", url: "https://api.deepseek.com/v1" },
  { id: "qwen", label: "Qwen / DashScope", url: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { id: "openrouter", label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { id: "siliconflow", label: "SiliconFlow", url: "https://api.siliconflow.cn/v1" },
  { id: "moonshot", label: "Moonshot AI", url: "https://api.moonshot.cn/v1" },
  { id: "zhipu", label: "Zhipu AI", url: "https://open.bigmodel.cn/api/paas/v4" },
  { id: "ollama", label: "Ollama (local)", url: "http://localhost:11434/v1" }
];

function XyqReferenceRow({ mediaNode, assignment, canMoveUp, canMoveDown, onAliasChange, onPurposeChange, onRoleChange, onMove, onUnlink, onInsert }: {
  mediaNode: ScatterNode;
  assignment: TaskReferenceAssignment;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onAliasChange: (alias: string) => void;
  onPurposeChange: (purpose: string) => void;
  onRoleChange: (analysisOnly: boolean) => void;
  onMove: (direction: -1 | 1) => void;
  onUnlink: () => void;
  onInsert: (alias: string) => void;
}): ReactElement {
  const { t } = useI18n();
  const attachment = mediaNode.data.attachments[0];
  const [aliasDraft, setAliasDraft] = useState(assignment.alias);
  const [purposeDraft, setPurposeDraft] = useState(assignment.purpose);

  useEffect(() => setAliasDraft(assignment.alias), [assignment.alias]);
  useEffect(() => setPurposeDraft(assignment.purpose), [assignment.purpose]);

  const commitAlias = (): void => {
    if (aliasDraft.trim() !== assignment.alias) onAliasChange(aliasDraft);
    setAliasDraft(assignment.alias);
  };
  const commitPurpose = (): void => {
    if (purposeDraft !== assignment.purpose) onPurposeChange(purposeDraft);
    setPurposeDraft(assignment.purpose);
  };

  return (
    <div className="reference-row nodrag">
      <div className="reference-row-media">
        {attachment && attachment.kind === "image" ? (
          <img className="reference-thumb" src={attachment.fileUrl} alt={attachment.originalName} />
        ) : (
          <span className="reference-type-icon">
            <Icon name={assignment.kind === "video" ? "video" : "image-square, picture, library.svg"} size={14} />
          </span>
        )}
      </div>
      <div className="reference-row-body">
        <div className="reference-row-line">
          <select
            className="reference-role"
            value={assignment.analysisOnly ? "analysis" : "reference"}
            onChange={(event) => onRoleChange(event.target.value === "analysis")}
            aria-label={t("task.referenceRoleLabel")}
          >
            <option value="reference">{t("task.referenceRoleNumbered")}</option>
            <option value="analysis">{t("task.referenceRoleAnalysisOnly")}</option>
          </select>
          {assignment.analysisOnly ? (
            <span className="reference-alias-badge">{t("task.referenceAnalysisOnlyBadge")}</span>
          ) : (
            <input
              className="reference-alias"
              value={aliasDraft}
              aria-label={t("task.referenceAlias")}
              spellCheck={false}
              onChange={(event) => setAliasDraft(event.currentTarget.value)}
              onBlur={commitAlias}
              onKeyDown={(event) => {
                if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
              }}
            />
          )}
          <span className="reference-row-name" title={attachment?.originalName || mediaNode.data.title}>
            {attachment?.originalName || mediaNode.data.title}
          </span>
        </div>
        <input
          className="reference-purpose"
          value={purposeDraft}
          placeholder={t("task.referencePurposePlaceholder")}
          onChange={(event) => setPurposeDraft(event.currentTarget.value)}
          onBlur={commitPurpose}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="reference-row-actions">
        <TooltipAnchor label={t("task.referenceMoveUp")}>
          <IconButton className="nodrag" filled={false} icon="chevron-up" size="sm" aria-label={t("task.referenceMoveUp")} disabled={!canMoveUp} onClick={() => onMove(-1)} />
        </TooltipAnchor>
        <TooltipAnchor label={t("task.referenceMoveDown")}>
          <IconButton className="nodrag" filled={false} icon="chevron-down" size="sm" aria-label={t("task.referenceMoveDown")} disabled={!canMoveDown} onClick={() => onMove(1)} />
        </TooltipAnchor>
        <TooltipAnchor label={t("task.referenceInsert")}>
          <IconButton className="nodrag" filled={false} icon="plus-lg" size="sm" aria-label={t("task.referenceInsert")} disabled={assignment.analysisOnly || !assignment.alias} onClick={() => onInsert(assignment.alias)} />
        </TooltipAnchor>
        <TooltipAnchor label={t("task.referenceUnlink")}>
          <IconButton className="nodrag" filled={false} icon="x" size="sm" aria-label={t("task.referenceUnlink")} onClick={onUnlink} />
        </TooltipAnchor>
      </div>
    </div>
  );
}

export function XyqTextNode({ id, data, selected }: Props): ReactElement {
  const { t } = useI18n();
  const nodeWidth = useScatterStore((state) => state.nodes.find((item) => item.id === id)?.width);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [referencesExpanded, setReferencesExpanded] = useState(true);

  const provider: ModelCallProvider = data.modelProvider || "codex";
  const apiBaseUrl = data.modelApiBaseUrl || (provider === "anthropic" ? "https://api.anthropic.com/v1" : "https://api.openai.com/v1");
  const [baseUrlDraft, setBaseUrlDraft] = useState(apiBaseUrl);
  const [models, setModels] = useState<Array<{ id: string; displayName: string }>>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | undefined>();

  const body = useImeDraft(data.body, (next) => taskNodeActions?.updateNodeData(id, { body: next }));
  const bodyDraftRef = useRef(data.body);
  bodyDraftRef.current = body.draft;

  const connectedReferences = useLocalReferenceMedia(id);
  const ownAttachments = data.attachments;

  useEffect(() => setBaseUrlDraft(apiBaseUrl), [apiBaseUrl]);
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
  }, [apiBaseUrl, data.modelName, id, provider]);

  const handleInsertReference = (alias: string): void => {
    const textarea = bodyRef.current;
    const start = textarea?.selectionStart ?? bodyDraftRef.current.length;
    const end = textarea?.selectionEnd ?? start;
    const current = bodyDraftRef.current;
    const next = `${current.slice(0, start)}${alias}${current.slice(end)}`;
    bodyDraftRef.current = next;
    taskNodeActions?.updateNodeData(id, { body: next });
    const caret = start + alias.length;
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(caret, caret);
    });
  };

  const handleResizeEnd = (_event: unknown, params: { width: number; height: number }): void => {
    // NodeResizer already wrote the new dimensions into the live canvas via
    // onNodesChange; commit them so the size survives save/undo.
    const state = useScatterStore.getState();
    state.commitCanvasChange({
      nodes: state.nodes.map((item) => item.id === id
        ? { ...item, width: Math.max(MIN_WIDTH, Math.round(params.width)), height: Math.max(MIN_HEIGHT, Math.round(params.height)) }
        : item)
    });
  };

  const rootStyle: CSSProperties = { width: nodeWidth ?? DEFAULT_WIDTH };

  return (
    <NodeShell id={id} data={data} selected={selected} icon="notepad" rootStyle={rootStyle} resizer={(
      <NodeResizer
        nodeId={id}
        isVisible={Boolean(selected)}
        minWidth={MIN_WIDTH}
        minHeight={MIN_HEIGHT}
        color="#7c3aed"
        handleClassName="xyq-text-node-resize-handle"
        handleStyle={{ width: 8, height: 8 }}
        lineClassName="xyq-text-node-resize-line"
        onResizeEnd={handleResizeEnd}
      />
    )}>
      <div className="xyq-text-node nodrag">
        <label className="xyq-text-node-model">
          <span>{t("xyqText.model")}</span>
          <select
            className="nodrag"
            value={provider}
            onChange={(event) => {
              const nextProvider = event.currentTarget.value as ModelCallProvider;
              taskNodeActions?.updateNodeData(id, {
                modelProvider: nextProvider,
                ...(nextProvider === "anthropic" ? { modelApiBaseUrl: "https://api.anthropic.com/v1" } : nextProvider === "openai-compatible" ? { modelApiBaseUrl: "https://api.openai.com/v1" } : {}),
                modelName: "",
                modelStatus: "idle",
                modelError: undefined
              });
            }}
          >
            <option value="codex">{t("workflow.modelCallProvider.codex")}</option>
            <option value="gemini">{t("workflow.modelCallProvider.gemini")}</option>
            <option value="openai-compatible">{t("workflow.modelCallProvider.compatible")}</option>
            <option value="anthropic">{t("workflow.modelCallProvider.anthropic")}</option>
          </select>
          <select
            className="nodrag"
            value={data.modelName || ""}
            disabled={catalogLoading || models.length === 0}
            onChange={(event) => taskNodeActions?.updateNodeData(id, { modelName: event.currentTarget.value, modelStatus: "idle", modelError: undefined })}
          >
            {!models.length ? <option value="">{catalogLoading ? t("workflow.modelCallModelsLoading") : t("workflow.modelCallModelsUnavailable")}</option> : null}
            {models.map((model) => <option key={model.id} value={model.id}>{model.displayName}</option>)}
          </select>
        </label>
        {provider === "openai-compatible" ? (
          <label className="xyq-text-node-base-url">
            <span>{t("workflow.modelCallBaseUrl")}</span>
            <select
              className="nodrag"
              value={ENDPOINT_PRESETS.find((preset) => preset.url === apiBaseUrl)?.id || "custom"}
              onChange={(event) => {
                const preset = ENDPOINT_PRESETS.find((item) => item.id === event.currentTarget.value);
                if (!preset) return;
                setBaseUrlDraft(preset.url);
                taskNodeActions?.updateNodeData(id, { modelApiBaseUrl: preset.url, modelName: "", modelStatus: "idle" });
              }}
            >
              {ENDPOINT_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
              <option value="custom">{t("workflow.modelCallCustomEndpoint")}</option>
            </select>
            <input
              className="nodrag"
              value={baseUrlDraft}
              placeholder="https://api.openai.com/v1"
              onChange={(event) => setBaseUrlDraft(event.currentTarget.value)}
              onBlur={() => taskNodeActions?.updateNodeData(id, { modelApiBaseUrl: baseUrlDraft.trim(), modelName: "", modelStatus: "idle" })}
            />
          </label>
        ) : null}
        {catalogError ? <p className="xyq-gen-hint" role="status">{t("workflow.modelCallModelsFailed")}</p> : null}

        <AutoResizeTextarea
          ref={bodyRef}
          nodeId={id}
          className="xyq-text-node-body nodrag"
          value={body.draft}
          placeholder={t("xyqText.bodyPlaceholder")}
          onChange={(event) => body.onChange(event.currentTarget.value)}
          onCompositionStart={body.onCompositionStart}
          onCompositionEnd={body.onCompositionEnd}
          onFocus={body.onFocus}
          onBlur={body.onBlur}
        />

        <div className="xyq-text-node-actions">
          <button
            type="button"
            className="xyq-text-node-add-reference"
            onClick={() => {
              if (taskNodeActions?.openMediaPickerForNode) taskNodeActions.openMediaPickerForNode(id);
              else void taskNodeActions?.chooseFilesForNode(id);
            }}
          >
            <Icon name="plus-lg" size={14} />
            {t("xyqText.addReference")}
          </button>
          <span className="xyq-text-node-hint">{t("xyqText.modelHint")}</span>
        </div>

        {ownAttachments.length ? (
          <div className="xyq-text-node-attachments">
            {ownAttachments.map((attachment) => (
              <span className="xyq-text-node-attachment" key={attachment.id} title={attachment.originalName}>
                {attachment.kind === "image" ? <img src={attachment.fileUrl} alt={attachment.originalName} /> : <Icon name={attachment.kind === "video" ? "video" : "voice-5-bars, soundwave.svg"} size={14} />}
                <span>{attachment.originalName}</span>
                <button type="button" aria-label={t("xyqGen.removeMedia")} onClick={() => taskNodeActions?.removeAttachment(id, attachment.id)}>
                  <Icon name="x" size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="reference-section nodrag">
          <button
            type="button"
            className="reference-section-header"
            onClick={() => setReferencesExpanded((open) => !open)}
            aria-expanded={referencesExpanded}
          >
            <Icon name="chevron-down" size={13} className={referencesExpanded ? "" : "reference-chevron-collapsed"} />
            <span>{t("xyqGen.references")}</span>
            <span className="reference-section-count">{connectedReferences.length}</span>
          </button>
          {referencesExpanded ? (
            <div className="reference-list">
              {connectedReferences.length ? (
                <>
                  <div className="reference-list-hint">{t("task.referenceAliasHint")}</div>
                  {connectedReferences.map(({ node, assignment }, index) => (
                    <XyqReferenceRow
                      key={node.id}
                      mediaNode={node}
                      assignment={assignment}
                      canMoveUp={index > 0}
                      canMoveDown={index < connectedReferences.length - 1}
                      onAliasChange={(alias) => taskNodeActions?.updateReferenceAlias(id, node.id, alias)}
                      onPurposeChange={(purpose) => taskNodeActions?.updateReferencePurpose(id, node.id, purpose)}
                      onRoleChange={(analysisOnly) => taskNodeActions?.updateReferenceRole(id, node.id, analysisOnly)}
                      onMove={(direction) => taskNodeActions?.moveReference(id, node.id, direction)}
                      onUnlink={() => taskNodeActions?.unlinkReference(id, node.id)}
                      onInsert={handleInsertReference}
                    />
                  ))}
                </>
              ) : (
                <p className="xyq-gen-hint">{t("xyqText.noReferences")}</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </NodeShell>
  );
}
