import * as THREE from "three";
import { retargetClip } from "three/addons/utils/SkeletonUtils.js";
import type { DirectorBodyType, DirectorPosePresetId } from "../../../../shared/types";

/**
 * 程序化素体人偶骨架（directorDesk/rig.ts）。
 *
 * 许可红线：storyai 的 `public/models/ue-mannequin-retopology.glb` 是 Sketchfab
 * Standard 许可，禁止以独立文件形式随安装包再分发，所以这里**不拷任何 GLB**，
 * 角色全部由代码生成：THREE.Bone 骨架 + 胶囊/球体/盒体可见段。
 * 骨骼命名用 Mixamo 风格（`mixamorig:*`），与后续 FBX 动作重定向对齐。
 *
 * retargetClip 的 3 个坑（/tmp/three-retarget-test/RESULT.md，three 0.187.0 实测）：
 * 1. `names` 映射必填，哪怕源/目标同名——不传会静默输出静止的 bind pose；
 * 2. `hip` 填的是**源**骨骼名，不是目标名——填错则 Hips 位置轨道直接消失；
 * 3. 不要手填 `fps`——对 30 帧 / 29/30s 的 Mixamo 式 clip，手填 fps: 30 会少一帧。
 * 本文件的 `retargetClipToRig` 把这三条写死为默认值，调用方传不传都不会踩坑。
 */

export const MIXAMO_HIPS_BONE = "mixamorig:Hips";

/** 22 根骨骼（Mixamo 命名），顺序即 Skeleton.bones 的顺序。 */
export const MIXAMO_BONE_NAMES: readonly string[] = [
  "mixamorig:Hips",
  "mixamorig:Spine",
  "mixamorig:Spine1",
  "mixamorig:Spine2",
  "mixamorig:Neck",
  "mixamorig:Head",
  "mixamorig:LeftShoulder",
  "mixamorig:LeftArm",
  "mixamorig:LeftForeArm",
  "mixamorig:LeftHand",
  "mixamorig:RightShoulder",
  "mixamorig:RightArm",
  "mixamorig:RightForeArm",
  "mixamorig:RightHand",
  "mixamorig:LeftUpLeg",
  "mixamorig:LeftLeg",
  "mixamorig:LeftFoot",
  "mixamorig:LeftToeBase",
  "mixamorig:RightUpLeg",
  "mixamorig:RightLeg",
  "mixamorig:RightFoot",
  "mixamorig:RightToeBase"
] as const;

type Vec3 = [number, number, number];

interface BoneSpec {
  name: string;
  parent: string | null;
  position: Vec3;
}

/**
 * 骨架层级与每根骨头的父空间偏移（米，成年标准体型，站立姿态）。
 * 角色面向 +Z，左侧为 +X；髋部高 0.95m，全高约 1.7m。
 */
const BONE_SPECS: readonly BoneSpec[] = [
  { name: "mixamorig:Hips", parent: null, position: [0, 0.95, 0] },
  { name: "mixamorig:Spine", parent: "mixamorig:Hips", position: [0, 0.1, 0] },
  { name: "mixamorig:Spine1", parent: "mixamorig:Spine", position: [0, 0.12, 0] },
  { name: "mixamorig:Spine2", parent: "mixamorig:Spine1", position: [0, 0.12, 0] },
  { name: "mixamorig:Neck", parent: "mixamorig:Spine2", position: [0, 0.1, 0] },
  { name: "mixamorig:Head", parent: "mixamorig:Neck", position: [0, 0.1, 0] },
  { name: "mixamorig:LeftShoulder", parent: "mixamorig:Spine2", position: [0.2, 0.08, 0] },
  { name: "mixamorig:LeftArm", parent: "mixamorig:LeftShoulder", position: [0.08, -0.03, 0] },
  { name: "mixamorig:LeftForeArm", parent: "mixamorig:LeftArm", position: [0, -0.28, 0] },
  { name: "mixamorig:LeftHand", parent: "mixamorig:LeftForeArm", position: [0, -0.26, 0] },
  { name: "mixamorig:RightShoulder", parent: "mixamorig:Spine2", position: [-0.2, 0.08, 0] },
  { name: "mixamorig:RightArm", parent: "mixamorig:RightShoulder", position: [-0.08, -0.03, 0] },
  { name: "mixamorig:RightForeArm", parent: "mixamorig:RightArm", position: [0, -0.28, 0] },
  { name: "mixamorig:RightHand", parent: "mixamorig:RightForeArm", position: [0, -0.26, 0] },
  { name: "mixamorig:LeftUpLeg", parent: "mixamorig:Hips", position: [0.1, -0.04, 0] },
  { name: "mixamorig:LeftLeg", parent: "mixamorig:LeftUpLeg", position: [0, -0.42, 0] },
  { name: "mixamorig:LeftFoot", parent: "mixamorig:LeftLeg", position: [0, -0.42, 0] },
  { name: "mixamorig:LeftToeBase", parent: "mixamorig:LeftFoot", position: [0, -0.02, 0.12] },
  { name: "mixamorig:RightUpLeg", parent: "mixamorig:Hips", position: [-0.1, -0.04, 0] },
  { name: "mixamorig:RightLeg", parent: "mixamorig:RightUpLeg", position: [0, -0.42, 0] },
  { name: "mixamorig:RightFoot", parent: "mixamorig:RightLeg", position: [0, -0.42, 0] },
  { name: "mixamorig:RightToeBase", parent: "mixamorig:RightFoot", position: [0, -0.02, 0.12] }
];

/**
 * 每根骨头挂的可见段（骨头局部空间，单位米）。
 * 胶囊沿 Y 轴：肢段向下（中心在 -Y），躯干向上（中心在 +Y）。
 */
interface SegmentSpec {
  kind: "capsule" | "sphere" | "box";
  size: Vec3;
  offset: Vec3;
  /** 肢段（手臂/腿）——体型缩放时加粗/变细。 */
  limb?: boolean;
}

const SEGMENTS: Partial<Record<string, SegmentSpec[]>> = {
  "mixamorig:Hips": [{ kind: "sphere", size: [0.11, 0.11, 0.11], offset: [0, 0, 0] }],
  "mixamorig:Spine": [{ kind: "capsule", size: [0.09, 0.1, 0.09], offset: [0, 0.05, 0] }],
  "mixamorig:Spine1": [{ kind: "capsule", size: [0.085, 0.1, 0.085], offset: [0, 0.06, 0] }],
  "mixamorig:Spine2": [{ kind: "capsule", size: [0.08, 0.1, 0.08], offset: [0, 0.06, 0] }],
  "mixamorig:Neck": [{ kind: "capsule", size: [0.05, 0.06, 0.05], offset: [0, 0.05, 0] }],
  "mixamorig:Head": [{ kind: "sphere", size: [0.11, 0.11, 0.11], offset: [0, 0.09, 0] }],
  "mixamorig:LeftShoulder": [{ kind: "sphere", size: [0.05, 0.05, 0.05], offset: [0, 0, 0] }],
  "mixamorig:RightShoulder": [{ kind: "sphere", size: [0.05, 0.05, 0.05], offset: [0, 0, 0] }],
  "mixamorig:LeftArm": [{ kind: "capsule", size: [0.045, 0.24, 0.045], offset: [0, -0.14, 0], limb: true }],
  "mixamorig:RightArm": [{ kind: "capsule", size: [0.045, 0.24, 0.045], offset: [0, -0.14, 0], limb: true }],
  "mixamorig:LeftForeArm": [{ kind: "capsule", size: [0.04, 0.22, 0.04], offset: [0, -0.13, 0], limb: true }],
  "mixamorig:RightForeArm": [{ kind: "capsule", size: [0.04, 0.22, 0.04], offset: [0, -0.13, 0], limb: true }],
  "mixamorig:LeftHand": [{ kind: "box", size: [0.07, 0.1, 0.03], offset: [0, -0.06, 0], limb: true }],
  "mixamorig:RightHand": [{ kind: "box", size: [0.07, 0.1, 0.03], offset: [0, -0.06, 0], limb: true }],
  "mixamorig:LeftUpLeg": [{ kind: "capsule", size: [0.06, 0.36, 0.06], offset: [0, -0.21, 0], limb: true }],
  "mixamorig:RightUpLeg": [{ kind: "capsule", size: [0.06, 0.36, 0.06], offset: [0, -0.21, 0], limb: true }],
  "mixamorig:LeftLeg": [{ kind: "capsule", size: [0.05, 0.36, 0.05], offset: [0, -0.21, 0], limb: true }],
  "mixamorig:RightLeg": [{ kind: "capsule", size: [0.05, 0.36, 0.05], offset: [0, -0.21, 0], limb: true }],
  "mixamorig:LeftFoot": [{ kind: "box", size: [0.09, 0.05, 0.22], offset: [0, -0.03, 0.07], limb: true }],
  "mixamorig:RightFoot": [{ kind: "box", size: [0.09, 0.05, 0.22], offset: [0, -0.03, 0.07], limb: true }],
  "mixamorig:LeftToeBase": [{ kind: "box", size: [0.08, 0.04, 0.08], offset: [0, 0, 0.04], limb: true }],
  "mixamorig:RightToeBase": [{ kind: "box", size: [0.08, 0.04, 0.08], offset: [0, 0, 0.04], limb: true }]
};

export interface BodyTypeScale {
  /** 整体身高（group.scale.y）。 */
  height: number;
  /** 肩宽（肩骨头 x 偏移倍数）。 */
  shoulderWidth: number;
  /** 髋宽（大腿骨头 x 偏移倍数）。 */
  hipWidth: number;
  /** 头大小（Head 骨头缩放）。 */
  head: number;
  /** 肢段粗细（手臂/腿可见段 x/z 缩放）。 */
  limbThickness: number;
}

/**
 * 8 档体型缩放参数（自己写的数值，思路参考 storyai 的 ue4MannequinRig.ts：
 * 同一套骨架，只改骨骼缩放——chibi 头放大、child/teen 整体缩小）。
 */
export const BODY_TYPE_SCALES: Record<DirectorBodyType, BodyTypeScale> = {
  mannequin: { height: 1, shoulderWidth: 1, hipWidth: 1, head: 1, limbThickness: 1 },
  female: { height: 0.94, shoulderWidth: 0.88, hipWidth: 1.02, head: 0.95, limbThickness: 0.9 },
  broad: { height: 1.02, shoulderWidth: 1.18, hipWidth: 1.12, head: 1, limbThickness: 1.25 },
  muscular: { height: 1, shoulderWidth: 1.12, hipWidth: 1.05, head: 1, limbThickness: 1.3 },
  slim: { height: 0.97, shoulderWidth: 0.88, hipWidth: 0.9, head: 0.95, limbThickness: 0.82 },
  teen: { height: 0.88, shoulderWidth: 0.9, hipWidth: 0.9, head: 1.05, limbThickness: 0.9 },
  child: { height: 0.72, shoulderWidth: 0.85, hipWidth: 0.85, head: 1.15, limbThickness: 0.85 },
  chibi: { height: 0.56, shoulderWidth: 0.95, hipWidth: 0.95, head: 1.6, limbThickness: 0.9 }
};

export interface MannequinRig {
  /** 挂进 R3F 的根节点（`<primitive object={rig.group} />`），自带 `.skeleton` 供 retargetClip 用。 */
  group: THREE.Group & { skeleton: THREE.Skeleton };
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  bodyType: DirectorBodyType;
  /** 髋部基准高度（米，体型缩放前），姿势复位时用。 */
  baseHipHeight: number;
  dispose: () => void;
}

function createSegmentMesh(spec: SegmentSpec, material: THREE.Material): THREE.Mesh {
  let geometry: THREE.BufferGeometry;
  if (spec.kind === "capsule") {
    // size = [半径, 圆柱段长度, 半径]；CapsuleGeometry(radius, length, capSegments, radialSegments)
    geometry = new THREE.CapsuleGeometry(spec.size[0], spec.size[1], 4, 12);
  } else if (spec.kind === "sphere") {
    geometry = new THREE.SphereGeometry(spec.size[0], 20, 14);
  } else {
    geometry = new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
  mesh.castShadow = true;
  mesh.userData.directorSegmentKind = spec.limb ? "limb" : "body";
  return mesh;
}

/**
 * 按体型建一套程序化素体人偶骨架。返回的 group 可直接挂进 R3F 场景；
 * `group.skeleton` 是 THREE.Skeleton，可直接作为 retargetClip 的 target。
 */
export function createMannequinRig(bodyType: DirectorBodyType, color = "#8dadec"): MannequinRig {
  const scale = BODY_TYPE_SCALES[bodyType];
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.68, metalness: 0.04 });
  const bones: Record<string, THREE.Bone> = {};
  const boneList: THREE.Bone[] = [];

  for (const spec of BONE_SPECS) {
    const bone = new THREE.Bone();
    bone.name = spec.name;
    const position: Vec3 = [...spec.position];
    if (spec.name === "mixamorig:LeftShoulder" || spec.name === "mixamorig:RightShoulder") {
      position[0] *= scale.shoulderWidth;
    }
    if (spec.name === "mixamorig:LeftUpLeg" || spec.name === "mixamorig:RightUpLeg") {
      position[0] *= scale.hipWidth;
    }
    bone.position.set(position[0], position[1], position[2]);
    for (const segment of SEGMENTS[spec.name] ?? []) {
      const mesh = createSegmentMesh(segment, material);
      if (segment.limb) {
        mesh.scale.set(scale.limbThickness, 1, scale.limbThickness);
      }
      bone.add(mesh);
    }
    bones[spec.name] = bone;
    boneList.push(bone);
  }

  for (const spec of BONE_SPECS) {
    if (spec.parent) {
      bones[spec.parent]?.add(bones[spec.name]);
    }
  }

  bones["mixamorig:Head"]?.scale.setScalar(scale.head);

  const skeleton = new THREE.Skeleton(boneList);
  const group = new THREE.Group() as THREE.Group & { skeleton: THREE.Skeleton };
  group.name = "director-mannequin";
  group.scale.set(1, scale.height, 1);
  group.add(bones["mixamorig:Hips"]);
  group.skeleton = skeleton;

  const baseHipHeight = 0.95;

  return {
    group,
    skeleton,
    bones,
    bodyType,
    baseHipHeight,
    dispose: () => {
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
        }
      });
      material.dispose();
    }
  };
}

/**
 * 角度表：key 为 `骨骼名.轴`（轴 x/y/z，单位度），如 `mixamorig:LeftArm.x`；
 * 裸骨骼名（无 `.轴`）视为 `.x`；`mixamorig:Hips.positionY` 为髋部上下偏移（米，
 * 坐/蹲姿势下沉用）。未知骨骼名会被忽略，不抛错。
 * 调用前先把全部骨骼复位到 rest pose，再叠加角度。
 */
export type PoseAngleMap = Record<string, number>;

export function applyPoseAngles(rig: MannequinRig, angles: PoseAngleMap): void {
  for (const bone of Object.values(rig.bones)) {
    bone.rotation.set(0, 0, 0);
  }
  const hips = rig.bones[MIXAMO_HIPS_BONE];
  if (hips) {
    hips.position.y = rig.baseHipHeight;
  }
  for (const [key, degrees] of Object.entries(angles)) {
    if (typeof degrees !== "number" || !Number.isFinite(degrees)) continue;
    if (key === `${MIXAMO_HIPS_BONE}.positionY`) {
      if (hips) hips.position.y = rig.baseHipHeight + degrees;
      continue;
    }
    const dotIndex = key.lastIndexOf(".");
    const boneName = dotIndex > 0 ? key.slice(0, dotIndex) : key;
    const axis = dotIndex > 0 ? key.slice(dotIndex + 1) : "x";
    const bone = rig.bones[boneName];
    if (!bone) continue;
    const radians = THREE.MathUtils.degToRad(degrees);
    if (axis === "x") bone.rotation.x = radians;
    else if (axis === "y") bone.rotation.y = radians;
    else if (axis === "z") bone.rotation.z = radians;
  }
  rig.group.updateMatrixWorld(true);
}

/**
 * 6 个基础静态姿势的角度表（storyai 20 个预设里的站立/行走/坐/蹲/挥手，
 * 加上方案文档第一批动作清单里的“指向”）。
 * 其余 15 个 storyai 预设（t-pose、run、kneel-one、kneel-two、hands-on-hips、
 * lean、bow、think、fight、kick、throw、push、reach、cross-arms、phone）留接口：
 * 只需往 POSE_PRESETS 里加一条记录即可，applyPoseAngles 与渲染层不用改。
 */
export const POSE_PRESETS: Record<DirectorPosePresetId, PoseAngleMap> = {
  stand: {},
  walk: {
    "mixamorig:LeftArm.x": 30,
    "mixamorig:RightArm.x": -30,
    "mixamorig:LeftForeArm.x": -15,
    "mixamorig:RightForeArm.x": -15,
    "mixamorig:LeftUpLeg.x": -28,
    "mixamorig:RightUpLeg.x": 28,
    "mixamorig:LeftLeg.x": 18,
    "mixamorig:RightLeg.x": 8,
    "mixamorig:LeftFoot.x": 10,
    "mixamorig:RightFoot.x": -6
  },
  sit: {
    "mixamorig:LeftUpLeg.x": -88,
    "mixamorig:RightUpLeg.x": -88,
    "mixamorig:LeftLeg.x": 85,
    "mixamorig:RightLeg.x": 85,
    "mixamorig:Spine.x": 8,
    "mixamorig:LeftArm.x": -25,
    "mixamorig:RightArm.x": -25,
    "mixamorig:LeftForeArm.x": -20,
    "mixamorig:RightForeArm.x": -20,
    "mixamorig:Hips.positionY": -0.42
  },
  crouch: {
    "mixamorig:LeftUpLeg.x": -70,
    "mixamorig:RightUpLeg.x": -70,
    "mixamorig:LeftLeg.x": 105,
    "mixamorig:RightLeg.x": 105,
    "mixamorig:Spine.x": 22,
    "mixamorig:LeftArm.x": -30,
    "mixamorig:RightArm.x": -30,
    "mixamorig:Hips.positionY": -0.32
  },
  wave: {
    "mixamorig:RightArm.x": -150,
    "mixamorig:RightForeArm.x": -30,
    "mixamorig:LeftArm.x": 10,
    "mixamorig:Spine.x": -4
  },
  point: {
    "mixamorig:RightArm.x": -88,
    "mixamorig:RightForeArm.x": -5,
    "mixamorig:LeftArm.x": 12,
    "mixamorig:Spine.y": 8
  }
};

/** 其余 15 个 storyai 姿势预设 id（留接口，未实现）。 */
export const UNIMPLEMENTED_POSE_PRESET_IDS: readonly string[] = [
  "t-pose",
  "run",
  "kneel-one",
  "kneel-two",
  "hands-on-hips",
  "lean",
  "bow",
  "think",
  "fight",
  "kick",
  "throw",
  "push",
  "reach",
  "cross-arms",
  "phone"
];

/** 对角色应用姿势预设（再叠加逐关节覆盖角）。 */
export function applyPosePreset(
  rig: MannequinRig,
  pose: DirectorPosePresetId,
  overrides: PoseAngleMap = {}
): void {
  applyPoseAngles(rig, { ...POSE_PRESETS[pose], ...overrides });
}

/**
 * retargetClip 的恒等骨骼名映射：`{ 目标骨骼名: 源骨骼名 }`。
 * 同名也要显式传——不传 names 时 three 会静默输出静止的 bind pose（坑 1）。
 */
export function buildIdentityBoneNames(rig: MannequinRig): Record<string, string> {
  const names: Record<string, string> = {};
  for (const name of Object.keys(rig.bones)) {
    names[name] = name;
  }
  return names;
}

export interface RetargetClipToRigOptions {
  /** Hips 位置缩放（源/目标身高不同时用）。 */
  scale?: number;
  /** true 时 Hips 位置减去首帧位置（角色原地走/跑，不向前位移）。 */
  useFirstFramePosition?: boolean;
  /**
   * 骨骼名映射 `{ 目标骨骼名: 源骨骼名 }`。默认恒等映射（源与目标同为 mixamorig 命名时用，
   * 如 Mixamo FBX）。源骨架改名时必传——不传 names 会静默输出静止的 bind pose（坑 1，
   * 见 /tmp/three-retarget-test/RESULT.md），Quaternius/CMU 映射见 motionPresets.ts。
   */
  names?: Record<string, string>;
  /**
   * 源骨骼的 Hips 名（填**源**名，不是目标名；填错则 Hips 位置轨道直接消失，坑 2）。
   * 默认 `mixamorig:Hips`；Quaternius 源填 `pelvis`，CMU BVH 源填 `root`。
   */
  hip?: string;
}

/**
 * 把一段源动画剪辑重定向到程序化人偶骨架上。
 * 坑 2：`hip` 默认填源骨骼名 `mixamorig:Hips`（源改名时用 options.hip 覆盖为源名）；
 * 坑 3：`fps` 故意不传，让 three 自动算。
 */
export function retargetClipToRig(
  rig: MannequinRig,
  source: THREE.Object3D | THREE.Skeleton,
  clip: THREE.AnimationClip,
  options: RetargetClipToRigOptions = {}
): THREE.AnimationClip {
  return retargetClip(rig.group, source, clip, {
    hip: options.hip ?? MIXAMO_HIPS_BONE,
    names: options.names ?? buildIdentityBoneNames(rig),
    scale: options.scale,
    useFirstFramePosition: options.useFirstFramePosition
  });
}
