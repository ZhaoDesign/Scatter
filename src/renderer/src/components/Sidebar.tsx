import { Fragment, useEffect, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import type { ScatterProjectInfo } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { shortPath } from "../lib/utils";
import { DropdownMenu, DropdownMenuItem } from "./ui/dropdown-menu";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";
import { ProjectItem } from "./ui/project-item";
import { TooltipAnchor } from "./ui/tooltip";

interface SidebarProps {
  recentProjects: ScatterProjectInfo[];
  activePath?: string;
  activeCanvasId?: string;
  achievementsActive?: boolean;
  resultsActive?: boolean;
  collapsed?: boolean;
  onCreateProject: () => void;
  onOpenAchievements: () => void;
  onOpenResults?: () => void;
  onOpenRecent: (projectPath: string, canvasId?: string) => void;
  onCreateCanvas: (projectPath?: string) => void;
  onRenameProject: (projectPath: string, name: string) => Promise<void>;
  onRenameCanvas: (projectPath: string, canvasId: string, name: string) => Promise<void>;
  onReorderCanvases: (projectPath: string, canvasIds: string[]) => Promise<void>;
  onMoveCanvas: (projectPath: string, canvasId: string, targetProjectPath: string) => Promise<void>;
  onDeleteCanvas: (projectPath: string, canvasId: string) => Promise<void>;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onRemoveRecent: (projectPath: string) => void;
  onReorderRecent: (projectPaths: string[]) => void | Promise<void>;
}

function moveProject(projects: ScatterProjectInfo[], sourcePath: string, targetPath: string, placement: "before" | "after"): ScatterProjectInfo[] {
  const source = projects.find((project) => project.path === sourcePath);
  if (!source || sourcePath === targetPath) return projects;

  const withoutSource = projects.filter((project) => project.path !== sourcePath);
  const targetIndex = withoutSource.findIndex((project) => project.path === targetPath);
  if (targetIndex < 0) return projects;

  const insertIndex = placement === "after" ? targetIndex + 1 : targetIndex;
  const next = [...withoutSource];
  next.splice(insertIndex, 0, source);
  return next;
}

function sameProjectOrder(left: ScatterProjectInfo[], right: ScatterProjectInfo[]): boolean {
  return left.length === right.length && left.every((project, index) => project.path === right[index]?.path);
}

function moveCanvasInOrder(canvasIds: string[], sourceId: string, targetId: string, placement: "before" | "after"): string[] {
  if (sourceId === targetId) return canvasIds;
  const sourceIndex = canvasIds.indexOf(sourceId);
  const targetIndex = canvasIds.indexOf(targetId);
  if (sourceIndex < 0 || targetIndex < 0) return canvasIds;
  const next = [...canvasIds];
  next.splice(sourceIndex, 1);
  const adjustedTargetIndex = next.indexOf(targetId);
  next.splice(adjustedTargetIndex + (placement === "after" ? 1 : 0), 0, sourceId);
  return next;
}

function sameCanvasOrder(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((canvasId, index) => canvasId === right[index]);
}

interface CanvasDragSession {
  projectPath: string;
  canvasId: string;
  pointerId: number;
  startX: number;
  startY: number;
  initialCanvasIds: string[];
  canvasIds: string[];
  timer: number | null;
  started: boolean;
  didMove: boolean;
  targetProjectPath: string | null;
}

function SidebarCanvasTitle({ name }: { name: string }): ReactElement {
  const viewportRef = useRef<HTMLSpanElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [overflow, setOverflow] = useState(0);

  useEffect(() => {
    const viewport = viewportRef.current;
    const text = textRef.current;
    if (!viewport || !text) return;

    const measure = () => setOverflow(Math.max(0, text.scrollWidth - viewport.clientWidth));
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(text);
    return () => observer.disconnect();
  }, [name]);

  return (
    <span
      ref={viewportRef}
      className="sidebar-canvas-title"
      style={{
        "--sidebar-canvas-title-overflow": `${overflow}px`,
        "--sidebar-canvas-title-duration": `${Math.max(1.5, overflow / 24)}s`
      } as CSSProperties}
    >
      <span ref={textRef} className="sidebar-canvas-title-text">{name}</span>
    </span>
  );
}

export function Sidebar({
  recentProjects,
  activePath,
  activeCanvasId,
  achievementsActive = false,
  resultsActive = false,
  collapsed = false,
  onCreateProject,
  onOpenAchievements,
  onOpenResults,
  onOpenRecent,
  onCreateCanvas,
  onRenameProject,
  onRenameCanvas,
  onReorderCanvases,
  onMoveCanvas,
  onDeleteCanvas,
  onOpenSearch,
  onOpenSettings,
  onRemoveRecent,
  onReorderRecent
}: SidebarProps): ReactElement {
  const { t } = useI18n();
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false);
  const [draggedProjectPath, setDraggedProjectPath] = useState<string | null>(null);
  const [draggedCanvasKey, setDraggedCanvasKey] = useState<string | null>(null);
  const [canvasOrderPreview, setCanvasOrderPreview] = useState<{ projectPath: string; canvasIds: string[] } | null>(null);
  const [dragTargetCanvasKey, setDragTargetCanvasKey] = useState<string | null>(null);
  const [dragOverProjectPath, setDragOverProjectPath] = useState<string | null>(null);
  const [dragProjects, setDragProjects] = useState<ScatterProjectInfo[] | null>(null);
  const [expandedProjectPaths, setExpandedProjectPaths] = useState<Set<string>>(() => new Set(activePath ? [activePath] : []));
  const [renameTarget, setRenameTarget] = useState<{ kind: "project"; path: string } | { kind: "canvas"; path: string; canvasId: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const dragProjectsRef = useRef<ScatterProjectInfo[] | null>(null);
  const draggedProjectPathRef = useRef<string | null>(null);
  const canvasDragSessionRef = useRef<CanvasDragSession | null>(null);
  const suppressCanvasKeyRef = useRef<string | null>(null);
  const originalDragProjectsRef = useRef<ScatterProjectInfo[]>([]);
  const suppressClickPathRef = useRef<string | null>(null);
  const visibleProjects = dragProjects ?? recentProjects.filter((project) => !project.isStandalone);
  const standaloneProjects = recentProjects.filter((project) => project.isStandalone && !project.missing);

  useEffect(() => {
    if (!activePath) return;
    setExpandedProjectPaths((current) => current.has(activePath) ? current : new Set([...current, activePath]));
  }, [activePath]);

  useEffect(() => {
    if (!projectDrawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setProjectDrawerOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [projectDrawerOpen]);

  useEffect(() => {
    if (collapsed) setProjectDrawerOpen(false);
  }, [collapsed]);

  useEffect(() => {
    if (!renameTarget) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renameTarget]);

  function beginProjectRename(project: ScatterProjectInfo): void {
    setRenameValue(project.name);
    setRenameTarget({ kind: "project", path: project.path });
  }

  function beginCanvasRename(project: ScatterProjectInfo, canvasId: string, name: string): void {
    setRenameValue(name);
    setRenameTarget({ kind: "canvas", path: project.path, canvasId });
  }

  async function commitRename(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!renameTarget) return;
    const name = renameValue.trim();
    if (!name) return;
    try {
      if (renameTarget.kind === "project") {
        await onRenameProject(renameTarget.path, name);
      } else {
        await onRenameCanvas(renameTarget.path, renameTarget.canvasId, name);
      }
    } finally {
      setRenameTarget(null);
    }
  }

  function startProjectDrag(event: DragEvent<HTMLDivElement>, project: ScatterProjectInfo): void {
    if (project.missing || (event.target instanceof Element && event.target.closest(".kit-project-item-menu-trigger"))) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", project.path);
    draggedProjectPathRef.current = project.path;
    originalDragProjectsRef.current = visibleProjects;
    dragProjectsRef.current = visibleProjects;
    suppressClickPathRef.current = project.path;
    setDraggedProjectPath(project.path);
    setDragProjects(visibleProjects);
  }

  function moveDraggedProject(targetPath: string, placement: "before" | "after"): void {
    const sourcePath = draggedProjectPathRef.current;
    if (!sourcePath || sourcePath === targetPath) return;

    setDragOverProjectPath(targetPath);
    setDragProjects((current) => {
      const base = current ?? visibleProjects;
      const next = moveProject(base, sourcePath, targetPath, placement);
      if (sameProjectOrder(next, base)) return current;
      dragProjectsRef.current = next;
      return next;
    });
  }

  function finishProjectDrag(): void {
    const draggedPath = draggedProjectPathRef.current;
    const finalProjects = dragProjectsRef.current;
    const originalProjects = originalDragProjectsRef.current;

    draggedProjectPathRef.current = null;
    dragProjectsRef.current = null;
    originalDragProjectsRef.current = [];
    setDraggedProjectPath(null);
    setDragOverProjectPath(null);
    setDragProjects(null);

    if (draggedPath) {
      window.setTimeout(() => {
        if (suppressClickPathRef.current === draggedPath) {
          suppressClickPathRef.current = null;
        }
      }, 0);
    }

    if (finalProjects && !sameProjectOrder(finalProjects, originalProjects)) {
      void onReorderRecent(finalProjects.map((project) => project.path));
    }
  }

  function startCanvasHold(event: ReactPointerEvent<HTMLDivElement>, project: ScatterProjectInfo, canvasId: string): void {
    if (project.missing || event.button !== 0 || (event.target instanceof Element && event.target.closest(".sidebar-canvas-menu-trigger"))) return;
    const canvasIds = (project.canvases ?? []).map((canvas) => canvas.id);
    const previous = canvasDragSessionRef.current;
    if (previous?.timer !== null && previous?.timer !== undefined) window.clearTimeout(previous.timer);
    const session: CanvasDragSession = {
      projectPath: project.path,
      canvasId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialCanvasIds: canvasIds,
      canvasIds,
      timer: null,
      started: false,
      didMove: false,
      targetProjectPath: null
    };
    session.timer = window.setTimeout(() => {
      if (canvasDragSessionRef.current !== session) return;
      session.started = true;
      setDraggedCanvasKey(`${project.path}\u0000${canvasId}`);
      setCanvasOrderPreview({ projectPath: project.path, canvasIds: [...session.canvasIds] });
    }, 320);
    canvasDragSessionRef.current = session;
  }

  function canvasesInDisplayOrder(project: ScatterProjectInfo) {
    const canvases = project.canvases ?? [];
    const preview = canvasOrderPreview?.projectPath === project.path ? canvasOrderPreview.canvasIds : null;
    if (!preview) return canvases;
    const byId = new Map(canvases.map((canvas) => [canvas.id, canvas]));
    return [...preview.map((id) => byId.get(id)).filter((canvas): canvas is NonNullable<typeof canvas> => Boolean(canvas)), ...canvases.filter((canvas) => !preview.includes(canvas.id))];
  }

  useEffect(() => {
    const finishCanvasHold = async (event: PointerEvent, canceled: boolean): Promise<void> => {
      const session = canvasDragSessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (session.timer !== null) window.clearTimeout(session.timer);
      canvasDragSessionRef.current = null;
      setDraggedCanvasKey(null);
      setDragTargetCanvasKey(null);
      setDragOverProjectPath(null);
      if (!session.started || canceled) {
        setCanvasOrderPreview(null);
        return;
      }

      if (session.didMove || session.targetProjectPath) {
        const key = `${session.projectPath}\u0000${session.canvasId}`;
        suppressCanvasKeyRef.current = key;
        window.setTimeout(() => {
          if (suppressCanvasKeyRef.current === key) suppressCanvasKeyRef.current = null;
        }, 0);
      }

      try {
        if (session.targetProjectPath && session.targetProjectPath !== session.projectPath) {
          await onMoveCanvas(session.projectPath, session.canvasId, session.targetProjectPath);
        } else if (session.didMove && !sameCanvasOrder(session.initialCanvasIds, session.canvasIds)) {
          await onReorderCanvases(session.projectPath, session.canvasIds);
        }
      } finally {
        setCanvasOrderPreview((current) => current?.projectPath === session.projectPath
          && sameCanvasOrder(current.canvasIds, session.canvasIds)
          ? null
          : current);
      }
    };

    const handlePointerMove = (event: PointerEvent): void => {
      const session = canvasDragSessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (!session.started) {
        if (Math.hypot(event.clientX - session.startX, event.clientY - session.startY) > 8) {
          if (session.timer !== null) window.clearTimeout(session.timer);
          canvasDragSessionRef.current = null;
        }
        return;
      }
      if (event.cancelable) event.preventDefault();
      if (!session.didMove && Math.hypot(event.clientX - session.startX, event.clientY - session.startY) <= 6) return;
      session.didMove = true;
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const canvasRow = target instanceof Element ? target.closest<HTMLElement>("[data-canvas-sort-project][data-canvas-sort-id]") : null;
      const targetProjectItem = target instanceof Element ? target.closest<HTMLElement>("[data-sidebar-project-path]") : null;
      const targetProject = canvasRow?.dataset.canvasSortProject ?? targetProjectItem?.dataset.sidebarProjectPath ?? null;
      session.targetProjectPath = targetProject && targetProject !== session.projectPath && !targetProjectItem?.classList.contains("is-disabled")
        ? targetProject
        : null;
      setDragOverProjectPath(session.targetProjectPath);

      if (!canvasRow || canvasRow.dataset.canvasSortProject !== session.projectPath) {
        setDragTargetCanvasKey(null);
        return;
      }
      const targetId = canvasRow.dataset.canvasSortId;
      if (!targetId) return;
      const rect = canvasRow.getBoundingClientRect();
      const placement = event.clientY > rect.top + rect.height / 2 ? "after" : "before";
      const next = moveCanvasInOrder(session.canvasIds, session.canvasId, targetId, placement);
      if (next !== session.canvasIds && !sameCanvasOrder(next, session.canvasIds)) {
        session.canvasIds = next;
        setCanvasOrderPreview({ projectPath: session.projectPath, canvasIds: [...next] });
      }
      setDragTargetCanvasKey(`${session.projectPath}\u0000${targetId}`);
    };

    const handlePointerUp = (event: PointerEvent): void => { void finishCanvasHold(event, false); };
    const handlePointerCancel = (event: PointerEvent): void => { void finishCanvasHold(event, true); };
    window.addEventListener("pointermove", handlePointerMove, { capture: true });
    window.addEventListener("pointerup", handlePointerUp, { capture: true });
    window.addEventListener("pointercancel", handlePointerCancel, { capture: true });
    return () => {
      window.removeEventListener("pointermove", handlePointerMove, { capture: true });
      window.removeEventListener("pointerup", handlePointerUp, { capture: true });
      window.removeEventListener("pointercancel", handlePointerCancel, { capture: true });
      const session = canvasDragSessionRef.current;
      if (session?.timer !== null && session?.timer !== undefined) window.clearTimeout(session.timer);
    };
  }, [onMoveCanvas, onReorderCanvases]);

  function toggleProject(projectPath: string): void {
    setExpandedProjectPaths((current) => {
      const next = new Set(current);
      if (next.has(projectPath)) next.delete(projectPath);
      else next.add(projectPath);
      return next;
    });
  }

  function openCanvas(project: ScatterProjectInfo, canvasId?: string): void {
    if (canvasId && suppressCanvasKeyRef.current === `${project.path}\u0000${canvasId}`) {
      suppressCanvasKeyRef.current = null;
      return;
    }
    if (suppressClickPathRef.current === project.path) {
      suppressClickPathRef.current = null;
      return;
    }
    if (project.missing) return;
    onOpenRecent(project.path, canvasId);
    setProjectDrawerOpen(false);
  }

  return (
    <aside className={`sidebar ${projectDrawerOpen ? "has-project-drawer" : ""}`} aria-hidden={collapsed} inert={collapsed}>
      <div className="sidebar-actions">
        <TooltipAnchor label={t("sidebar.newCanvas")} side="right" align="start">
          <button className="sidebar-action-item" type="button" aria-label={t("sidebar.newCanvas")} onClick={() => { setProjectDrawerOpen(false); onCreateCanvas(activePath); }}>
            <Icon name="chat-compose" size={20} />
            <span className="sidebar-action-label">{t("sidebar.newCanvas")}</span>
          </button>
        </TooltipAnchor>
        <TooltipAnchor label={t("sidebar.projectList")} side="right" align="start">
          <button className={`sidebar-action-item ${projectDrawerOpen ? "is-selected" : ""}`} type="button" aria-label={t("sidebar.projectList")} aria-expanded={projectDrawerOpen} aria-controls="sidebar-project-drawer" onClick={() => setProjectDrawerOpen((open) => !open)}>
            <Icon name="folder-open" size={20} />
            <span className="sidebar-action-label">{t("sidebar.projectList")}</span>
          </button>
        </TooltipAnchor>
        <TooltipAnchor label={t("sidebar.search")} side="right" align="start">
          <button className="sidebar-action-item" type="button" aria-label={t("sidebar.search")} onClick={() => { setProjectDrawerOpen(false); onOpenSearch(); }}>
            <Icon name="search" size={20} />
            <span className="sidebar-action-label">{t("sidebar.search")}</span>
          </button>
        </TooltipAnchor>
        <TooltipAnchor label={t("sidebar.achievements")} side="right" align="start">
          <button
            className={`sidebar-action-item ${achievementsActive ? "is-selected" : ""}`}
            type="button"
            aria-label={t("sidebar.achievements")}
            aria-pressed={achievementsActive}
            onClick={() => { setProjectDrawerOpen(false); onOpenAchievements(); }}
          >
            <Icon name="lightbulb-glow" size={20} />
            <span className="sidebar-action-label">{t("sidebar.achievements")}</span>
          </button>
        </TooltipAnchor>
        <TooltipAnchor label={t("sidebar.results")} side="right" align="start">
          <button className={`sidebar-action-item ${resultsActive ? "is-selected" : ""}`} type="button" aria-label={t("sidebar.results")} aria-pressed={resultsActive} onClick={() => { setProjectDrawerOpen(false); onOpenResults?.(); }}>
            <Icon name="image-square" size={20} />
            <span className="sidebar-action-label">{t("sidebar.results")}</span>
          </button>
        </TooltipAnchor>
        <TooltipAnchor label={t("sidebar.settings")} side="right" align="start">
          <button className="sidebar-action-item" type="button" aria-label={t("sidebar.settings")} onClick={() => { setProjectDrawerOpen(false); onOpenSettings(); }}>
            <Icon name="settings-cog" size={20} />
            <span className="sidebar-action-label">{t("sidebar.settings")}</span>
          </button>
        </TooltipAnchor>
      </div>

      {projectDrawerOpen ? <button className="sidebar-project-scrim" type="button" aria-label={t("sidebar.closeProjects")} onClick={() => setProjectDrawerOpen(false)} /> : null}
      <div className={`sidebar-project-drawer ${projectDrawerOpen ? "is-open" : ""}`} id="sidebar-project-drawer" aria-hidden={!projectDrawerOpen} inert={!projectDrawerOpen}>
        <div className="sidebar-section-heading">
          <span className="sidebar-section-title">{t("sidebar.projectList")}</span>
          <IconButton
            className="sidebar-add-project"
            filled={false}
            icon="plus-lg"
            size="sm"
            aria-label={t("sidebar.addProject")}
            onClick={onCreateProject}
          />
          <IconButton className="sidebar-close-projects" filled={false} icon="x" size="sm" aria-label={t("sidebar.closeProjects")} onClick={() => setProjectDrawerOpen(false)} />
        </div>
        <div className="project-list">
        {standaloneProjects.length > 0 ? (
          <section className="sidebar-standalone-canvas-section" aria-label={t("sidebar.standaloneCanvases")}>
            <div className="sidebar-standalone-canvas-heading">{t("sidebar.standaloneCanvases")}</div>
            {standaloneProjects.flatMap((project) => canvasesInDisplayOrder(project).map((canvas) => {
              const isActive = project.path === activePath && canvas.id === activeCanvasId;
              const canvasKey = `${project.path}\u0000${canvas.id}`;
              return (
                <div
                  className={`sidebar-canvas-row ${isActive ? "is-selected" : ""} ${draggedCanvasKey === canvasKey ? "is-dragging" : ""} ${dragTargetCanvasKey === canvasKey ? "is-drop-target" : ""}`}
                  key={`${project.path}\u0000${canvas.id}`}
                  role="listitem"
                  data-canvas-sort-project={project.path}
                  data-canvas-sort-id={canvas.id}
                  title={t("canvasItem.dragToMove")}
                  onPointerDown={(event) => startCanvasHold(event, project, canvas.id)}
                >
                  <button
                    className={`sidebar-canvas-item ${isActive ? "is-selected" : ""}`}
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => openCanvas(project, canvas.id)}
                    onDoubleClick={() => beginCanvasRename(project, canvas.id, canvas.name)}
                  >
                    <SidebarCanvasTitle name={canvas.name} />
                  </button>
                  <RadixDropdownMenu.Root>
                    <RadixDropdownMenu.Trigger asChild>
                      <IconButton
                        className="sidebar-canvas-menu-trigger"
                        filled={false}
                        icon="dots-horizontal"
                        size="sm"
                        aria-label={t("canvasItem.more")}
                        aria-haspopup="menu"
                        onPointerDown={(event) => event.stopPropagation()}
                      />
                    </RadixDropdownMenu.Trigger>
                    <RadixDropdownMenu.Portal>
                      <RadixDropdownMenu.Content className="dropdown-content sidebar-context-content" side="right" sideOffset={6} align="start">
                        <DropdownMenu className="sidebar-context-menu" role="menu">
                          <RadixDropdownMenu.Item asChild onSelect={() => beginCanvasRename(project, canvas.id, canvas.name)}>
                            <DropdownMenuItem icon="edit" label={t("canvasItem.rename")} role="menuitem" />
                          </RadixDropdownMenu.Item>
                          {project.canvases!.length > 1 ? (
                            <RadixDropdownMenu.Item
                              asChild
                              onSelect={() => {
                                if (window.confirm(t("canvasItem.deleteConfirm", { name: canvas.name }))) {
                                  void onDeleteCanvas(project.path, canvas.id);
                                }
                              }}
                            >
                              <DropdownMenuItem className="is-destructive" icon="trash" label={t("canvasItem.delete")} role="menuitem" />
                            </RadixDropdownMenu.Item>
                          ) : null}
                        </DropdownMenu>
                      </RadixDropdownMenu.Content>
                    </RadixDropdownMenu.Portal>
                  </RadixDropdownMenu.Root>
                </div>
              );
            }))}
          </section>
        ) : null}
        {visibleProjects.map((project) => (
          <Fragment key={project.path}>
          <ProjectItem
            projectPath={project.path}
            disabled={project.missing}
            draggableItem
            dragging={draggedProjectPath === project.path}
            dragOver={dragOverProjectPath === project.path && draggedProjectPath !== project.path}
            folderExpanded={expandedProjectPaths.has(project.path)}
            path={shortPath(project.path)}
            projectName={project.name}
            onRename={() => beginProjectRename(project)}
            onDoubleClick={() => beginProjectRename(project)}
            aria-expanded={expandedProjectPaths.has(project.path)}
            onClick={() => toggleProject(project.path)}
            onArchive={() => onRemoveRecent(project.path)}
            onItemDragEnd={finishProjectDrag}
            onItemDragEnter={(event) => {
              if (!draggedProjectPathRef.current) return;
              event.preventDefault();
              setDragOverProjectPath(project.path);
            }}
            onItemDragOver={(event) => {
              if (!draggedProjectPathRef.current) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const rect = event.currentTarget.getBoundingClientRect();
              moveDraggedProject(project.path, event.clientY > rect.top + rect.height / 2 ? "after" : "before");
            }}
            onItemDragStart={(event) => startProjectDrag(event, project)}
            onItemDrop={(event) => {
              if (!draggedProjectPathRef.current) return;
              event.preventDefault();
              event.stopPropagation();
              finishProjectDrag();
            }}
          />
          {expandedProjectPaths.has(project.path) && !project.missing ? (
            <div className="sidebar-canvas-list" role="list" aria-label={`${project.name} canvases`}>
              {canvasesInDisplayOrder(project).map((canvas) => {
                const canvasKey = `${project.path}\u0000${canvas.id}`;
                return (
                <div
                  className={`sidebar-canvas-row ${project.path === activePath && canvas.id === activeCanvasId ? "is-selected" : ""} ${draggedCanvasKey === canvasKey ? "is-dragging" : ""} ${dragTargetCanvasKey === canvasKey ? "is-drop-target" : ""}`}
                  key={canvas.id}
                  role="listitem"
                  data-canvas-sort-project={project.path}
                  data-canvas-sort-id={canvas.id}
                  title={t("canvasItem.dragToMove")}
                  onPointerDown={(event) => startCanvasHold(event, project, canvas.id)}
                >
                  <button
                    className={`sidebar-canvas-item ${project.path === activePath && canvas.id === activeCanvasId ? "is-selected" : ""}`}
                    type="button"
                    aria-current={project.path === activePath && canvas.id === activeCanvasId ? "page" : undefined}
                    onClick={() => openCanvas(project, canvas.id)}
                    onDoubleClick={() => beginCanvasRename(project, canvas.id, canvas.name)}
                  >
                    <SidebarCanvasTitle name={canvas.name} />
                  </button>
                  <RadixDropdownMenu.Root>
                    <RadixDropdownMenu.Trigger asChild>
                      <IconButton
                        className="sidebar-canvas-menu-trigger"
                        filled={false}
                        icon="dots-horizontal"
                        size="sm"
                        aria-label={t("canvasItem.more")}
                        aria-haspopup="menu"
                        onPointerDown={(event) => event.stopPropagation()}
                      />
                    </RadixDropdownMenu.Trigger>
                    <RadixDropdownMenu.Portal>
                      <RadixDropdownMenu.Content className="dropdown-content sidebar-context-content" side="right" sideOffset={6} align="start">
                        <DropdownMenu className="sidebar-context-menu" role="menu">
                          <RadixDropdownMenu.Item asChild onSelect={() => beginCanvasRename(project, canvas.id, canvas.name)}>
                            <DropdownMenuItem icon="edit" label={t("canvasItem.rename")} role="menuitem" />
                          </RadixDropdownMenu.Item>
                          {(project.canvases?.length ?? 0) > 1 ? (
                            <RadixDropdownMenu.Item
                              asChild
                              onSelect={() => {
                                if (window.confirm(t("canvasItem.deleteConfirm", { name: canvas.name }))) {
                                  void onDeleteCanvas(project.path, canvas.id);
                                }
                              }}
                            >
                              <DropdownMenuItem className="is-destructive" icon="trash" label={t("canvasItem.delete")} role="menuitem" />
                            </RadixDropdownMenu.Item>
                          ) : null}
                        </DropdownMenu>
                      </RadixDropdownMenu.Content>
                    </RadixDropdownMenu.Portal>
                  </RadixDropdownMenu.Root>
                </div>
                );
              })}
            </div>
          ) : null}
          </Fragment>
        ))}
        </div>
      </div>

      <RadixDialog.Root open={Boolean(renameTarget)} onOpenChange={(open) => { if (!open) setRenameTarget(null); }}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="sidebar-rename-overlay" />
          <RadixDialog.Content
            className="sidebar-rename-dialog"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              renameInputRef.current?.focus();
              renameInputRef.current?.select();
            }}
          >
            <RadixDialog.Title className="sidebar-rename-title">
              {renameTarget?.kind === "project" ? t("projectItem.renameTitle") : t("canvasItem.renameTitle")}
            </RadixDialog.Title>
            <form className="sidebar-rename-form" onSubmit={(event) => void commitRename(event)}>
              <input
                ref={renameInputRef}
                className="sidebar-rename-input"
                value={renameValue}
                maxLength={80}
                onChange={(event) => setRenameValue(event.target.value)}
                aria-label={renameTarget?.kind === "project" ? t("projectItem.renameTitle") : t("canvasItem.renameTitle")}
              />
              <div className="sidebar-rename-actions">
                <RadixDialog.Close asChild>
                  <button className="sidebar-rename-button is-secondary" type="button">{t("sidebar.renameCancel")}</button>
                </RadixDialog.Close>
                <button className="sidebar-rename-button is-primary" type="submit" disabled={!renameValue.trim()}>{t("sidebar.renameSave")}</button>
              </div>
            </form>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    </aside>
  );
}
