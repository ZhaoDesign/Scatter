import { nanoid } from "nanoid";
import type {
  TimelineClip,
  TimelineComposition,
  TimelineMarker,
  TimelineTrack,
  TimelineTrackKind,
  TimelineTransition
} from "../../../shared/types";

export const TIMELINE_SNAP_DISTANCE_PX = 6;
export const TIMELINE_MIN_CLIP_FRAMES = 1;
export const TIMELINE_HISTORY_LIMIT = 100;

export function createDefaultTimelineComposition(fps = 30): TimelineComposition {
  const track = (kind: TimelineTrackKind, name: string): TimelineTrack => ({ id: nanoid(), kind, name, clips: [] });
  return {
    version: 1,
    fps: normalizeFps(fps),
    width: 1280,
    height: 720,
    tracks: [
      track("video", "V1"),
      track("video", "V2"),
      track("audio", "A1"),
      track("audio", "A2"),
      track("text", "T1")
    ],
    transitions: [],
    markers: []
  };
}

export function normalizeFps(value: number): number {
  return Number.isFinite(value) ? Math.min(120, Math.max(1, Math.round(value))) : 30;
}

export function secondsToFrames(seconds: number, fps: number): number {
  return Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * normalizeFps(fps)));
}

export function framesToSeconds(frames: number, fps: number): number {
  return Math.max(0, Math.trunc(frames)) / normalizeFps(fps);
}

export function formatFrameTimecode(frame: number, fps: number): string {
  const rate = normalizeFps(fps);
  const total = Math.max(0, Math.trunc(frame));
  const wholeSeconds = Math.floor(total / rate);
  const hh = Math.floor(wholeSeconds / 3600);
  const mm = Math.floor((wholeSeconds % 3600) / 60);
  const ss = wholeSeconds % 60;
  const ff = total % rate;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}:${String(ff).padStart(2, "0")}`;
}

export function formatDuration(frame: number, fps: number): string {
  const seconds = framesToSeconds(frame, fps);
  const whole = Math.floor(seconds);
  const tenths = Math.floor((seconds - whole) * 10);
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}.${tenths}`;
}

export function timelineDurationFrames(composition: TimelineComposition): number {
  return composition.tracks.reduce((maximum, track) => track.clips.reduce(
    (trackMaximum, clip) => Math.max(trackMaximum, clip.startFrame + clip.durationFrames), maximum
  ), 0);
}

export function findTimelineClip(composition: TimelineComposition, clipId: string): { track: TimelineTrack; clip: TimelineClip } | null {
  for (const track of composition.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function addTimelineTrack(composition: TimelineComposition, kind: TimelineTrackKind): TimelineComposition {
  const count = composition.tracks.filter((track) => track.kind === kind).length + 1;
  const track: TimelineTrack = { id: nanoid(), kind, name: `${kind === "video" ? "V" : kind === "audio" ? "A" : "T"}${count}`, clips: [] };
  const insertionIndex = kind === "video"
    ? composition.tracks.findIndex((item) => item.kind !== "video")
    : kind === "audio"
      ? composition.tracks.findIndex((item) => item.kind === "text")
      : -1;
  const tracks = [...composition.tracks];
  tracks.splice(insertionIndex < 0 ? tracks.length : insertionIndex, 0, track);
  return { ...composition, tracks };
}

export function removeTimelineTrack(composition: TimelineComposition, trackId: string): TimelineComposition {
  const track = composition.tracks.find((item) => item.id === trackId);
  if (!track || composition.tracks.filter((item) => item.kind === track.kind).length <= 1) return composition;
  const removedIds = new Set(track.clips.map((clip) => clip.id));
  return {
    ...composition,
    tracks: composition.tracks.filter((item) => item.id !== trackId),
    transitions: (composition.transitions || []).filter((transition) => !removedIds.has(transition.fromClipId) && !removedIds.has(transition.toClipId))
  };
}

export function addTimelineClip(composition: TimelineComposition, trackId: string, input: Omit<TimelineClip, "id">): TimelineComposition {
  const track = composition.tracks.find((item) => item.id === trackId);
  if (!track || track.locked || !isClipCompatible(track.kind, input)) return composition;
  const clip: TimelineClip = {
    ...input,
    id: nanoid(),
    startFrame: Math.max(0, Math.trunc(input.startFrame)),
    inFrame: Math.max(0, Math.trunc(input.inFrame)),
    durationFrames: Math.max(TIMELINE_MIN_CLIP_FRAMES, Math.trunc(input.durationFrames)),
    volume: clamp(input.volume ?? 1, 0, 1),
    speed: input.speed || 1
  };
  if (track.clips.some((item) => rangesOverlap(item.startFrame, item.startFrame + item.durationFrames, clip.startFrame, clip.startFrame + clip.durationFrames))) return composition;
  return {
    ...composition,
    tracks: composition.tracks.map((item) => item.id === trackId ? { ...item, clips: [...item.clips, clip].sort(byStart) } : item)
  };
}

export function moveTimelineClip(
  composition: TimelineComposition,
  clipId: string,
  targetTrackId: string,
  desiredStartFrame: number,
  playheadFrame: number,
  pixelsPerFrame: number,
  snapping: boolean
): { composition: TimelineComposition; snappedFrame?: number } {
  const source = findTimelineClip(composition, clipId);
  const target = composition.tracks.find((item) => item.id === targetTrackId);
  if (!source || !target || source.track.locked || target.locked || !isClipCompatible(target.kind, source.clip)) return { composition };
  let startFrame = Math.max(0, Math.trunc(desiredStartFrame));
  let snappedFrame: number | undefined;
  if (snapping) {
    const candidates = [playheadFrame];
    for (const track of composition.tracks) {
      for (const clip of track.clips) {
        if (clip.id === clipId) continue;
        candidates.push(clip.startFrame, clip.startFrame + clip.durationFrames);
      }
    }
    const thresholdFrames = Math.max(1, Math.ceil(TIMELINE_SNAP_DISTANCE_PX / Math.max(pixelsPerFrame, 0.0001)));
    const closest = candidates
      .map((frame) => ({ frame, distance: Math.abs(frame - startFrame) }))
      .filter((item) => item.distance <= thresholdFrames)
      .sort((a, b) => a.distance - b.distance)[0];
    if (closest) {
      startFrame = closest.frame;
      snappedFrame = closest.frame;
    }
  }
  const endFrame = startFrame + source.clip.durationFrames;
  if (target.clips.some((clip) => clip.id !== clipId && rangesOverlap(clip.startFrame, clip.startFrame + clip.durationFrames, startFrame, endFrame))) return { composition };
  const moved = { ...source.clip, startFrame };
  return {
    composition: {
      ...composition,
      tracks: composition.tracks.map((track) => ({
        ...track,
        clips: (track.id === source.track.id ? track.clips.filter((clip) => clip.id !== clipId) : track.clips)
          .concat(track.id === targetTrackId ? [moved] : [])
          .sort(byStart)
      })),
      transitions: validateTimelineTransitions(composition.transitions || [], composition.tracks.map((track) => ({
        ...track,
        clips: (track.id === source.track.id ? track.clips.filter((clip) => clip.id !== clipId) : track.clips)
          .concat(track.id === targetTrackId ? [moved] : [])
          .sort(byStart)
      })))
    },
    snappedFrame
  };
}

export function trimTimelineClip(
  composition: TimelineComposition,
  clipId: string,
  edge: "start" | "end",
  requestedFrame: number,
  sourceDurationFrames: number
): TimelineComposition {
  const located = findTimelineClip(composition, clipId);
  if (!located || located.track.locked || located.track.kind === "text") return composition;
  const { track, clip } = located;
  const totalSourceFrames = Math.max(clip.inFrame + clip.durationFrames, Math.trunc(sourceDurationFrames));
  let nextClip: TimelineClip;
  if (edge === "start") {
    const nextStart = clamp(Math.trunc(requestedFrame), 0, clip.startFrame + clip.durationFrames - TIMELINE_MIN_CLIP_FRAMES);
    const sourceDelta = nextStart - clip.startFrame;
    const nextIn = clamp(clip.inFrame + sourceDelta, 0, totalSourceFrames - TIMELINE_MIN_CLIP_FRAMES);
    nextClip = { ...clip, startFrame: nextStart, inFrame: nextIn, durationFrames: clip.durationFrames - sourceDelta };
  } else {
    const nextEnd = clamp(Math.trunc(requestedFrame), clip.startFrame + TIMELINE_MIN_CLIP_FRAMES, clip.startFrame + Math.max(TIMELINE_MIN_CLIP_FRAMES, totalSourceFrames - clip.inFrame));
    nextClip = { ...clip, durationFrames: nextEnd - clip.startFrame };
  }
  const nextTracks = composition.tracks.map((item) => item.id === track.id
    ? { ...item, clips: item.clips.map((candidate) => candidate.id === clipId ? nextClip : candidate).sort(byStart) }
    : item);
  return { ...composition, tracks: nextTracks, transitions: validateTimelineTransitions(composition.transitions || [], nextTracks) };
}

export function splitTimelineClip(composition: TimelineComposition, clipId: string, frame: number): TimelineComposition {
  const located = findTimelineClip(composition, clipId);
  if (!located || located.track.locked || located.track.kind === "text") return composition;
  const { track, clip } = located;
  const splitOffset = Math.trunc(frame) - clip.startFrame;
  if (splitOffset < TIMELINE_MIN_CLIP_FRAMES || splitOffset > clip.durationFrames - TIMELINE_MIN_CLIP_FRAMES) return composition;
  const left = { ...clip, durationFrames: splitOffset };
  const right: TimelineClip = {
    ...clip,
    id: nanoid(),
    startFrame: clip.startFrame + splitOffset,
    inFrame: clip.inFrame + Math.round(splitOffset * (clip.speed || 1)),
    durationFrames: clip.durationFrames - splitOffset
  };
  const tracks = composition.tracks.map((item) => item.id === track.id
    ? { ...item, clips: item.clips.flatMap((candidate) => candidate.id === clipId ? [left, right] : [candidate]).sort(byStart) }
    : item);
  return { ...composition, tracks, transitions: validateTimelineTransitions(composition.transitions || [], tracks) };
}

export function deleteTimelineClip(composition: TimelineComposition, clipId: string, ripple = false): TimelineComposition {
  const located = findTimelineClip(composition, clipId);
  if (!located || located.track.locked) return composition;
  const endFrame = located.clip.startFrame + located.clip.durationFrames;
  const tracks = composition.tracks.map((track) => track.id !== located.track.id ? track : {
    ...track,
    clips: track.clips
      .filter((clip) => clip.id !== clipId)
      .map((clip) => ripple && clip.startFrame >= endFrame ? { ...clip, startFrame: clip.startFrame - located.clip.durationFrames } : clip)
  });
  return { ...composition, tracks, transitions: validateTimelineTransitions(composition.transitions || [], tracks) };
}

export function updateTimelineClip(composition: TimelineComposition, clipId: string, patch: Partial<TimelineClip>): TimelineComposition {
  const located = findTimelineClip(composition, clipId);
  if (!located || located.track.locked) return composition;
  const tracks = composition.tracks.map((track) => track.id === located.track.id
    ? { ...track, clips: track.clips.map((clip) => clip.id === clipId ? { ...clip, ...patch, id: clip.id } : clip) }
    : track);
  return { ...composition, tracks, transitions: validateTimelineTransitions(composition.transitions || [], tracks) };
}

export function addTimelineTransition(composition: TimelineComposition, trackId: string, fromClipId: string, toClipId: string, requestedDurationFrames = Math.round(composition.fps / 2)): TimelineComposition {
  const track = composition.tracks.find((item) => item.id === trackId && item.kind === "video");
  const from = track?.clips.find((clip) => clip.id === fromClipId);
  const to = track?.clips.find((clip) => clip.id === toClipId);
  if (!track || !from || !to) return composition;
  if ((composition.transitions || []).some((item) => [item.fromClipId, item.toClipId].some((id) => id === fromClipId || id === toClipId))) return composition;
  const ordered = [...track.clips].sort(byStart);
  if (ordered.findIndex((clip) => clip.id === to.id) !== ordered.findIndex((clip) => clip.id === from.id) + 1) return composition;
  if (to.startFrame !== from.startFrame + from.durationFrames) return composition;
  const shorter = Math.min(from.durationFrames, to.durationFrames);
  const maxFrames = Math.min(60, Math.floor(shorter / 2));
  if (maxFrames < 6) return composition;
  const durationFrames = clamp(Math.trunc(requestedDurationFrames), 6, maxFrames);
  const transitionStartFrame = to.startFrame;
  const rippleShiftedClipIds = composition.tracks.flatMap((item) => item.clips
    .filter((clip) => clip.id !== toClipId && clip.startFrame >= transitionStartFrame)
    .map((clip) => clip.id));
  const rippleShiftedMarkerIds = (composition.markers || []).filter((marker) => marker.frame >= transitionStartFrame).map((marker) => marker.id);
  const transition: TimelineTransition = { id: nanoid(), type: "dissolve", trackId, fromClipId, toClipId, durationFrames, rippleShiftedClipIds, rippleShiftedMarkerIds };
  const others = (composition.transitions || []).filter((item) => item.fromClipId !== fromClipId && item.toClipId !== toClipId);
  const tracks = composition.tracks.map((item) => ({
    ...item,
    clips: item.clips.map((clip) => clip.id === toClipId
      ? { ...clip, startFrame: clip.startFrame - durationFrames }
      : clip.startFrame >= transitionStartFrame ? { ...clip, startFrame: clip.startFrame - durationFrames } : clip)
  }));
  const shiftedMarkerIds = new Set(rippleShiftedMarkerIds);
  const markers = (composition.markers || []).map((marker) => shiftedMarkerIds.has(marker.id) ? { ...marker, frame: marker.frame - durationFrames } : marker);
  return { ...composition, tracks, markers, transitions: validateTimelineTransitions([...others, transition], tracks) };
}

export function removeTimelineTransition(composition: TimelineComposition, transitionId: string): TimelineComposition {
  const transition = (composition.transitions || []).find((item) => item.id === transitionId);
  if (!transition) return composition;
  const to = composition.tracks.find((track) => track.id === transition.trackId)?.clips.find((clip) => clip.id === transition.toClipId);
  if (!to) return { ...composition, transitions: (composition.transitions || []).filter((item) => item.id !== transitionId) };
  const shiftedIds = new Set(transition.rippleShiftedClipIds || []);
  const shiftedMarkerIds = new Set(transition.rippleShiftedMarkerIds || []);
  const tracks = composition.tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => clip.id === to.id
      ? { ...clip, startFrame: clip.startFrame + transition.durationFrames }
      : shiftedIds.has(clip.id) ? { ...clip, startFrame: clip.startFrame + transition.durationFrames } : clip)
  }));
  const markers = (composition.markers || []).map((marker) => shiftedMarkerIds.has(marker.id) ? { ...marker, frame: marker.frame + transition.durationFrames } : marker);
  return { ...composition, tracks, markers, transitions: (composition.transitions || []).filter((item) => item.id !== transitionId) };
}

export function validateTimelineTransitions(transitions: TimelineTransition[], tracks: TimelineTrack[]): TimelineTransition[] {
  const valid: TimelineTransition[] = [];
  for (const transition of transitions) {
    const track = tracks.find((item) => item.id === transition.trackId && item.kind === "video");
    const from = track?.clips.find((clip) => clip.id === transition.fromClipId);
    const to = track?.clips.find((clip) => clip.id === transition.toClipId);
    if (!track || !from || !to) continue;
    const ordered = [...track.clips].sort(byStart);
    if (ordered.findIndex((clip) => clip.id === to.id) !== ordered.findIndex((clip) => clip.id === from.id) + 1) continue;
    if (to.startFrame + transition.durationFrames !== from.startFrame + from.durationFrames) continue;
    const maxFrames = Math.min(60, Math.floor(Math.min(from.durationFrames, to.durationFrames) / 2));
    if (maxFrames < 6) continue;
    valid.push({ ...transition, durationFrames: clamp(Math.trunc(transition.durationFrames), 6, maxFrames) });
  }
  return valid;
}

export function addTimelineMarker(composition: TimelineComposition, frame: number, label = ""): TimelineComposition {
  const marker: TimelineMarker = { id: nanoid(), frame: Math.max(0, Math.trunc(frame)), label: label.trim() || "标记" };
  return { ...composition, markers: [...(composition.markers || []), marker].sort((a, b) => a.frame - b.frame) };
}

export function snapTimelineFrame(frame: number, sources: number[], pixelsPerFrame: number, enabled = true): { frame: number; snappedTo?: number } {
  const rounded = Math.max(0, Math.round(frame));
  if (!enabled) return { frame: rounded };
  const threshold = Math.max(1, Math.ceil(TIMELINE_SNAP_DISTANCE_PX / Math.max(pixelsPerFrame, 0.0001)));
  const closest = sources.map((source) => ({ source: Math.max(0, Math.round(source)), distance: Math.abs(source - rounded) }))
    .filter((item) => item.distance <= threshold)
    .sort((a, b) => a.distance - b.distance)[0];
  return closest ? { frame: closest.source, snappedTo: closest.source } : { frame: rounded };
}

export function validateTimelineComposition(composition: TimelineComposition): string[] {
  const issues: string[] = [];
  if (!Number.isInteger(composition.fps) || composition.fps < 1 || composition.fps > 120) issues.push("帧率必须是 1–120 的整数。");
  if (!composition.tracks.some((track) => track.kind === "video")) issues.push("至少保留一条视频轨。");
  for (const track of composition.tracks) {
    const sorted = [...track.clips].sort(byStart);
    for (let index = 0; index < sorted.length; index += 1) {
      const clip = sorted[index];
      if (!Number.isInteger(clip.startFrame) || !Number.isInteger(clip.inFrame) || !Number.isInteger(clip.durationFrames) || clip.startFrame < 0 || clip.inFrame < 0 || clip.durationFrames < 1) {
        issues.push(`${track.name} 上有无效片段时间。`);
      }
      if (index && rangesOverlap(sorted[index - 1].startFrame, sorted[index - 1].startFrame + sorted[index - 1].durationFrames, clip.startFrame, clip.startFrame + clip.durationFrames)) {
        const from = sorted[index - 1];
        const transition = (composition.transitions || []).find((item) => item.trackId === track.id && item.fromClipId === from.id && item.toClipId === clip.id);
        const overlap = from.startFrame + from.durationFrames - clip.startFrame;
        if (!transition || transition.durationFrames !== overlap) issues.push(`${track.name} 上的片段不能重叠。`);
      }
      if (track.kind !== "text" && !clip.attachmentId) issues.push(`${track.name} 上有未关联素材的片段。`);
    }
  }
  if (validateTimelineTransitions(composition.transitions || [], composition.tracks).length !== (composition.transitions || []).length) {
    issues.push("时间轴里有无效的叠化设置。");
  }
  return [...new Set(issues)];
}

function isClipCompatible(kind: TimelineTrackKind, clip: Pick<TimelineClip, "attachmentId" | "text">): boolean {
  return kind === "text" ? !clip.attachmentId : Boolean(clip.attachmentId);
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function byStart(a: TimelineClip, b: TimelineClip): number {
  return a.startFrame - b.startFrame || a.id.localeCompare(b.id);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum));
}
