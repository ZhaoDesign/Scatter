import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import type { WorkflowNodeKind } from "../../../shared/types";
import { shortcuts } from "../lib/shortcuts";
import { DropdownMenu, DropdownMenuItem } from "./ui/dropdown-menu";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";
import { TooltipAnchor } from "./ui/tooltip";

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
  panTool: string;
  fit: string;
  undo: string;
  redo: string;
  zoom: string;
  results: string;
  presets: string;
  history: string;
}

export interface XyqToolbarProps {
  canvasTool: "select" | "pan" | "section";
  spacePanActive: boolean;
  panModeActive: boolean;
  onSelectTool: () => void;
  onPanTool: () => void;
  onFitCanvas: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoomPercent: number;
  viewportZoom: number;
  onZoomChange: (value: number) => void;
  onAddNode: (kind: WorkflowNodeKind) => void;
  /** workflowNodeMenuOptions from App.tsx (already without media-reference). */
  nodeMenuOptions: Array<[WorkflowNodeKind, string]>;
  onOpenResults: () => void;
  onOpenPresets: () => void;
  onOpenHistory: () => void;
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
  // The four kinds live in the WorkflowNodeKind union in shared/types.ts
  // (added by the parallel node worker). addNode() still has no titles or
  // dedicated defaults/rendering for them yet, so until that work lands a
  // click creates a node via the generic createWorkflowNode fallback.
  kind: WorkflowNodeKind;
  icon: string;
  label: string;
  subtitle?: string;
}

const XYQ_NEW_NODE_OPTIONS: XyqNewNodeOption[] = [
  {
    kind: "image-generation",
    icon: "xyq-image",
    label: "图片",
    subtitle: "分镜图、角色或场景设计"
  },
  { kind: "video-generation", icon: "xyq-video", label: "视频" },
  { kind: "audio-generation", icon: "xyq-audio", label: "音频" },
  { kind: "text-note", icon: "xyq-text", label: "文本" }
];

export function XyqToolbar({
  canvasTool,
  spacePanActive,
  panModeActive,
  onSelectTool,
  onPanTool,
  onFitCanvas,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoomPercent,
  viewportZoom,
  onZoomChange,
  onAddNode,
  nodeMenuOptions,
  onOpenResults,
  onOpenPresets,
  onOpenHistory,
  labels
}: XyqToolbarProps): ReactElement {
  const [addPanelOpen, setAddPanelOpen] = useState(false);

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
  const createNode = (kind: WorkflowNodeKind): void => {
    onAddNode(kind);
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
          <TooltipAnchor label="添加工作流节点" shortcut={shortcuts.addNode}>
            <IconButton
              className={`xyq-toolbar-button ${addPanelOpen ? "is-open" : ""}`}
              filled={false}
              icon="xyq-plus"
              size="lg"
              aria-label="添加工作流节点"
              aria-expanded={addPanelOpen}
              onClick={toggleAddPanel}
            />
          </TooltipAnchor>
          <span className="xyq-toolbar-divider" aria-hidden="true" />
          <TooltipAnchor label={labels.selectTool} shortcut={shortcuts.selectTool}>
            <IconButton
              className={`xyq-toolbar-button ${selectActive ? "is-selected" : ""}`}
              filled={false}
              icon="xyq-select"
              size="lg"
              aria-label={labels.selectTool}
              aria-pressed={selectActive}
              onClick={onSelectTool}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.panTool} shortcut={shortcuts.panTool}>
            <IconButton
              className={`xyq-toolbar-button ${panModeActive ? "is-selected" : ""}`}
              filled={false}
              icon="xyq-pan"
              size="lg"
              aria-label={labels.panTool}
              aria-pressed={panModeActive}
              onClick={onPanTool}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.fit} shortcut={shortcuts.fitCanvas}>
            <IconButton
              className="xyq-toolbar-button"
              filled={false}
              icon="xyq-fit"
              size="lg"
              aria-label={labels.fit}
              onClick={onFitCanvas}
            />
          </TooltipAnchor>
          <span className="xyq-toolbar-divider" aria-hidden="true" />
          <TooltipAnchor label={labels.undo} shortcut={shortcuts.undo}>
            <IconButton
              className="xyq-toolbar-button"
              filled={false}
              icon="xyq-undo"
              size="lg"
              aria-label={labels.undo}
              disabled={!canUndo}
              onClick={onUndo}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.redo} shortcut={shortcuts.redo}>
            <IconButton
              className="xyq-toolbar-button"
              filled={false}
              icon="xyq-redo"
              size="lg"
              aria-label={labels.redo}
              disabled={!canRedo}
              onClick={onRedo}
            />
          </TooltipAnchor>
          <span className="xyq-toolbar-divider" aria-hidden="true" />
          <TooltipAnchor label={labels.zoom}>
            <RadixDropdownMenu.Root>
              <RadixDropdownMenu.Trigger asChild>
                <button className="xyq-zoom-trigger" type="button" aria-label={labels.zoom}>
                  <span>{zoomPercent}%</span>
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
                <Icon name="xyq-plus" size={16} />
              </span>
            </button>
          </TooltipAnchor>
          <TooltipAnchor label={labels.results}>
            <IconButton
              className="xyq-toolbar-button"
              filled={false}
              icon="xyq-cube"
              size="lg"
              aria-label={labels.results}
              onClick={onOpenResults}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.presets}>
            <IconButton
              className="xyq-toolbar-button"
              filled={false}
              icon="xyq-book"
              size="lg"
              aria-label={labels.presets}
              onClick={onOpenPresets}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.history}>
            <IconButton
              className="xyq-toolbar-button"
              filled={false}
              icon="xyq-list"
              size="lg"
              aria-label={labels.history}
              onClick={onOpenHistory}
            />
          </TooltipAnchor>
          <TooltipAnchor label={labels.selectTool} shortcut={shortcuts.selectTool}>
            <IconButton
              className={`xyq-toolbar-button ${selectActive ? "is-selected" : ""}`}
              filled={false}
              icon="xyq-cursor"
              size="lg"
              aria-label={labels.selectTool}
              aria-pressed={selectActive}
              onClick={onSelectTool}
            />
          </TooltipAnchor>
        </div>

        {addPanelOpen ? (
          <div className="xyq-add-panel" role="dialog" aria-label="添加节点">
            <div className="xyq-add-panel-title">添加节点</div>
            <div className="xyq-add-panel-list">
              {XYQ_NEW_NODE_OPTIONS.map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  className="xyq-add-panel-row"
                  onClick={() => createNode(option.kind)}
                >
                  <span className="xyq-add-panel-row-icon" aria-hidden="true">
                    <Icon name={option.icon} size={18} />
                  </span>
                  <span className="xyq-add-panel-row-copy">
                    <span className="xyq-add-panel-row-label">{option.label}</span>
                    {option.subtitle ? (
                      <span className="xyq-add-panel-row-subtitle">{option.subtitle}</span>
                    ) : null}
                  </span>
                </button>
              ))}
              <span className="xyq-add-panel-divider" aria-hidden="true" />
              {nodeMenuOptions.map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  className="xyq-add-panel-row"
                  onClick={() => createNode(kind)}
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
    </>
  );
}
