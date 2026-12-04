import { BODY_TYPE_SCALES } from "./rig";
import type { Translate } from "../../lib/translations";
import type {
  DirectorCameraData,
  DirectorCharacterData,
  DirectorPosePresetId,
  DirectorPropData,
  DirectorSceneData,
  DirectorVector3
} from "../../../../shared/types";

/**
 * 布景前数值检查（directorChecks.ts，纯函数、可单测）。
 *
 * 思路借 topview-3d-builder（渲染前先算一遍数值：悬空、穿插、间距、构图），
 * 实现是自研的，不含 topview 代码（它是 Python CLI，也未调用它）。
 * 手动触发，不每帧跑：DirectorDesk 顶部栏“检查布景”按钮调用
 * `checkDirectorScene`，结果以清单形式展示。
 *
 * 近似说明（全部规则都是近似，不做网格级精确检测）：
 * - 悬空：只看角色 position.y。脚底高度按 rig.ts 的骨架推算——髋高 0.95m、
 *   脚底盒下沿在骨架局部坐标约 0.015m 处（见 FOOT_BOTTOM_OFFSET_M），
 *   再乘体型身高倍数与 scale.y。坐/蹲姿势髋部下沉量已 baked 在 rig 内部
 *   （脚仍贴地），所以不另按姿势修正脚底高度。旋转/逐关节覆盖角不计入。
 * - 穿插：轴对齐包围盒（AABB）重叠，不做旋转后的 OBB、不做网格相交。
 *   角色盒按体型肩宽/身高估算（半宽 0.30m × 肩宽倍数 × scale.x，
 *   半深 0.22m × scale.z，全高 1.7m × 身高倍数 × scale.y，坐/蹲按
 *   POSE_HEIGHT_FACTOR 折高）；道具盒按几何体标称尺寸（box/sphere 1m、
 *   cylinder 直径 1m、高 1m，imported 归一化最大边 1.5m、底部贴地）。
 *   旋转过的对象仍按未旋转的盒子算，可能多报或漏报。
 * - 间距：两个角色包围盒中心的三维直线距离（不是地面投影距离）。
 * - 构图：视锥近似为无限锥——只判角色包围盒中心点是否落在
 *   tan(横/纵半角) 的矩形锥内，不判 near/far 平面、不计镜头畸变、
 *   不计角色体积（贴边半出画的角色以中心点为准，可能判为框内）。
 *   横半角由纵 FOV 与画幅比推算（tanH = tan(fov/2) × aspect）。
 * 不可见对象（visible === false）不参与任何规则。
 */

export type DirectorCheckSeverity = "error" | "warning";
export type DirectorCheckKind = "floating" | "overlap" | "spacing" | "framing";

export interface DirectorCheckIssue {
  /** 稳定 id：`${kind}:${objectId}:${relatedObjectId ?? ""}:${cameraId ?? ""}`。 */
  id: string;
  kind: DirectorCheckKind;
  severity: DirectorCheckSeverity;
  objectId: string;
  objectName: string;
  relatedObjectId?: string;
  relatedObjectName?: string;
  cameraId?: string;
  cameraName?: string;
  /**
   * 数值（米，构图除外是画面外超出比）：
   * floating 为脚底高度（>0 悬空、<0 陷入）；overlap 为三轴最小重叠深度；
   * spacing 为两角色中心距离；framing 为 max(|tanX|/tanH, |tanY|/tanV)。
   */
  value?: number;
}

/** 脚底盒下沿在骨架局部坐标的高度（米，见 rig.ts：脚盒中心 -0.03、半高 0.025）。 */
export const FOOT_BOTTOM_OFFSET_M = 0.015;
/** 标准体型站立全高（米，见 rig.ts：髋高 0.95m，全高约 1.7m）。 */
export const BASE_CHARACTER_HEIGHT_M = 1.7;
/** 悬空容差（米）：脚底与地面偏差绝对值 ≤ 该值不报。 */
export const FLOAT_TOLERANCE_M = 0.02;
/** 角色最小间距（米）：两角色中心距离小于该值报“过近”。 */
export const MIN_CHARACTER_SPACING_M = 0.4;
/** 角色包围盒半宽（米，肩骨 0.28m + 手臂胶囊半径，取整 0.30m）。 */
export const CHARACTER_HALF_WIDTH_M = 0.3;
/** 角色包围盒半深（米）。 */
export const CHARACTER_HALF_DEPTH_M = 0.22;
/** 导入模型归一化后的最大边（米，见 ThreeViewport.tsx 的 ImportedModel）。 */
export const IMPORTED_PROP_MAX_EDGE_M = 1.5;
/** 包围盒重叠判定的最小深度（米），小于该值视为刚好相接、不报穿插。 */
export const OVERLAP_EPSILON_M = 0.001;

/** 坐/蹲姿势的包围盒高度折算（髋部下沉后头顶高度，见 rig.ts 的 POSE_PRESETS）。 */
const POSE_HEIGHT_FACTOR: Partial<Record<DirectorPosePresetId, number>> = {
  sit: 0.75,
  crouch: 0.82
};

export type DirectorCheckAspectRatio = "16:9" | "9:16" | "1:1";

const ASPECT_RATIOS: Record<DirectorCheckAspectRatio, number> = {
  "16:9": 16 / 9,
  "9:16": 9 / 16,
  "1:1": 1
};

interface BoundingBox {
  min: DirectorVector3;
  max: DirectorVector3;
}

function characterHeight(character: DirectorCharacterData): number {
  const bodyScale = BODY_TYPE_SCALES[character.bodyType];
  return (
    BASE_CHARACTER_HEIGHT_M *
    bodyScale.height *
    character.scale[1] *
    (POSE_HEIGHT_FACTOR[character.pose] ?? 1)
  );
}

function characterCenter(character: DirectorCharacterData): DirectorVector3 {
  return [
    character.position[0],
    character.position[1] + characterHeight(character) / 2,
    character.position[2]
  ];
}

/** 角色脚底的世界高度（米，地面为 y=0）。 */
export function characterFootBottom(character: DirectorCharacterData): number {
  const bodyScale = BODY_TYPE_SCALES[character.bodyType];
  return character.position[1] + FOOT_BOTTOM_OFFSET_M * bodyScale.height * character.scale[1];
}

function characterBox(character: DirectorCharacterData): BoundingBox {
  const bodyScale = BODY_TYPE_SCALES[character.bodyType];
  const halfWidth = CHARACTER_HALF_WIDTH_M * bodyScale.shoulderWidth * character.scale[0];
  const halfDepth = CHARACTER_HALF_DEPTH_M * character.scale[2];
  const height = characterHeight(character);
  return {
    min: [
      character.position[0] - halfWidth,
      character.position[1],
      character.position[2] - halfDepth
    ],
    max: [
      character.position[0] + halfWidth,
      character.position[1] + height,
      character.position[2] + halfDepth
    ]
  };
}

function propBox(prop: DirectorPropData): BoundingBox {
  const [x, y, z] = prop.position;
  const [sx, sy, sz] = prop.scale;
  if (prop.geometry === "imported") {
    // 归一化模型：最大边 1.5m、底部贴地（见 ThreeViewport.tsx 的 ImportedModel）。
    const half = IMPORTED_PROP_MAX_EDGE_M / 2;
    return {
      min: [x - half * sx, y, z - half * sz],
      max: [x + half * sx, y + IMPORTED_PROP_MAX_EDGE_M * sy, z + half * sz]
    };
  }
  if (prop.geometry === "cylinder") {
    return {
      min: [x - 0.5 * sx, y - 0.5 * sy, z - 0.5 * sz],
      max: [x + 0.5 * sx, y + 0.5 * sy, z + 0.5 * sz]
    };
  }
  // box / sphere：标称 1m（球半径 0.5m），中心在 position。
  return {
    min: [x - 0.5 * sx, y - 0.5 * sy, z - 0.5 * sz],
    max: [x + 0.5 * sx, y + 0.5 * sy, z + 0.5 * sz]
  };
}

/** 两 AABB 在三轴的最小重叠深度；任一轴不重叠返回 null。 */
function aabbOverlap(a: BoundingBox, b: BoundingBox): number | null {
  let minOverlap = Number.POSITIVE_INFINITY;
  for (let axis = 0 as const; axis < 3; axis += 1) {
    const overlap = Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]);
    if (overlap <= OVERLAP_EPSILON_M) return null;
    minOverlap = Math.min(minOverlap, overlap);
  }
  return minOverlap;
}

function distance3(a: DirectorVector3, b: DirectorVector3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function sub(a: DirectorVector3, b: DirectorVector3): DirectorVector3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: DirectorVector3, b: DirectorVector3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: DirectorVector3, b: DirectorVector3): DirectorVector3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function length(v: DirectorVector3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function normalize(v: DirectorVector3): DirectorVector3 | null {
  const len = length(v);
  if (len < 1e-9) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * 对场景跑一遍数值检查，返回问题清单（按规则顺序：悬空 → 穿插 → 间距 → 构图）。
 * 纯函数：不读 store、不碰 DOM、不写状态。
 */
export function checkDirectorScene(
  scene: DirectorSceneData,
  aspectRatio: DirectorCheckAspectRatio = "16:9"
): DirectorCheckIssue[] {
  const issues: DirectorCheckIssue[] = [];
  const characters = scene.characters.filter((character) => character.visible !== false);
  const props = scene.props.filter((prop) => prop.visible !== false);
  const cameras = scene.cameras.filter((camera) => camera.visible !== false);

  // 1. 悬空：脚底离地（高于地面或陷入地面都报，容差 2cm）。
  for (const character of characters) {
    const footBottom = characterFootBottom(character);
    if (footBottom > FLOAT_TOLERANCE_M || footBottom < -FLOAT_TOLERANCE_M) {
      issues.push({
        id: `floating:${character.id}::`,
        kind: "floating",
        severity: "error",
        objectId: character.id,
        objectName: character.name,
        value: footBottom
      });
    }
  }

  // 2. 穿插：角色与角色、角色与道具的包围盒重叠。
  const boxes = new Map<string, BoundingBox>();
  for (const character of characters) boxes.set(character.id, characterBox(character));
  for (const prop of props) boxes.set(prop.id, propBox(prop));
  const checkPair = (
    firstId: string,
    firstName: string,
    secondId: string,
    secondName: string
  ): void => {
    const first = boxes.get(firstId);
    const second = boxes.get(secondId);
    if (!first || !second) return;
    const overlap = aabbOverlap(first, second);
    if (overlap === null) return;
    issues.push({
      id: `overlap:${firstId}:${secondId}:`,
      kind: "overlap",
      severity: "error",
      objectId: firstId,
      objectName: firstName,
      relatedObjectId: secondId,
      relatedObjectName: secondName,
      value: overlap
    });
  };
  for (let i = 0; i < characters.length; i += 1) {
    for (let j = i + 1; j < characters.length; j += 1) {
      checkPair(characters[i].id, characters[i].name, characters[j].id, characters[j].name);
    }
    for (const prop of props) {
      checkPair(characters[i].id, characters[i].name, prop.id, prop.name);
    }
  }

  // 3. 间距：两个角色中心距离小于 0.4 米报“过近”。
  for (let i = 0; i < characters.length; i += 1) {
    for (let j = i + 1; j < characters.length; j += 1) {
      const first = characters[i];
      const second = characters[j];
      const distance = distance3(characterCenter(first), characterCenter(second));
      if (distance < MIN_CHARACTER_SPACING_M) {
        issues.push({
          id: `spacing:${first.id}:${second.id}:`,
          kind: "spacing",
          severity: "warning",
          objectId: first.id,
          objectName: first.name,
          relatedObjectId: second.id,
          relatedObjectName: second.name,
          value: distance
        });
      }
    }
  }

  // 4. 构图：每个机位、每个角色是否在取景框内（视锥近似，见文件头）。
  const aspect = ASPECT_RATIOS[aspectRatio];
  for (const camera of cameras) {
    const forward = normalize(sub(camera.target, camera.position));
    if (!forward) continue;
    if (!(camera.fov > 0 && camera.fov < 180)) continue;
    const halfTanV = Math.tan(((camera.fov / 2) * Math.PI) / 180);
    const halfTanH = halfTanV * aspect;
    let right = cross(forward, [0, 1, 0]);
    if (length(right) < 1e-6) right = [1, 0, 0];
    const rightNorm = normalize(right);
    if (!rightNorm) continue;
    const up = cross(rightNorm, forward);
    for (const character of characters) {
      const toCenter = sub(characterCenter(character), camera.position);
      const along = dot(toCenter, forward);
      if (along <= 0) {
        issues.push({
          id: `framing:${character.id}::${camera.id}`,
          kind: "framing",
          severity: "warning",
          objectId: character.id,
          objectName: character.name,
          cameraId: camera.id,
          cameraName: camera.name
        });
        continue;
      }
      const tanX = dot(toCenter, rightNorm) / along;
      const tanY = dot(toCenter, up) / along;
      if (Math.abs(tanX) > halfTanH || Math.abs(tanY) > halfTanV) {
        issues.push({
          id: `framing:${character.id}::${camera.id}`,
          kind: "framing",
          severity: "warning",
          objectId: character.id,
          objectName: character.name,
          cameraId: camera.id,
          cameraName: camera.name,
          value: Math.max(Math.abs(tanX) / halfTanH, Math.abs(tanY) / halfTanV)
        });
      }
    }
  }

  return issues;
}

/** 把一条检查结果格式化为展示用的说明文字（文案走 translations.ts）。 */
export function formatDirectorCheckIssue(issue: DirectorCheckIssue, t: Translate): string {
  const value = issue.value === undefined ? "" : Math.abs(issue.value).toFixed(2);
  switch (issue.kind) {
    case "floating":
      return (issue.value ?? 0) >= 0
        ? t("directorDesk.checkFloatingAbove", { name: issue.objectName, value })
        : t("directorDesk.checkFloatingBelow", { name: issue.objectName, value });
    case "overlap":
      return t("directorDesk.checkOverlap", {
        name: issue.objectName,
        relatedName: issue.relatedObjectName ?? "",
        value
      });
    case "spacing":
      return t("directorDesk.checkSpacing", {
        name: issue.objectName,
        relatedName: issue.relatedObjectName ?? "",
        value
      });
    case "framing":
      return t("directorDesk.checkFraming", {
        name: issue.objectName,
        cameraName: issue.cameraName ?? ""
      });
  }
}
