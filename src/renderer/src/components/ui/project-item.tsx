import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type DragEventHandler, type ReactElement } from "react";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu";
import { Icon } from "./icon";
import { IconButton } from "./icon-button";

interface ProjectItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  disabled?: boolean;
  dragOver?: boolean;
  draggableItem?: boolean;
  dragging?: boolean;
  folderExpanded?: boolean;
  onArchive?: () => void;
  onCreateCanvas?: () => void;
  onRename?: () => void;
  onToggleExpanded?: () => void;
  onItemDragEnd?: DragEventHandler<HTMLDivElement>;
  onItemDragEnter?: DragEventHandler<HTMLDivElement>;
  onItemDragOver?: DragEventHandler<HTMLDivElement>;
  onItemDragStart?: DragEventHandler<HTMLDivElement>;
  onItemDrop?: DragEventHandler<HTMLDivElement>;
  path: string;
  projectPath: string;
  projectName: string;
  selected?: boolean;
}

export function ProjectItem({
  className,
  disabled = false,
  dragOver = false,
  draggableItem = false,
  dragging = false,
  folderExpanded = false,
  onArchive,
  onCreateCanvas,
  onRename,
  onToggleExpanded,
  onItemDragEnd,
  onItemDragEnter,
  onItemDragOver,
  onItemDragStart,
  onItemDrop,
  path,
  projectPath,
  projectName,
  selected = false,
  type = "button",
  ...props
}: ProjectItemProps): ReactElement {
  const { t } = useI18n();
  const nameViewportRef = useRef<HTMLSpanElement | null>(null);
  const nameTextRef = useRef<HTMLSpanElement | null>(null);
  const [nameOverflow, setNameOverflow] = useState(0);

  useEffect(() => {
    const viewport = nameViewportRef.current;
    const text = nameTextRef.current;
    if (!viewport || !text) return;
    const measure = () => setNameOverflow(Math.max(0, text.scrollWidth - viewport.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(text);
    return () => observer.disconnect();
  }, [projectName]);

  return (
    <div
      className={cn(
        "kit-project-item",
        selected && "is-selected",
        disabled && "is-disabled",
        draggableItem && !disabled && "is-draggable",
        dragging && "is-dragging",
        dragOver && "is-drag-over",
        className
      )}
      data-sidebar-project-path={projectPath}
      draggable={draggableItem && !disabled}
      onDragEnd={onItemDragEnd}
      onDragEnter={onItemDragEnter}
      onDragOver={onItemDragOver}
      onDragStart={onItemDragStart}
      onDrop={onItemDrop}
    >
      <button className="kit-project-item-main" type={type} disabled={disabled} aria-disabled={disabled} {...props}>
        <span className="kit-project-item-leading">
          <Icon name={selected || folderExpanded ? "folder-open" : "folder"} size={16} />
        </span>
        <span className="kit-project-item-content">
          <span
            ref={nameViewportRef}
            className="kit-project-item-name"
            title={projectName}
            style={{
              "--sidebar-project-title-overflow": `${nameOverflow}px`,
              "--sidebar-project-title-duration": `${Math.max(1.5, nameOverflow / 24)}s`
            } as CSSProperties}
          >
            <span ref={nameTextRef} className="kit-project-item-name-text">{projectName}</span>
          </span>
          <span className="kit-project-item-path">{path}</span>
        </span>
      </button>
      {onToggleExpanded ? (
        <IconButton
          className={`kit-project-item-expand ${folderExpanded ? "is-expanded" : ""}`}
          filled={false}
          icon="chevron-down"
          size="sm"
          aria-label={folderExpanded ? t("sidebar.collapseCanvases") : t("sidebar.expandCanvases")}
          aria-expanded={folderExpanded}
          disabled={disabled}
          onClick={(event) => { event.stopPropagation(); onToggleExpanded(); }}
          onPointerDown={(event) => event.stopPropagation()}
        />
      ) : null}
      {onCreateCanvas ? (
        <IconButton
          className="kit-project-item-new-canvas"
          filled={false}
          icon="plus-lg"
          size="sm"
          aria-label={t("sidebar.newCanvas")}
          disabled={disabled}
          onClick={(event) => { event.stopPropagation(); onCreateCanvas(); }}
          onPointerDown={(event) => event.stopPropagation()}
        />
      ) : null}
      {onRename || onArchive ? (
        <RadixDropdownMenu.Root>
          <RadixDropdownMenu.Trigger asChild>
            <IconButton
              className="kit-project-item-menu-trigger"
              filled={false}
              icon="dots-horizontal"
              size="sm"
              aria-label={t("projectItem.more")}
              aria-haspopup="menu"
              draggable={false}
              onPointerDown={(event) => event.stopPropagation()}
            />
          </RadixDropdownMenu.Trigger>
          <RadixDropdownMenu.Portal>
            <RadixDropdownMenu.Content className="dropdown-content sidebar-context-content" side="right" sideOffset={6} align="start">
              <DropdownMenu className="sidebar-context-menu" role="menu">
                {onRename ? (
                  <RadixDropdownMenu.Item asChild onSelect={onRename}>
                    <DropdownMenuItem icon="edit" label={t("projectItem.rename")} role="menuitem" />
                  </RadixDropdownMenu.Item>
                ) : null}
                {onArchive ? (
                  <RadixDropdownMenu.Item asChild onSelect={() => onArchive?.()}>
                    <DropdownMenuItem icon="archive" label={t("projectItem.remove")} role="menuitem" />
                  </RadixDropdownMenu.Item>
                ) : null}
              </DropdownMenu>
            </RadixDropdownMenu.Content>
          </RadixDropdownMenu.Portal>
        </RadixDropdownMenu.Root>
      ) : null}
    </div>
  );
}
