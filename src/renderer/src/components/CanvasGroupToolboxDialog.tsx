import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { CanvasGroupToolboxSummary } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

interface CanvasGroupToolboxDialogProps {
  open: boolean;
  projectPath: string | null;
  saveGroupName?: string;
  onOpenChange: (open: boolean) => void;
  onSaveGroup: (name: string) => Promise<void>;
  onInsert: (templateId: string) => Promise<void>;
}

export function CanvasGroupToolboxDialog({ open, projectPath, saveGroupName = "", onOpenChange, onSaveGroup, onInsert }: CanvasGroupToolboxDialogProps): ReactElement {
  const { t, language } = useI18n();
  const [entries, setEntries] = useState<CanvasGroupToolboxSummary[]>([]);
  const [query, setQuery] = useState("");
  const [name, setName] = useState(saveGroupName);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reload = useCallback(async (): Promise<void> => {
    setEntries(await window.scatter.listCanvasGroupToolbox());
  }, []);

  useEffect(() => {
    if (!open) return;
    setName(saveGroupName);
    setError("");
    void reload().catch((reason) => setError(reason instanceof Error ? reason.message : t("canvas.toolboxLoadFailed")));
  }, [open, reload, saveGroupName, t]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return normalized ? entries.filter((entry) => entry.name.toLocaleLowerCase().includes(normalized)) : entries;
  }, [entries, query]);

  async function save(): Promise<void> {
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onSaveGroup(name.trim());
      setName("");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.toolboxSaveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function insert(id: string): Promise<void> {
    setBusyId(id);
    setError("");
    try {
      await onInsert(id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.toolboxInsertFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function saveRename(id: string): Promise<void> {
    if (!rename.trim()) return;
    setBusyId(id);
    try {
      setEntries(await window.scatter.renameCanvasGroupToolboxTemplate(id, rename.trim()));
      setRenamingId(null);
      setRename("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.toolboxSaveFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(entry: CanvasGroupToolboxSummary): Promise<void> {
    if (!window.confirm(t("canvas.toolboxDeleteConfirm", { name: entry.name }))) return;
    setBusyId(entry.id);
    try {
      setEntries(await window.scatter.deleteCanvasGroupToolboxTemplate(entry.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.toolboxDeleteFailed"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="canvas-group-toolbox-overlay" />
        <RadixDialog.Content className="canvas-group-toolbox-dialog" aria-describedby="canvas-group-toolbox-description">
          <header className="canvas-group-toolbox-header">
            <div>
              <RadixDialog.Title>{t("canvas.toolboxTitle")}</RadixDialog.Title>
              <RadixDialog.Description id="canvas-group-toolbox-description">{t("canvas.toolboxDescription")}</RadixDialog.Description>
            </div>
            <IconButton filled={false} icon="x" size="sm" aria-label={t("canvas.toolboxClose")} onClick={() => onOpenChange(false)} />
          </header>

          {saveGroupName ? (
            <form className="canvas-group-toolbox-save" onSubmit={(event) => { event.preventDefault(); void save(); }}>
              <label htmlFor="canvas-group-toolbox-name">{t("canvas.toolboxSaveCurrent")}</label>
              <div>
                <input id="canvas-group-toolbox-name" value={name} maxLength={80} onChange={(event) => setName(event.currentTarget.value)} placeholder={saveGroupName} />
                <button type="submit" disabled={busy || !name.trim()}><Icon name="plus" size={14} />{t("canvas.toolboxSave")}</button>
              </div>
            </form>
          ) : null}

          <label className="canvas-group-toolbox-search">
            <Icon name="search" size={15} />
            <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder={t("canvas.toolboxSearch")} />
          </label>

          <div className="canvas-group-toolbox-list">
            {!filtered.length ? <p className="canvas-group-toolbox-empty">{t(entries.length ? "canvas.toolboxNoMatches" : "canvas.toolboxEmpty")}</p> : null}
            {filtered.map((entry) => (
              <article className="canvas-group-toolbox-card" key={entry.id}>
                <div className="canvas-group-toolbox-card-main">
                  <Icon name="section-frame" size={17} />
                  {renamingId === entry.id ? (
                    <input className="canvas-group-toolbox-rename" value={rename} autoFocus maxLength={80} onChange={(event) => setRename(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") void saveRename(entry.id); if (event.key === "Escape") setRenamingId(null); }} />
                  ) : (
                    <div className="canvas-group-toolbox-card-copy">
                      <strong title={entry.name}>{entry.name}</strong>
                      <span>{t("canvas.toolboxCounts", { nodes: entry.nodeCount, groups: entry.groupCount })} · {new Date(entry.updatedAt).toLocaleDateString(language === "zh" ? "zh-CN" : "en-US")}</span>
                    </div>
                  )}
                </div>
                <div className="canvas-group-toolbox-card-actions">
                  {renamingId === entry.id ? (
                    <button type="button" disabled={busyId === entry.id} onClick={() => void saveRename(entry.id)}>{t("canvas.toolboxRenameSave")}</button>
                  ) : (
                    <>
                      <button type="button" title={t("canvas.toolboxRename")} aria-label={t("canvas.toolboxRename")} onClick={() => { setRename(entry.name); setRenamingId(entry.id); }}><Icon name="compose" size={14} /></button>
                      <button type="button" title={t("canvas.toolboxDelete")} aria-label={t("canvas.toolboxDelete")} onClick={() => void remove(entry)}><Icon name="trash" size={14} /></button>
                      <button className="is-primary" type="button" disabled={!projectPath || busy || busyId === entry.id} onClick={() => void insert(entry.id)}><Icon name="plus" size={14} />{busyId === entry.id ? t("canvas.toolboxInserting") : t("canvas.toolboxInsert")}</button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
          {error ? <p className="canvas-group-toolbox-error" role="alert">{error}</p> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
