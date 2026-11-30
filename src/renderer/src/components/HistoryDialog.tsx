import { useEffect, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { HistoryVersion } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { IconButton } from "./ui/icon-button";
import { KitButton } from "./ui/kit-button";

interface HistoryDialogProps {
  open: boolean;
  projectPath: string | null;
  onOpenChange: (open: boolean) => void;
  onRestore: (versionId: string) => Promise<void>;
}

export function HistoryDialog({ open, projectPath, onOpenChange, onRestore }: HistoryDialogProps): ReactElement {
  const { t, language } = useI18n();
  const [versions, setVersions] = useState<HistoryVersion[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !projectPath) return;
    let active = true;
    setError(null);
    void window.scatter.listHistoryVersions(projectPath)
      .then((list) => { if (active) setVersions(list); })
      .catch(() => { if (active) setError(t("history.restoreFailed")); });
    return () => { active = false; };
  }, [open, projectPath, t]);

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

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="settings-dialog-overlay" />
        <RadixDialog.Content className="settings-dialog-content" aria-describedby={undefined}>
          <header className="settings-dialog-header">
            <RadixDialog.Title className="settings-dialog-title">{t("history.title")}</RadixDialog.Title>
            <RadixDialog.Close asChild>
              <IconButton className="settings-dialog-close" filled={false} icon="x" size="sm" aria-label={t("history.close")} />
            </RadixDialog.Close>
          </header>
          <div className="settings-dialog-body">
            <p className="settings-dialog-pixverse-description">{t("history.currentSaved")}</p>
            {versions.length === 0 ? <p className="empty-copy">{t("history.empty")}</p> : versions.map((version) => (
              <div key={version.id} className="history-version-row">
                <div>
                  <strong>{new Date(version.createdAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US")}</strong>
                  <span> · {t("history.nodes", { count: version.nodeCount })} · {t("history.edges", { count: version.edgeCount })}</span>
                  {version.nodeTitles.length ? <p className="settings-dialog-pixverse-description">{version.nodeTitles.join(" · ")}</p> : null}
                </div>
                <KitButton filled size="sm" disabled={restoringId === version.id} onClick={() => void restore(version)}>
                  {t("history.restore")}
                </KitButton>
              </div>
            ))}
            {error ? <p className="settings-dialog-pixverse-error" role="alert">{error}</p> : null}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
