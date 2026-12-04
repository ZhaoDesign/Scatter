import { useEffect, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { HistoryVersion } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

interface HistoryDialogProps {
  open: boolean;
  projectPath: string | null;
  canvasId?: string;
  refreshKey?: number;
  previewingVersionId?: string | null;
  onOpenChange: (open: boolean) => void;
  onPreview: (versionId: string) => Promise<void>;
  onRestore: (versionId: string) => Promise<void>;
  onCreateVersion: (label: string) => Promise<void>;
}

export function HistoryDialog({ open, projectPath, canvasId, refreshKey = 0, previewingVersionId = null, onOpenChange, onPreview, onRestore, onCreateVersion }: HistoryDialogProps): ReactElement {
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

  function formatVersionTime(version: HistoryVersion): string {
    return new Date(version.createdAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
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
          <div className="history-panel-list">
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
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
