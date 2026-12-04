import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import type { EagleBridgeStatus, ScatterNode } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { defaultMediaFilter, filterAttachments, type MediaFilterState } from "../lib/mediaFilters";
import { collectAllMedia, type MediaRef } from "../lib/generatedResults";
import { MediaFilterBar } from "./MediaFilterBar";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

interface MediaPickerProps {
  nodes: ScatterNode[];
  onPickMediaNode: (mediaNodeId: string) => void;
  initialOpen?: boolean;
  hideTrigger?: boolean;
  onDismiss?: () => void;
  mediaKind?: "image" | "video" | "audio" | "visual" | "any";
  targetNodeId?: string;
  onReplaceMedia?: (sourceNodeId: string, attachmentId: string) => void;
  onUploadMedia?: (files: FileList | File[]) => Promise<void> | void;
  onGetEagleBridgeStatus?: () => Promise<EagleBridgeStatus>;
  onOpenEagleSelection?: () => Promise<EagleBridgeStatus>;
  onImportEagleSelected?: () => Promise<void>;
}

export function MediaPicker({ nodes, onPickMediaNode, initialOpen = false, hideTrigger = false, onDismiss, mediaKind, targetNodeId, onReplaceMedia, onUploadMedia, onGetEagleBridgeStatus, onOpenEagleSelection, onImportEagleSelected }: MediaPickerProps): ReactElement {
  const { t } = useI18n();
  const uploadRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<MediaFilterState>(() => ({ ...defaultMediaFilter, ...(mediaKind && mediaKind !== "any" && mediaKind !== "visual" ? { kind: mediaKind } : {}) }));
  const [open, setOpen] = useState(initialOpen);
  const [eagleStatus, setEagleStatus] = useState<EagleBridgeStatus | null>(null);
  const [eagleBusy, setEagleBusy] = useState(false);
  const [eagleError, setEagleError] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const replacing = Boolean(targetNodeId && onReplaceMedia);
  const allMedia = useMemo(() => collectAllMedia(nodes)
    .filter((media) => {
      if (media.nodeId === targetNodeId) return false;
      if (!mediaKind || mediaKind === "any") return true;
      if (mediaKind === "visual") return media.attachment.kind === "image" || media.attachment.kind === "video";
      return media.attachment.kind === mediaKind;
    }), [mediaKind, nodes, targetNodeId]);
  const generated = useMemo(() => filterAttachments(allMedia.filter((m) => m.attachment.source === "generated"), filter), [allMedia, filter]);
  const uploaded = useMemo(() => filterAttachments(allMedia.filter((m) => m.attachment.source !== "generated"), filter), [allMedia, filter]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setOpen(false);
        onDismiss?.();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onDismiss, open]);

  useEffect(() => {
    if (!open || !onGetEagleBridgeStatus) return;
    let active = true;
    const refresh = async (): Promise<void> => {
      try {
        const status = await onGetEagleBridgeStatus();
        if (active) setEagleStatus(status);
      } catch {
        if (active) setEagleStatus({ installed: false, connected: false, restartRequired: false, selectedCount: 0 });
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1800);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, onGetEagleBridgeStatus, t]);

  async function openEagle(): Promise<void> {
    if (!onOpenEagleSelection) return;
    setEagleBusy(true);
    setEagleError("");
    try {
      setEagleStatus(await onOpenEagleSelection());
    } catch (error) {
      setEagleError(error instanceof Error ? error.message : t("picker.eagleOpenFailed"));
    } finally {
      setEagleBusy(false);
    }
  }

  async function importEagleSelection(): Promise<void> {
    if (!onImportEagleSelected) return;
    setEagleBusy(true);
    setEagleError("");
    try {
      await onImportEagleSelected();
      setOpen(false);
    } catch (error) {
      setEagleError(error instanceof Error ? error.message : t("picker.eagleImportFailed"));
    } finally {
      setEagleBusy(false);
    }
  }

  async function uploadLocalMedia(files: FileList | File[]): Promise<void> {
    if (!onUploadMedia || !files.length) return;
    setUploadBusy(true);
    setUploadError("");
    try {
      await onUploadMedia(files);
      setOpen(false);
      onDismiss?.();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t("status.addAttachmentFailed"));
    } finally {
      setUploadBusy(false);
    }
  }

  function dismiss(): void {
    setOpen(false);
    onDismiss?.();
  }

  function renderMedia(list: MediaRef[]): ReactElement {
    return (
      <div className="asset-picker-grid">
        {list.map((media) => (
          <button
            key={`${media.nodeId}:${media.attachment.id}`}
            type="button"
            className="asset-picker-card"
            onClick={() => {
              if (replacing) onReplaceMedia?.(media.nodeId, media.attachment.id);
              else onPickMediaNode(media.nodeId);
              dismiss();
            }}
            title={t(replacing ? "picker.replace" : "picker.pick")}
          >
            <span className="asset-picker-preview">
              {media.attachment.kind === "video"
                ? <video src={media.attachment.fileUrl} preload="metadata" muted playsInline />
                : media.attachment.kind === "audio"
                  ? <span className="asset-picker-audio-preview"><Icon name="voice-5-bars, soundwave.svg" size={24} /></span>
                  : <img src={media.attachment.fileUrl} alt="" />}
              <span className="asset-picker-kind"><Icon name={media.attachment.kind === "video" ? "video" : media.attachment.kind === "audio" ? "voice-5-bars, soundwave.svg" : "image-square"} size={14} /></span>
            </span>
            <span className="asset-picker-copy">
              <strong title={media.attachment.originalName}>{media.attachment.originalName}</strong>
              <small>{t(media.attachment.kind === "video" ? "results.videos" : media.attachment.kind === "audio" ? "results.audios" : "results.images")} · {media.nodeTitle || t("drawer.unnamedTask")}</small>
              {media.attachment.source === "eagle" && (media.attachment.eagleFolderNames?.length || media.attachment.eagleTags?.length) ? (
                <small className="asset-picker-eagle-meta" title={[...(media.attachment.eagleFolderNames ?? []), ...(media.attachment.eagleTags ?? []).map((tag) => `#${tag}`)].join(" · ")}>
                  {[...(media.attachment.eagleFolderNames ?? []), ...(media.attachment.eagleTags ?? []).map((tag) => `#${tag}`)].join(" · ")}
                </small>
              ) : null}
            </span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <>
      {!hideTrigger ? (
        <button className="media-picker-trigger nodrag" type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
          <span>{t("picker.title")}</span>
          <Icon name="plus-lg" size={16} />
        </button>
      ) : null}
      {open ? createPortal(
        <div className="asset-picker-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
          <section className="asset-picker-dialog" role="dialog" aria-modal="true" aria-label={t("picker.title")}>
            <header className="asset-picker-header">
              <div>
                <h2>{t(replacing ? "picker.assetLibraryTitle" : "picker.title")}</h2>
                <p>{t(replacing ? "picker.replaceDescription" : "picker.description")}</p>
              </div>
              <IconButton className="asset-picker-close" filled={false} icon="x" size="md" aria-label={t("drawer.closeNodeDetail")} onClick={dismiss} />
            </header>
            <MediaFilterBar filter={filter} onChange={setFilter} showKind={!mediaKind || mediaKind === "any" || mediaKind === "visual"} showAudio={mediaKind !== "visual"} />
            {replacing && onUploadMedia ? (
              <section className="asset-picker-upload-section">
                <input
                  ref={uploadRef}
                  className="workflow-file-input"
                  type="file"
                  accept={mediaKind === "video" ? "video/*" : mediaKind === "audio" ? "audio/*" : mediaKind === "image" ? "image/*" : mediaKind === "visual" ? "image/*,video/*" : "image/*,video/*,audio/*"}
                  multiple
                  onChange={(event) => {
                    if (event.currentTarget.files?.length) void uploadLocalMedia(event.currentTarget.files);
                    event.currentTarget.value = "";
                  }}
                />
                <button
                  type="button"
                  className="asset-picker-upload-card"
                  disabled={uploadBusy}
                  onClick={() => uploadRef.current?.click()}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    void uploadLocalMedia(event.dataTransfer.files);
                  }}
                >
                  <Icon name="upload-documents" size={20} />
                  <strong>{uploadBusy ? t("picker.uploadingLocal") : t("picker.uploadLocal")}</strong>
                  <small>{t(mediaKind === "video" ? "workflow.onlyVideo" : mediaKind === "audio" ? "workflow.onlyAudio" : mediaKind === "image" ? "workflow.onlyImage" : mediaKind === "visual" ? "workflow.imageVideoOnly" : "workflow.imageVideoOrAudio")}</small>
                </button>
                {uploadError ? <p className="asset-picker-eagle-error" role="alert">{uploadError}</p> : null}
              </section>
            ) : null}
            {!replacing && onGetEagleBridgeStatus && onOpenEagleSelection && onImportEagleSelected ? (
              <section className="asset-picker-eagle" aria-label={t("picker.eagleTitle")}>
                <div className="asset-picker-eagle-copy">
                  <div className="asset-picker-eagle-heading">
                    <strong>{t("picker.eagleTitle")}</strong>
                    {eagleStatus?.connected ? <span className="asset-picker-eagle-connected">{t("picker.eagleConnected")}</span> : null}
                  </div>
                  <p>
                    {eagleStatus?.connected
                      ? t("picker.eagleSelectionCount", { library: eagleStatus.libraryName || "Eagle", count: eagleStatus.selectedCount })
                      : eagleStatus?.restartRequired
                        ? t("picker.eagleRestartRequired")
                        : eagleStatus?.installed
                          ? t("picker.eagleWaiting")
                          : t("picker.eagleDescription")}
                  </p>
                  <small>{t("picker.eagleMetadataHint")}</small>
                  {eagleError ? <p className="asset-picker-eagle-error" role="alert">{eagleError}</p> : null}
                </div>
                <div className="asset-picker-eagle-actions">
                  <button className="asset-picker-eagle-open" type="button" disabled={eagleBusy} onClick={() => void openEagle()}>
                    {eagleBusy ? t("picker.eagleWorking") : eagleStatus?.installed ? t("picker.eagleOpen") : t("picker.eagleConnect")}
                  </button>
                  <button
                    className="asset-picker-eagle-import"
                    type="button"
                    disabled={eagleBusy || !eagleStatus?.connected || !eagleStatus.selectedCount}
                    onClick={() => void importEagleSelection()}
                  >
                    {t("picker.eagleImport", { count: eagleStatus?.selectedCount ?? 0 })}
                  </button>
                </div>
              </section>
            ) : null}
            <div className="asset-picker-content">
              {generated.length ? <section className="asset-picker-group"><h3>{t("picker.generated")}</h3>{renderMedia(generated)}</section> : null}
              {uploaded.length ? <section className="asset-picker-group"><h3>{t("picker.uploaded")}</h3>{renderMedia(uploaded)}</section> : null}
              {!generated.length && !uploaded.length ? <p className="asset-picker-empty">{t("picker.noMedia")}</p> : null}
            </div>
          </section>
        </div>,
        document.body
      ) : null}
    </>
  );
}
