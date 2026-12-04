import type { ReactElement } from "react";
import type {
  DirectorCameraData,
  DirectorStoryboardFrame
} from "../../../../../shared/types";
import { useI18n } from "../../../lib/i18n";
import { IconButton } from "../../ui/icon-button";
import { TooltipAnchor } from "../../ui/tooltip";

/**
 * 分镜带（StoryboardStrip.tsx）：挂在 DirectorDesk 底部时间轴控制条（42px）内。
 *
 * 联动（借 OpenShotDesigner 思路，自研）：分镜帧 = 机位截图记录。
 * 点缩略图跳回对应机位视角（切机位视角 + 设为活动机位，走 store 的
 * selectCamera）；机位参数被改后 store.updateCamera 已同步更新该机位
 * 全部引用帧的参数快照并打上待重拍标记，这里只负责展示标记与重拍入口。
 * 帧数上限沿用 store 的 48 帧（MAX_STORYBOARD_FRAMES），这里不改。
 * 机位已被删的帧：跳回与重拍都禁用，显示“该机位已被删除”，不做假跳转。
 */

interface StoryboardStripProps {
  frames: DirectorStoryboardFrame[];
  cameras: DirectorCameraData[];
  activeCameraId: string | null;
  /** 正在重拍的帧 id（重拍是异步截图，期间禁用该帧的重拍按钮并显示 loading）。 */
  retakingFrameId: string | null;
  onSelectFrame: (frame: DirectorStoryboardFrame) => void;
  onDeleteFrame: (frameId: string) => void;
  onRetakeFrame: (frame: DirectorStoryboardFrame) => void;
}

export function StoryboardStrip({
  frames,
  cameras,
  activeCameraId,
  retakingFrameId,
  onSelectFrame,
  onDeleteFrame,
  onRetakeFrame
}: StoryboardStripProps): ReactElement | null {
  const { t } = useI18n();
  if (frames.length === 0) return null;

  return (
    <div
      role="list"
      aria-label={t("directorDesk.storyboardCount", { count: frames.length })}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        flex: 1,
        minWidth: 0,
        height: "100%",
        overflowX: "auto",
        overflowY: "hidden"
      }}
    >
      {frames.map((frame, index) => {
        const camera = cameras.find((item) => item.id === frame.cameraId);
        const cameraName = camera?.name ?? t("directorDesk.storyboardCameraMissing");
        const isActiveCamera = frame.cameraId === activeCameraId;
        const isRetaking = retakingFrameId === frame.id;
        return (
          <div
            key={frame.id}
            role="listitem"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              flexShrink: 0,
              height: 34,
              padding: "2px 4px 2px 2px",
              border: "1px solid",
              borderColor: isActiveCamera
                ? "var(--color-primary)"
                : "var(--color-border-divider)",
              borderRadius: 4,
              background: "var(--color-background-surface)"
            }}
          >
            <TooltipAnchor
              label={t("directorDesk.storyboardJumpToCamera", {
                cameraName,
                index: index + 1
              })}
            >
              <button
                type="button"
                disabled={!camera}
                aria-label={t("directorDesk.storyboardJumpToCamera", {
                  cameraName,
                  index: index + 1
                })}
                onClick={() => onSelectFrame(frame)}
                style={{
                  position: "relative",
                  width: 52,
                  height: 30,
                  flexShrink: 0,
                  padding: 0,
                  border: 0,
                  borderRadius: 2,
                  overflow: "hidden",
                  background: "var(--color-background-sunken)",
                  cursor: camera ? "pointer" : "not-allowed"
                }}
              >
                <img
                  src={frame.thumbnail}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
                {frame.staleThumbnail && (
                  <span
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      padding: "0 3px",
                      fontSize: 9,
                      lineHeight: "14px",
                      color: "var(--color-warning)",
                      background: "var(--color-warning-subtle)"
                    }}
                  >
                    {t("directorDesk.storyboardStale")}
                  </span>
                )}
              </button>
            </TooltipAnchor>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                minWidth: 0,
                width: 64
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  lineHeight: "14px",
                  color: "var(--color-text)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis"
                }}
                title={cameraName}
              >
                {cameraName}
              </span>
              <span
                style={{
                  fontSize: 10,
                  lineHeight: "13px",
                  color: frame.staleThumbnail
                    ? "var(--color-warning)"
                    : "var(--color-text-subtle)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis"
                }}
              >
                #{index + 1}
                {frame.staleThumbnail ? ` · ${t("directorDesk.storyboardStale")}` : ""}
              </span>
            </div>
            <TooltipAnchor label={t("directorDesk.storyboardRetake")}>
              <IconButton
                icon="arrow-rotate-cw"
                size="sm"
                filled={false}
                loading={isRetaking}
                disabled={!camera || isRetaking}
                aria-label={t("directorDesk.storyboardRetake")}
                onClick={() => onRetakeFrame(frame)}
              />
            </TooltipAnchor>
            <TooltipAnchor label={t("directorDesk.storyboardDeleteFrame")}>
              <IconButton
                icon="trash"
                size="sm"
                filled={false}
                disabled={isRetaking}
                aria-label={t("directorDesk.storyboardDeleteFrame")}
                onClick={() => onDeleteFrame(frame.id)}
              />
            </TooltipAnchor>
          </div>
        );
      })}
    </div>
  );
}
