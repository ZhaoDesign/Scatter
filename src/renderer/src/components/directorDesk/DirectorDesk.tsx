import { useEffect, useRef, useState, type ReactElement } from "react";
import type { DirectorSceneData, DirectorStoryboardFrame } from "../../../../shared/types";
import { useI18n } from "../../lib/i18n";
import {
  downloadDirectorScene,
  readDirectorSceneFile,
  useDirectorDeskStore,
  type DirectorAspectRatio,
  type DirectorTransformMode,
  type DirectorViewMode
} from "../../lib/directorDeskStore";
import { Button } from "../ui/button";
import { IconButton } from "../ui/icon-button";
import { Segmented, SegmentedItem } from "../ui/segmented";
import { TooltipAnchor } from "../ui/tooltip";
import { ThreeViewport, type DirectorViewportHandle } from "./ThreeViewport";
import {
  checkDirectorScene,
  formatDirectorCheckIssue,
  type DirectorCheckIssue
} from "./directorChecks";
import { InspectorPanel } from "./panels/InspectorPanel";
import { ObjectsPanel } from "./panels/ObjectsPanel";
import { StoryboardStrip } from "./panels/StoryboardStrip";

/**
 * 3D 导演台外壳（DirectorDesk.tsx）：全屏浮层，覆盖整个应用窗口。
 * 布局按小云雀数值：左轨 48px、左面板 273px、右面板 240px、底部时间轴控制条 42px。
 * 左右面板由 panels/ObjectsPanel.tsx（角色/机位/道具列表与群演阵列）与
 * panels/InspectorPanel.tsx（属性编辑、动作选择、全景背景）实现。
 * 集成（在 App.tsx 里挂载本组件）由协调员最后做，本文件不碰 App.tsx。
 */

interface DirectorDeskProps {
  nodeId: string;
  initialScene?: DirectorSceneData;
  onClose: () => void;
}

const TRANSFORM_MODES: Array<{ mode: DirectorTransformMode; icon: string; labelKey: "directorDesk.transformTranslate" | "directorDesk.transformRotate" | "directorDesk.transformScale" }> = [
  { mode: "translate", icon: "click", labelKey: "directorDesk.transformTranslate" },
  { mode: "rotate", icon: "arrow-rotate-cw", labelKey: "directorDesk.transformRotate" },
  { mode: "scale", icon: "expand-md", labelKey: "directorDesk.transformScale" }
];

const ASPECT_RATIOS: DirectorAspectRatio[] = ["16:9", "9:16", "1:1"];

export function DirectorDesk({ nodeId, initialScene, onClose }: DirectorDeskProps): ReactElement {
  const { t } = useI18n();
  const viewportRef = useRef<DirectorViewportHandle | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** 最近一次手动数值检查的结果；null 表示尚未检查（检查不每帧自动跑）。 */
  const [checkIssues, setCheckIssues] = useState<DirectorCheckIssue[] | null>(null);
  /** 正在重拍的分镜帧 id（异步截图期间禁用该帧的重拍按钮）。 */
  const [retakingFrameId, setRetakingFrameId] = useState<string | null>(null);

  const scene = useDirectorDeskStore((state) => state.scene);
  const selectedObjectId = useDirectorDeskStore((state) => state.selectedObjectId);
  const viewMode = useDirectorDeskStore((state) => state.viewMode);
  const aspectRatio = useDirectorDeskStore((state) => state.aspectRatio);
  const ruleOfThirds = useDirectorDeskStore((state) => state.ruleOfThirds);
  const transformMode = useDirectorDeskStore((state) => state.transformMode);
  const openDirectorDesk = useDirectorDeskStore((state) => state.openDirectorDesk);
  const closeDirectorDesk = useDirectorDeskStore((state) => state.closeDirectorDesk);
  const setScene = useDirectorDeskStore((state) => state.setScene);
  const setSceneLive = useDirectorDeskStore((state) => state.setSceneLive);
  const selectObject = useDirectorDeskStore((state) => state.selectObject);
  const setViewMode = useDirectorDeskStore((state) => state.setViewMode);
  const setAspectRatio = useDirectorDeskStore((state) => state.setAspectRatio);
  const toggleRuleOfThirds = useDirectorDeskStore((state) => state.toggleRuleOfThirds);
  const setTransformMode = useDirectorDeskStore((state) => state.setTransformMode);
  const addCharacter = useDirectorDeskStore((state) => state.addCharacter);
  const addProp = useDirectorDeskStore((state) => state.addProp);
  const addCamera = useDirectorDeskStore((state) => state.addCamera);
  const deleteSelectedObject = useDirectorDeskStore((state) => state.deleteSelectedObject);
  const addStoryboardFrame = useDirectorDeskStore((state) => state.addStoryboardFrame);
  const deleteStoryboardFrame = useDirectorDeskStore((state) => state.deleteStoryboardFrame);
  const retakeStoryboardFrame = useDirectorDeskStore((state) => state.retakeStoryboardFrame);
  const selectCamera = useDirectorDeskStore((state) => state.selectCamera);

  const initialSceneRef = useRef(initialScene);
  useEffect(() => {
    openDirectorDesk(nodeId, initialSceneRef.current);
    return () => {
      closeDirectorDesk();
    };
  }, [nodeId, openDirectorDesk, closeDirectorDesk]);

  if (!scene) return <></>;

  const handleCapture = async (): Promise<void> => {
    setNotice(null);
    const thumbnail = await viewportRef.current?.captureScreenshot();
    if (!thumbnail) {
      setNotice(t("directorDesk.captureFailed"));
      return;
    }
    try {
      addStoryboardFrame(thumbnail);
    } catch (error) {
      if (error instanceof Error && error.message === "storyboard-thumbnail-too-large") {
        setNotice(t("directorDesk.thumbnailTooLarge"));
      } else if (error instanceof Error && error.message === "storyboard-full") {
        setNotice(t("directorDesk.storyboardFull"));
      } else if (error instanceof Error && error.message === "storyboard-no-active-camera") {
        setNotice(t("directorDesk.noActiveCamera"));
      } else {
        setNotice(t("directorDesk.captureFailed"));
      }
    }
  };

  const handleRunChecks = (): void => {
    if (!scene) return;
    setNotice(null);
    // 手动触发的布景前数值检查（悬空/穿插/间距/构图，见 directorChecks.ts）。
    setCheckIssues(checkDirectorScene(scene, aspectRatio));
  };

  const handleSelectStoryboardFrame = (frame: DirectorStoryboardFrame): void => {
    setNotice(null);
    if (!scene.cameras.some((camera) => camera.id === frame.cameraId)) {
      setNotice(t("directorDesk.storyboardCameraMissing"));
      return;
    }
    // 跳回对应机位视角：切机位视角 + 设为活动机位（走 store.selectCamera）。
    selectCamera(frame.cameraId);
  };

  const handleRetakeStoryboardFrame = async (frame: DirectorStoryboardFrame): Promise<void> => {
    setNotice(null);
    if (!scene.cameras.some((camera) => camera.id === frame.cameraId)) {
      setNotice(t("directorDesk.storyboardCameraMissing"));
      return;
    }
    setRetakingFrameId(frame.id);
    try {
      // 先切到该机位视角再拍，等一拍让视图切换提交，否则截到的还是旧视角。
      selectCamera(frame.cameraId);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 120);
      });
      const thumbnail = await viewportRef.current?.captureScreenshot();
      if (!thumbnail) {
        setNotice(t("directorDesk.captureFailed"));
        return;
      }
      try {
        retakeStoryboardFrame(frame.id, thumbnail);
      } catch (error) {
        if (error instanceof Error && error.message === "storyboard-thumbnail-too-large") {
          setNotice(t("directorDesk.thumbnailTooLarge"));
        } else if (error instanceof Error && error.message === "storyboard-frame-missing") {
          setNotice(t("directorDesk.storyboardFrameMissing"));
        } else if (error instanceof Error && error.message === "storyboard-no-camera") {
          setNotice(t("directorDesk.storyboardCameraMissing"));
        } else {
          setNotice(t("directorDesk.captureFailed"));
        }
      }
    } finally {
      setRetakingFrameId(null);
    }
  };

  const handleImportFile = async (file: File): Promise<void> => {
    setNotice(null);
    try {
      const imported = await readDirectorSceneFile(file);
      setScene(imported);
    } catch (error) {
      if (error instanceof Error && error.message === "invalid-json") {
        setNotice(t("directorDesk.importInvalidJson"));
      } else {
        setNotice(t("directorDesk.importInvalidScene"));
      }
    }
  };

  const panelHeadingStyle = {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--color-text)",
    margin: 0
  } as const;

  return (
    <div
      role="dialog"
      aria-label={t("directorDesk.title")}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-background)",
        color: "var(--color-text)"
      }}
    >
      {/* 顶部栏 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          height: 48,
          padding: "0 12px",
          borderBottom: "1px solid var(--color-border-divider)",
          background: "var(--color-background-surface)",
          flexShrink: 0
        }}
      >
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: 0, whiteSpace: "nowrap" }}>
          {t("directorDesk.title")}
        </h2>
        <Segmented>
          <SegmentedItem
            icon="desktop"
            label={t("directorDesk.viewDirector")}
            selected={viewMode === "director"}
            onClick={() => setViewMode("director" as DirectorViewMode)}
          />
          <SegmentedItem
            icon="camera, photo"
            label={t("directorDesk.viewCamera")}
            selected={viewMode === "camera"}
            onClick={() => setViewMode("camera" as DirectorViewMode)}
          />
        </Segmented>
        <Segmented>
          {ASPECT_RATIOS.map((ratio) => (
            <SegmentedItem
              key={ratio}
              label={ratio}
              selected={aspectRatio === ratio}
              onClick={() => setAspectRatio(ratio)}
            />
          ))}
        </Segmented>
        <Button
          size="sm"
          variant={ruleOfThirds ? "primary" : "secondary"}
          onClick={toggleRuleOfThirds}
          aria-pressed={ruleOfThirds}
        >
          {t("directorDesk.ruleOfThirds")}
        </Button>
        <Button size="sm" onClick={handleRunChecks}>
          {t("directorDesk.checkScene")}
        </Button>
        <div style={{ flex: 1 }} />
        <Button size="sm" onClick={() => downloadDirectorScene(scene)}>
          {t("directorDesk.exportScene")}
        </Button>
        <Button size="sm" onClick={() => importInputRef.current?.click()}>
          {t("directorDesk.importScene")}
        </Button>
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void handleImportFile(file);
          }}
        />
        <TooltipAnchor label={t("directorDesk.close")}>
          <IconButton icon="x" aria-label={t("directorDesk.close")} onClick={onClose} />
        </TooltipAnchor>
      </div>

      {notice && (
        <div
          role="alert"
          style={{
            padding: "8px 12px",
            fontSize: 12,
            color: "var(--color-negative)",
            background: "var(--color-negative-subtle)",
            borderBottom: "1px solid var(--color-border-divider)",
            flexShrink: 0
          }}
        >
          {notice}
        </div>
      )}

      {/* 数值检查结果清单（手动触发）：点一条即选中对应对象，同步视口高亮。 */}
      {checkIssues !== null && (
        <div
          role="status"
          style={{
            maxHeight: 160,
            overflowY: "auto",
            borderBottom: "1px solid var(--color-border-divider)",
            background: "var(--color-background-surface)",
            flexShrink: 0
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "6px 12px",
              position: "sticky",
              top: 0,
              background: "var(--color-background-surface)"
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--color-text)" }}>
              {checkIssues.length === 0
                ? t("directorDesk.checkPassed")
                : t("directorDesk.checkIssuesFound", { count: checkIssues.length })}
            </span>
            <div style={{ flex: 1 }} />
            <TooltipAnchor label={t("directorDesk.checkCloseResults")}>
              <IconButton
                icon="x"
                size="sm"
                filled={false}
                aria-label={t("directorDesk.checkCloseResults")}
                onClick={() => setCheckIssues(null)}
              />
            </TooltipAnchor>
          </div>
          {checkIssues.map((issue) => (
            <button
              key={issue.id}
              type="button"
              onClick={() => selectObject(issue.objectId)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                width: "100%",
                padding: "4px 12px",
                border: 0,
                borderTop: "1px solid var(--color-border-divider)",
                background: "transparent",
                color: "var(--color-text)",
                fontSize: 12,
                textAlign: "left",
                cursor: "pointer"
              }}
            >
              <span
                style={{
                  flexShrink: 0,
                  padding: "0 6px",
                  borderRadius: 999,
                  fontSize: 11,
                  lineHeight: "18px",
                  color:
                    issue.severity === "error"
                      ? "var(--color-negative)"
                      : "var(--color-warning)",
                  background:
                    issue.severity === "error"
                      ? "var(--color-negative-subtle)"
                      : "var(--color-warning-subtle)"
                }}
              >
                {issue.severity === "error"
                  ? t("directorDesk.checkSeverityError")
                  : t("directorDesk.checkSeverityWarning")}
              </span>
              <span>{formatDirectorCheckIssue(issue, t)}</span>
            </button>
          ))}
        </div>
      )}

      {/* 主体：左轨 48px + 左面板 273px + 视口 + 右面板 240px */}
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <div
          style={{
            width: 48,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 8,
            padding: "12px 0",
            borderRight: "1px solid var(--color-border-divider)",
            background: "var(--color-background-surface)"
          }}
        >
          {TRANSFORM_MODES.map(({ mode, icon, labelKey }) => (
            <TooltipAnchor key={mode} label={t(labelKey)}>
              <IconButton
                icon={icon}
                filled={transformMode === mode}
                aria-label={t(labelKey)}
                aria-pressed={transformMode === mode}
                onClick={() => setTransformMode(mode)}
              />
            </TooltipAnchor>
          ))}
        </div>

        <div
          style={{
            width: 273,
            flexShrink: 0,
            padding: 12,
            borderRight: "1px solid var(--color-border-divider)",
            background: "var(--color-background-surface)",
            overflowY: "auto"
          }}
        >
          <h3 style={panelHeadingStyle}>{t("directorDesk.objectsPanelTitle")}</h3>
          <ObjectsPanel />
        </div>

        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <ThreeViewport
            ref={viewportRef}
            scene={scene}
            selectedObjectId={selectedObjectId}
            viewMode={viewMode}
            aspectRatio={aspectRatio}
            ruleOfThirds={ruleOfThirds}
            transformMode={transformMode}
            onSelect={selectObject}
            onSceneChange={(next, live) => {
              if (live) setSceneLive(next);
              else setScene(next);
            }}
            onAddCharacter={() => addCharacter()}
            onAddProp={(geometry) => addProp(geometry)}
            onAddCamera={() => addCamera()}
            onDeleteSelected={() => deleteSelectedObject()}
          />
        </div>

        <div
          style={{
            width: 240,
            flexShrink: 0,
            padding: 12,
            borderLeft: "1px solid var(--color-border-divider)",
            background: "var(--color-background-surface)",
            overflowY: "auto"
          }}
        >
          <h3 style={panelHeadingStyle}>{t("directorDesk.inspectorPanelTitle")}</h3>
          <InspectorPanel />
        </div>
      </div>

      {/* 底部时间轴控制条 42px */}
      <div
        style={{
          height: 42,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "0 12px",
          borderTop: "1px solid var(--color-border-divider)",
          background: "var(--color-background-surface)"
        }}
      >
        <Button size="sm" variant="primary" onClick={() => void handleCapture()}>
          {t("directorDesk.captureStoryboard")}
        </Button>
        <span style={{ fontSize: 12, color: "var(--color-text-subtle)", whiteSpace: "nowrap" }}>
          {t("directorDesk.storyboardCount", { count: scene.storyboardFrames.length })}
        </span>
        <StoryboardStrip
          frames={scene.storyboardFrames}
          cameras={scene.cameras}
          activeCameraId={scene.activeCameraId}
          retakingFrameId={retakingFrameId}
          onSelectFrame={handleSelectStoryboardFrame}
          onDeleteFrame={deleteStoryboardFrame}
          onRetakeFrame={(frame) => void handleRetakeStoryboardFrame(frame)}
        />
      </div>
    </div>
  );
}
