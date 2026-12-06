import { useEffect, useRef, useState, type ReactElement } from "react";
import type { DirectorBodyType, DirectorPosePresetId } from "../../../../../shared/types";
import { useI18n } from "../../../lib/i18n";
import type { TranslationKey } from "../../../lib/translations";
import {
  PanoramaImportError,
  processPanoramaFile,
  useDirectorDeskStore,
  type DirectorAspectRatio
} from "../../../lib/directorDeskStore";
import { Button } from "../../ui/button";
import {
  applyMotionPreset,
  freezeMotionFrame,
  getMotionState,
  getMotionPresets,
  resumeMotion,
  stopMotion
} from "../motionPlayer";
import { getMotionPreset } from "../motionPresets";
import { POSE_PRESETS } from "../rig";
import { NumberField, SelectField, TextField, Vector3Input } from "./fields";

/**
 * 右面板（panels/InspectorPanel.tsx，宽 240px）：选中对象的属性编辑 + 全景背景。
 * 全部是真实生效的输入；未选中时显示提示文字，不留空。
 * 全景背景区常驻在面板底部，与选中态无关。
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

const ASPECT_RATIOS: DirectorAspectRatio[] = ["16:9", "9:16", "1:1"];

const sectionStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: "var(--color-text)",
  margin: "0 0 8px"
} as const;

const hintStyle = {
  fontSize: 12,
  color: "var(--color-text-subtle)",
  margin: "0 0 8px",
  lineHeight: 1.5
} as const;

const errorStyle = {
  fontSize: 12,
  color: "var(--color-negative)",
  margin: "8px 0 0",
  lineHeight: 1.5
} as const;

export function InspectorPanel(): ReactElement {
  const { t, language } = useI18n();
  const scene = useDirectorDeskStore((state) => state.scene);
  const selectedObjectId = useDirectorDeskStore((state) => state.selectedObjectId);
  const aspectRatio = useDirectorDeskStore((state) => state.aspectRatio);
  const setAspectRatio = useDirectorDeskStore((state) => state.setAspectRatio);
  const setViewMode = useDirectorDeskStore((state) => state.setViewMode);
  const renameObject = useDirectorDeskStore((state) => state.renameObject);
  const updateCharacter = useDirectorDeskStore((state) => state.updateCharacter);
  const updateCamera = useDirectorDeskStore((state) => state.updateCamera);
  const updateProp = useDirectorDeskStore((state) => state.updateProp);
  const setCharacterPose = useDirectorDeskStore((state) => state.setCharacterPose);
  const setActiveCamera = useDirectorDeskStore((state) => state.setActiveCamera);
  const setPanorama = useDirectorDeskStore((state) => state.setPanorama);

  const panoramaInputRef = useRef<HTMLInputElement | null>(null);
  const [panoramaError, setPanoramaError] = useState<string | null>(null);
  const [panoramaBusy, setPanoramaBusy] = useState(false);

  // 动作播放态（motionPlayer 运行时态，500ms 轮询；无播放时为 null）。
  const [playingPresetId, setPlayingPresetId] = useState<string | null>(null);
  const [motionFrozen, setMotionFrozen] = useState(false);
  const [motionNote, setMotionNote] = useState<string | null>(null);
  const [motionError, setMotionError] = useState<string | null>(null);

  const selectedCharacter = scene?.characters.find(
    (character) => character.id === selectedObjectId
  );
  const selectedCamera = scene?.cameras.find((camera) => camera.id === selectedObjectId);
  const selectedProp = scene?.props.find((prop) => prop.id === selectedObjectId);

  const refreshMotion = (): void => {
    if (!selectedCharacter) {
      setPlayingPresetId(null);
      setMotionFrozen(false);
      return;
    }
    const state = getMotionState(selectedCharacter.id);
    setPlayingPresetId(state?.clipRef.presetId ?? null);
    setMotionFrozen(state?.mode === "frozen");
  };

  useEffect(() => {
    refreshMotion();
    if (!selectedCharacter) return;
    const timer = window.setInterval(refreshMotion, 500);
    return () => window.clearInterval(timer);
    // 选中对象变化时重建轮询；refreshMotion 读最新的 selectedCharacter。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedObjectId, scene?.characters.length]);

  // 切换选中角色时清掉上一个角色的动作提示。
  useEffect(() => {
    setMotionNote(null);
    setMotionError(null);
  }, [selectedObjectId]);

  if (!scene) return <></>;

  const presets = getMotionPresets();
  const motionOptions = [
    { value: "", label: t("directorDesk.motionNone") },
    ...presets.map((preset) => {
      const name = language === "zh" ? preset.nameZh : preset.nameEn;
      // 状态直接标在选项上：Wave/Point 是静态姿势，Celebrate 动作文件尚未接入。
      const suffix =
        preset.status === "pose-only"
          ? `（${t("directorDesk.motionPoseOnly")}）`
          : preset.status === "not-bundled"
            ? `（${t("directorDesk.motionNotBundled")}）`
            : "";
      return { value: preset.id, label: `${name}${suffix}` };
    })
  ];

  const handlePoseSelect = (pose: DirectorPosePresetId): void => {
    if (!selectedCharacter) return;
    stopMotion(selectedCharacter.id);
    setCharacterPose(selectedCharacter.id, pose);
    updateCharacter(selectedCharacter.id, { activeMotionId: null });
    setMotionNote(null);
    refreshMotion();
  };

  const handleMotionSelect = async (presetId: string): Promise<void> => {
    if (!selectedCharacter) return;
    setMotionNote(null);
    setMotionError(null);
    if (!presetId) {
      stopMotion(selectedCharacter.id);
      updateCharacter(selectedCharacter.id, { activeMotionId: null });
      refreshMotion();
      return;
    }
    const preset = getMotionPreset(presetId);
    if (!preset) return;
    if (preset.status === "not-bundled") {
      // Celebrate：没有动作文件，不调播放层、不写 activeMotionId，只显示指引。
      setMotionNote(
        `${t("directorDesk.motionNotBundled")}：${language === "zh" ? preset.noteZh : preset.noteEn}`
      );
      refreshMotion();
      return;
    }
    try {
      const result = await applyMotionPreset(selectedCharacter.id, presetId);
      if (result.status === "pose") {
        // Wave / Point：静态姿势，非循环动作；同时写进角色 pose 数据以便持久化。
        setCharacterPose(selectedCharacter.id, presetId as DirectorPosePresetId);
        updateCharacter(selectedCharacter.id, { activeMotionId: null });
        setMotionNote(t("directorDesk.motionPoseOnly"));
      } else {
        updateCharacter(selectedCharacter.id, { activeMotionId: `motion-preset-${presetId}` });
        const note = language === "zh" ? preset.noteZh : preset.noteEn;
        if (note) setMotionNote(note);
      }
    } catch {
      setMotionError(t("directorDesk.motionApplyFailed"));
    }
    refreshMotion();
  };

  const handleFreeze = (): void => {
    if (!selectedCharacter) return;
    const state = getMotionState(selectedCharacter.id);
    if (state && freezeMotionFrame(selectedCharacter.id, state.timeSeconds)) refreshMotion();
  };

  const handlePanoramaFile = async (file: File): Promise<void> => {
    setPanoramaError(null);
    setPanoramaBusy(true);
    try {
      const processed = await processPanoramaFile(file);
      setPanorama(processed.image, processed.fileName, processed.width, processed.height);
    } catch (error) {
      if (error instanceof PanoramaImportError) {
        if (error.code === "panorama-bad-ratio") {
          setPanoramaError(
            t("directorDesk.panoramaBadRatio", {
              ratio: (error.ratio ?? 0).toFixed(2)
            })
          );
        } else if (error.code === "panorama-not-image") {
          setPanoramaError(t("directorDesk.panoramaNotImage"));
        } else {
          setPanoramaError(t("directorDesk.panoramaLoadFailed"));
        }
      } else {
        setPanoramaError(t("directorDesk.panoramaLoadFailed"));
      }
    } finally {
      setPanoramaBusy(false);
    }
  };

  const playingPreset = playingPresetId ? getMotionPreset(playingPresetId) : undefined;

  return (
    <div>
      {selectedCharacter ? (
        <div>
          <h3 style={sectionStyle}>{t("directorDesk.objectsCharacters")}</h3>
          <TextField
            label={t("directorDesk.inspectorName")}
            value={selectedCharacter.name}
            onCommit={(name) => renameObject(selectedCharacter.id, name)}
          />
          <SelectField
            label={t("directorDesk.inspectorBodyType")}
            value={selectedCharacter.bodyType}
            onChange={(value) => {
              // 体型改后视口按 bodyType 重建 rig：先停掉正在播的动作（mixer 绑在旧 rig 上）。
              stopMotion(selectedCharacter.id);
              updateCharacter(selectedCharacter.id, {
                bodyType: value as DirectorBodyType,
                activeMotionId: null
              });
            }}
            options={BODY_TYPES.map((bodyType) => ({
              value: bodyType,
              label: t(BODY_TYPE_LABEL_KEYS[bodyType])
            }))}
          />
          <Vector3Input
            label={t("directorDesk.inspectorPosition")}
            value={selectedCharacter.position}
            onChange={(position) => updateCharacter(selectedCharacter.id, { position })}
          />
          <Vector3Input
            label={t("directorDesk.inspectorRotation")}
            value={selectedCharacter.rotation}
            degrees
            onChange={(rotation) => updateCharacter(selectedCharacter.id, { rotation })}
          />
          <Vector3Input
            label={t("directorDesk.inspectorScale")}
            value={selectedCharacter.scale}
            min={0.01}
            onChange={(scale) => updateCharacter(selectedCharacter.id, { scale })}
          />
          <SelectField
            label={t("directorDesk.inspectorPose")}
            value={selectedCharacter.pose}
            onChange={(value) => handlePoseSelect(value as DirectorPosePresetId)}
            options={POSE_IDS.map((pose) => ({
              value: pose,
              label: t(POSE_LABEL_KEYS[pose])
            }))}
          />
          <SelectField
            label={t("directorDesk.inspectorMotion")}
            value={playingPresetId ?? ""}
            onChange={(value) => void handleMotionSelect(value)}
            options={motionOptions}
          />
          {playingPreset && (
            <p style={hintStyle}>
              {t("directorDesk.motionPlaying")}：
              {language === "zh" ? playingPreset.nameZh : playingPreset.nameEn}
              {motionFrozen ? `（${t("directorDesk.motionFrozen")}）` : ""}
            </p>
          )}
          {playingPresetId && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  if (!selectedCharacter) return;
                  stopMotion(selectedCharacter.id);
                  updateCharacter(selectedCharacter.id, { activeMotionId: null });
                  refreshMotion();
                }}
              >
                {t("directorDesk.motionStop")}
              </Button>
              {motionFrozen ? (
                <Button
                  size="sm"
                  onClick={() => {
                    if (!selectedCharacter) return;
                    resumeMotion(selectedCharacter.id);
                    refreshMotion();
                  }}
                >
                  {t("directorDesk.motionResume")}
                </Button>
              ) : (
                <Button size="sm" onClick={handleFreeze}>
                  {t("directorDesk.motionFreeze")}
                </Button>
              )}
            </div>
          )}
          {motionNote && <p style={hintStyle}>{motionNote}</p>}
          {motionError && <p style={errorStyle}>{motionError}</p>}
        </div>
      ) : selectedCamera ? (
        <div>
          <h3 style={sectionStyle}>{t("directorDesk.objectsCameras")}</h3>
          <TextField
            label={t("directorDesk.inspectorName")}
            value={selectedCamera.name}
            onCommit={(name) => renameObject(selectedCamera.id, name)}
          />
          <Vector3Input
            label={t("directorDesk.inspectorPosition")}
            value={selectedCamera.position}
            onChange={(position) => updateCamera(selectedCamera.id, { position })}
          />
          <Vector3Input
            label={t("directorDesk.inspectorTarget")}
            value={selectedCamera.target}
            onChange={(target) => updateCamera(selectedCamera.id, { target })}
          />
          <NumberField
            label={t("directorDesk.inspectorFov")}
            value={selectedCamera.fov}
            min={10}
            max={120}
            step={1}
            onChange={(fov) => updateCamera(selectedCamera.id, { fov })}
          />
          <SelectField
            label={t("directorDesk.inspectorAspectRatio")}
            value={aspectRatio}
            onChange={(value) => setAspectRatio(value as DirectorAspectRatio)}
            options={ASPECT_RATIOS.map((ratio) => ({ value: ratio, label: ratio }))}
          />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Button
              size="sm"
              variant={scene.activeCameraId === selectedCamera.id ? "primary" : "secondary"}
              onClick={() => setActiveCamera(selectedCamera.id)}
            >
              {t("directorDesk.setActiveCamera")}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setActiveCamera(selectedCamera.id);
                setViewMode("camera");
              }}
            >
              {t("directorDesk.switchToCameraView")}
            </Button>
          </div>
        </div>
      ) : selectedProp ? (
        <div>
          <h3 style={sectionStyle}>{t("directorDesk.objectsProps")}</h3>
          <TextField
            label={t("directorDesk.inspectorName")}
            value={selectedProp.name}
            onCommit={(name) => renameObject(selectedProp.id, name)}
          />
          <Vector3Input
            label={t("directorDesk.inspectorPosition")}
            value={selectedProp.position}
            onChange={(position) => updateProp(selectedProp.id, { position })}
          />
          <Vector3Input
            label={t("directorDesk.inspectorRotation")}
            value={selectedProp.rotation}
            degrees
            onChange={(rotation) => updateProp(selectedProp.id, { rotation })}
          />
          <Vector3Input
            label={t("directorDesk.inspectorScale")}
            value={selectedProp.scale}
            min={0.01}
            onChange={(scale) => updateProp(selectedProp.id, { scale })}
          />
          {selectedProp.modelFileName && (
            <p style={hintStyle}>{selectedProp.modelFileName}</p>
          )}
        </div>
      ) : (
        <p style={hintStyle}>{t("directorDesk.noSelection")}</p>
      )}

      {/* 全景背景（常驻，与选中态无关） */}
      <div
        style={{
          borderTop: "1px solid var(--color-border-divider)",
          marginTop: 12,
          paddingTop: 12
        }}
      >
        <h3 style={sectionStyle}>{t("directorDesk.panoramaTitle")}</h3>
        {scene.panoramaImage ? (
          <p style={hintStyle}>
            {scene.panoramaWidth && scene.panoramaHeight
              ? t("directorDesk.panoramaCurrent", {
                  name: scene.panoramaFileName ?? "",
                  width: scene.panoramaWidth,
                  height: scene.panoramaHeight
                })
              : (scene.panoramaFileName ?? "")}
          </p>
        ) : (
          <p style={hintStyle}>{t("directorDesk.panoramaNone")}</p>
        )}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Button
            size="sm"
            disabled={panoramaBusy}
            onClick={() => panoramaInputRef.current?.click()}
          >
            {t("directorDesk.panoramaImport")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={!scene.panoramaImage || panoramaBusy}
            onClick={() => {
              setPanorama(null);
              setPanoramaError(null);
            }}
          >
            {t("directorDesk.panoramaRemove")}
          </Button>
        </div>
        <input
          ref={panoramaInputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void handlePanoramaFile(file);
          }}
        />
        {panoramaError && <p style={errorStyle}>{panoramaError}</p>}
      </div>
    </div>
  );
}
