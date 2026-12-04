import { useMemo, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { Attachment, GeneratedResultItem, ModelLibraryItem, ScatterNode } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { defaultMediaFilter, filterAttachments, type MediaFilterState } from "../lib/mediaFilters";
import { collectGeneratedResults, generationNodeConfig } from "../lib/generatedResults";
import { MediaFilterBar } from "./MediaFilterBar";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";
import { KitButton } from "./ui/kit-button";

interface ResultsLibraryProps {
  nodes: ScatterNode[];
  savedMedia: ModelLibraryItem[];
  onReuseNew: (generationNodeId: string) => void;
  onReuseCurrent: (generationNodeId: string) => void;
}

interface UploadedMediaItem {
  id: string;
  kind: "image" | "video" | "audio";
  attachment: Attachment;
  nodeId: string;
  nodeTitle: string;
  source: "uploaded" | "generated";
  createdAt: string;
  generationNodeId?: undefined;
  runNumber?: undefined;
}

type ResultsLibraryItem = GeneratedResultItem | UploadedMediaItem;

function collectLibraryMedia(nodes: ScatterNode[], savedMedia: ModelLibraryItem[]): ResultsLibraryItem[] {
  const generated = collectGeneratedResults(nodes);
  const seenAttachments = new Set(generated.map((item) => item.attachment.id));
  const uploaded: UploadedMediaItem[] = [];
  for (const node of nodes) {
    for (const attachment of node.data.attachments) {
      if ((attachment.kind !== "image" && attachment.kind !== "video" && attachment.kind !== "audio") || attachment.source === "generated" || seenAttachments.has(attachment.id)) continue;
      seenAttachments.add(attachment.id);
      uploaded.push({
        id: `${node.id}:${attachment.id}`,
        kind: attachment.kind,
        attachment,
        nodeId: node.id,
        nodeTitle: node.data.title,
        source: "uploaded",
        createdAt: attachment.createdAt
      });
    }
  }
  for (const item of savedMedia) {
    if (seenAttachments.has(item.attachmentId)) continue;
    const source = item.source === "upload" ? "upload" : "generated";
    const attachment: Attachment = {
      id: item.attachmentId,
      kind: "image",
      source,
      originalName: item.originalName,
      storedPath: item.storedPath,
      relativePath: item.relativePath,
      fileUrl: item.fileUrl,
      mime: item.mime,
      size: item.size,
      createdAt: item.createdAt
    };
    seenAttachments.add(item.attachmentId);
    uploaded.push({
      id: `saved-media:${item.id}`,
      kind: "image",
      attachment,
      nodeId: `saved-media:${item.id}`,
      nodeTitle: item.name,
      source: source === "upload" ? "uploaded" : "generated",
      createdAt: item.createdAt
    });
  }
  return [...generated, ...uploaded];
}

export function ResultsLibrary({ nodes, savedMedia, onReuseNew, onReuseCurrent }: ResultsLibraryProps): ReactElement {
  const { t } = useI18n();
  const [filter, setFilter] = useState<MediaFilterState>(defaultMediaFilter);
  const [selected, setSelected] = useState<ResultsLibraryItem | null>(null);
  const results = useMemo(() => collectLibraryMedia(nodes, savedMedia), [nodes, savedMedia]);
  const filtered = useMemo(() => filterAttachments(results, filter), [results, filter]);
  const selectedGenNode = selected?.generationNodeId ? nodes.find((n) => n.id === selected.generationNodeId) : undefined;
  const selectedRefs = useMemo(() => {
    if (!selected || !selectedGenNode) return [];
    return nodes.filter((n) => (n.data.nodeKind === "image-reference" || n.data.nodeKind === "video-reference") && n.id !== selected.nodeId);
  }, [nodes, selected, selectedGenNode]);
  const config = generationNodeConfig(selectedGenNode);
  const sourceLabel = (item: ResultsLibraryItem): string => item.source === "uploaded"
    ? t("mediaFilter.sourceUploaded")
    : item.source === "generated" ? t("mediaFilter.sourceGenerated") : item.source;

  return (
    <div className="results-library results-library-results">
      <header className="results-library-header">
        <div className="results-library-heading">
          <h2>{t("results.title")}</h2>
        </div>
        <div className="results-library-toolbar">
          <MediaFilterBar filter={filter} onChange={setFilter} />
        </div>
      </header>
      {filtered.length === 0 ? <p className="empty-copy">{t("results.empty")}</p> : (
        <div className="results-grid">
          {filtered.map((item) => (
            <button key={item.id} type="button" className="results-card" onClick={() => setSelected(item)}>
              {item.kind === "video"
                ? <video src={item.attachment.fileUrl} preload="metadata" muted playsInline />
                : item.kind === "audio"
                  ? <span className="results-audio-card"><Icon name="voice-5-bars, soundwave.svg" size={28} /></span>
                  : <img src={item.attachment.fileUrl} alt={item.attachment.originalName} />}
              <span className="results-card-title">{item.attachment.originalName}</span>
              <span className="results-card-meta">{sourceLabel(item)} {item.source !== "uploaded" && item.source !== "generated" && item.runNumber ? `· ${t("results.round", { round: item.runNumber })}` : ""} · {new Date(item.createdAt).toLocaleDateString()}</span>
            </button>
          ))}
        </div>
      )}
      {selected ? (
        <RadixDialog.Root open onOpenChange={(open) => { if (!open) setSelected(null); }}>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className="settings-dialog-overlay" />
            <RadixDialog.Content className="settings-dialog-content media-detail-dialog" aria-describedby={undefined}>
              <header className="settings-dialog-header">
                <RadixDialog.Title className="settings-dialog-title">{selected.attachment.originalName}</RadixDialog.Title>
                <RadixDialog.Close asChild><IconButton className="settings-dialog-close" filled={false} icon="x" size="sm" aria-label={t("results.close")} /></RadixDialog.Close>
              </header>
              <div className="settings-dialog-body media-detail-dialog-body">
                {selected.kind === "video"
                  ? <video className="results-detail-media" src={selected.attachment.fileUrl} controls preload="metadata" playsInline />
                  : selected.kind === "audio"
                    ? <audio className="results-detail-audio" src={selected.attachment.fileUrl} controls preload="metadata" />
                    : <img className="results-detail-media" src={selected.attachment.fileUrl} alt={selected.attachment.originalName} />}
                <p className="settings-dialog-pixverse-description">{t("results.sourceNode")}: {selected.nodeTitle} · {sourceLabel(selected)}</p>
                {selectedRefs.length ? (
                  <section className="results-reference-list"><strong>{t("results.references")}</strong><div className="results-grid">{selectedRefs.flatMap((n) => n.data.attachments.filter((a) => a.kind === "image" || a.kind === "video").map((a) => (
                    <span key={a.id} className="results-card">{a.kind === "video" ? <video src={a.fileUrl} preload="metadata" muted /> : <img src={a.fileUrl} alt={a.originalName} />}<span className="results-card-title">{a.originalName}</span></span>
                  )))}</div></section>
                ) : null}
                <div className="settings-dialog-pixverse-actions">
                  {config.kind ? (
                    <>
                      <KitButton filled size="sm" onClick={() => { if (selected.generationNodeId) onReuseNew(selected.generationNodeId); }}>{t("results.reuseNew")}</KitButton>
                      <KitButton filled={false} size="sm" onClick={() => { if (selected.generationNodeId) onReuseCurrent(selected.generationNodeId); }}>{t("results.reuseCurrent")}</KitButton>
                    </>
                  ) : null}
                </div>
              </div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
      ) : null}
    </div>
  );
}
