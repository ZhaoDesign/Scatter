import { useEffect, useState, type CSSProperties, type ReactElement } from "react";
import type {
  DirectorBodyType,
  DirectorPosePresetId
} from "../../../../../shared/types";
import { useI18n } from "../../../lib/i18n";
import type { TranslationKey } from "../../../lib/translations";
import {
  CROWD_COUNT_MAX,
  CROWD_COUNT_MIN,
  useDirectorDeskStore,
  type CrowdFormation
} from "../../../lib/directorDeskStore";
import { Button } from "../../ui/button";
import { IconButton } from "../../ui/icon-button";
import { Switch } from "../../ui/switch";
import { getMotionState, stopMotion } from "../motionPlayer";
import { POSE_PRESETS } from "../rig";
import { inputStyle } from "./fields";

/**
 * 左面板（panels/ObjectsPanel.tsx，宽 273px）：角色 / 机位 / 道具三组列表 + 群演阵列。
 * 点选即选中（同步视口高亮）；机位点选还会设为活动机位并切到机位视角。
 */

const BODY_TYPES: DirectorBodyType[] = [
  "mannequin",
  "female",
  "broad",
  "muscular",
  "slim",
  "teen",
  "child",
  "chibi"
];

const BODY_TYPE_LABEL_KEYS: Record<DirectorBodyType, TranslationKey> = {
  mannequin: "directorDesk.bodyMannequin",
  female: "directorDesk.bodyFemale",
  broad: "directorDesk.bodyBroad",
  muscular: "directorDesk.bodyMuscular",
  slim: "directorDesk.bodySlim",
  teen: "directorDesk.bodyTeen",
  child: "directorDesk.bodyChild",
  chibi: "directorDesk.bodyChibi"
};

const POSE_IDS = Object.keys(POSE_PRESETS) as DirectorPosePresetId[];
const POSE_LABEL_KEYS: Record<DirectorPosePresetId, TranslationKey> = {
  stand: "directorDesk.poseStand",
  walk: "directorDesk.poseWalk",
  sit: "directorDesk.poseSit",
  crouch: "directorDesk.poseCrouch",
  wave: "directorDesk.poseWave",
  point: "directorDesk.posePoint"
};

const groupHeadingStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: "var(--color-text)",
  margin: "16px 0 6px"
};

const metaStyle: CSSProperties = {
  fontSize: 11,
  color: "var(--color-text-subtle)",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis"
};

function rowStyle(selected: boolean, crowdMate: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 8px",
    borderRadius: 6,
    cursor: "pointer",
    background: selected
      ? "var(--color-background-input-hover)"
      : crowdMate
        ? "var(--color-background-input)"
        : "transparent"
  };
}

export function ObjectsPanel(): ReactElement {
  const { t } = useI18n();
  const scene = useDirectorDeskStore((state) => state.scene);
  const selectedObjectId = useDirectorDeskStore((state) => state.selectedObjectId);
  const selectObject = useDirectorDeskStore((state) => state.selectObject);
  const addCharacter = useDirectorDeskStore((state) => state.addCharacter);
  const addProp = useDirectorDeskStore((state) => state.addProp);
  const addCamera = useDirectorDeskStore((state) => state.addCamera);
  const deleteObject = useDirectorDeskStore((state) => state.deleteObject);
  const renameObject = useDirectorDeskStore((state) => state.renameObject);
  const selectCamera = useDirectorDeskStore((state) => state.selectCamera);
  const setCharacterPose = useDirectorDeskStore((state) => state.setCharacterPose);
  const updateCharacter = useDirectorDeskStore((state) => state.updateCharacter);
  const addCrowd = useDirectorDeskStore((state) => state.addCrowd);
  const dissolveCrowd = useDirectorDeskStore((state) => state.dissolveCrowd);
  const setCrowdMoveTogether = useDirectorDeskStore((state) => state.setCrowdMoveTogether);

  const [newBodyType, setNewBodyType] = useState<DirectorBodyType>("mannequin");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState("");
  const [crowdCount, setCrowdCount] = useState(6);
  const [crowdSpacing, setCrowdSpacing] = useState(1.2);
  const [crowdFormation, setCrowdFormation] = useState<CrowdFormation>("row");
  // 列表里的“播放中”状态：播放态只存在 motionPlayer 运行时，600ms 轮询一次。
  const [playingIds, setPlayingIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!scene) return;
    const refresh = (): void => {
      const next = new Set<string>();
      for (const character of scene.characters) {
        if (getMotionState(character.id)) next.add(character.id);
      }
      setPlayingIds(next);
    };
    refresh();
    const timer = window.setInterval(refresh, 600);
    return () => window.clearInterval(timer);
  }, [scene]);

  if (!scene) return <></>;

  const selectedCharacter = scene.characters.find(
    (character) => character.id === selectedObjectId
  );
  const selectedCrowdId = selectedCharacter?.crowdId ?? null;

  const commitRename = (id: string): void => {
    if (renamingValue.trim()) renameObject(id, renamingValue);
    setRenamingId(null);
  };

  const applyPose = (characterId: string, pose: DirectorPosePresetId): void => {
    stopMotion(characterId);
    setCharacterPose(characterId, pose);
    updateCharacter(characterId, { activeMotionId: null });
  };

  const renderRowActions = (id: string): ReactElement => (
    <>
      <Button
        size="sm"
        onClick={(event) => {
          event.stopPropagation();
          const current =
            scene.characters.find((item) => item.id === id)?.name ??
            scene.cameras.find((item) => item.id === id)?.name ??
            scene.props.find((item) => item.id === id)?.name ??
            "";
          setRenamingValue(current);
          setRenamingId(id);
        }}
      >
        {t("directorDesk.rename")}
      </Button>
      <IconButton
        icon="x"
        size="sm"
        filled={false}
        aria-label={t("directorDesk.delete")}
        onClick={(event) => {
          event.stopPropagation();
          deleteObject(id);
        }}
      />
    </>
  );

  const renderRenameInput = (id: string): ReactElement => (
    <input
      autoFocus
      style={{ ...inputStyle, flex: 1, minWidth: 0 }}
      value={renamingValue}
      onChange={(event) => setRenamingValue(event.target.value)}
      onBlur={() => commitRename(id)}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") setRenamingId(null);
      }}
      onClick={(event) => event.stopPropagation()}
    />
  );

  return (
    <div>
      {/* 角色组 */}
      <h3 style={{ ...groupHeadingStyle, marginTop: 0 }}>{t("directorDesk.objectsCharacters")}</h3>
      {scene.characters.map((character) => {
        const selected = character.id === selectedObjectId;
        const crowdMate =
          selectedCrowdId !== null && character.crowdId === selectedCrowdId && !selected;
        return (
          <div
            key={character.id}
            style={rowStyle(selected, crowdMate)}
            onClick={() => selectObject(character.id)}
            title={character.name}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              {renamingId === character.id ? (
                renderRenameInput(character.id)
              ) : (
                <>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: selected ? 600 : 400,
                      color: "var(--color-text)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis"
                    }}
                  >
                    {character.name}
                    {character.crowdId ? ` · ${t("directorDesk.crowdMember")}` : ""}
                  </div>
                  <div style={metaStyle}>
                    {t(BODY_TYPE_LABEL_KEYS[character.bodyType])}
                    {" · "}
                    {playingIds.has(character.id)
                      ? t("directorDesk.motionPlaying")
                      : t(POSE_LABEL_KEYS[character.pose])}
                  </div>
                </>
              )}
            </div>
            {renamingId !== character.id && renderRowActions(character.id)}
          </div>
        );
      })}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <select
          aria-label={t("directorDesk.inspectorBodyType")}
          style={{ ...inputStyle, flex: 1, minWidth: 0 }}
          value={newBodyType}
          onChange={(event) => setNewBodyType(event.target.value as DirectorBodyType)}
        >
          {BODY_TYPES.map((bodyType) => (
            <option key={bodyType} value={bodyType}>
              {t(BODY_TYPE_LABEL_KEYS[bodyType])}
            </option>
          ))}
        </select>
        <Button size="sm" variant="primary" onClick={() => addCharacter(newBodyType)}>
          {t("directorDesk.addCharacter")}
        </Button>
      </div>

      {/* 选中角色的 6 个静态姿势一键应用 */}
      {selectedCharacter && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {POSE_IDS.map((pose) => (
            <Button
              key={pose}
              size="sm"
              variant={selectedCharacter.pose === pose ? "primary" : "secondary"}
              onClick={() => applyPose(selectedCharacter.id, pose)}
            >
              {t(POSE_LABEL_KEYS[pose])}
            </Button>
          ))}
        </div>
      )}

      {/* 群演阵列 */}
      <h3 style={groupHeadingStyle}>{t("directorDesk.crowdTitle")}</h3>
      <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={metaStyle}>{t("directorDesk.crowdCount")}</div>
          <input
            type="number"
            aria-label={t("directorDesk.crowdCount")}
            style={inputStyle}
            value={crowdCount}
            min={CROWD_COUNT_MIN}
            max={CROWD_COUNT_MAX}
            step={1}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10);
              if (Number.isFinite(parsed)) setCrowdCount(parsed);
            }}
          />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={metaStyle}>{t("directorDesk.crowdSpacing")}</div>
          <input
            type="number"
            aria-label={t("directorDesk.crowdSpacing")}
            style={inputStyle}
            value={crowdSpacing}
            min={0.5}
            max={5}
            step={0.1}
            onChange={(event) => {
              const parsed = Number.parseFloat(event.target.value);
              if (Number.isFinite(parsed)) setCrowdSpacing(parsed);
            }}
          />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={metaStyle}>{t("directorDesk.crowdFormation")}</div>
          <select
            aria-label={t("directorDesk.crowdFormation")}
            style={inputStyle}
            value={crowdFormation}
            onChange={(event) => setCrowdFormation(event.target.value as CrowdFormation)}
          >
            <option value="row">{t("directorDesk.crowdFormationRow")}</option>
            <option value="grid">{t("directorDesk.crowdFormationGrid")}</option>
          </select>
        </div>
      </div>
      <div style={{ marginTop: 8 }}>
        <Button
          size="sm"
          variant="primary"
          onClick={() => addCrowd(crowdCount, crowdSpacing, crowdFormation, newBodyType)}
        >
          {t("directorDesk.crowdAdd")}
        </Button>
      </div>
      <div style={{ marginTop: 8 }}>
        <Switch
          checked={scene.crowdMoveTogether ?? false}
          onCheckedChange={setCrowdMoveTogether}
          label={t("directorDesk.crowdMoveTogether")}
        />
        <p style={{ fontSize: 11, color: "var(--color-text-subtle)", margin: "4px 0 0" }}>
          {t("directorDesk.crowdMoveTogetherHint")}
        </p>
      </div>
      {selectedCrowdId && (
        <div style={{ marginTop: 8 }}>
          <Button size="sm" variant="danger" onClick={() => dissolveCrowd(selectedCrowdId)}>
            {t("directorDesk.crowdDissolve")}
          </Button>
        </div>
      )}

      {/* 机位组 */}
      <h3 style={groupHeadingStyle}>{t("directorDesk.objectsCameras")}</h3>
      {scene.cameras.map((camera) => {
        const selected = camera.id === selectedObjectId;
        const active = camera.id === scene.activeCameraId;
        return (
          <div
            key={camera.id}
            style={rowStyle(selected, false)}
            onClick={() => selectCamera(camera.id)}
            title={camera.name}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              {renamingId === camera.id ? (
                renderRenameInput(camera.id)
              ) : (
                <>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: selected ? 600 : 400,
                      color: "var(--color-text)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis"
                    }}
                  >
                    {camera.name}
                  </div>
                  <div style={metaStyle}>
                    {active ? t("directorDesk.activeCamera") : `FOV ${camera.fov}`}
                  </div>
                </>
              )}
            </div>
            {renamingId !== camera.id && renderRowActions(camera.id)}
          </div>
        );
      })}
      <div style={{ marginTop: 8 }}>
        <Button size="sm" variant="primary" onClick={() => addCamera()}>
          {t("directorDesk.addCamera")}
        </Button>
      </div>

      {/* 道具组 */}
      <h3 style={groupHeadingStyle}>{t("directorDesk.objectsProps")}</h3>
      {scene.props.map((prop) => {
        const selected = prop.id === selectedObjectId;
        return (
          <div
            key={prop.id}
            style={rowStyle(selected, false)}
            onClick={() => selectObject(prop.id)}
            title={prop.name}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              {renamingId === prop.id ? (
                renderRenameInput(prop.id)
              ) : (
                <>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: selected ? 600 : 400,
                      color: "var(--color-text)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis"
                    }}
                  >
                    {prop.name}
                  </div>
                  <div style={metaStyle}>
                    {prop.geometry === "box"
                      ? t("directorDesk.addBox")
                      : prop.geometry === "sphere"
                        ? t("directorDesk.addSphere")
                        : prop.geometry === "cylinder"
                          ? t("directorDesk.addCylinder")
                          : (prop.modelFileName ?? prop.geometry)}
                  </div>
                </>
              )}
            </div>
            {renamingId !== prop.id && renderRowActions(prop.id)}
          </div>
        );
      })}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        <Button size="sm" onClick={() => addProp("box")}>
          {t("directorDesk.addBox")}
        </Button>
        <Button size="sm" onClick={() => addProp("sphere")}>
          {t("directorDesk.addSphere")}
        </Button>
        <Button size="sm" onClick={() => addProp("cylinder")}>
          {t("directorDesk.addCylinder")}
        </Button>
      </div>
    </div>
  );
}
