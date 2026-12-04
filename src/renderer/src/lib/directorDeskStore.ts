import { create } from "zustand";
import { nanoid } from "nanoid";
import {
  createDefaultDirectorScene,
  isDirectorSceneData,
  type DirectorBodyType,
  type DirectorCameraData,
  type DirectorCharacterData,
  type DirectorPosePresetId,
  type DirectorPropData,
  type DirectorPropGeometry,
  type DirectorSceneData,
  type DirectorVector3
} from "../../../shared/types";
import { useScatterStore } from "../store/scatterStore";

/**
 * 3D 导演台状态（directorDeskStore.ts，Zustand）。
 *
 * 持久化只走一条现成路径：scatterStore 的 `updateNodeData`（App.tsx 里现成的用法，
 * 内部是 commitCanvasChange → 自动保存进项目文件）。本 store 不自造持久化路径，
 * 不写 localStorage——storyai 把截图 dataUrl 写进 localStorage 会超 5MB 配额（调研 §2.3），
 * 这里分镜帧缩略图只存在节点 data 里，不进 localStorage。
 *
 * 拖拽过程中的连续变换走 `updateNodeDataLive`（replaceCanvasLive，不进撤销历史），
 * 松手时再走一次 `updateNodeData` 提交为一步历史；其余增删改直接走 `updateNodeData`。
 */

export type DirectorViewMode = "director" | "camera";
export type DirectorAspectRatio = "16:9" | "9:16" | "1:1";
export type DirectorTransformMode = "translate" | "rotate" | "scale";

/** 群演阵列的阵型：row 单排，grid 网格。 */
export type CrowdFormation = "row" | "grid";

/** 群演数量上下限（面板输入超出时按此夹紧，不报错、不静默失败）。 */
export const CROWD_COUNT_MIN = 2;
export const CROWD_COUNT_MAX = 48;
/** 群演间距上下限（米）。 */
export const CROWD_SPACING_MIN = 0.5;
export const CROWD_SPACING_MAX = 5;
export const MAX_STORYBOARD_THUMBNAIL_LENGTH = 1_500_000;
/** 每个场景最多存的分镜帧数。 */
export const MAX_STORYBOARD_FRAMES = 48;

export type DirectorSceneImportErrorCode = "invalid-json" | "invalid-director-scene";

export class DirectorSceneImportError extends Error {
  readonly code: DirectorSceneImportErrorCode;

  constructor(code: DirectorSceneImportErrorCode) {
    super(code);
    this.code = code;
  }
}

export function serializeDirectorScene(scene: DirectorSceneData): string {
  return JSON.stringify(scene, null, 2);
}

/** 导入 JSON 文本：先 JSON.parse，再用 isDirectorSceneData 校验（storyai 的导入无校验，见调研 §7.2）。 */
export function parseDirectorSceneJson(text: string): DirectorSceneData {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new DirectorSceneImportError("invalid-json");
  }
  if (!isDirectorSceneData(value)) {
    throw new DirectorSceneImportError("invalid-director-scene");
  }
  return value;
}

export async function readDirectorSceneFile(file: File): Promise<DirectorSceneData> {
  return parseDirectorSceneJson(await file.text());
}

export function downloadDirectorScene(scene: DirectorSceneData): void {
  const blob = new Blob([serializeDirectorScene(scene)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "director-desk-scene.json";
  anchor.click();
  URL.revokeObjectURL(url);
}

/** 全景图最长边上限（像素）：超过则等比降采样，不存原图。 */
export const MAX_PANORAMA_EDGE = 2048;
/** 全景图 JPEG 质量。 */
export const PANORAMA_JPEG_QUALITY = 0.8;
/** 全景图宽高比容差：2:1 ±5%（1.9–2.1）算通过，之外拒绝导入。 */
export const PANORAMA_ASPECT_TOLERANCE = 0.1;

export type PanoramaImportErrorCode = "panorama-not-image" | "panorama-bad-ratio" | "panorama-load-failed";

export class PanoramaImportError extends Error {
  readonly code: PanoramaImportErrorCode;
  /** 实际宽高比（仅 bad-ratio 时有值，供提示文案用）。 */
  readonly ratio?: number;

  constructor(code: PanoramaImportErrorCode, ratio?: number) {
    super(code);
    this.code = code;
    this.ratio = ratio;
  }
}

export interface ProcessedPanorama {
  /** 降采样后的 JPEG dataUrl（最长边 ≤2048、质量 0.8），直接存进场景数据。 */
  image: string;
  fileName: string;
  width: number;
  height: number;
}

/**
 * 全景图导入：读图 → 校验宽高比约为 2:1（1.9–2.1 之外直接拒绝，不静默导入）→
 * 等比降采样到最长边 2048 → JPEG 0.8。原图 dataUrl 不进场景数据。
 */
export async function processPanoramaFile(file: File): Promise<ProcessedPanorama> {
  if (!file.type.startsWith("image/")) {
    throw new PanoramaImportError("panorama-not-image");
  }
  const sourceUrl = URL.createObjectURL(file);
  try {
    const source = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new PanoramaImportError("panorama-load-failed"));
      image.src = sourceUrl;
    });
    const ratio = source.naturalWidth / Math.max(1, source.naturalHeight);
    if (Math.abs(ratio - 2) > PANORAMA_ASPECT_TOLERANCE) {
      throw new PanoramaImportError("panorama-bad-ratio", ratio);
    }
    const scale = Math.min(1, MAX_PANORAMA_EDGE / Math.max(source.naturalWidth, source.naturalHeight));
    const width = Math.max(1, Math.round(source.naturalWidth * scale));
    const height = Math.max(1, Math.round(source.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new PanoramaImportError("panorama-load-failed");
    context.drawImage(source, 0, 0, width, height);
    return { image: canvas.toDataURL("image/jpeg", PANORAMA_JPEG_QUALITY), fileName: file.name, width, height };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

/**
 * 群演整体移动（只用于拖拽中的 live 更新，即 setSceneLive）：
 * 若新场景里恰好一个群演成员的位置相对旧场景变了，且 crowdMoveTogether 打开，
 * 把同一位移加到同组其他成员身上（平移跟随，质心相对位置不变）。
 * 恰好一个成员变了才跟随——多成员同时变（导入/批量操作）时不猜、不跟随。
 * 旋转/缩放拖拽不触发（只看 position）。非 live 的 setScene 不走这里：
 * 走/跑动作停下时的位置回写不应把整组群演一起拽走。
 */
function propagateCrowdMove(previous: DirectorSceneData, next: DirectorSceneData): DirectorSceneData {
  if (!next.crowdMoveTogether) return next;
  const moved = next.characters.filter((character) => {
    if (!character.crowdId) return false;
    const old = previous.characters.find((item) => item.id === character.id);
    return (
      old !== undefined &&
      (old.position[0] !== character.position[0] ||
        old.position[1] !== character.position[1] ||
        old.position[2] !== character.position[2])
    );
  });
  if (moved.length !== 1) return next;
  const dragged = moved[0];
  const oldDragged = previous.characters.find((item) => item.id === dragged.id);
  if (!oldDragged) return next;
  const delta: DirectorVector3 = [
    dragged.position[0] - oldDragged.position[0],
    dragged.position[1] - oldDragged.position[1],
    dragged.position[2] - oldDragged.position[2]
  ];
  if (delta[0] === 0 && delta[1] === 0 && delta[2] === 0) return next;
  return {
    ...next,
    characters: next.characters.map((character) =>
      character.crowdId === dragged.crowdId && character.id !== dragged.id
        ? {
            ...character,
            position: [
              character.position[0] + delta[0],
              character.position[1] + delta[1],
              character.position[2] + delta[2]
            ]
          }
        : character
    )
  };
}

function persistScene(nodeId: string | null, scene: DirectorSceneData): void {
  if (!nodeId) return;
  useScatterStore.getState().updateNodeData(nodeId, { directorScene: scene });
}

function persistSceneLive(nodeId: string | null, scene: DirectorSceneData): void {
  if (!nodeId) return;
  useScatterStore.getState().updateNodeDataLive(nodeId, { directorScene: scene });
}

interface DirectorDeskState {
  /** 当前打开的导演台节点 id；null 表示导演台未打开。 */
  openNodeId: string | null;
  /** 当前场景（打开时从节点 data 加载，缺失则用默认场景）。 */
  scene: DirectorSceneData | null;
  selectedObjectId: string | null;
  viewMode: DirectorViewMode;
  aspectRatio: DirectorAspectRatio;
  ruleOfThirds: boolean;
  transformMode: DirectorTransformMode;
  isPlaying: boolean;
  openDirectorDesk: (nodeId: string, scene?: DirectorSceneData) => void;
  closeDirectorDesk: () => void;
  /** 整体替换场景并写回节点（提交为一步撤销历史）。 */
  setScene: (scene: DirectorSceneData) => void;
  /** 拖拽过程中的场景更新：只写内存，不进撤销历史；松手时再调 setScene 提交。 */
  setSceneLive: (scene: DirectorSceneData) => void;
  selectObject: (objectId: string | null) => void;
  setViewMode: (viewMode: DirectorViewMode) => void;
  setAspectRatio: (aspectRatio: DirectorAspectRatio) => void;
  toggleRuleOfThirds: () => void;
  setTransformMode: (mode: DirectorTransformMode) => void;
  setPlaying: (playing: boolean) => void;
  addCharacter: (bodyType?: DirectorBodyType) => void;
  addProp: (geometry: DirectorPropGeometry) => void;
  addCamera: () => void;
  deleteSelectedObject: () => void;
  /** 按 id 删除任意对象（列表里的删除按钮用；选中对象删除后清掉选中态）。 */
  deleteObject: (objectId: string) => void;
  /** 改名（角色/机位/道具通用）。 */
  renameObject: (objectId: string, name: string) => void;
  /** 角色字段补丁（名字/体型/位置/旋转/缩放/可见性等；体型改后视口按 bodyType 重建 rig）。 */
  updateCharacter: (characterId: string, patch: Partial<DirectorCharacterData>) => void;
  /** 机位字段补丁（名字/位置/目标点/FOV）。 */
  updateCamera: (cameraId: string, patch: Partial<DirectorCameraData>) => void;
  /** 道具字段补丁（名字/位置/旋转/缩放）。 */
  updateProp: (propId: string, patch: Partial<DirectorPropData>) => void;
  /** 只设活动机位，不切视角（右面板用）。 */
  setActiveCamera: (cameraId: string) => void;
  /** 选中机位并设为活动机位，同时切到机位视角（左面板点选机位用）。 */
  selectCamera: (cameraId: string) => void;
  /** 一次生成 N 个共享 crowdId 的群演：单排沿 X 居中排布，网格按行列居中排布。 */
  addCrowd: (
    count: number,
    spacing: number,
    formation: CrowdFormation,
    bodyType?: DirectorBodyType
  ) => void;
  /** 解散群演：去掉同组所有成员的 crowdId，各自独立（不删除角色）。 */
  dissolveCrowd: (crowdId: string) => void;
  /** 群演“整体移动”开关。 */
  setCrowdMoveTogether: (enabled: boolean) => void;
  /** 设/清全景背景（image 为 processPanoramaFile 产出的降采样 dataUrl；null 为移除）。 */
  setPanorama: (image: string | null, fileName?: string | null, width?: number | null, height?: number | null) => void;
  setCharacterPose: (characterId: string, pose: DirectorPosePresetId) => void;
  /** 把一张视口截图存为分镜帧（thumbnail 为已降采样的 JPEG dataUrl）。 */
  addStoryboardFrame: (thumbnail: string) => void;
  deleteStoryboardFrame: (frameId: string) => void;
  /** 用当前视口按该帧机位重拍一张替换缩略图，并刷新机位参数快照、清除待重拍标记。 */
  retakeStoryboardFrame: (frameId: string, thumbnail: string) => void;
}

export const useDirectorDeskStore = create<DirectorDeskState>()((set, get) => {
  const updateScene = (updater: (scene: DirectorSceneData) => DirectorSceneData): void => {
    const { scene, openNodeId } = get();
    if (!scene) return;
    const next = updater(scene);
    set({ scene: next });
    persistScene(openNodeId, next);
  };

  return {
    openNodeId: null,
    scene: null,
    selectedObjectId: null,
    viewMode: "director",
    aspectRatio: "16:9",
    ruleOfThirds: false,
    transformMode: "translate",
    isPlaying: false,

    openDirectorDesk: (nodeId, scene) => {
      set({
        openNodeId: nodeId,
        scene: scene && isDirectorSceneData(scene) ? scene : createDefaultDirectorScene(),
        selectedObjectId: null,
        viewMode: "director",
        isPlaying: false
      });
    },

    closeDirectorDesk: () => {
      set({ openNodeId: null, scene: null, selectedObjectId: null, isPlaying: false });
    },

    setScene: (scene) => {
      const { openNodeId } = get();
      set({ scene });
      persistScene(openNodeId, scene);
    },

    setSceneLive: (scene) => {
      const { openNodeId, scene: previous } = get();
      // 拖拽 live 更新：群演整体移动跟随只在这里算（见 propagateCrowdMove）。
      const next = previous ? propagateCrowdMove(previous, scene) : scene;
      set({ scene: next });
      persistSceneLive(openNodeId, next);
    },

    selectObject: (selectedObjectId) => set({ selectedObjectId }),
    setViewMode: (viewMode) => set({ viewMode }),
    setAspectRatio: (aspectRatio) => set({ aspectRatio }),
    toggleRuleOfThirds: () => set((state) => ({ ruleOfThirds: !state.ruleOfThirds })),
    setTransformMode: (transformMode) => set({ transformMode }),
    setPlaying: (isPlaying) => set({ isPlaying }),

    addCharacter: (bodyType = "mannequin") => {
      updateScene((scene) => {
        const character: DirectorCharacterData = {
          id: nanoid(),
          name: `角色 ${scene.characters.length + 1}`,
          bodyType,
          position: [scene.characters.length * 0.8, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          pose: "stand",
          color: "#8dadec",
          visible: true
        };
        return { ...scene, characters: [...scene.characters, character] };
      });
      const { scene } = get();
      const added = scene?.characters[scene.characters.length - 1];
      if (added) set({ selectedObjectId: added.id });
    },

    addProp: (geometry) => {
      updateScene((scene) => {
        const prop: DirectorPropData = {
          id: nanoid(),
          name: geometry === "box" ? "立方体" : geometry === "sphere" ? "球体" : "圆柱体",
          geometry,
          position: [0.8, 0.5, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          color: "#c2c2c2",
          visible: true
        };
        return { ...scene, props: [...scene.props, prop] };
      });
      const { scene } = get();
      const added = scene?.props[scene.props.length - 1];
      if (added) set({ selectedObjectId: added.id });
    },

    addCamera: () => {
      updateScene((scene) => {
        const camera: DirectorCameraData = {
          id: nanoid(),
          name: `机位 ${scene.cameras.length + 1}`,
          position: [0, 1.55, 5.4],
          target: [0, 1.05, 0],
          fov: 50,
          visible: true
        };
        return {
          ...scene,
          cameras: [...scene.cameras, camera],
          activeCameraId: scene.activeCameraId ?? camera.id
        };
      });
      const { scene } = get();
      const added = scene?.cameras[scene.cameras.length - 1];
      if (added) set({ selectedObjectId: added.id });
    },

    deleteSelectedObject: () => {
      const { selectedObjectId } = get();
      if (!selectedObjectId) return;
      updateScene((scene) => ({
        ...scene,
        characters: scene.characters.filter((character) => character.id !== selectedObjectId),
        props: scene.props.filter((prop) => prop.id !== selectedObjectId),
        cameras: scene.cameras.filter((camera) => camera.id !== selectedObjectId),
        activeCameraId:
          scene.activeCameraId === selectedObjectId
            ? (scene.cameras.find((camera) => camera.id !== selectedObjectId)?.id ?? null)
            : scene.activeCameraId
      }));
      set({ selectedObjectId: null });
    },

    deleteObject: (objectId) => {
      updateScene((scene) => ({
        ...scene,
        characters: scene.characters.filter((character) => character.id !== objectId),
        props: scene.props.filter((prop) => prop.id !== objectId),
        cameras: scene.cameras.filter((camera) => camera.id !== objectId),
        activeCameraId:
          scene.activeCameraId === objectId
            ? (scene.cameras.find((camera) => camera.id !== objectId)?.id ?? null)
            : scene.activeCameraId
      }));
      if (get().selectedObjectId === objectId) set({ selectedObjectId: null });
    },

    renameObject: (objectId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      updateScene((scene) => ({
        ...scene,
        characters: scene.characters.map((character) =>
          character.id === objectId ? { ...character, name: trimmed } : character
        ),
        props: scene.props.map((prop) =>
          prop.id === objectId ? { ...prop, name: trimmed } : prop
        ),
        cameras: scene.cameras.map((camera) =>
          camera.id === objectId ? { ...camera, name: trimmed } : camera
        )
      }));
    },

    updateCharacter: (characterId, patch) => {
      updateScene((scene) => ({
        ...scene,
        characters: scene.characters.map((character) =>
          character.id === characterId ? { ...character, ...patch } : character
        )
      }));
    },

    updateCamera: (cameraId, patch) => {
      // 联动（借 OpenShotDesigner 思路，自研）：机位位置/目标点/FOV 被改后，
      // 所有引用该机位的分镜帧自动同步更新参数快照，缩略图打上待重拍标记
      // （staleThumbnail），等用户点“重拍”再换新图。只改名字不打标记。
      const positionChanged =
        patch.position !== undefined || patch.target !== undefined || patch.fov !== undefined;
      updateScene((scene) => {
        const nextCameras = scene.cameras.map((camera) =>
          camera.id === cameraId ? { ...camera, ...patch } : camera
        );
        const nextCamera = nextCameras.find((camera) => camera.id === cameraId);
        return {
          ...scene,
          cameras: nextCameras,
          storyboardFrames:
            positionChanged && nextCamera
              ? scene.storyboardFrames.map((frame) =>
                  frame.cameraId === cameraId
                    ? {
                        ...frame,
                        cameraSnapshot: {
                          position: [...nextCamera.position],
                          target: [...nextCamera.target],
                          fov: nextCamera.fov
                        },
                        staleThumbnail: true
                      }
                    : frame
                )
              : scene.storyboardFrames
        };
      });
    },

    updateProp: (propId, patch) => {
      updateScene((scene) => ({
        ...scene,
        props: scene.props.map((prop) => (prop.id === propId ? { ...prop, ...patch } : prop))
      }));
    },

    setActiveCamera: (cameraId) => {
      updateScene((scene) => {
        if (!scene.cameras.some((camera) => camera.id === cameraId)) return scene;
        return { ...scene, activeCameraId: cameraId };
      });
    },

    selectCamera: (cameraId) => {
      updateScene((scene) => {
        if (!scene.cameras.some((camera) => camera.id === cameraId)) return scene;
        return { ...scene, activeCameraId: cameraId };
      });
      set({ selectedObjectId: cameraId, viewMode: "camera" });
    },

    addCrowd: (count, spacing, formation, bodyType = "mannequin") => {
      const safeCount = Math.max(
        CROWD_COUNT_MIN,
        Math.min(CROWD_COUNT_MAX, Math.floor(count) || CROWD_COUNT_MIN)
      );
      const safeSpacing = Math.max(
        CROWD_SPACING_MIN,
        Math.min(CROWD_SPACING_MAX, spacing || CROWD_SPACING_MIN)
      );
      const crowdId = nanoid();
      updateScene((scene) => {
        const baseIndex = scene.characters.length;
        const members: DirectorCharacterData[] = [];
        if (formation === "row") {
          for (let i = 0; i < safeCount; i++) {
            members.push({
              id: nanoid(),
              name: `群演 ${baseIndex + i + 1}`,
              bodyType,
              position: [(i - (safeCount - 1) / 2) * safeSpacing, 0, 0],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
              pose: "stand",
              color: "#8dadec",
              visible: true,
              crowdId
            });
          }
        } else {
          const columns = Math.ceil(Math.sqrt(safeCount));
          const rows = Math.ceil(safeCount / columns);
          for (let i = 0; i < safeCount; i++) {
            const column = i % columns;
            const row = Math.floor(i / columns);
            members.push({
              id: nanoid(),
              name: `群演 ${baseIndex + i + 1}`,
              bodyType,
              position: [
                (column - (columns - 1) / 2) * safeSpacing,
                0,
                (row - (rows - 1) / 2) * safeSpacing
              ],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
              pose: "stand",
              color: "#8dadec",
              visible: true,
              crowdId
            });
          }
        }
        return { ...scene, characters: [...scene.characters, ...members] };
      });
      const { scene } = get();
      const first = scene?.characters.find((character) => character.crowdId === crowdId);
      if (first) set({ selectedObjectId: first.id });
    },

    dissolveCrowd: (crowdId) => {
      updateScene((scene) => ({
        ...scene,
        characters: scene.characters.map((character) =>
          character.crowdId === crowdId ? { ...character, crowdId: null } : character
        )
      }));
    },

    setCrowdMoveTogether: (enabled) => {
      updateScene((scene) => ({ ...scene, crowdMoveTogether: enabled }));
    },

    setPanorama: (image, fileName = null, width = null, height = null) => {
      updateScene((scene) => ({
        ...scene,
        panoramaImage: image,
        panoramaFileName: image ? fileName : null,
        panoramaWidth: image ? width : null,
        panoramaHeight: image ? height : null
      }));
    },

    setCharacterPose: (characterId, pose) => {
      updateScene((scene) => ({
        ...scene,
        characters: scene.characters.map((character) =>
          character.id === characterId ? { ...character, pose } : character
        )
      }));
    },

    addStoryboardFrame: (thumbnail) => {
      if (thumbnail.length > MAX_STORYBOARD_THUMBNAIL_LENGTH) {
        throw new Error("storyboard-thumbnail-too-large");
      }
      const { scene } = get();
      if (!scene) return;
      if (scene.storyboardFrames.length >= MAX_STORYBOARD_FRAMES) {
        throw new Error("storyboard-full");
      }
      const activeCamera = scene.cameras.find((camera) => camera.id === scene.activeCameraId);
      if (!activeCamera) {
        throw new Error("storyboard-no-active-camera");
      }
      updateScene((current) => ({
        ...current,
        storyboardFrames: [
          ...current.storyboardFrames,
          {
            id: nanoid(),
            cameraId: activeCamera.id,
            thumbnail,
            cameraSnapshot: {
              position: [...activeCamera.position],
              target: [...activeCamera.target],
              fov: activeCamera.fov
            },
            createdAt: Date.now()
          }
        ]
      }));
    },

    deleteStoryboardFrame: (frameId) => {
      updateScene((scene) => ({
        ...scene,
        storyboardFrames: scene.storyboardFrames.filter((frame) => frame.id !== frameId)
      }));
    },

    retakeStoryboardFrame: (frameId, thumbnail) => {
      if (thumbnail.length > MAX_STORYBOARD_THUMBNAIL_LENGTH) {
        throw new Error("storyboard-thumbnail-too-large");
      }
      const { scene } = get();
      if (!scene) return;
      const frame = scene.storyboardFrames.find((item) => item.id === frameId);
      if (!frame) {
        throw new Error("storyboard-frame-missing");
      }
      const camera = scene.cameras.find((item) => item.id === frame.cameraId);
      if (!camera) {
        throw new Error("storyboard-no-camera");
      }
      updateScene((current) => ({
        ...current,
        storyboardFrames: current.storyboardFrames.map((item) =>
          item.id === frameId
            ? {
                ...item,
                thumbnail,
                cameraSnapshot: {
                  position: [...camera.position],
                  target: [...camera.target],
                  fov: camera.fov
                },
                staleThumbnail: false
              }
            : item
        )
      }));
    }
  };
});
