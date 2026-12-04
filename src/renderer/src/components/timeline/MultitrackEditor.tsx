import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type PointerEvent as ReactPointerEvent } from "react";
import { nanoid } from "nanoid";
import type {
  Attachment,
  ScatterNode,
  ScatterNodeData,
  TimelineClip,
  TimelineComposition,
  TimelineExportProgress,
  TimelineMediaInfo,
  TimelineTrack,
  TimelineTrackKind
} from "../../../../shared/types";
import { useI18n } from "../../lib/i18n";
import {
  addTimelineClip,
  addTimelineTrack,
  addTimelineTransition,
  deleteTimelineClip,
  findTimelineClip,
  formatDuration,
  formatFrameTimecode,
  moveTimelineClip,
  removeTimelineTrack,
  removeTimelineTransition,
  splitTimelineClip,
  timelineDurationFrames,
  trimTimelineClip,
  updateTimelineClip
} from "../../domain/timeline";
import { useTimelineStore } from "../../store/timelineStore";
import "../../styles/multitrack-editor.css";

interface MultitrackEditorProps {
  node: ScatterNode;
  connectedAttachments: Attachment[];
  projectPath: string;
  onClose: () => void;
  onAddMedia: () => Promise<Attachment[]>;
  onCompositionChange: (composition: TimelineComposition) => void;
  onNodePatch: (patch: Partial<ScatterNodeData>) => void;
  onExportComplete: (attachment: Attachment) => void;
}

interface AssetEntry {
  attachment: Attachment;
  info: TimelineMediaInfo;
}

interface ClipDrag {
  clipId: string;
  baseComposition: TimelineComposition;
  startClientX: number;
  initialStartFrame: number;
  edge?: "start" | "end";
  sourceDurationFrames: number;
}

// Xiaoyunque strip timeline track heights (verified against xiaoyunque
// web-frontend values): video 80px, audio/text 20px. Do not collapse these
// back to one uniform height — that was the old 70px-for-everything bug.
const TRACK_HEIGHTS: Record<TimelineTrackKind, number> = { video: 80, audio: 20, text: 20 };
const RULER_HEIGHT = 30;
const PIXELS_PER_SECOND = 88;

function uniqueAttachments(attachments: Attachment[]): Attachment[] {
  const seen = new Set<string>();
  return attachments.filter((attachment) => {
    if (!attachment || (attachment.kind !== "video" && attachment.kind !== "audio") || seen.has(attachment.id)) return false;
    seen.add(attachment.id);
    return true;
  });
}

function defaultClipStart(composition: TimelineComposition, kind: TimelineTrackKind): number {
  return composition.tracks.filter((track) => track.kind === kind).reduce((end, track) => Math.max(
    end,
    track.clips.reduce((trackEnd, clip) => Math.max(trackEnd, clip.startFrame + clip.durationFrames), 0)
  ), 0);
}

function secondsLabel(frame: number, fps: number): string {
  const seconds = Math.floor(Math.max(0, frame) / fps);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function parseSrtTime(value: string): number | null {
  const match = /^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
}

function parseSrt(text: string, fps: number): Array<Omit<TimelineClip, "id">> {
  return text.replace(/\r/g, "").split(/\n\s*\n/).flatMap((block) => {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    const timeLine = lines.find((line) => line.includes("-->"));
    if (!timeLine) return [];
    const [startText, endText] = timeLine.split("-->").map((part) => part.trim().split(/\s+/)[0]);
    const start = parseSrtTime(startText || "");
    const end = parseSrtTime(endText || "");
    const caption = lines.slice(lines.indexOf(timeLine) + 1).join("\n");
    if (start === null || end === null || end <= start || !caption) return [];
    return [{
      startFrame: Math.round(start * fps),
      inFrame: 0,
      durationFrames: Math.max(1, Math.round((end - start) * fps)),
      text: caption,
      style: { fontSize: 48, color: "white", position: "bottom" }
    }];
  });
}

function formatSrtTime(frame: number, fps: number): string {
  const totalMs = Math.round(frame / fps * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor(totalMs % 3_600_000 / 60_000);
  const seconds = Math.floor(totalMs % 60_000 / 1000);
  const milliseconds = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(milliseconds).padStart(3, "0")}`;
}

export function MultitrackEditor({
  node,
  connectedAttachments,
  projectPath,
  onClose,
  onAddMedia,
  onCompositionChange,
  onNodePatch,
  onExportComplete
}: MultitrackEditorProps): ReactElement {
  const { t } = useI18n();
  const composition = useTimelineStore((state) => state.nodeId === node.id ? state.composition : null);
  const playheadFrame = useTimelineStore((state) => state.playheadFrame);
  const selectedClipId = useTimelineStore((state) => state.selectedClipId);
  const zoom = useTimelineStore((state) => state.zoom);
  const snapping = useTimelineStore((state) => state.snapping);
  const canUndo = useTimelineStore((state) => state.past.length > 0);
  const canRedo = useTimelineStore((state) => state.future.length > 0);
  const [assets, setAssets] = useState<AssetEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [error, setError] = useState("");
  const [draftComposition, setDraftComposition] = useState<TimelineComposition | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<ClipDrag | null>(null);
  const draftCompositionRef = useRef<TimelineComposition | null>(null);
  const cancelExportRef = useRef<string | null>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());
  const rejectAtRef = useRef(0);
  const inspectorDraftRef = useRef<TimelineComposition | null>(null);
  const [snapGuideFrame, setSnapGuideFrame] = useState<number | null>(null);
  const [rejectClipId, setRejectClipId] = useState<string | null>(null);
  const [trimBubble, setTrimBubble] = useState<{ frame: number; top: number } | null>(null);
  const [draftName, setDraftName] = useState("");

  const displayComposition = draftComposition || composition;
  const assetById = useMemo(() => new Map(assets.map((entry) => [entry.attachment.id, entry])), [assets]);
  const durationFrames = displayComposition ? Math.max(1, timelineDurationFrames(displayComposition)) : 1;
  const fps = displayComposition?.fps || 30;
  const pixelsPerFrame = zoom * PIXELS_PER_SECOND / fps;
  const timelineWidth = Math.max(1100, durationFrames * pixelsPerFrame + 240);
  const selected = displayComposition && selectedClipId
    ? displayComposition.tracks.flatMap((track) => track.clips.map((clip) => ({ track, clip }))).find((entry) => entry.clip.id === selectedClipId)
    : undefined;
  // Preview is multi-element: every clip under the playhead plays at once
  // (video tracks layered, audio tracks mixed, text overlaid). The old code
  // only ever played the first video clip and paused audio whenever a video
  // was showing — preview and export disagreed about what the timeline is.
  const activeVideoClips = displayComposition?.tracks
    .filter((track) => track.kind === "video" && !track.hidden && !track.muted)
    .flatMap((track) => track.clips.map((clip) => ({ clip, track })))
    .filter(({ clip }) => playheadFrame >= clip.startFrame && playheadFrame < clip.startFrame + clip.durationFrames && clip.attachmentId) ?? [];
  const activeAudioClips = displayComposition?.tracks
    .filter((track) => track.kind === "audio" && !track.hidden && !track.muted)
    .flatMap((track) => track.clips.map((clip) => ({ clip, track })))
    .filter(({ clip }) => playheadFrame >= clip.startFrame && playheadFrame < clip.startFrame + clip.durationFrames && clip.attachmentId) ?? [];
  const activeTextClips = displayComposition?.tracks
    .filter((track) => track.kind === "text" && !track.hidden)
    .flatMap((track) => track.clips.map((clip) => ({ clip, track })))
    .filter(({ clip }) => playheadFrame >= clip.startFrame && playheadFrame < clip.startFrame + clip.durationFrames && clip.text?.trim()) ?? [];
  const audioEntry = activeAudioClips.length && activeAudioClips[0].clip.attachmentId ? assetById.get(activeAudioClips[0].clip.attachmentId) : undefined;
  const videoIdsKey = activeVideoClips.map((entry) => entry.clip.id).join(",");
  const audioIdsKey = activeAudioClips.map((entry) => entry.clip.id).join(",");

  // Dissolve cross-fade in preview: inside the overlap window the outgoing
  // clip fades 1 -> 0 while the incoming clip fades 0 -> 1.
  const dissolveOpacity = (clip: TimelineClip): number => {
    const transition = (displayComposition?.transitions || []).find((item) => item.fromClipId === clip.id || item.toClipId === clip.id);
    if (!transition || !displayComposition) return 1;
    const from = findTimelineClip(displayComposition, transition.fromClipId)?.clip;
    const to = findTimelineClip(displayComposition, transition.toClipId)?.clip;
    if (!from || !to) return 1;
    const overlapStart = to.startFrame;
    const overlapEnd = from.startFrame + from.durationFrames;
    if (playheadFrame < overlapStart || playheadFrame >= overlapEnd) return 1;
    const progress = (playheadFrame - overlapStart) / Math.max(1, transition.durationFrames);
    return transition.fromClipId === clip.id ? 1 - progress : progress;
  };

  useEffect(() => {
    let cancelled = false;
    const initialAssets = uniqueAttachments([...connectedAttachments, ...(node.data.attachments || [])]);
    const initialize = async (): Promise<void> => {
      setLoading(true);
      setError("");
      const entries = await Promise.all(initialAssets.map(async (attachment): Promise<AssetEntry> => {
        try {
          const info = await window.scatter.getTimelineMediaInfo({ projectPath, attachment });
          return { attachment, info };
        } catch (cause) {
          return {
            attachment,
            info: {
              attachmentId: attachment.id,
              kind: attachment.kind === "audio" ? "audio" : "video",
              durationFrames: Math.max(1, Math.round((attachment.durationMs || 5000) / 1000 * 30)),
              fps: 30,
              error: cause instanceof Error ? cause.message : t("workflow.timelineMediaFailed")
            }
          };
        }
      }));
      if (cancelled) return;
      setAssets(entries);
      let next = node.data.timelineComposition ? structuredClone(node.data.timelineComposition) : null;
      if (!next) {
        next = {
          version: 1,
          fps: 30,
          width: 1280,
          height: 720,
          tracks: [
            { id: nanoid(), kind: "video", name: "V1", clips: [] },
            { id: nanoid(), kind: "video", name: "V2", clips: [] },
            { id: nanoid(), kind: "audio", name: "A1", clips: [] },
            { id: nanoid(), kind: "audio", name: "A2", clips: [] },
            { id: nanoid(), kind: "text", name: "T1", clips: [] }
          ],
          transitions: [],
          markers: []
        };
        for (const entry of entries) {
          const trackKind: TimelineTrackKind = entry.attachment.kind === "audio" ? "audio" : "video";
          const track = next.tracks.find((item) => item.kind === trackKind && !item.locked);
          if (!track) continue;
          const startFrame = defaultClipStart(next, trackKind);
          const duration = Math.max(1, entry.info.durationFrames);
          next = addTimelineClip(next, track.id, {
            attachmentId: entry.attachment.id,
            startFrame,
            inFrame: 0,
            durationFrames: duration,
            volume: 1,
            speed: 1
          });
        }
      }
      useTimelineStore.getState().begin(node.id, next);
      setLoading(false);
      onCompositionChange(next);
    };
    void initialize();
    return () => { cancelled = true; };
  }, [node.id]);

  useEffect(() => {
    if (!composition || loading) return undefined;
    const timer = window.setTimeout(() => onCompositionChange(composition), 450);
    return () => window.clearTimeout(timer);
  }, [composition, loading, onCompositionChange]);

  useEffect(() => {
    if (!displayComposition || !selectedClipId) return;
    if (!displayComposition.tracks.some((track) => track.clips.some((clip) => clip.id === selectedClipId))) {
      useTimelineStore.getState().setSelectedClipId(null);
    }
  }, [displayComposition, selectedClipId]);

  // Inspector rename edits a local draft and commits once on blur/Enter —
  // the old code committed a full snapshot on every keystroke.
  useEffect(() => {
    if (!selected) { setDraftName(""); return; }
    setDraftName(selected.clip.text ?? (selected.clip.attachmentId ? assetById.get(selected.clip.attachmentId)?.attachment.originalName || "" : ""));
  }, [selectedClipId]);

  // Keep every active preview element in sync with the playhead: seek on
  // scrub, play/pause together, re-seek a drifted element (>0.5s). The
  // master video drives the playhead via onTimeUpdate while playing; audio
  // does so only when no video is active (see its onTimeUpdate below).
  // Audio is never paused just because a video is showing.
  useEffect(() => {
    const syncMedia = (clip: TimelineClip, element: HTMLVideoElement | HTMLAudioElement, muted: boolean): void => {
      const target = (clip.inFrame + Math.max(0, playheadFrame - clip.startFrame) * (clip.speed || 1)) / fps;
      element.volume = clip.volume ?? 1;
      element.muted = muted;
      if (playing) {
        if (element.ended || Math.abs(element.currentTime - target) > 0.5) element.currentTime = target;
        if (element.paused) void element.play().catch(() => undefined);
      } else {
        if (Math.abs(element.currentTime - target) > 0.12) element.currentTime = target;
        element.pause();
      }
    };
    activeVideoClips.forEach(({ clip }, index) => {
      const element = videoRefs.current.get(clip.id);
      if (element) syncMedia(clip, element, index !== activeVideoClips.length - 1);
    });
    activeAudioClips.forEach(({ clip }) => {
      const element = audioRefs.current.get(clip.id);
      if (element) syncMedia(clip, element, false);
    });
  }, [playing, playheadFrame, videoIdsKey, audioIdsKey, fps]);

  useEffect(() => {
    if (!playing || activeVideoClips.length || activeAudioClips.length) return undefined;
    const timer = window.setInterval(() => {
      const state = useTimelineStore.getState();
      const total = state.composition ? timelineDurationFrames(state.composition) : 0;
      if (state.playheadFrame >= total) setPlaying(false);
      else state.setPlayheadFrame(state.playheadFrame + 1);
    }, Math.max(16, 1000 / fps));
    return () => window.clearInterval(timer);
  }, [playing, activeVideoClips.length, activeAudioClips.length, fps]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPlaying(false);
        const current = useTimelineStore.getState().composition;
        if (current) onCompositionChange(current);
        onClose();
        return;
      }
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      const state = useTimelineStore.getState();
      if (!state.composition) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) state.redo(); else state.undo();
      } else if (event.code === "Space") {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if ((event.key === "Delete" || event.key === "Backspace") && state.selectedClipId) {
        event.preventDefault();
        state.commit(deleteTimelineClip(state.composition, state.selectedClipId));
        state.setSelectedClipId(null);
      } else if (event.key.toLowerCase() === "s" && state.selectedClipId) {
        event.preventDefault();
        if ((state.composition.transitions || []).some((transition) => transition.fromClipId === state.selectedClipId || transition.toClipId === state.selectedClipId)) return;
        state.commit(splitTimelineClip(state.composition, state.selectedClipId, state.playheadFrame));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onCompositionChange]);

  const updateComposition = useCallback((next: TimelineComposition): void => {
    useTimelineStore.getState().commit(next);
    setDraftComposition(null);
  }, []);

  // Track-label column and track rows are separate grid areas, so their
  // vertical scroll is synced in JS (the old code left labels un-synced and
  // they drifted apart as soon as the tracks overflowed).
  const syncLabelsScroll = useCallback((): void => {
    if (timelineRef.current && labelsRef.current) labelsRef.current.scrollTop = timelineRef.current.scrollTop;
  }, []);

  useEffect(() => { syncLabelsScroll(); }, [displayComposition?.tracks.length, syncLabelsScroll]);

  // Playhead: 2px Xiaoyunque brand line + 10x10 diamond handle, draggable.
  const seekFromClientX = useCallback((clientX: number): void => {
    const scroll = timelineRef.current;
    if (!scroll) return;
    const bounds = scroll.getBoundingClientRect();
    const localX = clientX - bounds.left + scroll.scrollLeft;
    useTimelineStore.getState().setPlayheadFrame(Math.round(localX / pixelsPerFrame));
  }, [pixelsPerFrame]);

  const beginPlayheadDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    seekFromClientX(event.clientX);
    const onMove = (moveEvent: PointerEvent): void => seekFromClientX(moveEvent.clientX);
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Inspector draft: sliders / number inputs / rename only change the local
  // draft while being adjusted and commit once on pointer-up / blur. The old
  // code committed a full composition snapshot on every input event, so one
  // volume drag flooded the 100-step undo stack with dozens of entries.
  const applyInspectorDraft = useCallback((patch: Partial<TimelineClip>): void => {
    if (!composition || !selectedClipId) return;
    const base = inspectorDraftRef.current || composition;
    const next = updateTimelineClip(base, selectedClipId, patch);
    inspectorDraftRef.current = next;
    setDraftComposition(next);
  }, [composition, selectedClipId]);

  const commitInspectorDraft = useCallback((): void => {
    const draft = inspectorDraftRef.current;
    inspectorDraftRef.current = null;
    if (draft) {
      useTimelineStore.getState().commit(draft);
      setDraftComposition(null);
    }
  }, []);

  // Filmstrip: the cached sprite is a 5x4 tile grid (each tile 96x160, 20
  // frames spread over the whole source). Show the tiles for this clip's
  // source range [inFrame, inFrame+durationFrames), cropped — never repeat-x
  // the whole grid across the clip (that was the old squashed-stripes bug).
  const filmstripStyle = useCallback((entry: AssetEntry | undefined, clip: TimelineClip): CSSProperties | null => {
    const info = entry?.info;
    if (!info?.filmstripDataUrl || !info.durationFrames) return null;
    const columns = 5;
    const rows = 4;
    const total = columns * rows;
    const tileHeight = TRACK_HEIGHTS.video - 16;
    const tileWidth = Math.max(1, (info.durationFrames / total) * pixelsPerFrame);
    const startTileFloat = (clip.inFrame / info.durationFrames) * total;
    const startTile = Math.min(total - 1, Math.floor(startTileFloat));
    const fraction = startTileFloat - startTile;
    const column = startTile % columns;
    const row = Math.floor(startTile / columns);
    return {
      backgroundImage: `url("${info.filmstripDataUrl}")`,
      backgroundRepeat: "no-repeat",
      backgroundSize: `${tileWidth * columns}px ${tileHeight * rows}px`,
      backgroundPosition: `${-(column * tileWidth + fraction * tileWidth)}px ${-(row * tileHeight)}px`
    };
  }, [pixelsPerFrame]);

  const trackTopOffset = useCallback((trackId: string): number => {
    if (!displayComposition) return 0;
    let offset = 0;
    for (const track of displayComposition.tracks) {
      if (track.id === trackId) return offset;
      offset += TRACK_HEIGHTS[track.kind];
    }
    return offset;
  }, [displayComposition]);

  const addMedia = async (): Promise<void> => {
    if (!composition) return;
    try {
      const newAttachments = uniqueAttachments(await onAddMedia()).filter((item) => !assetById.has(item.id));
      if (!newAttachments.length) return;
      const entries = await Promise.all(newAttachments.map(async (attachment): Promise<AssetEntry> => {
        const info = await window.scatter.getTimelineMediaInfo({ projectPath, attachment });
        return { attachment, info };
      }));
      setAssets((current) => [...current, ...entries]);
      let next = useTimelineStore.getState().composition || composition;
      for (const entry of entries) {
        const kind: TimelineTrackKind = entry.attachment.kind === "audio" ? "audio" : "video";
        let target = next.tracks.find((track) => track.kind === kind && !track.locked);
        if (!target) {
          next = addTimelineTrack(next, kind);
          target = [...next.tracks].reverse().find((track) => track.kind === kind);
        }
        if (!target) continue;
        next = addTimelineClip(next, target.id, {
          attachmentId: entry.attachment.id,
          startFrame: defaultClipStart(next, kind),
          inFrame: 0,
          durationFrames: Math.max(1, entry.info.durationFrames),
          volume: 1,
          speed: 1
        });
      }
      updateComposition(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("workflow.timelineMediaFailed"));
    }
  };

  const addText = (): void => {
    if (!composition) return;
    let next = composition;
    let track = next.tracks.find((item) => item.kind === "text" && !item.locked);
    if (!track) {
      next = addTimelineTrack(next, "text");
      track = [...next.tracks].reverse().find((item) => item.kind === "text");
    }
    if (!track) return;
    updateComposition(addTimelineClip(next, track.id, {
      startFrame: playheadFrame,
      inFrame: 0,
      durationFrames: fps * 4,
      text: t("workflow.timelineTextPlaceholder"),
      style: { fontSize: 48, color: "white", position: "bottom" }
    }));
  };

  const splitSelected = (): void => {
    if (!composition || !selectedClipId || (composition.transitions || []).some((transition) => transition.fromClipId === selectedClipId || transition.toClipId === selectedClipId)) return;
    updateComposition(splitTimelineClip(composition, selectedClipId, playheadFrame));
  };

  const selectedTransition = composition && selected
    ? (composition.transitions || []).find((transition) => transition.fromClipId === selected.clip.id || transition.toClipId === selected.clip.id)
    : undefined;
  const selectedTrackClips = selected?.track.kind === "video" ? [...selected.track.clips].sort((a, b) => a.startFrame - b.startFrame) : [];
  const nextDissolveClip = selectedTrackClips.length && !selectedTransition
    ? selectedTrackClips[selectedTrackClips.findIndex((clip) => clip.id === selected?.clip.id) + 1]
    : undefined;
  const canAddDissolve = Boolean(nextDissolveClip && selected && nextDissolveClip.startFrame === selected.clip.startFrame + selected.clip.durationFrames);
  const toggleDissolve = (): void => {
    if (!composition || !selected) return;
    if (selectedTransition) {
      const transitionTo = composition.tracks.flatMap((track) => track.clips).find((clip) => clip.id === selectedTransition.toClipId);
      const boundaryFrame = (transitionTo?.startFrame || 0) + selectedTransition.durationFrames;
      const currentFrame = useTimelineStore.getState().playheadFrame;
      updateComposition(removeTimelineTransition(composition, selectedTransition.id));
      if (currentFrame >= boundaryFrame) useTimelineStore.getState().setPlayheadFrame(currentFrame + selectedTransition.durationFrames);
      return;
    }
    if (canAddDissolve && nextDissolveClip) {
      const boundaryFrame = nextDissolveClip.startFrame;
      const next = addTimelineTransition(composition, selected.track.id, selected.clip.id, nextDissolveClip.id);
      const added = (next.transitions || []).find((item) => item.fromClipId === selected.clip.id && item.toClipId === nextDissolveClip.id);
      if (!added) return;
      const currentFrame = useTimelineStore.getState().playheadFrame;
      updateComposition(next);
      if (currentFrame >= boundaryFrame) useTimelineStore.getState().setPlayheadFrame(currentFrame - added.durationFrames);
    }
  };

  const addMarker = (): void => {
    if (!composition) return;
    const label = window.prompt(t("workflow.timelineMarkerPrompt"), t("workflow.timelineMarkerDefault"));
    if (!label?.trim()) return;
    updateComposition({ ...composition, markers: [...(composition.markers || []), { id: nanoid(), frame: playheadFrame, label: label.trim() }] });
  };

  const addTrack = (kind: TimelineTrackKind): void => {
    if (composition) updateComposition(addTimelineTrack(composition, kind));
  };

  const toggleTrack = (trackId: string, key: "locked" | "muted" | "hidden"): void => {
    if (!composition) return;
    updateComposition({
      ...composition,
      tracks: composition.tracks.map((track) => track.id === trackId ? { ...track, [key]: !track[key] } : track)
    });
  };

  const beginClipDrag = (event: ReactPointerEvent<HTMLElement>, clip: TimelineClip, edge?: "start" | "end"): void => {
    if (!composition || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    useTimelineStore.getState().setSelectedClipId(clip.id);
    if ((composition.transitions || []).some((transition) => transition.fromClipId === clip.id || transition.toClipId === clip.id)) return;
    const info = clip.attachmentId ? assetById.get(clip.attachmentId)?.info : undefined;
    dragRef.current = {
      clipId: clip.id,
      baseComposition: composition,
      startClientX: event.clientX,
      initialStartFrame: edge === "end" ? clip.startFrame + clip.durationFrames : clip.startFrame,
      edge,
      sourceDurationFrames: info?.durationFrames || clip.durationFrames + clip.inFrame
    };
    const onMove = (moveEvent: PointerEvent): void => {
      const active = dragRef.current;
      if (!active) return;
      const deltaFrames = Math.round((moveEvent.clientX - active.startClientX) / pixelsPerFrame);
      const baseTrack = active.baseComposition.tracks.find((track) => track.clips.some((item) => item.id === active.clipId));
      const bubbleTop = RULER_HEIGHT + (baseTrack ? trackTopOffset(baseTrack.id) : 0) - 2;
      if (active.edge) {
        const next = trimTimelineClip(active.baseComposition, active.clipId, active.edge,
          active.initialStartFrame + deltaFrames, active.sourceDurationFrames);
        const trimmed = findTimelineClip(next, active.clipId)?.clip;
        if (trimmed) setTrimBubble({ frame: active.edge === "start" ? trimmed.startFrame : trimmed.startFrame + trimmed.durationFrames, top: bubbleTop });
        draftCompositionRef.current = next;
        setDraftComposition(next);
        return;
      }
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest<HTMLElement>("[data-timeline-track-id]");
      const current = active.baseComposition;
      const original = current.tracks.flatMap((track) => track.clips).find((item) => item.id === active.clipId);
      if (!original) return;
      const targetTrackId = target?.dataset.timelineTrackId || current.tracks.find((track) => track.clips.some((item) => item.id === active.clipId))?.id;
      if (!targetTrackId) return;
      const result = moveTimelineClip(current, active.clipId, targetTrackId, original.startFrame + deltaFrames,
        useTimelineStore.getState().playheadFrame, pixelsPerFrame, useTimelineStore.getState().snapping);
      // moveTimelineClip returns the input composition unchanged when the
      // move is rejected (overlap / locked track). The old code failed
      // silently — the clip just didn't move. Now the clip shakes red.
      if (result.composition === current) {
        const now = Date.now();
        if (now - rejectAtRef.current > 300) {
          rejectAtRef.current = now;
          setRejectClipId(active.clipId);
          window.setTimeout(() => setRejectClipId((value) => value === active.clipId ? null : value), 350);
        }
      } else {
        setSnapGuideFrame(result.snappedFrame ?? null);
      }
      setTrimBubble({ frame: result.snappedFrame ?? original.startFrame + deltaFrames, top: bubbleTop });
      draftCompositionRef.current = result.composition;
      setDraftComposition(result.composition);
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const active = dragRef.current;
      dragRef.current = null;
      setSnapGuideFrame(null);
      setTrimBubble(null);
      if (active) {
        const finalDraft = draftCompositionRef.current;
        if (finalDraft) useTimelineStore.getState().commit(finalDraft);
      }
      draftCompositionRef.current = null;
      setDraftComposition(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const updateSelectedClip = (patch: Partial<TimelineClip>): void => {
    if (!composition || !selectedClipId) return;
    updateComposition(updateTimelineClip(composition, selectedClipId, patch));
  };

  const importSrt = async (file?: File): Promise<void> => {
    if (!file || !composition) return;
    const parsed = parseSrt(await file.text(), fps);
    if (!parsed.length) { setError(t("workflow.timelineSrtInvalid")); return; }
    let next = composition;
    let track = next.tracks.find((item) => item.kind === "text" && !item.locked);
    if (!track) {
      next = addTimelineTrack(next, "text");
      track = [...next.tracks].reverse().find((item) => item.kind === "text");
    }
    if (!track) return;
    for (const clip of parsed) next = addTimelineClip(next, track.id, clip);
    updateComposition(next);
    setError("");
  };

  const exportSrt = (): void => {
    if (!composition) return;
    const captions = composition.tracks.filter((track) => track.kind === "text").flatMap((track) => track.clips)
      .filter((clip) => clip.text?.trim()).sort((a, b) => a.startFrame - b.startFrame);
    if (!captions.length) return;
    const text = captions.map((clip, index) => `${index + 1}\n${formatSrtTime(clip.startFrame, fps)} --> ${formatSrtTime(clip.startFrame + clip.durationFrames, fps)}\n${clip.text}`).join("\n\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${node.data.title || "captions"}.srt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportVideo = async (): Promise<void> => {
    if (!composition || exporting) return;
    const requestId = nanoid();
    cancelExportRef.current = requestId;
    setExporting(true);
    setExportProgress(0);
    setError("");
    onNodePatch({ timelineStatus: "exporting", timelineProgress: 0, timelineError: undefined });
    try {
      const result = await window.scatter.runTimelineExport({
        requestId,
        projectPath,
        composition,
        attachments: assets.map((item) => item.attachment),
        fileName: node.data.title || "scatter-composition",
        resolution: "source"
      }, (progress: TimelineExportProgress) => {
        setExportProgress(progress.progress);
        onNodePatch({ timelineProgress: progress.progress });
        if (progress.message) setError(progress.message);
      });
      onNodePatch({ timelineStatus: "completed", timelineProgress: 100, timelineError: undefined });
      onExportComplete(result.attachment);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t("workflow.timelineExportFailed");
      setError(message);
      onNodePatch({ timelineStatus: "error", timelineError: message, timelineProgress: undefined });
    } finally {
      cancelExportRef.current = null;
      setExporting(false);
    }
  };

  const cancelExport = async (): Promise<void> => {
    if (cancelExportRef.current) await window.scatter.cancelTimelineExport(cancelExportRef.current);
  };

  const close = (): void => {
    setPlaying(false);
    const current = useTimelineStore.getState().composition;
    if (current) onCompositionChange(current);
    onClose();
  };

  const renderWaveform = (entry: AssetEntry, clip: TimelineClip): ReactElement | null => {
    const peaks = entry.info.waveform;
    if (!peaks?.length) return null;
    const total = Math.min(90, Math.max(12, Math.floor(clip.durationFrames / fps * 2)));
    const bars = Array.from({ length: total }, (_, index) => {
      const peakIndex = Math.floor((index / total) * peaks.length);
      return peaks[peakIndex] || 0.08;
    });
    return <span className="timeline-waveform" aria-hidden="true">{bars.map((level, index) => <i key={index} style={{ height: `${Math.max(8, Math.round(level * 100))}%` }} />)}</span>;
  };

  const renderClip = (track: TimelineTrack, clip: TimelineClip): ReactElement => {
    const left = clip.startFrame * pixelsPerFrame;
    const width = Math.max(18, clip.durationFrames * pixelsPerFrame);
    const entry = clip.attachmentId ? assetById.get(clip.attachmentId) : undefined;
    const transitionLocked = (displayComposition?.transitions || []).some((item) => item.fromClipId === clip.id || item.toClipId === clip.id);
    const clipClass = `timeline-clip timeline-clip-${track.kind} ${selectedClipId === clip.id ? "is-selected" : ""} ${track.locked ? "is-locked" : ""} ${rejectClipId === clip.id ? "is-rejected" : ""}`;
    const stripStyle = track.kind === "video" ? filmstripStyle(entry, clip) : null;
    return (
      <div key={clip.id} className={clipClass} style={{ left, width }} onPointerDown={(event) => beginClipDrag(event, clip)} title={entry?.attachment.originalName || clip.text}>
        {stripStyle ? <span className="timeline-clip-filmstrip" style={stripStyle} aria-hidden="true" /> : null}
        <span className="timeline-clip-label">{track.kind === "text" ? clip.text : entry?.attachment.originalName || t("workflow.timelineMissingMedia")}</span>
        {track.kind === "audio" ? renderWaveform(entry || { attachment: {} as Attachment, info: {} as TimelineMediaInfo }, clip) : null}
        {track.kind !== "text" ? <><button className="timeline-clip-trim timeline-clip-trim-start" aria-label={t("workflow.timelineTrimStart")} disabled={transitionLocked} onPointerDown={(event) => beginClipDrag(event, clip, "start")} /><button className="timeline-clip-trim timeline-clip-trim-end" aria-label={t("workflow.timelineTrimEnd")} disabled={transitionLocked} onPointerDown={(event) => beginClipDrag(event, clip, "end")} /></> : null}
      </div>
    );
  };

  return (
    <div className="multitrack-editor-overlay" role="dialog" aria-modal="true" aria-label={t("workflow.multitrackEditorNode")}>
      <header className="multitrack-editor-header">
        <div className="multitrack-editor-title"><strong>{node.data.title || t("workflow.multitrackEditorNode")}</strong><span>{t("workflow.timelineLocalProject")}</span></div>
        <div className="multitrack-editor-header-actions">
          <button type="button" onClick={() => useTimelineStore.getState().undo()} disabled={!canUndo}>{t("canvas.undo")}</button>
          <button type="button" onClick={() => useTimelineStore.getState().redo()} disabled={!canRedo}>{t("canvas.redo")}</button>
          <button className="timeline-close-button" type="button" onClick={close}>{t("workflow.timelineClose")}</button>
        </div>
      </header>
      <div className="multitrack-editor-toolbar">
        <button type="button" onClick={() => void addMedia()}>{t("workflow.timelineAddMedia")}</button>
        <button type="button" onClick={addText}>{t("workflow.timelineAddText")}</button>
        <button type="button" onClick={splitSelected} disabled={!selectedClipId || Boolean(selectedTransition)}>{t("workflow.timelineSplit")}</button>
        <button type="button" onClick={toggleDissolve} disabled={!selectedTransition && !canAddDissolve}>{t(selectedTransition ? "workflow.timelineRemoveDissolve" : "workflow.timelineAddDissolve")}</button>
        <button type="button" onClick={() => selectedClipId && composition && updateComposition(deleteTimelineClip(composition, selectedClipId))} disabled={!selectedClipId}>{t("workflow.timelineDelete")}</button>
        <button type="button" onClick={() => selectedClipId && composition && updateComposition(deleteTimelineClip(composition, selectedClipId, true))} disabled={!selectedClipId}>{t("workflow.timelineRippleDelete")}</button>
        <button type="button" onClick={addMarker}>{t("workflow.timelineAddMarker")}</button>
        <label className="timeline-srt-import">{t("workflow.timelineImportSrt")}<input type="file" accept=".srt,text/plain" onChange={(event) => void importSrt(event.currentTarget.files?.[0])} /></label>
        <button type="button" onClick={exportSrt}>{t("workflow.timelineExportSrt")}</button>
        <span className="timeline-toolbar-spacer" />
        <button type="button" aria-pressed={snapping} onClick={() => useTimelineStore.getState().setSnapping(!snapping)}>{t("workflow.timelineSnap")}: {snapping ? t("workflow.timelineOn") : t("workflow.timelineOff")}</button>
        <label className="timeline-zoom-control">{t("workflow.timelineZoom")}<input type="range" min="0.35" max="3" step="0.05" value={zoom} onChange={(event) => useTimelineStore.getState().setZoom(Number(event.currentTarget.value))} /></label>
        {exporting ? <button className="timeline-export-button is-cancel" type="button" onClick={() => void cancelExport()}>{t("workflow.timelineCancelExport")} {exportProgress}%</button> : <button className="timeline-export-button" type="button" onClick={() => void exportVideo()} disabled={!composition || loading || timelineDurationFrames(composition) < 1}>{t("workflow.timelineExport")}</button>}
      </div>

      <div className="multitrack-editor-workspace">
        <section className="timeline-preview-panel">
          <div className="timeline-preview-stage">
            {activeVideoClips.length ? activeVideoClips.map(({ clip }, index) => {
              const entry = clip.attachmentId ? assetById.get(clip.attachmentId) : undefined;
              if (!entry) return null;
              const isMaster = index === activeVideoClips.length - 1;
              return (
                <video key={clip.id} ref={(element) => { if (element) videoRefs.current.set(clip.id, element); else videoRefs.current.delete(clip.id); }}
                  src={entry.attachment.fileUrl} playsInline muted={!isMaster} style={{ opacity: dissolveOpacity(clip) }}
                  onLoadedMetadata={(event) => { event.currentTarget.currentTime = (clip.inFrame + Math.max(0, playheadFrame - clip.startFrame) * (clip.speed || 1)) / fps; }}
                  onTimeUpdate={isMaster ? (event) => {
                    if (!event.currentTarget.paused) useTimelineStore.getState().setPlayheadFrame(clip.startFrame + Math.round((event.currentTarget.currentTime - clip.inFrame / fps) / (clip.speed || 1) * fps));
                  } : undefined}
                  onEnded={isMaster ? () => setPlaying(false) : undefined} />
              );
            })
              : audioEntry ? <div className="timeline-audio-preview"><span>♫</span><strong>{audioEntry.attachment.originalName}</strong></div>
                : <div className="timeline-preview-empty">{loading ? t("workflow.timelineLoadingMedia") : t("workflow.timelinePreviewEmpty")}</div>}
            {activeAudioClips.map(({ clip }, index) => {
              const entry = clip.attachmentId ? assetById.get(clip.attachmentId) : undefined;
              if (!entry) return null;
              return (
                <audio key={clip.id} ref={(element) => { if (element) audioRefs.current.set(clip.id, element); else audioRefs.current.delete(clip.id); }}
                  src={entry.attachment.fileUrl}
                  onTimeUpdate={index === 0 ? (event) => {
                    if (!activeVideoClips.length && !event.currentTarget.paused) useTimelineStore.getState().setPlayheadFrame(clip.startFrame + Math.round((event.currentTarget.currentTime - clip.inFrame / fps) / (clip.speed || 1) * fps));
                  } : undefined}
                  onEnded={() => setPlaying(false)} />
              );
            })}
            {activeTextClips.map(({ clip }) => (
              <div key={clip.id} className={`timeline-preview-text is-${clip.style?.position || "bottom"}`}
                style={{ fontSize: Math.max(12, Math.round((clip.style?.fontSize || 48) * 0.5)), color: clip.style?.color || "white" }}>{clip.text}</div>
            ))}
          </div>
          <div className="timeline-preview-controls">
            <button type="button" aria-label={t(playing ? "workflow.timelinePause" : "workflow.timelinePlay")} onClick={() => setPlaying((value) => !value)}>{playing ? "Ⅱ" : "▶"}</button>
            <span>{secondsLabel(playheadFrame, fps)} / {secondsLabel(durationFrames, fps)}</span>
            <input aria-label={t("workflow.timelinePlayhead")} type="range" min={0} max={durationFrames} value={Math.min(playheadFrame, durationFrames)} onChange={(event) => useTimelineStore.getState().setPlayheadFrame(Number(event.currentTarget.value))} />
          </div>
          <div className="timeline-preview-meta">
            <span>{composition ? `${composition.width} × ${composition.height} · ${composition.fps} fps` : ""}</span>
            <span>{formatDuration(durationFrames, fps)}</span>
          </div>
        </section>
        <aside className="timeline-media-bin">
          <div className="timeline-panel-heading"><strong>{t("workflow.timelineMediaBin")}</strong><button type="button" onClick={() => void addMedia()}>＋</button></div>
          {assets.map((entry) => (
            <button key={entry.attachment.id} className="timeline-media-item" type="button" onClick={() => {
              const trackKind = entry.attachment.kind === "audio" ? "audio" : "video";
              const track = composition?.tracks.find((item) => item.kind === trackKind && !item.locked);
              if (!composition || !track) return;
              updateComposition(addTimelineClip(composition, track.id, { attachmentId: entry.attachment.id, startFrame: defaultClipStart(composition, trackKind), inFrame: 0, durationFrames: entry.info.durationFrames, volume: 1, speed: 1 }));
            }}>
              <span className={`timeline-media-kind is-${entry.attachment.kind}`}>{entry.attachment.kind === "audio" ? "♫" : "▶"}</span>
              <span><strong>{entry.attachment.originalName}</strong><small>{formatDuration(entry.info.durationFrames, fps)}{entry.info.error ? ` · ${entry.info.error}` : ""}</small></span>
            </button>
          ))}
          {!assets.length && !loading ? <p className="timeline-empty-hint">{t("workflow.timelineNoMedia")}</p> : null}
        </aside>
        <aside className="timeline-inspector">
          <div className="timeline-panel-heading"><strong>{t("workflow.timelineInspector")}</strong></div>
          {selected ? <div className="timeline-inspector-fields">
            <label>{t("workflow.timelineClipName")}<input value={draftName} onChange={(event) => setDraftName(event.currentTarget.value)} onBlur={() => {
              const base = composition || displayComposition;
              if (base && selected.track.kind === "text" && draftName !== (selected.clip.text ?? "")) updateComposition(updateTimelineClip(base, selected.clip.id, { text: draftName }));
            }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} disabled={selected.track.kind !== "text"} /></label>
            <label>{t("workflow.timelineSpeed")}<select value={selected.clip.speed || 1} onChange={(event) => updateSelectedClip({ speed: Number(event.currentTarget.value) as 0.5 | 1 | 2 })}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option></select></label>
            <label>{t("workflow.timelineVolume")}<input type="range" min="0" max="1" step="0.01" value={selected.clip.volume ?? 1} onChange={(event) => applyInspectorDraft({ volume: Number(event.currentTarget.value) })} onPointerUp={commitInspectorDraft} onBlur={commitInspectorDraft} /></label>
            <label>{t("workflow.timelineFadeIn")}<input type="number" min="0" max={selected.clip.durationFrames} value={selected.clip.fadeInFrames || 0} onChange={(event) => applyInspectorDraft({ fadeInFrames: Number(event.currentTarget.value) })} onBlur={commitInspectorDraft} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
            <label>{t("workflow.timelineFadeOut")}<input type="number" min="0" max={selected.clip.durationFrames} value={selected.clip.fadeOutFrames || 0} onChange={(event) => applyInspectorDraft({ fadeOutFrames: Number(event.currentTarget.value) })} onBlur={commitInspectorDraft} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
            <p>{secondsLabel(selected.clip.startFrame, fps)} · {formatDuration(selected.clip.durationFrames, fps)}</p>
          </div> : <p className="timeline-empty-hint">{t("workflow.timelineSelectClip")}</p>}
          {(node.data.timelineStatus === "error" && node.data.timelineError) || error ? <p className="timeline-error" role="alert">{error || node.data.timelineError}</p> : null}
          {node.data.timelineStatus === "completed" ? <p className="timeline-success">{t("workflow.timelineExportComplete")}</p> : null}
        </aside>
      </div>

      <div className="multitrack-editor-bottom">
        <div className="timeline-track-tools">
          <strong>{t("workflow.timelineTracks")}</strong>
          <button type="button" onClick={() => addTrack("video")}>＋ V</button>
          <button type="button" onClick={() => addTrack("audio")}>＋ A</button>
          <button type="button" onClick={() => addTrack("text")}>＋ T</button>
        </div>
        <div className="timeline-scroll" ref={timelineRef} onScroll={syncLabelsScroll}>
          <div className="timeline-content" ref={contentRef} style={{ width: timelineWidth }}>
            <div className="timeline-ruler" style={{ height: RULER_HEIGHT }} onClick={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const localX = event.clientX - bounds.left + (timelineRef.current?.scrollLeft || 0);
              useTimelineStore.getState().setPlayheadFrame(Math.round(localX / pixelsPerFrame));
            }}>
              {Array.from({ length: Math.ceil(timelineWidth / (zoom * PIXELS_PER_SECOND)) + 1 }, (_, second) => <span key={second} style={{ left: second * zoom * PIXELS_PER_SECOND }}>{second % 5 === 0 ? `${Math.floor(second / 60).toString().padStart(2, "0")}:${(second % 60).toString().padStart(2, "0")}` : "·"}</span>)}
            </div>
            <div className="timeline-track-rows">
              {loading ? <div className="timeline-loading">{t("workflow.timelineLoadingMedia")}</div> : null}
              {displayComposition?.tracks.map((track) => (
                <div className={`timeline-track-row ${track.hidden ? "is-hidden" : ""} ${track.muted ? "is-muted" : ""}`} data-timeline-track-id={track.id} key={track.id} style={{ height: TRACK_HEIGHTS[track.kind] }}>
                  <div className="timeline-track-grid" style={{ backgroundSize: `${zoom * PIXELS_PER_SECOND}px 100%` }} />
                  {track.clips.map((clip) => renderClip(track, clip))}
                </div>
              ))}
            </div>
            <div className="timeline-markers-overlay" style={{ top: RULER_HEIGHT }}>
              {displayComposition?.markers?.filter((marker) => marker.frame >= 0).map((marker) => <span className="timeline-marker" key={marker.id} style={{ left: marker.frame * pixelsPerFrame }} title={marker.label} />)}
            </div>
            {snapGuideFrame !== null ? <div className="timeline-snap-guide" style={{ left: snapGuideFrame * pixelsPerFrame }} aria-hidden="true" /> : null}
            {trimBubble ? <div className="timeline-trim-bubble" style={{ left: trimBubble.frame * pixelsPerFrame, top: trimBubble.top }}>{formatFrameTimecode(trimBubble.frame, fps)}</div> : null}
            <div className="timeline-playhead" style={{ left: playheadFrame * pixelsPerFrame }} onPointerDown={beginPlayheadDrag} role="slider" aria-label={t("workflow.timelinePlayhead")} aria-valuenow={playheadFrame} aria-valuemin={0} aria-valuemax={durationFrames}>
              <span className="timeline-playhead-diamond" aria-hidden="true" />
              <span className="timeline-playhead-badge">{formatFrameTimecode(playheadFrame, fps)}</span>
            </div>
          </div>
        </div>
        <div className="timeline-track-labels" ref={labelsRef} style={{ paddingTop: RULER_HEIGHT }}>
          {displayComposition?.tracks.map((track) => <div className="timeline-track-label" key={track.id} style={{ height: TRACK_HEIGHTS[track.kind] }}>
            <strong>{track.name}</strong>
            <button type="button" title={t("workflow.timelineLockTrack")} aria-pressed={Boolean(track.locked)} onClick={() => toggleTrack(track.id, "locked")}>{track.locked ? "🔒" : "▣"}</button>
            {track.kind !== "text" ? <button type="button" title={track.kind === "audio" ? t("workflow.timelineMuteTrack") : t("workflow.timelineHideTrack")} aria-pressed={Boolean(track.kind === "audio" ? track.muted : track.hidden)} onClick={() => toggleTrack(track.id, track.kind === "audio" ? "muted" : "hidden")}>{track.kind === "audio" ? (track.muted ? "◌" : "♫") : (track.hidden ? "◉" : "◉")}</button> : null}
            <button type="button" title={t("workflow.timelineRemoveTrack")} disabled={(displayComposition?.tracks.filter((item) => item.kind === track.kind).length || 0) <= 1} onClick={() => displayComposition && updateComposition(removeTimelineTrack(displayComposition, track.id))}>×</button>
          </div>)}
        </div>
      </div>
      {exporting ? <div className="timeline-export-progress" role="status"><span style={{ width: `${exportProgress}%` }} />{t("workflow.timelineExporting")} {exportProgress}%</div> : null}
    </div>
  );
}
