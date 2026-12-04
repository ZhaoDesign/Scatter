import { useEffect, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { GitHubCanvasError, OpenProjectResult, ScatterDocument } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";
import { KitButton } from "./ui/kit-button";

export interface GitHubCanvasDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectPath: string | null;
  document: ScatterDocument | null;
  onImported: (result: OpenProjectResult, omittedLocalMedia: number) => Promise<void>;
}

type DialogTab = "share" | "import";

export function GitHubCanvasDialog({
  open,
  onOpenChange,
  projectPath,
  document,
  onImported
}: GitHubCanvasDialogProps): ReactElement {
  const { t } = useI18n();
  const [tab, setTab] = useState<DialogTab>("share");
  const [link, setLink] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [omittedLocalMedia, setOmittedLocalMedia] = useState(0);
  const [error, setError] = useState<GitHubCanvasError | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setError(null);
      setCopied(false);
      return;
    }
    setTab("share");
    setError(null);
    setCopied(false);
    setShareUrl("");
    setLink("");
    setOmittedLocalMedia(0);
  }, [open]);

  async function createShare(): Promise<void> {
    if (!document) return;
    setError(null);
    setCopied(false);
    setIsCreating(true);
    try {
      const result = await window.scatter.createGitHubCanvasShare(document);
      if (!result.ok || !result.url) {
        setError(result.error || "request-failed");
        setOmittedLocalMedia(result.omittedLocalMedia || 0);
        return;
      }
      setShareUrl(result.url);
      setOmittedLocalMedia(result.omittedLocalMedia);
    } catch {
      setError("request-failed");
    } finally {
      setIsCreating(false);
    }
  }

  async function importShare(): Promise<void> {
    if (!projectPath || !link.trim()) return;
    setError(null);
    setIsImporting(true);
    try {
      const result = await window.scatter.importGitHubCanvas(projectPath, link.trim());
      if (!result.ok || !result.opened) {
        setError(result.error || "request-failed");
        return;
      }
      await onImported(result.opened, result.omittedLocalMedia);
      onOpenChange(false);
    } catch {
      setError("request-failed");
    } finally {
      setIsImporting(false);
    }
  }

  async function copyShareUrl(): Promise<void> {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      setError("request-failed");
    }
  }

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="settings-dialog-overlay github-canvas-dialog-overlay" />
        <RadixDialog.Content className="github-canvas-dialog" aria-describedby="github-canvas-dialog-description">
          <header className="github-canvas-dialog-header">
            <div>
              <RadixDialog.Title className="github-canvas-dialog-title">{t("canvas.shareDialogTitle")}</RadixDialog.Title>
              <p id="github-canvas-dialog-description">{t("canvas.shareDialogDescription")}</p>
            </div>
            <RadixDialog.Close asChild>
              <IconButton filled={false} icon="x" size="sm" aria-label={t("settings.close")} />
            </RadixDialog.Close>
          </header>
          <div className="github-canvas-dialog-tabs" role="tablist" aria-label={t("canvas.shareDialogTitle")}>
            <button type="button" role="tab" aria-selected={tab === "share"} className={tab === "share" ? "is-selected" : ""} onClick={() => { setTab("share"); setError(null); }}>
              {t("canvas.shareCreateTab")}
            </button>
            <button type="button" role="tab" aria-selected={tab === "import"} className={tab === "import" ? "is-selected" : ""} onClick={() => { setTab("import"); setError(null); }}>
              {t("canvas.shareImportTab")}
            </button>
          </div>
          {tab === "share" ? (
            <div className="github-canvas-dialog-body" role="tabpanel">
              <div className="github-canvas-local-media-note"><Icon name="info-circle" size={16} /><span>{t("canvas.shareVisibilityNote")}</span></div>
              {shareUrl ? (
                <div className="github-canvas-link-ready" role="status">
                  <strong>{t("canvas.shareReady")}</strong>
                  <div className="github-canvas-link-row">
                    <input readOnly value={shareUrl} aria-label={t("canvas.shareCopyLink")} onFocus={(event) => event.currentTarget.select()} />
                    <KitButton filled size="sm" onClick={() => void copyShareUrl()}>
                      <Icon name={copied ? "check" : "copy"} size={14} />
                      {copied ? t("canvas.shareCopied") : t("canvas.shareCopyLink")}
                    </KitButton>
                  </div>
                </div>
              ) : null}
              <p className="github-canvas-omitted-media">
                {omittedLocalMedia > 0
                  ? t("canvas.shareLocalMediaOmitted", { count: omittedLocalMedia })
                  : t("canvas.shareNoLocalMedia")}
              </p>
              <div className="github-canvas-dialog-actions">
                <KitButton filled disabled={!document || isCreating} onClick={() => void createShare()}>
                  {isCreating ? t("canvas.shareCreating") : t("canvas.shareCreateButton")}
                </KitButton>
              </div>
            </div>
          ) : (
            <div className="github-canvas-dialog-body" role="tabpanel">
              <label className="github-canvas-import-label" htmlFor="github-canvas-import-link">{t("canvas.shareLinkPlaceholder")}</label>
              <input
                id="github-canvas-import-link"
                className="github-canvas-import-input"
                value={link}
                onChange={(event) => setLink(event.currentTarget.value)}
                placeholder={t("canvas.shareLinkPlaceholder")}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
              <p className="github-canvas-omitted-media">{t("canvas.shareImportNote")}</p>
              <div className="github-canvas-dialog-actions">
                <KitButton filled disabled={!projectPath || !link.trim() || isImporting} onClick={() => void importShare()}>
                  {isImporting ? t("canvas.shareImporting") : t("canvas.shareImportButton")}
                </KitButton>
              </div>
            </div>
          )}
          {error ? <p className="github-canvas-dialog-error" role="alert">{t(`canvas.shareError.${error}`)}</p> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
