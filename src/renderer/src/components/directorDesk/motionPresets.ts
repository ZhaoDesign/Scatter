import idleGlbUrl from "./motion/Idle.glb?url";
import walkGlbUrl from "./motion/Walk.glb?url";
import runGlbUrl from "./motion/Run.glb?url";
import jumpGlbUrl from "./motion/Jump.glb?url";
import sitGlbUrl from "./motion/Sit.glb?url";
import crouchGlbUrl from "./motion/Crouch.glb?url";
import nodGlbUrl from "./motion/Nod.glb?url";

/**
 * 动作预设元数据与骨骼名映射（directorDesk/motionPresets.ts）。
 *
 * 动作来源：Quaternius Universal Animation Library（UAL1/UAL2 Standard），
 * CC0 1.0 公有领域，可随 Scatter 安装包分发（署名建议 "Animations by Quaternius, CC0"，
 * 随包许可见同目录 LICENSE-Quaternius-CC0.txt）。7 个单动作 GLB 是从源包里
 * 按动作名拆出来的衍生文件（脚本 /tmp/director-desk-research/split_glb.py），
 * 每个文件只含 1 条 animation、完整 65 根骨骼的蒙皮骨架。
 *
 * 加载方式：Vite `?url` 导入，不走 public/ 裸路径——打包后 renderer 走 file://，
 * fetch 读不到磁盘上的 .glb；electron.vite.config.ts 把这 7 个 GLB 内联成 data: URL，
 * GLTFLoader.loadAsync(dataUrl) 在 dev（http）和打包后（file://）都能读。
 *
 * 骨架：Quaternius 骨架不是 mixamorig 命名，67 个节点 / 65 根骨骼，见下表。
 * 映射表以 GLB 实测骨名为准（脚本读 JSON chunk 列出全部节点名后手写映射，不是猜的）：
 * 7 个 GLB 的节点名逐个相同。
 */

// ---------------------------------------------------------------------------
// Quaternius → mixamorig 骨骼名映射（retargetClip 的 `names` 参数：{ 目标: 源 })
// ---------------------------------------------------------------------------

/** 源骨骼的 Hips 名（retargetClip 的 `hip` 参数填源名，见 rig.ts 的坑 2）。 */
export const QUATERNIUS_SOURCE_HIP = "pelvis";

/** 22 根目标骨骼 → Quaternius 源骨骼名。 */
export const QUATERNIUS_BONE_NAMES: Record<string, string> = {
  "mixamorig:Hips": "pelvis",
  "mixamorig:Spine": "spine_01",
  "mixamorig:Spine1": "spine_02",
  "mixamorig:Spine2": "spine_03",
  "mixamorig:Neck": "neck_01",
  "mixamorig:Head": "Head",
  "mixamorig:LeftShoulder": "clavicle_l",
  "mixamorig:LeftArm": "upperarm_l",
  "mixamorig:LeftForeArm": "lowerarm_l",
  "mixamorig:LeftHand": "hand_l",
  "mixamorig:RightShoulder": "clavicle_r",
  "mixamorig:RightArm": "upperarm_r",
  "mixamorig:RightForeArm": "lowerarm_r",
  "mixamorig:RightHand": "hand_r",
  "mixamorig:LeftUpLeg": "thigh_l",
  "mixamorig:LeftLeg": "calf_l",
  "mixamorig:LeftFoot": "foot_l",
  "mixamorig:LeftToeBase": "ball_l",
  "mixamorig:RightUpLeg": "thigh_r",
  "mixamorig:RightLeg": "calf_r",
  "mixamorig:RightFoot": "foot_r",
  "mixamorig:RightToeBase": "ball_r"
};

/**
 * 映射不上的 Quaternius 骨骼（43 根，明确记下来，不静默丢掉）：
 * - `root`：骨架根节点，不是活动骨骼，位置/旋转不进重定向；
 * - 40 根手指骨：每手 5 指 × 4 段（index/middle/ring/pinky/thumb 的 01/02/03 + 04_leaf），
 *   导演台 22 根骨骼的人偶没有手指，手部动作会丢失；
 * - `ball_leaf_l/r`：脚趾末端骨（无子骨骼的末端标记），无对应目标。
 * 22 已映射 + 43 未映射 = 65 根骨骼，与 GLB 实测一致。
 */
export const UNMAPPED_QUATERNIUS_BONES: readonly string[] = [
  "root",
  "ball_leaf_l",
  "ball_leaf_r",
  "index_01_l",
  "index_02_l",
  "index_03_l",
  "index_04_leaf_l",
  "middle_01_l",
  "middle_02_l",
  "middle_03_l",
  "middle_04_leaf_l",
  "ring_01_l",
  "ring_02_l",
  "ring_03_l",
  "ring_04_leaf_l",
  "pinky_01_l",
  "pinky_02_l",
  "pinky_03_l",
  "pinky_04_leaf_l",
  "thumb_01_l",
  "thumb_02_l",
  "thumb_03_l",
  "thumb_04_leaf_l",
  "index_01_r",
  "index_02_r",
  "index_03_r",
  "index_04_leaf_r",
  "middle_01_r",
  "middle_02_r",
  "middle_03_r",
  "middle_04_leaf_r",
  "ring_01_r",
  "ring_02_r",
  "ring_03_r",
  "ring_04_leaf_r",
  "pinky_01_r",
  "pinky_02_r",
  "pinky_03_r",
  "pinky_04_leaf_r",
  "thumb_01_r",
  "thumb_02_r",
  "thumb_03_r",
  "thumb_04_leaf_r"
];

// ---------------------------------------------------------------------------
// CMU BVH → mixamorig 骨骼名映射（用户导入 BVH 用，按两个已验证样本的实际关节名写）
// ---------------------------------------------------------------------------

/** CMU BVH 源骨骼的 Hips 名（BVHLoader 的根关节就叫 `root`）。 */
export const CMU_SOURCE_HIP = "root";

/** 22 根目标骨骼 → CMU 关节名。 */
export const CMU_BONE_NAMES: Record<string, string> = {
  "mixamorig:Hips": "root",
  "mixamorig:Spine": "lowerback",
  "mixamorig:Spine1": "upperback",
  "mixamorig:Spine2": "thorax",
  "mixamorig:Neck": "lowerneck",
  "mixamorig:Head": "head",
  "mixamorig:LeftShoulder": "lclavicle",
  "mixamorig:LeftArm": "lhumerus",
  "mixamorig:LeftForeArm": "lradius",
  "mixamorig:LeftHand": "lwrist",
  "mixamorig:RightShoulder": "rclavicle",
  "mixamorig:RightArm": "rhumerus",
  "mixamorig:RightForeArm": "rradius",
  "mixamorig:RightHand": "rwrist",
  "mixamorig:LeftUpLeg": "lfemur",
  "mixamorig:LeftLeg": "ltibia",
  "mixamorig:LeftFoot": "lfoot",
  "mixamorig:LeftToeBase": "ltoes",
  "mixamorig:RightUpLeg": "rfemur",
  "mixamorig:RightLeg": "rtibia",
  "mixamorig:RightFoot": "rfoot",
  "mixamorig:RightToeBase": "rtoes"
};

/**
 * 映射不上的 CMU 关节（9 个）：
 * - `lhipjoint/rhipjoint`：骨盆两侧的髋关节，导演台人偶没有这根骨骼（大腿直接挂在 Hips 下），
 *   其旋转不进重定向（实测两个样本里这组关节的旋转量很小，丢掉不影响大局）；
 * - `upperneck`：下颈与头之间的上颈段，Neck 只取 `lowerneck`（一个目标骨骼只能对应一个源）；
 * - `lhand/rhand`、`lfingers/rfingers`、`lthumb/rthumb`：腕部以下的手与手指，人偶没有手指。
 * 22 已映射 + 9 未映射 = 31 个关节，与 BVH 实测一致。
 */
export const UNMAPPED_CMU_BONES: readonly string[] = [
  "lhipjoint",
  "rhipjoint",
  "upperneck",
  "lhand",
  "rhand",
  "lfingers",
  "rfingers",
  "lthumb",
  "rthumb"
];

// ---------------------------------------------------------------------------
// 10 个预设
// ---------------------------------------------------------------------------

export type MotionPresetId =
  | "idle"
  | "walk"
  | "run"
  | "jump"
  | "sit"
  | "crouch"
  | "wave"
  | "point"
  | "nod"
  | "celebrate";

/** loop 循环播放；oneshot 播一次后回到静态姿势；pose 静态姿势；unavailable 无动作文件。 */
export type MotionPresetKind = "loop" | "oneshot" | "pose" | "unavailable";

/** ready 可播；pose-only 只有静态姿势；not-bundled 动作文件尚未接入。 */
export type MotionPresetStatus = "ready" | "pose-only" | "not-bundled";

export interface MotionPresetMeta {
  id: MotionPresetId;
  nameZh: string;
  nameEn: string;
  kind: MotionPresetKind;
  status: MotionPresetStatus;
  /** 动作时长（秒）；静态姿势与未接入的为 null。 */
  durationSeconds: number | null;
  /** 源包里的动作名（GLB 内 animation 的名字）。 */
  sourceClipName: string | null;
  /** 内置 GLB 的 Vite `?url` 地址；静态姿势与未接入的为 null。 */
  glbUrl: string | null;
  /** 根运动速度（米/秒）：UAL Standard 版动作是原地循环（Hip 只有 ±5cm 晃动、无净位移），
   * 走/跑的前进由播放层按此速度合成；0 表示原地不动。 */
  rootMotionSpeedMps: number;
  /** 给 UI 的补充说明（中文）。 */
  noteZh?: string;
  /** 给 UI 的补充说明（英文）。 */
  noteEn?: string;
  /** 入库文件的 SHA-256（与 /tmp/director-desk-research/quaternius-manifest.md 核对）。 */
  sha256?: string;
}

export const MOTION_PRESETS: readonly MotionPresetMeta[] = [
  {
    id: "idle",
    nameZh: "待机",
    nameEn: "Idle",
    kind: "loop",
    status: "ready",
    durationSeconds: 2.5,
    sourceClipName: "Idle_Loop",
    glbUrl: idleGlbUrl,
    rootMotionSpeedMps: 0,
    sha256: "c1c9547f5b7a1c49801278e2d39b5586b3704a162fb3306916855ae06dbd2ba5"
  },
  {
    id: "walk",
    nameZh: "走路",
    nameEn: "Walk",
    kind: "loop",
    status: "ready",
    durationSeconds: 1.333,
    sourceClipName: "Walk_Loop",
    glbUrl: walkGlbUrl,
    rootMotionSpeedMps: 1.4,
    noteZh: "原地循环动作，前进由播放层按 1.4 米/秒合成。",
    noteEn: "In-place loop; forward motion is synthesized at 1.4 m/s by the player.",
    sha256: "82ea179d366d49a2a1bb7cc06b53ef7f3b54e21288dee0dc67ed01a1f7de9c46"
  },
  {
    id: "run",
    nameZh: "跑步",
    nameEn: "Run (Sprint_Loop)",
    kind: "loop",
    status: "ready",
    durationSeconds: 0.667,
    sourceClipName: "Sprint_Loop",
    glbUrl: runGlbUrl,
    rootMotionSpeedMps: 3.6,
    noteZh: "源包里没有字面叫 Run 的动作，用最快的 Sprint_Loop 循环；前进按 3.6 米/秒合成。",
    noteEn: "No literal Run clip in the pack; uses the fastest Sprint_Loop. Forward motion at 3.6 m/s.",
    sha256: "b8f1def4614174fcb157b72928101656b7c823faec61ec9f244765577fa6b39c"
  },
  {
    id: "jump",
    nameZh: "跳跃",
    nameEn: "Jump",
    kind: "oneshot",
    status: "ready",
    durationSeconds: 2.5,
    sourceClipName: "Jump_Loop",
    glbUrl: jumpGlbUrl,
    rootMotionSpeedMps: 0,
    noteZh: "起跳—腾空—落地一段式动作，播一次后回到静态姿势。",
    noteEn: "Take-off, air, landing as one shot; returns to the static pose afterwards.",
    sha256: "3ec11baa780046800d3e21a52a2b6acbd440396c8d4ce672c0618585999c7e4e"
  },
  {
    id: "sit",
    nameZh: "坐下",
    nameEn: "Sit",
    kind: "loop",
    status: "ready",
    durationSeconds: 1.667,
    sourceClipName: "Sitting_Idle_Loop",
    glbUrl: sitGlbUrl,
    rootMotionSpeedMps: 0,
    noteZh: "坐姿待机循环（由站到坐的过渡 Sitting_Enter 未拆出，播此预设直接进入坐姿）。",
    noteEn: "Seated idle loop (the stand-to-sit transition was not bundled; the preset starts seated).",
    sha256: "8ba42478a7c9994478d568785ff52d7ae9946b619fb6630fc603aaee4d6cf8a4"
  },
  {
    id: "crouch",
    nameZh: "蹲下",
    nameEn: "Crouch",
    kind: "loop",
    status: "ready",
    durationSeconds: 2.933,
    sourceClipName: "Crouch_Idle_Loop",
    glbUrl: crouchGlbUrl,
    rootMotionSpeedMps: 0,
    sha256: "dfe08a4455619a3e53759b44826bd5b246d77e7f8389d2e12906fd1da17b3780"
  },
  {
    id: "wave",
    nameZh: "挥手",
    nameEn: "Wave",
    kind: "pose",
    status: "pose-only",
    durationSeconds: null,
    sourceClipName: null,
    glbUrl: null,
    rootMotionSpeedMps: 0,
    noteZh: "静态姿势，非循环动作：Quaternius 免费包里没有挥手动作，先用 rig.ts 的静态挥手姿势呈现。",
    noteEn: "Static pose, not a looping motion: the free Quaternius pack has no wave clip, so the static wave pose from rig.ts is used."
  },
  {
    id: "point",
    nameZh: "指向",
    nameEn: "Point",
    kind: "pose",
    status: "pose-only",
    durationSeconds: null,
    sourceClipName: null,
    glbUrl: null,
    rootMotionSpeedMps: 0,
    noteZh: "静态姿势，非循环动作：Quaternius 免费包里没有指向动作，先用 rig.ts 的静态指向姿势呈现。",
    noteEn: "Static pose, not a looping motion: the free Quaternius pack has no point clip, so the static point pose from rig.ts is used."
  },
  {
    id: "nod",
    nameZh: "点头",
    nameEn: "Nod",
    kind: "loop",
    status: "ready",
    durationSeconds: 2.5,
    sourceClipName: "Yes",
    glbUrl: nodGlbUrl,
    rootMotionSpeedMps: 0,
    noteZh: "源动作为 UAL2 的 Yes（点头肯定）。",
    noteEn: "Source clip is UAL2's Yes (nodding).",
    sha256: "821cde6538a05f0a6900ffd35706dfbd7023de0621ae4f47115e5e0487e6b415"
  },
  {
    id: "celebrate",
    nameZh: "庆祝",
    nameEn: "Celebrate",
    kind: "unavailable",
    status: "not-bundled",
    durationSeconds: null,
    sourceClipName: null,
    glbUrl: null,
    rootMotionSpeedMps: 0,
    noteZh: "动作文件尚未接入：Quaternius 免费包里没有庆祝动作。可导入自有 FBX/GLB，或去 KinemIQ Studio 免费导出。",
    noteEn: "Motion file not bundled yet: the free Quaternius pack has no celebrate clip. Import your own FBX/GLB, or export one free from KinemIQ Studio."
  }
];

/** 10 个预设的元数据（供面板渲染列表与状态用；clip 本身不在这里，在 motionPlayer 里按需加载）。 */
export function getMotionPresets(): readonly MotionPresetMeta[] {
  return MOTION_PRESETS;
}

export function getMotionPreset(presetId: string): MotionPresetMeta | undefined {
  return MOTION_PRESETS.find((preset) => preset.id === presetId);
}
