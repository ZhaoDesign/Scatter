import * as THREE from "three";
import { nanoid } from "nanoid";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";
import type {
  DirectorMotionClipRef,
  DirectorPosePresetId,
  DirectorVector3
} from "../../../../shared/types";
import {
  applyPosePreset,
  createMannequinRig,
  retargetClipToRig,
  type MannequinRig
} from "./rig";
import {
  CMU_BONE_NAMES,
  CMU_SOURCE_HIP,
  QUATERNIUS_BONE_NAMES,
  QUATERNIUS_SOURCE_HIP,
  getMotionPreset,
  getMotionPresets,
  type MotionPresetMeta
} from "./motionPresets";

/**
 * 动作播放层（directorDesk/motionPlayer.ts）。
 *
 * 给后续面板代理的 API（本文件只管播放与导入，不写 directorDeskStore、不碰面板）：
 *
 *   播放
 *   - `getMotionPresets()`：10 个预设的元数据（id / 中英文名 / kind / 时长 / status）。
 *   - `registerCharacterMotion(characterId, ctx)`：视口在角色挂载时注册 rig 与外层 group；
 *     `unregisterCharacterMotion(characterId)`：卸载时注销（自动停掉正在播的动作）。
 *   - `applyMotionPreset(characterId, presetId)`：播一个预设。7 个 GLB 预设返回
 *     `{ status: "playing" }`；wave/point 返回 `{ status: "pose" }`（静态姿势）；
 *     celebrate 返回 `{ status: "not-bundled" }`（面板据此显示指引，不要画假按钮）。
 *     调用方（面板）负责把选中的 presetId 写进角色数据的 `activeMotionId`。
 *   - `stopMotion(characterId)`：停掉当前动作，角色回到当前静态姿势（data.pose）；
 *     走/跑过的位置会经 ctx.onMotionStopped 回写给视口（只在真的移动过时回调）。
 *   - `freezeMotionFrame(characterId, timeSeconds)`：定格到任意一帧（分镜取姿势用）；
 *     `resumeMotion(characterId)`：从定格处继续播。
 *   - `updateMotionPlayers(delta)`：视口在 useFrame 里每帧调一次（mixer.update + 根运动）。
 *   - `getMotionState(characterId)`：当前播放态（面板显示用），无播放时返回 null。
 *
 *   用户自带动作导入
 *   - `importMotionFile(file)`：文件选择器拿到 File 后调它，支持 .fbx/.glb/.bvh，
 *     返回 `{ clipRef, clip, extraSourceClipNames }`。clipRef 里只有元数据，没有 clip 数据；
 *     调用方（面板）负责：① `persistImportedMotionFile(projectPath, file)` 把文件复制进
 *     项目 `.scatter/assets`（走现成的 `scatter:save-attachments` IPC，不新增 IPC），
 *     把返回的 `relativePath` 填进 `clipRef.assetRelativePath`；② 把 clipRef 存进角色数据
 *     的 `motionClips`；③ `registerImportedClip(characterId, clipRef, clip)` 把 clip
 *     交给播放层；④ `applyImportedMotion(characterId, clipRef.id)` 播放。
 *   - `importMotionData(fileName, data, format)`：同上，但输入是 ArrayBuffer（工程重开时
 *     从 `.scatter/assets` 读回文件后用这个重建 clip，不走文件选择器）。
 *   - 导入规则（方案文档第 4 章）：FBX 用 FBXLoader，Mixamo 的厘米单位按 ×0.01 缩放
 *     （按实测 hip 高度自动判定，不硬编码）；第一个 FBX 带蒙皮、后续动作只取动画片段——
 *     本层只取动画片段、从不取模型网格，所以带不带蒙皮的 FBX 走同一条路，多次导入即多次
 *     追加 clipRef 到同一角色；GLB 用 GLTFLoader；BVH 用 BVHLoader。
 *
 * 关键实现点（实测结论，见 /tmp/three-retarget-test/verify-director-motion.mjs）：
 * - retargetClip 的 3 个坑（RESULT.md）：`names` 映射必传（哪怕同名）、`hip` 填源骨骼名、
 *   不要手填 `fps`。本文件全部走 rig.ts 的 `retargetClipToRig`，三个坑已在默认值里锁死。
 * - retargetClip 要求 source 是带 `.skeleton` 的 Object3D（SkinnedMesh）或 Skeleton；
 *   直接传 gltf.scene / fbx group 会抛 `Cannot read properties of undefined (reading 'bones')`。
 *   本文件用 `findRetargetSource` 找蒙皮网格，找不到就按骨骼拼 Skeleton。
 * - FBXLoader 会把 Z-up 文件的旋转挂在 group 上（rotation.x = -90°）；重定向之前必须先
 *   对加载根节点调 `updateMatrixWorld(true)`，否则 hip 位置会取成局部值（实测 y 只有 0.16m，
 *   角色会沉到地板下；修好后 0.74–0.80m）。
 * - 重定向后做活动量校验：不传 names 时 three 会静默输出静止的 bind pose（帧数、时长全对，
 *   旋转活动量为 0），`validateRetargetedClip` 按总旋转活动量 > 0 拦截，绝不静默播一段静止。
 * - 重定向的目标骨架：本文件用一个模块级参考人偶（mannequin 体型）做所有重定向；
 *   输出 clip 只含 22 根骨骼的旋转轨 + 1 条 Hips 位置轨，与具体角色实例无关
 *   （各体型骨骼名与静止姿势相同），播到任意角色上都有效。
 * - 根运动：UAL Standard 版动作是原地循环（Hip 只有 ±5cm 晃动、无净位移，实测 Walk 的
 *   pelvis z 只在 0.865–0.918m 间晃），所以走/跑的前进不能从 Hip 位移里取，只能按预设的
 *   rootMotionSpeedMps 沿角色朝向合成；循环衔接靠累计距离（distance += speed × delta），
 *   不会跳变。若以后换成 UAL 的 _RM 根运动版，再改成从 Hip 位移取。
 * - 持久化取舍：动画 clip 不塞进节点 data（一个 2.5s 动作约 195 轨 × 76 帧关键帧，
 *   塞进去工程文件会爆炸）；角色数据只存 DirectorMotionClipRef（元数据 + 文件引用），
 *   见 types.ts 的注释。
 */

export class MotionImportError extends Error {
  readonly code: MotionImportErrorCode;

  constructor(code: MotionImportErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

export type MotionImportErrorCode =
  | "unsupported-format"
  | "too-large"
  | "load-failed"
  | "unsupported-skeleton"
  | "no-animation"
  | "retarget-failed"
  | "unknown-preset"
  | "not-registered"
  | "persist-failed";

/**
 * 用户导入的动作文件上限 50MB。注意与视口模型导入的 10MB 不同：模型是 dataUrl 直接塞进
 * 节点 data，动作文件是复制进 `.scatter/assets` 的磁盘文件，不进节点 data；单个 Mixamo
 * FBX 通常 1–3MB，但多动作包 FBX（如 UAL2 的 43 动作 FBX，24.8MB）也应能导入。
 */
export const MAX_MOTION_FILE_BYTES = 50 * 1024 * 1024;

export const MOTION_FILE_EXTENSIONS = ["fbx", "glb", "bvh"] as const;
export type MotionFileFormat = (typeof MOTION_FILE_EXTENSIONS)[number];

export type MotionApplyStatus = "playing" | "pose" | "not-bundled";

export interface MotionApplyResult {
  status: MotionApplyStatus;
  preset: MotionPresetMeta;
}

export interface CharacterMotionContext {
  /** 角色的程序化人偶骨架（rig.ts 的 createMannequinRig 产物）。 */
  rig: MannequinRig;
  /** 承载场景变换的外层 group（TransformControls 挂的那个）；根运动直接改它的 position。 */
  outerGroup: THREE.Object3D;
  /** 停动作时把角色复位到当前静态姿势（视口提供，内部读最新的 data.pose/poseAngles）。 */
  restorePose: () => void;
  /** 停动作时回调：角色因根运动移动过，面板/视口把最终位置写回场景数据。只在真的移动过时调。 */
  onMotionStopped?: (characterId: string, position: DirectorVector3) => void;
}

export interface MotionPlaybackState {
  clipRef: DirectorMotionClipRef;
  mode: "playing" | "frozen";
  timeSeconds: number;
}

interface CharacterMotionRuntime {
  ctx: CharacterMotionContext;
  mixer: THREE.AnimationMixer | null;
  action: THREE.AnimationAction | null;
  current: {
    clipRef: DirectorMotionClipRef;
    clip: THREE.AnimationClip;
    mode: "playing" | "frozen";
    rootMotionSpeedMps: number;
    basePosition: THREE.Vector3;
    distance: number;
    /** 上一帧由播放层写到 outerGroup 上的位置；与它不符即有人从外部改了位置（拖拽/数据回写）。 */
    lastAppliedPosition: THREE.Vector3;
  } | null;
  importedClips: Map<string, { ref: DirectorMotionClipRef; clip: THREE.AnimationClip }>;
  /** apply 竞态 guard：后一次 apply 会让先一次的异步加载结果作废。 */
  applyToken: number;
}

const runtimes = new Map<string, CharacterMotionRuntime>();

/** 重定向用的参考人偶（mannequin 体型，见文件头注释；只做重定向，不渲染）。 */
let referenceRig: MannequinRig | null = null;

function getReferenceRig(): MannequinRig {
  if (!referenceRig) referenceRig = createMannequinRig("mannequin");
  return referenceRig;
}

/** 预设的重定向后 clip 缓存（presetId → clip；与角色实例无关，见文件头注释）。 */
const presetClipCache = new Map<string, THREE.AnimationClip>();

export { getMotionPresets };

export function registerCharacterMotion(characterId: string, ctx: CharacterMotionContext): void {
  const existing = runtimes.get(characterId);
  if (existing) {
    existing.ctx = ctx;
    return;
  }
  runtimes.set(characterId, {
    ctx,
    mixer: null,
    action: null,
    current: null,
    importedClips: new Map(),
    applyToken: 0
  });
}

/**
 * 注销角色（卸载时调）。正在播的动作会被静默停掉：不复位姿势、不回写位置——
 * 对象已经不在场景里了，复位与回写都没有意义。
 */
export function unregisterCharacterMotion(characterId: string): void {
  const runtime = runtimes.get(characterId);
  if (!runtime) return;
  if (runtime.mixer) {
    runtime.mixer.stopAllAction();
    runtime.mixer.uncacheRoot(runtime.ctx.rig.group);
  }
  runtimes.delete(characterId);
}

function getRuntime(characterId: string): CharacterMotionRuntime {
  const runtime = runtimes.get(characterId);
  if (!runtime) {
    throw new MotionImportError("not-registered", `character not registered: ${characterId}`);
  }
  return runtime;
}

// ---------------------------------------------------------------------------
// 重定向
// ---------------------------------------------------------------------------

/**
 * retargetClip 的 source 必须是带 `.skeleton` 的 Object3D 或 Skeleton。
 * GLB/FBX 里找蒙皮网格（SkinnedMesh 自带 .skeleton）；动画专用 FBX 没有网格时，
 * 按遍历到的骨骼拼一个 Skeleton（retargetClip 接受 Skeleton，见 RESULT.md 试验 E）。
 */
function findRetargetSource(root: THREE.Object3D): THREE.Object3D | THREE.Skeleton {
  let skinned: THREE.SkinnedMesh | null = null;
  root.traverse((child) => {
    if (!skinned && (child as THREE.SkinnedMesh).isSkinnedMesh) {
      skinned = child as THREE.SkinnedMesh;
    }
  });
  if (skinned) return skinned;
  const bones: THREE.Bone[] = [];
  root.traverse((child) => {
    if ((child as THREE.Bone).isBone) bones.push(child as THREE.Bone);
  });
  return new THREE.Skeleton(bones);
}

function getSourceBoneNames(root: THREE.Object3D | THREE.Skeleton): Set<string> {
  const names = new Set<string>();
  // Skeleton 本身：直接取 bones。
  if (Array.isArray((root as THREE.Skeleton).bones)) {
    for (const bone of (root as THREE.Skeleton).bones) names.add(bone.name);
    return names;
  }
  // SkinnedMesh：骨骼在 .skeleton 里，不在 mesh 的子节点里（traverse 找不到）。
  const skeleton = (root as THREE.Object3D & { skeleton?: THREE.Skeleton }).skeleton;
  if (skeleton) {
    for (const bone of skeleton.bones) names.add(bone.name);
    return names;
  }
  (root as THREE.Object3D).traverse((child) => {
    if ((child as THREE.Bone).isBone) names.add(child.name);
  });
  return names;
}

/**
 * 识别源骨架的命名体系：Mixamo（mixamorig: 前缀）/ Quaternius / CMU BVH。
 * 认不出时抛 unsupported-skeleton（不猜、不静默按恒等映射播一段静止）。
 */
function detectBoneMapping(sourceBoneNames: Set<string>): {
  names: Record<string, string>;
  hip: string;
  kind: "mixamo" | "quaternius" | "cmu";
} {
  if (sourceBoneNames.has("mixamorig:Hips")) {
    const names: Record<string, string> = {};
    for (const name of sourceBoneNames) {
      if (name.startsWith("mixamorig:")) names[name] = name;
    }
    return { names, hip: "mixamorig:Hips", kind: "mixamo" };
  }
  if (sourceBoneNames.has("pelvis") && sourceBoneNames.has("spine_01")) {
    return { names: QUATERNIUS_BONE_NAMES, hip: QUATERNIUS_SOURCE_HIP, kind: "quaternius" };
  }
  if (sourceBoneNames.has("root") && sourceBoneNames.has("lfemur")) {
    return { names: CMU_BONE_NAMES, hip: CMU_SOURCE_HIP, kind: "cmu" };
  }
  throw new MotionImportError(
    "unsupported-skeleton",
    `unsupported skeleton (bones: ${[...sourceBoneNames].slice(0, 8).join(", ")}...)`
  );
}

/**
 * 只保留目标骨骼的轨道：源 clip 里常带 Armature/root 对象自身的 position/rotation
 * 轨（如 FBX 的 `Armature.position`），重定向用不上，还会在 mixer 里刷
 * "No target node found" 的警告，先裁掉。
 */
function pruneClipToBones(
  clip: THREE.AnimationClip,
  sourceBoneNames: Set<string>
): THREE.AnimationClip {
  const tracks = clip.tracks.filter((track) => {
    const dotIndex = track.name.lastIndexOf(".");
    const nodeName = dotIndex > 0 ? track.name.slice(0, dotIndex) : track.name;
    return sourceBoneNames.has(nodeName);
  });
  if (tracks.length === 0) {
    throw new MotionImportError("no-animation", "clip has no bone tracks");
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

function quaternionTrackActivity(track: THREE.KeyframeTrack): number {
  const values = track.values;
  let total = 0;
  const a = new THREE.Quaternion();
  const b = new THREE.Quaternion();
  for (let i = 4; i < values.length; i += 4) {
    a.set(values[i - 4], values[i - 3], values[i - 2], values[i - 1]);
    b.set(values[i], values[i + 1], values[i + 2], values[i + 3]);
    total += 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));
  }
  return total;
}

/**
 * 重定向结果校验（防坑 1 的静默 bind pose）：
 * 时长与源一致、旋转轨帧数与源一致、至少一条旋转轨真的在动、没有 NaN、含 Hips 位置轨。
 * 任一项不过就抛 retarget-failed，不让一段静止动画混进播放。
 */
function validateRetargetedClip(sourceClip: THREE.AnimationClip, outClip: THREE.AnimationClip): void {
  const fail = (detail: string): never => {
    throw new MotionImportError("retarget-failed", `retarget validation failed: ${detail}`);
  };
  if (Math.abs(outClip.duration - sourceClip.duration) > 1e-3) {
    fail(`duration ${outClip.duration} != source ${sourceClip.duration}`);
  }
  const sourceQuat = sourceClip.tracks.find((track) => track.name.endsWith(".quaternion"));
  const outQuat = outClip.tracks.find((track) => track.name.endsWith(".quaternion"));
  if (sourceQuat && outQuat && sourceQuat.times.length !== outQuat.times.length) {
    fail(`frames ${outQuat.times.length} != source ${sourceQuat.times.length}`);
  }
  for (const track of outClip.tracks) {
    for (let i = 0; i < track.values.length; i++) {
      if (!Number.isFinite(track.values[i])) fail(`NaN in track ${track.name}`);
    }
  }
  const rotationTracks = outClip.tracks.filter((track) => track.name.endsWith(".quaternion"));
  const activity = rotationTracks.reduce((sum, track) => sum + quaternionTrackActivity(track), 0);
  if (activity <= 0.01) fail("rotation activity is 0 (silent bind pose)");
  if (!outClip.tracks.some((track) => track.name === ".bones[mixamorig:Hips].position")) {
    fail("missing Hips position track");
  }
}

/**
 * 对加载根节点调 updateMatrixWorld(true)：FBXLoader 把 Z-up→Y-up 的旋转挂在 group 上，
 * 不先更新矩阵世界，hip 位置会取成局部值（实测 0.16m，角色沉到地板下）。
 */
function prepareSourceRoot(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
}

// ---------------------------------------------------------------------------
// 预设加载
// ---------------------------------------------------------------------------

/**
 * 加载一个内置预设并重定向到参考人偶上（结果缓存，与角色实例无关）。
 * GLB 地址是 Vite `?url` 内联的 data: URL（dev 是 http 地址，都能被 GLTFLoader 读）。
 */
export async function loadPresetClip(presetId: string): Promise<THREE.AnimationClip> {
  const cached = presetClipCache.get(presetId);
  if (cached) return cached;
  const preset = getMotionPreset(presetId);
  if (!preset || !preset.glbUrl) {
    throw new MotionImportError("unknown-preset", `no bundled clip for preset: ${presetId}`);
  }
  let gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] };
  try {
    gltf = await new GLTFLoader().loadAsync(preset.glbUrl);
  } catch {
    throw new MotionImportError("load-failed", `failed to load preset GLB: ${presetId}`);
  }
  const sourceClip = gltf.animations[0];
  if (!sourceClip) {
    throw new MotionImportError("no-animation", `preset GLB has no animation: ${presetId}`);
  }
  prepareSourceRoot(gltf.scene);
  const source = findRetargetSource(gltf.scene);
  const pruned = pruneClipToBones(sourceClip, getSourceBoneNames(source));
  const retargeted = retargetClipToRig(getReferenceRig(), source, pruned, {
    names: QUATERNIUS_BONE_NAMES,
    hip: QUATERNIUS_SOURCE_HIP
  });
  validateRetargetedClip(sourceClip, retargeted);
  presetClipCache.set(presetId, retargeted);
  return retargeted;
}

function presetClipRef(preset: MotionPresetMeta): DirectorMotionClipRef {
  return {
    id: `motion-preset-${preset.id}`,
    name: preset.nameZh,
    source: "preset",
    presetId: preset.id,
    durationSeconds: preset.durationSeconds ?? 0,
    kind: preset.kind === "oneshot" ? "oneshot" : "loop",
    sourceClipName: preset.sourceClipName ?? undefined,
    rootMotionSpeedMps: preset.rootMotionSpeedMps
  };
}

// ---------------------------------------------------------------------------
// 播放
// ---------------------------------------------------------------------------

function startClip(
  characterId: string,
  runtime: CharacterMotionRuntime,
  clipRef: DirectorMotionClipRef,
  clip: THREE.AnimationClip
): void {
  const { ctx } = runtime;
  if (runtime.mixer) {
    runtime.mixer.stopAllAction();
    runtime.mixer.uncacheRoot(ctx.rig.group);
  }
  const mixer = new THREE.AnimationMixer(ctx.rig.group);
  const action = mixer.clipAction(clip);
  if (clipRef.kind === "oneshot") {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, Infinity);
  }
  action.play();
  mixer.update(0);
  runtime.mixer = mixer;
  runtime.action = action;
  runtime.current = {
    clipRef,
    clip,
    mode: "playing",
    rootMotionSpeedMps: clipRef.rootMotionSpeedMps ?? 0,
    basePosition: ctx.outerGroup.position.clone(),
    distance: 0,
    lastAppliedPosition: ctx.outerGroup.position.clone()
  };
  if (clipRef.kind === "oneshot") {
    mixer.addEventListener("finished", () => {
      // 播完一段式动作后回到静态姿势（finished 可能来自旧 mixer 的残留事件，
      // 只在当前 action 仍是这一个时才停）。
      if (runtime.action === action) stopMotionByRuntime(characterId, runtime);
    });
  }
}

function stopMotionByRuntime(characterId: string, runtime: CharacterMotionRuntime): boolean {
  const { ctx } = runtime;
  if (!runtime.current) return false;
  const moved =
    runtime.current.rootMotionSpeedMps > 0 && runtime.current.distance > 0.001;
  if (runtime.mixer) {
    runtime.mixer.stopAllAction();
    runtime.mixer.uncacheRoot(ctx.rig.group);
  }
  runtime.mixer = null;
  runtime.action = null;
  runtime.current = null;
  ctx.restorePose();
  if (moved) {
    const position: DirectorVector3 = [
      ctx.outerGroup.position.x,
      ctx.outerGroup.position.y,
      ctx.outerGroup.position.z
    ];
    ctx.onMotionStopped?.(characterId, position);
  }
  return true;
}

export async function applyMotionPreset(
  characterId: string,
  presetId: string
): Promise<MotionApplyResult> {
  const preset = getMotionPreset(presetId);
  if (!preset) {
    throw new MotionImportError("unknown-preset", `unknown motion preset: ${presetId}`);
  }
  const runtime = getRuntime(characterId);
  if (preset.status === "not-bundled") {
    // Celebrate：没有动作文件，什么都不做，面板据此显示指引，不要画点了没反应的按钮。
    return { status: "not-bundled", preset };
  }
  if (preset.kind === "pose") {
    // Wave / Point：rig.ts 已有的静态姿势，明确是“静态姿势，非循环动作”。
    stopMotionByRuntime(characterId, runtime);
    applyPosePreset(runtime.ctx.rig, presetId as DirectorPosePresetId);
    return { status: "pose", preset };
  }
  const token = ++runtime.applyToken;
  stopMotionByRuntime(characterId, runtime);
  const clip = await loadPresetClip(preset.id);
  // 后一次 apply 先发出了：这次的结果作废，不碰当前播放态。
  if (runtime.applyToken !== token || !runtimes.get(characterId)) return { status: "playing", preset };
  startClip(characterId, runtime, presetClipRef(preset), clip);
  return { status: "playing", preset };
}

/** 播放一个已注册的用户导入动作（见 registerImportedClip）。 */
export function applyImportedMotion(characterId: string, clipRefId: string): boolean {
  const runtime = getRuntime(characterId);
  const imported = runtime.importedClips.get(clipRefId);
  if (!imported) return false;
  stopMotionByRuntime(characterId, runtime);
  startClip(characterId, runtime, imported.ref, imported.clip);
  return true;
}

export function registerImportedClip(
  characterId: string,
  clipRef: DirectorMotionClipRef,
  clip: THREE.AnimationClip
): void {
  const runtime = getRuntime(characterId);
  runtime.importedClips.set(clipRef.id, { ref: clipRef, clip });
}

export function getImportedClips(characterId: string): DirectorMotionClipRef[] {
  const runtime = runtimes.get(characterId);
  if (!runtime) return [];
  return [...runtime.importedClips.values()].map((entry) => entry.ref);
}

/** 停掉当前动作，角色回到当前静态姿势；返回是否真的停掉了一段动作。 */
export function stopMotion(characterId: string): boolean {
  const runtime = runtimes.get(characterId);
  if (!runtime) return false;
  return stopMotionByRuntime(characterId, runtime);
}

/** 定格到任意一帧（分镜取姿势用）；返回是否成功（无播放中的动作时返回 false）。 */
export function freezeMotionFrame(characterId: string, timeSeconds: number): boolean {
  const runtime = runtimes.get(characterId);
  if (!runtime?.current || !runtime.action || !runtime.mixer) return false;
  const time = THREE.MathUtils.clamp(timeSeconds, 0, runtime.current.clip.duration);
  runtime.action.paused = true;
  runtime.action.time = time;
  runtime.mixer.update(0);
  runtime.current.mode = "frozen";
  return true;
}

/** 从定格处继续播；返回是否成功。 */
export function resumeMotion(characterId: string): boolean {
  const runtime = runtimes.get(characterId);
  if (!runtime?.current || !runtime.action) return false;
  runtime.action.paused = false;
  runtime.current.mode = "playing";
  return true;
}

export function getMotionState(characterId: string): MotionPlaybackState | null {
  const runtime = runtimes.get(characterId);
  if (!runtime?.current || !runtime.action) return null;
  return {
    clipRef: runtime.current.clipRef,
    mode: runtime.current.mode,
    timeSeconds: runtime.action.time
  };
}

/**
 * 每帧调用（视口的 useFrame 里）：推进所有 mixer + 走/跑的根运动。
 * 根运动按预设速度沿角色朝向（外层 group 的 +Z）累计前进；用户中途用 TransformControls
 * 拖动角色、或场景数据回写改了位置时，以实际位置为准重定基准点，不会把角色拽回原地。
 * 判定依据是“实际位置 ≠ 上一帧播放层写的位置”，不用阈值——单帧步长（3.6m/s 时
 * 每帧 6cm）本身就会超过任何小阈值，用阈值判会把自己的位移误判成拖拽。
 */
export function updateMotionPlayers(delta: number): void {
  if (!(delta > 0)) return;
  const forward = new THREE.Vector3();
  const expected = new THREE.Vector3();
  for (const runtime of runtimes.values()) {
    if (!runtime.current || runtime.current.mode !== "playing") continue;
    if (runtime.mixer) runtime.mixer.update(delta);
    // finished 事件可能在 mixer.update 里已停掉一段式动作：重新确认 current 还在。
    if (!runtime.current || runtime.current.mode !== "playing") continue;
    const { ctx } = runtime;
    if (runtime.current.rootMotionSpeedMps <= 0) continue;
    runtime.current.distance += runtime.current.rootMotionSpeedMps * delta;
    forward.set(0, 0, 1).applyQuaternion(ctx.outerGroup.quaternion);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) continue;
    forward.normalize();
    const actual = ctx.outerGroup.position;
    if (actual.distanceToSquared(runtime.current.lastAppliedPosition) > 1e-6) {
      // 外部改了位置（拖拽/数据回写）：以实际位置为准重定基准点。
      runtime.current.basePosition
        .copy(actual)
        .addScaledVector(forward, -runtime.current.distance);
    }
    expected
      .copy(runtime.current.basePosition)
      .addScaledVector(forward, runtime.current.distance);
    actual.copy(expected);
    runtime.current.lastAppliedPosition.copy(expected);
  }
}

// ---------------------------------------------------------------------------
// 用户自带动作导入
// ---------------------------------------------------------------------------

export interface ImportedMotion {
  /** 元数据（不含 clip 数据；调用方存进角色数据的 motionClips，见文件头）。 */
  clipRef: DirectorMotionClipRef;
  /** 重定向后的 clip（调用方用 registerImportedClip 交给播放层）。 */
  clip: THREE.AnimationClip;
  /** 源文件里除采用的动作之外的其他动作名（Mixamo 文件只有 1 个；多动作包会列在这里）。 */
  extraSourceClipNames: string[];
}

function detectMotionFormat(fileName: string): MotionFileFormat | null {
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (extension === "fbx" || extension === "glb" || extension === "bvh") return extension;
  return null;
}

/**
 * Mixamo FBX 是厘米单位，导入后需 ×0.01（方案文档第 4 章），否则动作幅度放大 100 倍。
 * 按源骨架 bind 姿势的 hip 世界高度自动判定：厘米约 90，米约 0.9，阈值取 10。
 * UAL2 的 Unity FBX 是米单位，实测 hip 高 0.87m，不会误判。
 */
function detectFbxHipScale(sourceRoot: THREE.Object3D, hipName: string): number {
  prepareSourceRoot(sourceRoot);
  const hipBone = sourceRoot.getObjectByName(hipName);
  if (!hipBone) return 1;
  const position = new THREE.Vector3();
  hipBone.getWorldPosition(position);
  return Math.abs(position.y) > 10 ? 0.01 : 1;
}

/**
 * BVH 的单位不是米（CMU 样本骨架全高约 26 单位，hip 首帧高约 17–19 单位），
 * 按 clip 全程的 root 最大高度归一化到人偶 hip 高 0.95m——旋转不依赖单位，
 * 只有 Hips 位置轨需要这个缩放。
 */
function detectBvhHipScale(clip: THREE.AnimationClip): number {
  const positionTrack = clip.tracks.find((track) => track.name.endsWith(".position"));
  if (!positionTrack) return 1;
  let maxY = 0;
  for (let i = 1; i < positionTrack.values.length; i += 3) {
    maxY = Math.max(maxY, positionTrack.values[i]);
  }
  return maxY > 0 ? 0.95 / maxY : 1;
}

/**
 * 从 ArrayBuffer 导入一段用户动作（FBX/GLB/BVH），加载 → 识别骨架 → 重定向 → 校验。
 * 不碰文件系统与节点 data：文件落盘与元数据持久化由调用方做（见文件头）。
 */
export async function importMotionData(
  fileName: string,
  data: ArrayBuffer,
  format: MotionFileFormat
): Promise<ImportedMotion> {
  if (data.byteLength > MAX_MOTION_FILE_BYTES) {
    throw new MotionImportError("too-large", `motion file exceeds 50MB: ${fileName}`);
  }
  let sourceClip: THREE.AnimationClip | undefined;
  let source: THREE.Object3D | THREE.Skeleton | undefined;
  let sourceRoot: THREE.Object3D | null = null;
  let extraSourceClipNames: string[] = [];
  let hipScale = 1;

  try {
    if (format === "glb") {
      const gltf = await new GLTFLoader().parseAsync(data, "");
      sourceRoot = gltf.scene;
      sourceClip = gltf.animations[0];
      extraSourceClipNames = gltf.animations.slice(1).map((clip) => clip.name);
      source = findRetargetSource(gltf.scene);
    } else if (format === "fbx") {
      const group = new FBXLoader().parse(data, "");
      sourceRoot = group;
      sourceClip = group.animations[0];
      extraSourceClipNames = group.animations.slice(1).map((clip) => clip.name);
      source = findRetargetSource(group);
    } else {
      const text = new TextDecoder().decode(data);
      const parsed = new BVHLoader().parse(text);
      sourceClip = parsed.clip;
      source = parsed.skeleton;
      hipScale = detectBvhHipScale(sourceClip);
    }
  } catch (error) {
    if (error instanceof MotionImportError) throw error;
    throw new MotionImportError("load-failed", `failed to parse motion file: ${fileName}`);
  }

  if (!sourceClip) {
    throw new MotionImportError("no-animation", `motion file has no animation: ${fileName}`);
  }
  if (!source) {
    throw new MotionImportError("unsupported-skeleton", `no skeleton found in: ${fileName}`);
  }
  if (sourceRoot) prepareSourceRoot(sourceRoot);
  const sourceBoneNames = getSourceBoneNames(source);
  const mapping = detectBoneMapping(sourceBoneNames);
  if (format === "fbx") {
    // Mixamo 厘米单位 ×0.01（见 detectFbxHipScale）；BVH 的 hipScale 已在上面算好。
    hipScale = detectFbxHipScale(sourceRoot as THREE.Object3D, mapping.hip);
  }
  const pruned = pruneClipToBones(sourceClip, sourceBoneNames);
  const retargeted = retargetClipToRig(getReferenceRig(), source, pruned, {
    names: mapping.names,
    hip: mapping.hip,
    scale: hipScale
  });
  validateRetargetedClip(sourceClip, retargeted);

  const name = fileName.replace(/\.(fbx|glb|bvh)$/i, "");
  const clipRef: DirectorMotionClipRef = {
    id: nanoid(),
    name,
    source: "imported",
    format,
    fileName,
    durationSeconds: retargeted.duration,
    kind: "loop",
    sourceClipName: sourceClip.name,
    rootMotionSpeedMps: 0
  };
  return { clipRef, clip: retargeted, extraSourceClipNames };
}

/** 文件选择器入口：校验格式与大小后走 importMotionData。 */
export async function importMotionFile(file: File): Promise<ImportedMotion> {
  const format = detectMotionFormat(file.name);
  if (!format) {
    throw new MotionImportError(
      "unsupported-format",
      `only .fbx, .glb and .bvh are supported: ${file.name}`
    );
  }
  if (file.size > MAX_MOTION_FILE_BYTES) {
    throw new MotionImportError("too-large", `motion file exceeds 50MB: ${file.name}`);
  }
  return importMotionData(file.name, await file.arrayBuffer(), format);
}

/**
 * 把用户导入的动作文件复制进项目 `.scatter/assets`（走现成的 `scatter:save-attachments`
 * IPC，不新增 IPC），返回的 Attachment 的 `relativePath` 由调用方填进
 * `clipRef.assetRelativePath`，再把 clipRef 存进角色数据。
 * 取舍：文件本身进附件（随工程走、可跨电脑同步），节点 data 里只留元数据 + 引用。
 */
export async function persistImportedMotionFile(
  projectPath: string,
  file: File
): Promise<{ relativePath: string; originalName: string }> {
  const saved = await window.scatter.saveAttachments(projectPath, [
    {
      name: file.name,
      mime: file.type || undefined,
      source: "upload",
      bytes: await file.arrayBuffer()
    }
  ]);
  const attachment = saved[0];
  if (!attachment || !attachment.relativePath) {
    throw new MotionImportError("persist-failed", `failed to save motion file: ${file.name}`);
  }
  return { relativePath: attachment.relativePath, originalName: attachment.originalName };
}
