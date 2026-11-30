import { useMemo, useState, type ReactElement } from "react";
import type { ModelLibraryItem, ScatterNode } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { defaultMediaFilter, filterAttachments, type MediaFilterState } from "../lib/mediaFilters";
import { collectAllMedia, type MediaRef } from "../lib/generatedResults";
import { MediaFilterBar } from "./MediaFilterBar";

interface MediaPickerProps {
  nodes: ScatterNode[];
  modelLibrary: ModelLibraryItem[];
  onPickMediaNode: (mediaNodeId: string) => void;
  onPickModel: (item: ModelLibraryItem) => void;
}

export function MediaPicker({ nodes, modelLibrary, onPickMediaNode, onPickModel }: MediaPickerProps): ReactElement {
  const { t } = useI18n();
  const [filter, setFilter] = useState<MediaFilterState>(defaultMediaFilter);
  const allMedia = useMemo(() => collectAllMedia(nodes), [nodes]);
  const generated = useMemo(() => filterAttachments(allMedia.filter((m) => m.attachment.source === "generated"), filter), [allMedia, filter]);
  const uploaded = useMemo(() => filterAttachments(allMedia.filter((m) => m.attachment.source !== "generated"), filter), [allMedia, filter]);
  const models = useMemo(
    () => filterAttachments(modelLibrary.map((item) => ({ attachment: { id: item.attachmentId, kind: "image" as const, source: item.source === "generated" ? "generated" as const : "upload" as const, originalName: item.originalName, storedPath: item.storedPath, relativePath: item.relativePath, fileUrl: item.fileUrl, mime: item.mime, size: item.size, createdAt: item.createdAt }, item })), { ...filter, kind: "image" }).map((e) => e.item),
    [modelLibrary, filter]
  );

  function renderMedia(list: MediaRef[]): ReactElement {
    if (!list.length) return <p className="empty-copy">{t("picker.noMedia")}</p>;
    return (
      <div className="results-grid">
        {list.map((m) => (
          <button key={`${m.nodeId}:${m.attachment.id}`} type="button" className="results-card" onClick={() => onPickMediaNode(m.nodeId)} title={t("picker.pick")}>
            {m.attachment.kind === "video" ? <video src={m.attachment.fileUrl} preload="metadata" muted /> : <img src={m.attachment.fileUrl} alt={m.attachment.originalName} />}
            <span className="results-card-title">{m.attachment.originalName}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <section className="media-picker">
      <strong>{t("picker.title")}</strong>
      <MediaFilterBar filter={filter} onChange={setFilter} />
      <h4>{t("picker.generated")}</h4>
      {renderMedia(generated)}
      <h4>{t("picker.uploaded")}</h4>
      {renderMedia(uploaded)}
      <h4>{t("picker.models")}</h4>
      {models.length === 0 ? <p className="empty-copy">{t("picker.noMedia")}</p> : (
        <div className="results-grid">
          {models.map((item) => (
            <button key={item.id} type="button" className="results-card" onClick={() => onPickModel(item)} title={t("picker.pick")}>
              <img src={item.fileUrl} alt={item.name} />
              <span className="results-card-title">{item.name}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
