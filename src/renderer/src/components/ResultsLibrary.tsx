import { useMemo, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { GeneratedResultItem, ScatterNode } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { defaultMediaFilter, filterAttachments, type MediaFilterState } from "../lib/mediaFilters";
import { collectGeneratedResults, generationNodeConfig } from "../lib/generatedResults";
import { MediaFilterBar } from "./MediaFilterBar";
import { KitButton } from "./ui/kit-button";

interface ResultsLibraryProps {
  nodes: ScatterNode[];
  onReuseNew: (generationNodeId: string) => void;
  onReuseCurrent: (generationNodeId: string) => void;
  onSaveAsModel: (item: GeneratedResultItem) => void;
}

export function ResultsLibrary({ nodes, onReuseNew, onReuseCurrent, onSaveAsModel }: ResultsLibraryProps): ReactElement {
  const { t } = useI18n();
  const [filter, setFilter] = useState<MediaFilterState>(defaultMediaFilter);
  const [selected, setSelected] = useState<GeneratedResultItem | null>(null);
  const results = useMemo(() => collectGeneratedResults(nodes), [nodes]);
  const filtered = useMemo(() => filterAttachments(results, filter), [results, filter]);
  const selectedGenNode = selected?.generationNodeId ? nodes.find((n) => n.id === selected.generationNodeId) : undefined;
  const selectedRefs = useMemo(() => {
    if (!selected || !selectedGenNode) return [];
    return nodes.filter((n) => (n.data.nodeKind === "image-reference" || n.data.nodeKind === "video-reference") && n.id !== selected.nodeId);
  }, [nodes, selected, selectedGenNode]);
  const config = generationNodeConfig(selectedGenNode);

  return (
    <div className="results-library">
      <header className="results-library-header">
        <h2>{t("results.title")}</h2>
        <MediaFilterBar filter={filter} onChange={setFilter} />
      </header>
      {filtered.length === 0 ? <p className="empty-copy">{t("results.empty")}</p> : (
        <div className="results-grid">
          {filtered.map((item) => (
            <button key={item.id} type="button" className="results-card" onClick={() => setSelected(item)}>
              {item.kind === "video"
                ? <video src={item.attachment.fileUrl} preload="metadata" muted playsInline />
                : <img src={item.attachment.fileUrl} alt={item.attachment.originalName} />}
              <span className="results-card-title">{item.attachment.originalName}</span>
              <span className="results-card-meta">{item.source} {item.runNumber ? `· ${t("results.round", { round: item.runNumber })}` : ""} · {new Date(item.createdAt).toLocaleDateString()}</span>
            </button>
          ))}
        </div>
      )}
      {selected ? (
        <RadixDialog.Root open onOpenChange={(open) => { if (!open) setSelected(null); }}>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className="settings-dialog-overlay" />
            <RadixDialog.Content className="settings-dialog-content" aria-describedby={undefined}>
              <header className="settings-dialog-header">
                <RadixDialog.Title className="settings-dialog-title">{selected.attachment.originalName}</RadixDialog.Title>
                <RadixDialog.Close asChild><button type="button" className="settings-dialog-close" aria-label={t("results.close")}>×</button></RadixDialog.Close>
              </header>
              <div className="settings-dialog-body">
                {selected.kind === "video"
                  ? <video className="results-detail-media" src={selected.attachment.fileUrl} controls preload="metadata" playsInline />
                  : <img className="results-detail-media" src={selected.attachment.fileUrl} alt={selected.attachment.originalName} />}
                <p className="settings-dialog-pixverse-description">{t("results.sourceNode")}: {selected.nodeTitle} · {selected.source}</p>
                {selectedRefs.length ? (
                  <section><strong>{t("results.references")}</strong><div className="results-grid">{selectedRefs.flatMap((n) => n.data.attachments.filter((a) => a.kind === "image" || a.kind === "video").map((a) => (
                    <span key={a.id} className="results-card">{a.kind === "video" ? <video src={a.fileUrl} preload="metadata" muted /> : <img src={a.fileUrl} alt={a.originalName} />}<span className="results-card-title">{a.originalName}</span></span>
                  )))}</div></section>
                ) : null}
                <div className="settings-dialog-pixverse-actions">
                  {selected.kind === "image" ? <KitButton filled={false} size="sm" onClick={() => onSaveAsModel(selected)}>{t("results.saveAsModel")}</KitButton> : null}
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
