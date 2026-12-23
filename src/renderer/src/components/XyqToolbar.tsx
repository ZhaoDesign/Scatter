import { useEffect, useState } from "react";
import type { ReactElement, RefObject } from "react";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import type { WorkflowNodeKind } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import type { TranslationKey } from "../lib/translations";
import { shortcuts } from "../lib/shortcuts";
import { DropdownMenu, DropdownMenuItem } from "./ui/dropdown-menu";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";
import { TooltipAnchor } from "./ui/tooltip";
import { CanvasTutorialDialog } from "./CanvasTutorialDialog";

/**
 * Xiaoyunque-style bottom toolbar + add-node panel.
 *
 * All tool behaviour is reused from Scatter as-is (canvasTool, fitCanvas,
 * undo/redo, viewport zoom); this component only renders the new UI.
 * The add-panel open state lives here so App.tsx does not need new state:
 * the "+" in the main toolbar and the "+/x" in the bottom-centre add bar
 * share it.
 */

export interface XyqToolbarLabels {
  selectTool: string;
  resetCanvas: string;
  zoom: string;
  toolbox: string;
  tutorial: string;
  shortcuts: string;
  hideEdges: string;
  arrangeCanvas: string;
  roleSceneVisibility: string;
  minimap: string;
  snapToGrid: string;
  touchpadMode: string;
  mouseMode: string;
}

export interface XyqToolbarProps {
  canvasTool: "select" | "pan" | "section";
  spacePanActive: boolean;
  onSelectTool: () => void;
  onResetCanvas: () => void;
  zoomPercent: number;
  zoomPercentLabelRef: RefObject<HTMLSpanElement | null>;
  viewportZoom: number;
  onZoomChange: (value: number) => void;
  onAddNode: (kind: WorkflowNodeKind) => void;
  onAddCanvasAsset: (category: "role" | "scene") => void;
  /** workflowNodeMenuOptions from App.tsx (already without media-reference). */
  nodeMenuOptions: Array<[WorkflowNodeKind, string]>;
  onOpenToolbox: () => void;
  hideEdges: boolean;
  onToggleHideEdges: () => void;
  onArrangeCanvas: () => void;
  showRoleScene: boolean;
  onToggleRoleScene: () => void;
  showMinimap: boolean;
  onToggleMinimap: () => void;
  snapToGrid: boolean;
  onToggleSnapToGrid: () => void;
  touchpadMode: boolean;
  onSetTouchpadMode: (enabled: boolean) => void;
  onOpenShortcuts: () => void;
  labels: XyqToolbarLabels;
}

// Zoom range matches the ReactFlow minZoom={0.2} / maxZoom={2} in App.tsx.
const XYQ_ZOOM_OPTIONS = [
  { label: "25%", value: 0.25 },
  { label: "50%", value: 0.5 },
  { label: "75%", value: 0.75 },
  { label: "100%", value: 1 },
  { label: "125%", value: 1.25 },
  { label: "150%", value: 1.5 },
  { label: "200%", value: 2 }
];

interface XyqNewNodeOption {
  kind?: WorkflowNodeKind;
  assetCategory?: "role" | "scene";
  icon: string;
  labelKey: TranslationKey;
  subtitleKey?: TranslationKey;
}

const XYQ_NEW_NODE_OPTIONS: XyqNewNodeOption[] = [
  { assetCategory: "role", icon: "xyq-role", labelKey: "canvas.roleAssetNode", subtitleKey: "canvas.roleAssetNodeDescription" },
  { assetCategory: "scene", icon: "xyq-scene", labelKey: "canvas.sceneAssetNode" },
  { kind: "director-desk", icon: "xyq-3d", labelKey: "workflow.directorDeskNode" },
  { kind: "text-note", icon: "xyq-text", labelKey: "workflow.textNoteNode" },
  { kind: "image-generation", icon: "xyq-image", labelKey: "workflow.imageGenerationNode" },
  { kind: "video-generation", icon: "xyq-video", labelKey: "workflow.videoGenerationNode" },
  { kind: "audio-generation", icon: "xyq-audio", labelKey: "workflow.audioGenerationNode" },
  { kind: "multitrack-editor", icon: "xyq-multitrack", labelKey: "workflow.multitrackEditorNode" }
];

export function XyqToolbar({
  canvasTool,
  spacePanActive,
  onSelectTool,
  onResetCanvas,
  zoomPercent,
  zoomPercentLabelRef,
  viewportZoom,
  onZoomChange,
  onAddNode,
  onAddCanvasAsset,
  nodeMenuOptions,
  onOpenToolbox,
  hideEdges,
  onToggleHideEdges,
  onArrangeCanvas,
  showRoleScene,
  onToggleRoleScene,
  showMinimap,
  onToggleMinimap,
  snapToGrid,
  onToggleSnapToGrid,
  touchpadMode,
  onSetTouchpadMode,
  onOpenShortcuts,
  labels
}: XyqToolbarProps): ReactElement {
  const { t } = useI18n();
  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);

  useEffect(() => {
    if (!addPanelOpen) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setAddPanelOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [addPanelOpen]);

  const selectActive = canvasTool === "select" && !spacePanActive;
  const toggleAddPanel = (): void => setAddPanelOpen((open) => !open);
  const createNode = (option: XyqNewNodeOption): void => {
    if (option.assetCategory) onAddCanvasAsset(option.assetCategory);
    else if (option.kind) onAddNode(option.kind);
    setAddPanelOpen(false);
  };

  return (
    <>
      {addPanelOpen ? (
        <button
          type="button"
          className="xyq-add-panel-backdrop"
          aria-label="关闭添加节点面板"
          onClick={() => setAddPanelOpen(false)}
        />
      ) : null}
      <div className="xyq-toolbar-root">
        <div className="xyq-toolbar" role="toolbar" aria-label="画布工具栏">
          <TooltipAnchor label={labels.resetCanvas}>
            <IconButton className="xyq-toolbar-button" filled={false} icon="xyq-reset" size="lg" iconSize={20} aria-label={labels.resetCanvas} onClick={onResetCanvas} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.hideEdges}>
            <IconButton className={`xyq-toolbar-button ${hideEdges ? "is-selected" : ""}`} filled={false} icon="xyq-hide-edges" size="lg" iconSize={20} aria-label={labels.hideEdges} aria-pressed={hideEdges} onClick={onToggleHideEdges} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.arrangeCanvas}>
            <IconButton className="xyq-toolbar-button" filled={false} icon="xyq-arrange" size="lg" iconSize={20} aria-label={labels.arrangeCanvas} onClick={onArrangeCanvas} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.roleSceneVisibility}>
            <IconButton className={`xyq-toolbar-button ${showRoleScene ? "is-selected" : ""}`} filled={false} icon="xyq-role-scene" size="lg" iconSize={20} aria-label={labels.roleSceneVisibility} aria-pressed={showRoleScene} onClick={onToggleRoleScene} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.minimap}>
            <IconButton className={`xyq-toolbar-button ${showMinimap ? "is-selected" : ""}`} filled={false} icon="xyq-minimap" size="lg" iconSize={20} aria-label={labels.minimap} aria-pressed={showMinimap} onClick={onToggleMinimap} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.snapToGrid}>
            <IconButton className={`xyq-toolbar-button ${snapToGrid ? "is-selected" : ""}`} filled={false} icon="xyq-snap-grid" size="lg" iconSize={20} aria-label={labels.snapToGrid} aria-pressed={snapToGrid} onClick={onToggleSnapToGrid} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.touchpadMode}>
            <IconButton className={`xyq-toolbar-button ${touchpadMode ? "is-selected" : ""}`} filled={false} icon="xyq-touchpad" size="lg" iconSize={20} aria-label={labels.touchpadMode} aria-pressed={touchpadMode} onClick={() => onSetTouchpadMode(true)} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.mouseMode}>
            <IconButton className={`xyq-toolbar-button ${!touchpadMode ? "is-selected" : ""}`} filled={false} icon="xyq-mouse" size="lg" iconSize={20} aria-label={labels.mouseMode} aria-pressed={!touchpadMode} onClick={() => onSetTouchpadMode(false)} />
          </TooltipAnchor>
          <TooltipAnchor label={labels.zoom}>
            <RadixDropdownMenu.Root>
              <RadixDropdownMenu.Trigger asChild>
                <button className="xyq-zoom-trigger" type="button" aria-label={labels.zoom}>
                  <span ref={zoomPercentLabelRef}>{zoomPercent}%</span>
                  <Icon name="xyq-chevron-down" size={12} />
                </button>
              </RadixDropdownMenu.Trigger>
              <RadixDropdownMenu.Portal>
                <RadixDropdownMenu.Content className="canvas-zoom-popover" side="top" sideOffset={8} align="end">
                  <DropdownMenu className="canvas-zoom-menu" role="menu">
                    {XYQ_ZOOM_OPTIONS.map((option) => (
                      <RadixDropdownMenu.Item key={option.value} asChild>
                        <DropdownMenuItem
                          label={option.label}
                          selected={Math.abs(viewportZoom - option.value) < 0.01}
                          role="menuitemradio"
                          aria-checked={Math.abs(viewportZoom - option.value) < 0.01}
                          onClick={() => onZoomChange(option.value)}
                        />
                      </RadixDropdownMenu.Item>
                    ))}
                  </DropdownMenu>
                </RadixDropdownMenu.Content>
              </RadixDropdownMenu.Portal>
            </RadixDropdownMenu.Root>
          </TooltipAnchor>
        </div>

        <div className="xyq-add-bar" role="toolbar" aria-label="添加节点">
          <TooltipAnchor label={addPanelOpen ? "关闭添加节点面板" : "添加节点"}>
            <button
              type="button"
              className="xyq-add-toggle"
              aria-label={addPanelOpen ? "关闭添加节点面板" : "添加节点"}
              aria-expanded={addPanelOpen}
              onClick={toggleAddPanel}
            >
              <span className={`xyq-add-toggle-icon ${addPanelOpen ? "is-open" : ""}`} aria-hidden="true">
                <Icon name="xyq-add" size={16} />
              </span>
            </button>
          </TooltipAnchor>
          <TooltipAnchor label={labels.toolbox}>
            <IconButton
              className="xyq-toolbar-button xyq-toolbox-button"
              filled={false}
              icon="xyq-toolbox"
              size="lg"
              iconSize={20}
              aria-label={labels.toolbox}
              onClick={() => {
                setAddPanelOpen(false);
                onOpenToolbox();
              }}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.tutorial}>
            <IconButton
              className="xyq-toolbar-button xyq-tutorial-button"
              filled={false}
              icon="xyq-tutorial"
              size="lg"
              iconSize={20}
              aria-label={labels.tutorial}
              onClick={() => setTutorialOpen(true)}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.shortcuts}>
            <IconButton
              className="xyq-toolbar-button xyq-shortcuts-button"
              filled={false}
              icon="xyq-shortcuts"
              size="lg"
              iconSize={20}
              aria-label={labels.shortcuts}
              onClick={onOpenShortcuts}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.selectTool} shortcut={shortcuts.selectTool}>
            <IconButton
              className={`xyq-toolbar-button xyq-pointer-button ${selectActive ? "is-selected" : ""}`}
              filled={false}
              icon="xyq-pointer"
              size="lg"
              iconSize={20}
              aria-label={labels.selectTool}
              aria-pressed={selectActive}
              onClick={onSelectTool}
            />
          </TooltipAnchor>
        </div>

        {addPanelOpen ? (
          <div className="xyq-add-panel" role="dialog" aria-label={t("canvas.addNode")}>
            <div className="xyq-add-panel-list">
              {XYQ_NEW_NODE_OPTIONS.map((option) => (
                <button
                  key={option.assetCategory || option.kind}
                  type="button"
                  className="xyq-add-panel-row"
                  onClick={() => createNode(option)}
                >
                  <span className="xyq-add-panel-row-icon" aria-hidden="true">
                    <Icon name={option.icon} size={18} />
                  </span>
                  <span className="xyq-add-panel-row-copy">
                    <span className="xyq-add-panel-row-label">{t(option.labelKey)}</span>
                    {option.subtitleKey ? <span className="xyq-add-panel-row-subtitle">{t(option.subtitleKey)}</span> : null}
                  </span>
                </button>
              ))}
              <span className="xyq-add-panel-divider" aria-hidden="true" />
              <div className="xyq-add-panel-section-label">{t("canvas.scatterNodes")}</div>
              {nodeMenuOptions.filter(([kind]) => kind !== "director-desk" && kind !== "multitrack-editor").map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  className="xyq-add-panel-row"
                  onClick={() => { onAddNode(kind); setAddPanelOpen(false); }}
                >
                  <span className="xyq-add-panel-row-copy">
                    <span className="xyq-add-panel-row-label">{label}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <CanvasTutorialDialog open={tutorialOpen} onOpenChange={setTutorialOpen} />
    </>
  );
}
