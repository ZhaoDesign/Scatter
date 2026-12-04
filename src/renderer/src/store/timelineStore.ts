import { create } from "zustand";
import type { TimelineComposition } from "../../../shared/types";
import { TIMELINE_HISTORY_LIMIT, timelineDurationFrames } from "../domain/timeline";

interface TimelineState {
  nodeId: string | null;
  composition: TimelineComposition | null;
  past: TimelineComposition[];
  future: TimelineComposition[];
  playheadFrame: number;
  selectedClipId: string | null;
  zoom: number;
  snapping: boolean;
  begin: (nodeId: string, composition: TimelineComposition) => void;
  commit: (composition: TimelineComposition) => void;
  undo: () => void;
  redo: () => void;
  setPlayheadFrame: (frame: number) => void;
  setSelectedClipId: (clipId: string | null) => void;
  setZoom: (zoom: number) => void;
  setSnapping: (enabled: boolean) => void;
  clear: () => void;
}

export const useTimelineStore = create<TimelineState>((set, get) => ({
  nodeId: null,
  composition: null,
  past: [],
  future: [],
  playheadFrame: 0,
  selectedClipId: null,
  zoom: 1,
  snapping: true,
  begin: (nodeId, composition) => set({
    nodeId,
    composition: structuredClone(composition),
    past: [],
    future: [],
    playheadFrame: 0,
    selectedClipId: null,
    zoom: 1,
    snapping: true
  }),
  commit: (composition) => {
    const current = get().composition;
    if (!current || JSON.stringify(current) === JSON.stringify(composition)) return;
    set((state) => ({
      composition: structuredClone(composition),
      past: [...state.past, structuredClone(current)].slice(-TIMELINE_HISTORY_LIMIT),
      future: [],
      playheadFrame: Math.min(state.playheadFrame, timelineDurationFrames(composition))
    }));
  },
  undo: () => set((state) => {
    if (!state.composition || !state.past.length) return state;
    const previous = state.past[state.past.length - 1];
    return {
      composition: structuredClone(previous),
      past: state.past.slice(0, -1),
      future: [structuredClone(state.composition), ...state.future].slice(0, TIMELINE_HISTORY_LIMIT),
      playheadFrame: Math.min(state.playheadFrame, timelineDurationFrames(previous))
    };
  }),
  redo: () => set((state) => {
    if (!state.composition || !state.future.length) return state;
    const next = state.future[0];
    return {
      composition: structuredClone(next),
      past: [...state.past, structuredClone(state.composition)].slice(-TIMELINE_HISTORY_LIMIT),
      future: state.future.slice(1),
      playheadFrame: Math.min(state.playheadFrame, timelineDurationFrames(next))
    };
  }),
  setPlayheadFrame: (frame) => set((state) => ({
    playheadFrame: Math.max(0, Math.min(Math.trunc(frame), state.composition ? timelineDurationFrames(state.composition) : Math.trunc(frame)))
  })),
  setSelectedClipId: (selectedClipId) => set({ selectedClipId }),
  setZoom: (zoom) => set({ zoom: Math.min(32, Math.max(0.05, zoom)) }),
  setSnapping: (snapping) => set({ snapping }),
  clear: () => set({ nodeId: null, composition: null, past: [], future: [], playheadFrame: 0, selectedClipId: null })
}));
