import { useEffect, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { GenerationRunRecord, HistoryVersion } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

interface HistoryDialogProps {
  open: boolean;
  projectPath: string | null;
  canvasId?: string;
  refreshKey?: number;
  generationRuns?: GenerationRunRecord[];
  existingOutputNodeIds?: string[];
  existingOutputAttachmentIds?: string[];
  previewingVersionId?: string | null;
  onOpenChange: (open: boolean) => void;
  onPreview: (versionId: string) => Promise<void>;
  onRestore: (versionId: string) => Promise<void>;
  onCreateVersion: (label: string) => Promise<void>;
  onSelectOutput: (nodeId: string) => void;
  onRestoreRun: (run: GenerationRunRecord) => void;
  onRerun: (run: GenerationRunRecord) => Promise<void>;
  onDeleteRun: (run: GenerationRunRecord) => Promise<void>;
}

export function HistoryDialog({ open, projectPath, canvasId, refreshKey = 0, generationRuns = [], existingOutputNodeIds = [], existingOutputAttachmentIds = [], previewingVersionId = null, onOpenChange, onPreview, onRestore, onCreateVersion, onSelectOutput, onRestoreRun, onRerun, onDeleteRun }: HistoryDialogProps): ReactElement {
  const { t, language } = useI18n();
  const [versions, setVersions] = useState<HistoryVersion[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createFormOpen, setCreateFormOpen] = useState(false);
  const [versionName, setVersionName] = useState("");
  const [autosavesExpanded, setAutosavesExpanded] = useState(true);
  const [namedExpanded, setNamedExpanded] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [activeTab, setActiveTab] = useState<"canvas" | "runs">("canvas");
  const [actingOnRunId, setActingOnRunId] = useState<string | null>(null);
  const [runActionError, setRunActionError] = useState<{ runId: string; message: string } | null>(null);

  useEffect(() => {
    if (!open || !projectPath) return;
    let active = true;
    setError(null);
    setNow(Date.now());
    void window.scatter.listHistoryVersions(projectPath, canvasId)
      .then((list) => { if (active) setVersions(list); })
      .catch(() => { if (active) setError(t("history.restoreFailed")); });
    return () => { active = false; };
  }, [canvasId, open, projectPath, refreshKey, reloadToken, t]);

  const manualVersions = versions.filter((version) => version.kind === "manual");
  const autosaves = versions.filter((version) => version.kind !== "manual");

  async function restore(version: HistoryVersion): Promise<void> {
    if (!window.confirm(t("history.restoreConfirm"))) return;
    setRestoringId(version.id);
    setError(null);
    try {
      await onRestore(version.id);
      onOpenChange(false);
    } catch {
      setError(t("history.restoreFailed"));
    } finally {
      setRestoringId(null);
    }
  }

  async function preview(version: HistoryVersion): Promise<void> {
    setPreviewingId(version.id);
    setError(null);
    try {
      await onPreview(version.id);
    } catch {
      setError(t("history.previewFailed"));
    } finally {
      setPreviewingId(null);
    }
  }

  async function saveVersion(): Promise<void> {
    if (!versionName.trim()) return;
    setError(null);
    try {
      await onCreateVersion(versionName.trim());
      setVersionName("");
      setCreateFormOpen(false);
      setReloadToken((current) => current + 1);
    } catch {
      setError(t("history.saveFailed"));
    }
  }

  async function rerun(run: GenerationRunRecord): Promise<void> {
    setActingOnRunId(run.runId);
    setRunActionError(null);
    try {
      await onRerun(run);
    } catch (error) {
      setRunActionError({ runId: run.runId, message: error instanceof Error ? error.message : "Could not run this configuration." });
    } finally {
      setActingOnRunId(null);
    }
  }

  async function deleteRun(run: GenerationRunRecord): Promise<void> {
    setActingOnRunId(run.runId);
    setRunActionError(null);
    try {
      await onDeleteRun(run);
    } catch (error) {
      setRunActionError({ runId: run.runId, message: error instanceof Error ? error.message : "Could not delete this run record." });
    } finally {
      setActingOnRunId(null);
    }
  }

  function formatVersionTime(version: HistoryVersion): string {
    return new Date(version.createdAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  function formatRunStatus(status: GenerationRunRecord["status"]): string {
    if (status === "running") return t("history.runStatus.running");
    if (status === "completed") return t("history.runStatus.completed");
    if (status === "cancelled") return t("history.runStatus.cancelled");
    return t("history.runStatus.failed");
  }

  function versionRow(version: HistoryVersion): ReactElement {
    return (
      <div
        key={version.id}
        className={`history-panel-version ${previewingVersionId === version.id ? "is-previewing" : ""} ${previewingId === version.id ? "is-loading-preview" : ""} ${restoringId === version.id ? "is-restoring" : ""}`}
      >
        <button
          type="button"
          className="history-panel-version-preview"
          aria-pressed={previewingVersionId === version.id}
          disabled={previewingId !== null || restoringId !== null}
          onClick={() => void preview(version)}
          title={version.label}
        >
          <span className="history-panel-version-symbol" aria-hidden="true">
            <Icon name={previewingVersionId === version.id ? "eye" : "clock"} size={15} />
          </span>
          <span className="history-panel-version-copy">
            <strong>{version.kind === "manual" ? version.label : formatVersionTime(version)}</strong>
            <small>{version.kind === "manual" ? formatVersionTime(version) : t("history.autosavedByYou")}</small>
          </span>
          <span className="history-panel-preview-action">{previewingId === version.id || previewingVersionId === version.id ? t("history.previewing") : t("history.preview")}</span>
        </button>
        <IconButton
          className="history-panel-version-restore"
          filled={false}
          icon="arrow-rotate-ccw"
          size="sm"
          aria-label={t("history.restore")}
          title={t("history.restore")}
          disabled={restoringId !== null || previewingId !== null}
          loading={restoringId === version.id}
          onClick={() => void restore(version)}
        />
      </div>
    );
  }

  return (
    <RadixDialog.Root open={open} modal={false} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Content
          className="history-panel"
          aria-describedby="history-panel-shortcut-hint"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <header className="history-panel-header">
            <RadixDialog.Title className="history-panel-title">{t("history.title")}</RadixDialog.Title>
            <div className="history-panel-actions">
              <IconButton
                className="history-panel-action"
                filled={false}
                icon="plus"
                size="sm"
                aria-label={t("history.addVersion")}
                title={t("history.addVersion")}
                disabled={previewingVersionId !== null || previewingId !== null || restoringId !== null}
                onClick={() => {
                  setVersionName(t("history.manualDefaultLabel"));
                  setCreateFormOpen((current) => !current);
                }}
              />
              <RadixDialog.Close asChild>
                <IconButton className="history-panel-action" filled={false} icon="x" size="sm" aria-label={t("history.close")} />
              </RadixDialog.Close>
            </div>
          </header>
          <p className="history-panel-hint" id="history-panel-shortcut-hint">{t("history.shortcutHint")}</p>
          <div className="history-panel-tabs" role="tablist" aria-label={t("history.title")}>
            <button type="button" role="tab" aria-selected={activeTab === "canvas"} className={activeTab === "canvas" ? "is-active" : ""} onClick={() => setActiveTab("canvas")}>{t("history.canvasTab")}</button>
            <button type="button" role="tab" aria-selected={activeTab === "runs"} className={activeTab === "runs" ? "is-active" : ""} onClick={() => setActiveTab("runs")}>{t("history.generationTab", { count: generationRuns.length })}</button>
          </div>
          {createFormOpen ? (
            <div className="history-panel-create-form">
              <input
                autoFocus
                value={versionName}
                placeholder={t("history.versionNamePlaceholder")}
                aria-label={t("history.versionNamePlaceholder")}
                onChange={(event) => setVersionName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void saveVersion();
                  if (event.key === "Escape") setCreateFormOpen(false);
                }}
              />
              <button type="button" className="history-panel-save-button" disabled={!versionName.trim()} onClick={() => void saveVersion()}>
                {t("history.saveVersion")}
              </button>
            </div>
          ) : null}
          {error ? <p className="history-panel-error" role="alert">{error}</p> : null}
          {activeTab === "canvas" ? <div className="history-panel-list">
            <div className="history-panel-latest">
              <span className="history-panel-latest-icon"><Icon name="history" size={15} /></span>
              <span className="history-panel-version-copy">
                <strong>{t("history.latest")}</strong>
                <small>{t("history.currentVersion")}</small>
              </span>
              <time>{new Date(now).toLocaleTimeString(language === "zh" ? "zh-CN" : "en-US", { hour: "numeric", minute: "2-digit" })}</time>
            </div>
            <section className="history-panel-group">
              <button className="history-panel-group-toggle" type="button" aria-expanded={autosavesExpanded} onClick={() => setAutosavesExpanded((current) => !current)}>
                <Icon className={autosavesExpanded ? "" : "is-collapsed"} name="chevron-down" size={15} />
                <strong>{t("history.autosaveGroup", { count: autosaves.length })}</strong>
              </button>
              {autosavesExpanded ? autosaves.map(versionRow) : null}
            </section>
            {manualVersions.length ? (
              <section className="history-panel-group">
                <button className="history-panel-group-toggle" type="button" aria-expanded={namedExpanded} onClick={() => setNamedExpanded((current) => !current)}>
                  <Icon className={namedExpanded ? "" : "is-collapsed"} name="chevron-down" size={15} />
                  <strong>{t("history.namedGroup", { count: manualVersions.length })}</strong>
                </button>
                {namedExpanded ? manualVersions.map(versionRow) : null}
              </section>
            ) : null}
            {!autosaves.length && !manualVersions.length ? <p className="history-panel-empty">{t("history.empty")}</p> : null}
          </div> : (
            <div className="history-panel-run-list">
              {!generationRuns.length ? <p className="history-panel-empty">{t("history.generationEmpty")}</p> : null}
              {generationRuns.map((run) => (
                <article className={`history-panel-run is-${run.status}`} key={run.runId}>
                  <header>
                    <div className="history-panel-version-copy">
                      <strong>{run.nodeTitle} · {t("history.runNumber", { number: run.runNumber })}</strong>
                      <small>{new Date(run.startedAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {formatRunStatus(run.status)}</small>
                    </div>
                    {run.model ? <span className="history-panel-run-model">{run.model}</span> : null}
                  </header>
                  {run.prompt ? <details className="history-panel-run-prompt"><summary>{t("history.runPrompt")}</summary><p>{run.prompt}</p></details> : null}
                  {Object.keys(run.parameters).length ? <details className="history-panel-run-prompt"><summary>{t("history.runParameters")}</summary><pre>{JSON.stringify(run.parameters, null, 2)}</pre></details> : null}
                  {run.taskIds.length ? <p className="history-panel-run-ids">{t("history.runTaskIds")}: {run.taskIds.join(", ")}</p> : null}
                  {run.status === "running" && (run.progress !== undefined || run.progressLabel || run.estimatedWaitSeconds !== undefined || run.queuePosition !== undefined) ? (
                    <div className="history-panel-run-progress">
                      {run.progress !== undefined ? <progress max={100} value={run.progress} aria-label={run.progressLabel || formatRunStatus(run.status)} /> : null}
                      <span>{run.progressLabel || (run.progress !== undefined ? `${Math.round(run.progress)}%` : formatRunStatus(run.status))}</span>
                      {run.queuePosition !== undefined ? <small>#{run.queuePosition}</small> : null}
                      {run.estimatedWaitSeconds !== undefined ? <small>{t("history.runEta", { seconds: Math.max(0, Math.round(run.estimatedWaitSeconds)) })}</small> : null}
                    </div>
                  ) : null}
                  {run.outputs.length ? <div className="history-panel-run-outputs">
                    {run.outputs.map((output) => {
                      const deleted = Boolean(output.outputNodeId && (!existingOutputNodeIds.includes(output.outputNodeId)
                        || !existingOutputAttachmentIds.includes(output.attachment.id)));
                      return (
                        <button
                          className={`history-panel-run-output ${deleted ? "is-deleted" : ""}`}
                          type="button"
                          key={`${run.runId}-${output.index}-${output.attachment.id}`}
                          disabled={!output.outputNodeId || deleted}
                          onClick={() => output.outputNodeId && onSelectOutput(output.outputNodeId)}
                          title={output.attachment.originalName}
                        >
                          {output.attachment.kind === "image" ? <img src={output.attachment.fileUrl} alt="" loading="lazy" /> : <Icon name={output.attachment.kind === "video" ? "video" : "audio"} size={18} />}
                          <span>{output.attachment.originalName}</span>
                          {deleted ? <small>{t("history.runOutputDeleted")}</small> : null}
                        </button>
                      );
                    })}
                  </div> : null}
                  {run.outputText ? <details className="history-panel-run-prompt"><summary>{t("history.runOutputText")}</summary><p>{run.outputText}</p></details> : null}
                  {run.error ? <p className="history-panel-run-error">{run.error}</p> : null}
                  {runActionError?.runId === run.runId ? <p className="history-panel-run-error">{runActionError.message}</p> : null}
                  <div className="history-panel-run-actions">
                    <button type="button" disabled={run.status === "running" || actingOnRunId !== null} onClick={() => onRestoreRun(run)}>{t("history.runRestoreConfig")}</button>
                    <button type="button" disabled={run.status === "running" || actingOnRunId !== null} onClick={() => void rerun(run)}>{actingOnRunId === run.runId ? t("history.runStarting") : t("history.runAgain")}</button>
                    <button type="button" className="is-danger" disabled={run.status === "running" || actingOnRunId !== null} onClick={() => {
                      if (window.confirm(t("history.runDeleteConfirm"))) void deleteRun(run);
                    }}>{t("history.runDelete")}</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
