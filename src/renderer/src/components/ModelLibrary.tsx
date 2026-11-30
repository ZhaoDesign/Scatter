import { useMemo, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { ModelLibraryItem } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { defaultMediaFilter, filterAttachments, type MediaFilterState } from "../lib/mediaFilters";
import { MediaFilterBar } from "./MediaFilterBar";
import { KitButton } from "./ui/kit-button";

interface ModelLibraryProps {
  items: ModelLibraryItem[];
  onUpload: () => void;
  onRename: (id: string, name: string, tags: string[]) => void;
  onDelete: (id: string) => void;
  onUse: (item: ModelLibraryItem) => void;
}

export function ModelLibrary({ items, onUpload, onRename, onDelete, onUse }: ModelLibraryProps): ReactElement {
  const { t } = useI18n();
  const [filter, setFilter] = useState<MediaFilterState>({ ...defaultMediaFilter, kind: "image" });
  const [selected, setSelected] = useState<ModelLibraryItem | null>(null);
  const [editing, setEditing] = useState<{ name: string; tags: string } | null>(null);
  const filtered = useMemo(
    () => filterAttachments(items.map((item) => ({ attachment: { id: item.attachmentId, kind: "image" as const, source: item.source === "generated" ? "generated" as const : "upload" as const, originalName: item.originalName, storedPath: item.storedPath, relativePath: item.relativePath, fileUrl: item.fileUrl, mime: item.mime, size: item.size, createdAt: item.createdAt }, item })), { ...filter, kind: "image" }).map((entry) => entry.item),
    [items, filter]
  );
  return (
    <div className="results-library">
      <header className="results-library-header">
        <h2>{t("models.title")}</h2>
        <MediaFilterBar filter={filter} onChange={setFilter} showKind={false} />
        <KitButton filled size="sm" onClick={onUpload}>{t("models.upload")}</KitButton>
      </header>
      {filtered.length === 0 ? <p className="empty-copy">{t("models.empty")}</p> : (
        <div className="results-grid">
          {filtered.map((item) => (
            <button key={item.id} type="button" className="results-card" onClick={() => { setSelected(item); setEditing({ name: item.name, tags: item.tags.join(", ") }); }}>
              <img src={item.fileUrl} alt={item.name} />
              <span className="results-card-title">{item.name}</span>
              <span className="results-card-meta">{item.tags.join(" · ")}</span>
            </button>
          ))}
        </div>
      )}
      {selected && editing ? (
        <RadixDialog.Root open onOpenChange={(open) => { if (!open) setSelected(null); }}>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className="settings-dialog-overlay" />
            <RadixDialog.Content className="settings-dialog-content" aria-describedby={undefined}>
              <header className="settings-dialog-header">
                <RadixDialog.Title className="settings-dialog-title">{selected.name}</RadixDialog.Title>
                <RadixDialog.Close asChild><button type="button" className="settings-dialog-close" aria-label={t("models.close")}>×</button></RadixDialog.Close>
              </header>
              <div className="settings-dialog-body">
                <img className="results-detail-media" src={selected.fileUrl} alt={selected.name} />
                <label>{t("models.name")}<input className="media-filter-search" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.currentTarget.value })} /></label>
                <label>{t("models.tags")}<input className="media-filter-search" value={editing.tags} onChange={(e) => setEditing({ ...editing, tags: e.currentTarget.value })} /></label>
                <div className="settings-dialog-pixverse-actions">
                  <KitButton filled size="sm" onClick={() => { onRename(selected.id, editing.name, editing.tags.split(",").map((x) => x.trim()).filter(Boolean)); }}>{t("settings.save")}</KitButton>
                  <KitButton filled size="sm" onClick={() => onUse(selected)}>{t("models.use")}</KitButton>
                  <KitButton filled={false} size="sm" onClick={() => { onDelete(selected.id); setSelected(null); }}>{t("models.delete")}</KitButton>
                </div>
              </div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
      ) : null}
    </div>
  );
}
