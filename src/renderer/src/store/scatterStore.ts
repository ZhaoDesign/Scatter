import { create } from "zustand";
import { defaultAppSettings } from "../../../shared/types";
import type {
  Attachment,
  CanvasGroup,
  RunMode,
  ScatterDocument,
  ScatterEdge,
  ScatterNode,
  ScatterProjectInfo
} from "../../../shared/types";

const MAX_HISTORY_LENGTH = 100;

interface CanvasSnapshot {
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
}

interface CanvasHistory {
  past: CanvasSnapshot[];
  future: CanvasSnapshot[];
  transactionStart: CanvasSnapshot | null;
}

interface CanvasChange {
  nodes?: ScatterNode[];
  edges?: ScatterEdge[];
  groups?: CanvasGroup[];
}

function documentWithCanvasGraph(
  document: ScatterDocument | null,
  nodes: ScatterNode[],
  edges: ScatterEdge[],
  groups: CanvasGroup[]
): ScatterDocument | null {
  return document ? { ...document, nodes, edges, groups } : null;
}

interface ScatterState {
  project: ScatterProjectInfo | null;
  document: ScatterDocument | null;
  nodes: ScatterNode[];
  edges: ScatterEdge[];
  groups: CanvasGroup[];
  selectedNodeId: string | null;
  drawer: "tasks" | "markdown" | "node" | null;
  theme: "light" | "dark";
  status: string;
  pixverseImageDefaultModel: string;
  pixverseImageDefaultModelReady: boolean;
  pixverseHiddenModels: string[];
  pixverseImageCliDefaultModel: string | null;
  runningNodeId: string | null;
  isSaving: boolean;
  canUndo: boolean;
  canRedo: boolean;
  history: CanvasHistory;
  setProjectDocument: (project: ScatterProjectInfo, document: ScatterDocument) => void;
  renameProjectName: (name: string) => void;
  renameCanvasName: (name: string) => void;
  clearProject: () => void;
  setNodes: (nodes: ScatterNode[]) => void;
  setEdges: (edges: ScatterEdge[]) => void;
  replaceCanvasLive: (change: CanvasChange) => void;
  commitCanvasChange: (change: CanvasChange) => void;
  beginHistoryTransaction: () => void;
  commitHistoryTransaction: () => void;
  cancelHistoryTransaction: () => void;
  undo: () => void;
  redo: () => void;
  updateNodeData: (nodeId: string, patch: Partial<ScatterNode["data"]>) => void;
  updateNodeDataLive: (nodeId: string, patch: Partial<ScatterNode["data"]>) => void;
  appendAttachments: (nodeId: string, attachments: Attachment[]) => void;
  removeAttachment: (nodeId: string, attachmentId: string) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setDrawer: (drawer: "tasks" | "markdown" | "node" | null) => void;
  setTheme: (theme: "light" | "dark") => void;
  setStatus: (status: string) => void;
  setPixverseImageDefaultModel: (model: string) => void;
  setPixverseHiddenModels: (models: string[]) => void;
  setPixverseImageCliDefaultModel: (model: string) => void;
  setRunningNodeId: (nodeId: string | null) => void;
  setSaving: (isSaving: boolean) => void;
  markNodeRun: (nodeId: string, runMode: RunMode) => void;
}

function cloneEdgeForHistory(edge: ScatterEdge): ScatterEdge {
  return {
    id: edge.id,
    source: edge.source,
    sourceHandle: edge.sourceHandle,
    target: edge.target,
    targetHandle: edge.targetHandle,
    label: edge.label
  };
}

function cloneNodeForHistory(node: ScatterNode): ScatterNode {
  const { selected: _selected, data, ...nodeRest } = node;
  const { lastRunAt: _lastRunAt, attachments, ...dataRest } = data;

  return {
    ...nodeRest,
    type: "task",
    position: { ...node.position },
    data: {
      ...dataRest,
      attachments: attachments.map((attachment) => ({ ...attachment }))
    }
  } as ScatterNode;
}

function createSnapshot(nodes: ScatterNode[], edges: ScatterEdge[], groups: CanvasGroup[]): CanvasSnapshot {
  return {
    nodes: nodes.map(cloneNodeForHistory),
    edges: edges.map(cloneEdgeForHistory),
    groups: groups.map(cloneGroupForHistory)
  };
}

function cloneGroupForHistory(group: CanvasGroup): CanvasGroup {
  const cloned: CanvasGroup = {
    id: group.id,
    name: group.name,
    nodeIds: [...group.nodeIds],
    childGroupIds: [...group.childGroupIds],
    ...(group.collapsed ? { collapsed: true } : {})
  };
  if (group.bounds) cloned.bounds = { ...group.bounds };
  if (group.parentGroupId) cloned.parentGroupId = group.parentGroupId;
  if (group.appearance) cloned.appearance = {
    ...group.appearance,
    ...(group.appearance.cornerRadii ? { cornerRadii: { ...group.appearance.cornerRadii } } : {})
  };
  if (group.layout) {
    cloned.layout = { ...group.layout, padding: { ...group.layout.padding }, childOrder: [...group.layout.childOrder] };
  }
  return cloned;
}

function snapshotsEqual(left: CanvasSnapshot, right: CanvasSnapshot): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function pushHistory(past: CanvasSnapshot[], snapshot: CanvasSnapshot): CanvasSnapshot[] {
  return [...past, snapshot].slice(-MAX_HISTORY_LENGTH);
}

function restoreSnapshotNodes(snapshot: CanvasSnapshot, currentNodes: ScatterNode[], selectedNodeId: string | null): ScatterNode[] {
  const lastRunAtByNodeId = new Map(
    currentNodes
      .filter((node) => Boolean(node.data.lastRunAt))
      .map((node) => [node.id, node.data.lastRunAt])
  );
  const generationHistoryByNodeId = new Map(
    currentNodes
      .filter((node) => Boolean(node.data.generationRunHistory?.length))
      .map((node) => [node.id, node.data.generationRunHistory])
  );

  return snapshot.nodes.map((node) => {
    const restoredNode = cloneNodeForHistory(node);
    const lastRunAt = lastRunAtByNodeId.get(node.id);

    return {
      ...restoredNode,
      selected: selectedNodeId === node.id,
      data: {
        ...restoredNode.data,
        ...(lastRunAt ? { lastRunAt } : {}),
        ...(generationHistoryByNodeId.has(node.id) ? { generationRunHistory: generationHistoryByNodeId.get(node.id) } : {})
      }
    };
  });
}

function historyFlags(history: CanvasHistory): Pick<ScatterState, "canUndo" | "canRedo"> {
  return {
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0
  };
}

export const useScatterStore = create<ScatterState>((set, get) => {
  const setHistory = (history: CanvasHistory): void => {
    set({
      history,
      ...historyFlags(history)
    });
  };

  const applySnapshot = (snapshot: CanvasSnapshot): void => {
    const state = get();
    const selectedNodeId = state.selectedNodeId && snapshot.nodes.some((node) => node.id === state.selectedNodeId) ? state.selectedNodeId : null;
    const nodes = restoreSnapshotNodes(snapshot, state.nodes, selectedNodeId);
    const edges = snapshot.edges.map(cloneEdgeForHistory);
    const groups = snapshot.groups.map(cloneGroupForHistory);

    set({
      nodes,
      edges,
      groups,
      document: documentWithCanvasGraph(state.document, nodes, edges, groups),
      selectedNodeId
    });
  };

  const closePendingTransaction = (): void => {
    const state = get();
    const transactionStart = state.history.transactionStart;
    if (!transactionStart) return;

    const currentSnapshot = createSnapshot(state.nodes, state.edges, state.groups);
    const history = snapshotsEqual(transactionStart, currentSnapshot)
      ? {
          ...state.history,
          transactionStart: null
        }
      : {
          past: pushHistory(state.history.past, transactionStart),
          future: [],
          transactionStart: null
        };

    setHistory(history);
  };

  return {
    project: null,
    document: null,
    nodes: [],
    edges: [],
    groups: [],
    selectedNodeId: null,
    drawer: null,
    theme: "light",
    status: "Ready",
    pixverseImageDefaultModel: defaultAppSettings.pixverseImageDefaultModel,
    pixverseImageDefaultModelReady: false,
    pixverseHiddenModels: defaultAppSettings.pixverseHiddenModels,
    pixverseImageCliDefaultModel: null,
    runningNodeId: null,
    isSaving: false,
    canUndo: false,
    canRedo: false,
    history: {
      past: [],
      future: [],
      transactionStart: null
    },
    setProjectDocument: (project, document) => {
      const nodes = document.nodes.map((node) => ({ ...node, selected: false }));
      const groups = (document.groups ?? []).map(cloneGroupForHistory);
      set({
        project,
        document: { ...document, nodes, groups },
        nodes,
        edges: document.edges,
        groups,
        selectedNodeId: null,
        runningNodeId: null,
        status: `Opened ${project.name}`,
        canUndo: false,
        canRedo: false,
        history: {
          past: [],
          future: [],
          transactionStart: null
        }
      });
    },
    renameProjectName: (name) => set((state) => state.project ? { project: { ...state.project, name } } : {}),
    renameCanvasName: (name) => set((state) => {
      if (!state.project || !state.document) return {};
      return {
        project: {
          ...state.project,
          canvasName: name,
          canvases: state.project.canvases?.map((canvas) => canvas.id === state.project?.canvasId ? { ...canvas, name } : canvas)
        },
        document: { ...state.document, projectName: name }
      };
    }),
    clearProject: () =>
      set({
        project: null,
        document: null,
        nodes: [],
        edges: [],
        groups: [],
        selectedNodeId: null,
        drawer: null,
        runningNodeId: null,
        isSaving: false,
        canUndo: false,
        canRedo: false,
        history: {
          past: [],
          future: [],
          transactionStart: null
        }
      }),
    setNodes: (nodes) => {
      const state = get();
      set({ nodes, document: documentWithCanvasGraph(state.document, nodes, state.edges, state.groups) });
    },
    setEdges: (edges) => {
      const state = get();
      set({ edges, document: documentWithCanvasGraph(state.document, state.nodes, edges, state.groups) });
    },
    replaceCanvasLive: (change) => {
      const state = get();
      const nodes = change.nodes ?? state.nodes;
      const edges = change.edges ?? state.edges;
      const groups = change.groups ?? state.groups;
      set({
        nodes,
        edges,
        groups,
        document: documentWithCanvasGraph(state.document, nodes, edges, groups)
      });
    },
    commitCanvasChange: (change) => {
      const state = get();
      const nextNodes = change.nodes ?? state.nodes;
      const nextEdges = change.edges ?? state.edges;
      const nextGroups = change.groups ?? state.groups;
      const document = documentWithCanvasGraph(state.document, nextNodes, nextEdges, nextGroups);

      if (state.history.transactionStart) {
        set({
          nodes: nextNodes,
          edges: nextEdges,
          groups: nextGroups,
          document
        });
        return;
      }

      const currentSnapshot = createSnapshot(state.nodes, state.edges, state.groups);
      const nextSnapshot = createSnapshot(nextNodes, nextEdges, nextGroups);

      if (snapshotsEqual(currentSnapshot, nextSnapshot)) {
        set({
          nodes: nextNodes,
          edges: nextEdges,
          groups: nextGroups,
          document
        });
        return;
      }

      const history = {
        past: pushHistory(state.history.past, currentSnapshot),
        future: [],
        transactionStart: null
      };

      set({
        nodes: nextNodes,
        edges: nextEdges,
        groups: nextGroups,
        document,
        history,
        ...historyFlags(history)
      });
    },
    beginHistoryTransaction: () => {
      const state = get();
      if (state.history.transactionStart) return;
      setHistory({
        ...state.history,
        transactionStart: createSnapshot(state.nodes, state.edges, state.groups)
      });
    },
    commitHistoryTransaction: closePendingTransaction,
    cancelHistoryTransaction: () => {
      const state = get();
      const transactionStart = state.history.transactionStart;
      if (!transactionStart) return;
      applySnapshot(transactionStart);
      setHistory({
        ...state.history,
        transactionStart: null
      });
    },
    undo: () => {
      closePendingTransaction();

      const state = get();
      const previousSnapshot = state.history.past[state.history.past.length - 1];
      if (!previousSnapshot) return;

      const currentSnapshot = createSnapshot(state.nodes, state.edges, state.groups);
      const history = {
        past: state.history.past.slice(0, -1),
        future: [currentSnapshot, ...state.history.future].slice(0, MAX_HISTORY_LENGTH),
        transactionStart: null
      };

      applySnapshot(previousSnapshot);
      setHistory(history);
    },
    redo: () => {
      closePendingTransaction();

      const state = get();
      const nextSnapshot = state.history.future[0];
      if (!nextSnapshot) return;

      const currentSnapshot = createSnapshot(state.nodes, state.edges, state.groups);
      const history = {
        past: pushHistory(state.history.past, currentSnapshot),
        future: state.history.future.slice(1),
        transactionStart: null
      };

      applySnapshot(nextSnapshot);
      setHistory(history);
    },
    updateNodeData: (nodeId, patch) => {
      const state = get();
      state.commitCanvasChange({
        nodes: state.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  ...patch
                }
              }
            : node
        )
      });
    },
    updateNodeDataLive: (nodeId, patch) => {
      const state = get();
      state.replaceCanvasLive({
        nodes: state.nodes.map((node) => node.id === nodeId
          ? { ...node, data: { ...node.data, ...patch } }
          : node)
      });
    },
    appendAttachments: (nodeId, attachments) => {
      const state = get();
      state.commitCanvasChange({
        nodes: state.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  attachments: node.data.nodeKind === "media-reference" ? attachments : [...node.data.attachments, ...attachments],
                  ...(node.data.nodeKind === "media-reference" && (attachments[0]?.kind === "image" || attachments[0]?.kind === "video" || attachments[0]?.kind === "audio") ? { mediaKind: attachments[0].kind } : {})
                }
              }
            : node
        )
      });
    },
    removeAttachment: (nodeId, attachmentId) => {
      const state = get();
      state.commitCanvasChange({
        nodes: state.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  attachments: node.data.attachments.filter((attachment) => attachment.id !== attachmentId)
                }
              }
            : node
        )
      });
    },
    setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
    setDrawer: (drawer) => set({ drawer }),
    setTheme: (theme) => set({ theme }),
    setStatus: (status) => set({ status }),
    setPixverseImageDefaultModel: (pixverseImageDefaultModel) => set({ pixverseImageDefaultModel, pixverseImageDefaultModelReady: true }),
    setPixverseHiddenModels: (pixverseHiddenModels) => set({ pixverseHiddenModels: [...new Set(pixverseHiddenModels)] }),
    setPixverseImageCliDefaultModel: (pixverseImageCliDefaultModel) => {
      if (get().pixverseImageCliDefaultModel !== pixverseImageCliDefaultModel) set({ pixverseImageCliDefaultModel });
    },
    setRunningNodeId: (runningNodeId) => set({ runningNodeId }),
    setSaving: (isSaving) => set({ isSaving }),
    markNodeRun: (nodeId, runMode) => {
      const state = get();
      const nodes = state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                runMode,
                lastRunAt: new Date().toISOString()
              }
            }
          : node
      );
      set({ nodes, document: documentWithCanvasGraph(state.document, nodes, state.edges, state.groups) });
    }
  };
});
