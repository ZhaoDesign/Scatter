import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import type { Attachment, EagleBridgeStatus, EagleFolder } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

interface EagleSaveDialogProps {
  attachment: Attachment;
  projectPath: string;
  onClose: () => void;
  onSaved: () => void;
}

interface FlatFolder {
  id: string;
  name: string;
  path: string;
  depth: number;
  hasChildren: boolean;
}

function flattenFolders(folders: EagleFolder[], depth = 0, parentPath = ""): FlatFolder[] {
  return folders.flatMap((folder) => [
    { id: folder.id, name: folder.name, depth, path: parentPath ? parentPath + " / " + folder.name : folder.name, hasChildren: Boolean(folder.children?.length) },
    ...flattenFolders(folder.children || [], depth + 1, parentPath ? parentPath + " / " + folder.name : folder.name)
  ]);
}

function flattenExpandedFolders(folders: EagleFolder[], expanded: Set<string>, depth = 0, parentPath = ""): FlatFolder[] {
  return folders.flatMap((folder) => {
    const path = parentPath ? parentPath + " / " + folder.name : folder.name;
    const row = { id: folder.id, name: folder.name, path, depth, hasChildren: Boolean(folder.children?.length) };
    return [row, ...(folder.children?.length && expanded.has(folder.id) ? flattenExpandedFolders(folder.children, expanded, depth + 1, path) : [])];
  });
}

export function EagleSaveDialog({ attachment, projectPath, onClose, onSaved }: EagleSaveDialogProps): ReactElement {
  const { t } = useI18n();
  const [status, setStatus] = useState<EagleBridgeStatus | null>(null);
  const [folders, setFolders] = useState<EagleFolder[]>([]);
  const [folderLoading, setFolderLoading] = useState(true);
  const [folderError, setFolderError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState("");
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(() => new Set());
  const [name, setName] = useState(attachment.originalName);
  const [annotation, setAnnotation] = useState("");
  const [tags, setTags] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [saving, setSaving] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [error, setError] = useState("");
  const onCloseRef = useRef(onClose);
  const eagleAvailable = Boolean(status?.apiConnected || status?.connected);
  const flatFolders = useMemo(() => flattenFolders(folders), [folders]);
  const visibleTreeFolders = useMemo(() => flattenExpandedFolders(folders, expandedFolderIds), [expandedFolderIds, folders]);
  const visibleFolders = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query ? flatFolders.filter((folder) => folder.path.toLocaleLowerCase().includes(query)) : visibleTreeFolders;
  }, [flatFolders, search, visibleTreeFolders]);

  const loadFolders = useCallback(async (): Promise<void> => {
    setFolderLoading(true);
    setFolderError("");
    try {
      const nextStatus = await window.scatter.getEagleBridgeStatus();
      setStatus(nextStatus);
      if (!nextStatus.apiConnected && !nextStatus.connected) {
        setFolders([]);
        setFolderError(nextStatus.restartRequired ? t("workflow.eagleRestartPlugin") : t("workflow.eagleConnectFirst"));
        return;
      }
      const nextFolders = await window.scatter.getEagleFolders();
      setFolders(nextFolders);
      setExpandedFolderIds(new Set(nextFolders.filter((folder) => folder.children?.length).map((folder) => folder.id)));
    } catch (cause) {
      setFolders([]);
      setFolderError(cause instanceof Error ? cause.message : t("workflow.eagleFoldersFailed"));
    } finally {
      setFolderLoading(false);
    }
  }, [t]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    void loadFolders();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [loadFolders]);

  async function connectEagle(): Promise<void> {
    setFolderLoading(true);
    setError("");
    try {
      const nextStatus = await window.scatter.openEagleSelection();
      setStatus(nextStatus);
      if (nextStatus.apiConnected || nextStatus.connected) await loadFolders();
      else setFolderError(nextStatus.restartRequired ? t("workflow.eagleRestartPlugin") : t("workflow.eagleWaitingPlugin"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("workflow.eagleConnectFailed"));
    } finally {
      setFolderLoading(false);
    }
  }

  async function createFolder(): Promise<void> {
    const folderName = newFolderName.trim();
    if (!folderName || creatingFolder) return;
    setCreatingFolder(true);
    setError("");
    try {
      const created = await window.scatter.createEagleFolder(folderName, selectedFolderId || undefined);
      await loadFolders();
      setSelectedFolderId(created.id);
      setNewFolderName("");
      setSearch("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("workflow.eagleCreateFolderFailed"));
    } finally {
      setCreatingFolder(false);
    }
  }

  async function save(): Promise<void> {
    if (saving || !name.trim() || !eagleAvailable) return;
    setSaving(true);
    setError("");
    try {
      await window.scatter.saveMediaToEagle({
        projectPath,
        storedPath: attachment.storedPath,
        externalPath: attachment.externalPath,
        remoteUrl: attachment.remoteUrl,
        originalName: name.trim(),
        mime: attachment.mime,
        folderId: selectedFolderId || undefined,
        tags: tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
        annotation: annotation.trim() || undefined
      });
      onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("workflow.eagleSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const handleFolderListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return;
    const folderIds = ["", ...visibleFolders.map((folder) => folder.id)];
    const currentIndex = Math.max(0, folderIds.indexOf(selectedFolderId));
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setSelectedFolderId(folderIds[(currentIndex + direction + folderIds.length) % folderIds.length] || "");
    } else if (event.key === "Enter") {
      event.preventDefault();
      void save();
    }
  };

  const kind = attachment.kind;
  return createPortal(
    <div className="eagle-save-backdrop nodrag nopan" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="eagle-save-dialog" role="dialog" aria-modal="true" aria-label={t("workflow.eagleSaveTitle")} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        <header className="eagle-save-header">
          <div>
            <h2>{t("workflow.eagleSaveTitle")}</h2>
            <p>{status?.libraryName ? status.libraryName + " · " : ""}{t("workflow.eagleSaveDescription")}</p>
          </div>
          <IconButton className="eagle-save-close" filled={false} icon="x" size="md" aria-label={t("drawer.closeNodeDetail")} onClick={onClose} />
        </header>
        <div className="eagle-save-body">
          <section className="eagle-save-details">
            <div className="eagle-save-preview">
              {kind === "video" ? <video src={attachment.fileUrl} controls muted preload="metadata" playsInline /> : kind === "audio" ? <audio src={attachment.fileUrl} controls preload="metadata" /> : <img src={attachment.fileUrl} alt={attachment.originalName} draggable={false} />}
            </div>
            <label>
              <span>{t("workflow.eagleFileName")}</span>
              <input value={name} onChange={(event) => setName(event.currentTarget.value)} maxLength={240} />
            </label>
            <label>
              <span>{t("workflow.eagleAnnotation")}</span>
              <textarea value={annotation} onChange={(event) => setAnnotation(event.currentTarget.value)} rows={3} maxLength={4000} />
            </label>
            <label>
              <span>{t("workflow.eagleTags")}</span>
              <input value={tags} onChange={(event) => setTags(event.currentTarget.value)} placeholder={t("workflow.eagleTagsPlaceholder")} />
            </label>
          </section>
          <section className="eagle-save-folders" aria-label={t("workflow.eagleChooseFolder")}>
            <div className="eagle-save-folder-heading">
              <strong>{t("workflow.eagleChooseFolder")}</strong>
              {eagleAvailable ? <span className="eagle-save-connected"><i />{t("picker.eagleConnected")}</span> : null}
            </div>
            <div className="eagle-save-folder-toolbar">
              <label className="eagle-save-search">
                <Icon name="search" size={16} />
                <input value={search} onChange={(event) => setSearch(event.currentTarget.value)} placeholder={t("workflow.eagleSearchFolders")} />
              </label>
              <span className="eagle-save-library-name" title={status?.libraryName || "Eagle"}>{status?.libraryName || "Eagle"}</span>
            </div>
            <div className="eagle-save-folder-list" tabIndex={0} aria-label={t("workflow.eagleChooseFolder")} aria-busy={folderLoading} onKeyDown={handleFolderListKeyDown}>
              <button className={"eagle-save-folder-row" + (!selectedFolderId ? " is-selected" : "")} type="button" onClick={() => setSelectedFolderId("")}>
                <Icon name="folder" size={18} /><span>{t("workflow.eagleAllItems")}</span>{!selectedFolderId ? <Icon name="check-md" size={16} /> : null}
              </button>
              {visibleFolders.map((folder) => (
                <div className="eagle-save-folder-line" key={folder.id} style={{ paddingLeft: 4 + folder.depth * 14 }}>
                  <button
                    className="eagle-save-folder-expander"
                    type="button"
                    disabled={!folder.hasChildren || Boolean(search.trim())}
                    aria-label={expandedFolderIds.has(folder.id) ? t("workflow.eagleCollapseFolder") : t("workflow.eagleExpandFolder")}
                    onClick={() => setExpandedFolderIds((current) => {
                      const next = new Set(current);
                      if (next.has(folder.id)) next.delete(folder.id);
                      else next.add(folder.id);
                      return next;
                    })}
                  >
                    {folder.hasChildren ? <Icon name={expandedFolderIds.has(folder.id) ? "chevron-down" : "chevron-right"} size={14} /> : null}
                  </button>
                  <button className={"eagle-save-folder-row" + (selectedFolderId === folder.id ? " is-selected" : "")} type="button" onClick={() => setSelectedFolderId(folder.id)}>
                    <Icon name={folder.depth ? "folder" : "folder-open"} size={17} /><span title={folder.path}>{search.trim() ? folder.path : folder.name}</span>{selectedFolderId === folder.id ? <Icon name="check-md" size={15} /> : null}
                  </button>
                </div>
              ))}
              {!folderLoading && !visibleFolders.length ? <p className="eagle-save-folder-empty">{search ? t("workflow.eagleNoFolderMatches") : t("workflow.eagleNoFolders")}</p> : null}
              {folderLoading ? <p className="eagle-save-folder-empty">{t("workflow.eagleLoadingFolders")}</p> : null}
            </div>
            <form className="eagle-save-create-folder" onSubmit={(event) => { event.preventDefault(); void createFolder(); }}>
              <input value={newFolderName} onChange={(event) => setNewFolderName(event.currentTarget.value)} placeholder={t("workflow.eagleNewFolderName")} maxLength={100} />
              <button type="submit" disabled={creatingFolder || !newFolderName.trim() || !eagleAvailable} aria-label={t("workflow.eagleCreateFolder")}>{creatingFolder ? "…" : <Icon name="plus-lg" size={17} />}</button>
            </form>
            {folderError ? <p className="eagle-save-error" role="alert">{folderError}</p> : null}
            {!eagleAvailable ? <button className="eagle-save-connect" type="button" onClick={() => void connectEagle()} disabled={folderLoading}>{t(status?.installed ? "picker.eagleOpen" : "picker.eagleConnect")}</button> : null}
          </section>
        </div>
        {error ? <p className="eagle-save-error eagle-save-global-error" role="alert">{error}</p> : null}
        <footer className="eagle-save-footer">
          <small className="eagle-save-folder-shortcut">{t("workflow.eagleKeyboardHint")}</small>
          <button className="eagle-save-cancel" type="button" onClick={onClose}>{t("workflow.eagleCancel")}</button>
          <button className="eagle-save-submit" type="button" disabled={saving || folderLoading || !eagleAvailable || !name.trim()} onClick={() => void save()}>
            {saving ? t("workflow.eagleSaving") : t("workflow.eagleSaveButton")}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}
