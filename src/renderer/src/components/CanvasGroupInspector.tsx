import { useEffect, useState, type ReactElement } from "react";
import type { CanvasGroup, CanvasGroupAppearance, CanvasGroupLayout } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { CanvasGroupLayoutControls } from "./CanvasGroupLayoutControls";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

export interface CanvasGroupInspectorProps {
  group: CanvasGroup;
  bounds: { x: number; y: number; width: number; height: number };
  onClose: () => void;
  onRename: (name: string) => void;
  onResize: (width: number, height: number, dimension: "width" | "height") => void;
  onSetSizing: (dimension: "width" | "height", mode: "fixed" | "hug") => void;
  onToggleLayout: () => void;
  onLayoutChange: (patch: Partial<CanvasGroupLayout>) => void;
  onAppearanceChange: (patch: Partial<CanvasGroupAppearance>) => void;
}

const DEFAULT_APPEARANCE: CanvasGroupAppearance = {
  opacity: 100,
  radius: 16,
  cornerRadii: { topLeft: 16, topRight: 16, bottomRight: 16, bottomLeft: 16 },
  fill: "#d9d9d9",
  fillOpacity: 8,
  fillVisible: true,
  stroke: "#818181",
  strokeWidth: 1,
  strokeVisible: true,
  clipContent: false
};

const cornerKeys = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;

export function CanvasGroupInspector({
  group,
  bounds,
  onClose,
  onRename,
  onResize,
  onSetSizing,
  onToggleLayout,
  onLayoutChange,
  onAppearanceChange
}: CanvasGroupInspectorProps): ReactElement {
  const { t } = useI18n();
  const [name, setName] = useState(group.name);
  const appearance = { ...DEFAULT_APPEARANCE, ...group.appearance };
  const corners = { ...DEFAULT_APPEARANCE.cornerRadii!, ...group.appearance?.cornerRadii };

  useEffect(() => setName(group.name), [group.id, group.name]);

  const updateCorner = (key: typeof cornerKeys[number], value: number): void => {
    const next = { ...corners, [key]: Math.min(120, Math.max(0, Number.isFinite(value) ? value : 0)) };
    onAppearanceChange({ cornerRadii: next, radius: Math.max(next.topLeft, next.topRight, next.bottomRight, next.bottomLeft) });
  };

  return (
    <aside className="right-drawer is-node is-floating is-open canvas-group-inspector nodrag nopan" aria-label={t("canvas.sectionProperties")} onPointerDown={(event) => event.stopPropagation()}>
      <div className="task-sidebar node-detail-sidebar canvas-group-inspector-content">
      <header className="node-detail-header canvas-group-inspector-header">
        <div className="canvas-group-inspector-heading">
          <Icon name="section-frame" size={18} />
          <input
            className="node-detail-title"
            aria-label={t("canvas.sectionName")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            onBlur={() => { if (name.trim() && name !== group.name) onRename(name.trim()); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") { setName(group.name); event.currentTarget.blur(); }
            }}
          />
        </div>
        <IconButton filled={false} icon="x" size="sm" aria-label={t("canvas.closeSectionProperties")} onClick={onClose} />
      </header>

      <div className="node-detail-scroll node-detail-pane canvas-group-inspector-body">
        <section className="canvas-group-inspector-section">
          <div className="canvas-group-inspector-section-heading">
            <strong>{t("canvas.groupLayout")}</strong>
            <button
              className={`canvas-group-layout-toggle-button ${group.layout ? "is-active" : ""}`}
              type="button"
              aria-label={t("canvas.customLayout")}
              aria-pressed={Boolean(group.layout)}
              onClick={onToggleLayout}
            >
              <span aria-hidden="true">{group.layout ? "✓" : "+"}</span>
            </button>
          </div>

          <div className="canvas-group-inspector-dimensions">
            <label>
              <span>{t("canvas.width")}</span>
              <div className="canvas-group-size-control">
                <input type="number" min="80" max="10000" value={Math.round(bounds.width)} onChange={(event) => onResize(Number(event.currentTarget.value), bounds.height, "width")} />
                {group.layout ? <button type="button" className={group.layout.widthSizing === "hug" ? "is-active" : ""} aria-pressed={group.layout.widthSizing === "hug"} onClick={() => onSetSizing("width", group.layout?.widthSizing === "hug" ? "fixed" : "hug")}>{group.layout.widthSizing === "hug" ? t("canvas.sizeFit") : t("canvas.fixed")}</button> : null}
              </div>
            </label>
            <label>
              <span>{t("canvas.height")}</span>
              <div className="canvas-group-size-control">
                <input type="number" min="60" max="10000" value={Math.round(bounds.height)} onChange={(event) => onResize(bounds.width, Number(event.currentTarget.value), "height")} />
                {group.layout ? <button type="button" className={group.layout.heightSizing === "hug" ? "is-active" : ""} aria-pressed={group.layout.heightSizing === "hug"} onClick={() => onSetSizing("height", group.layout?.heightSizing === "hug" ? "fixed" : "hug")}>{group.layout.heightSizing === "hug" ? t("canvas.sizeFit") : t("canvas.fixed")}</button> : null}
              </div>
            </label>
          </div>

          {group.layout ? <CanvasGroupLayoutControls layout={group.layout} onChange={onLayoutChange} /> : (
            <button className="canvas-group-enable-layout" type="button" onClick={onToggleLayout}>{t("canvas.enableAutoLayout")}</button>
          )}
          <label className="canvas-group-clip-toggle">
            <input type="checkbox" checked={Boolean(appearance.clipContent)} onChange={(event) => onAppearanceChange({ clipContent: event.currentTarget.checked })} />
            <span>{t("canvas.clipContent")}</span>
          </label>
        </section>

        <section className="canvas-group-inspector-section">
          <div className="canvas-group-inspector-section-heading"><strong>{t("canvas.appearance")}</strong><Icon name="eye" size={16} /></div>
          <div className="canvas-group-inspector-control-grid">
            <label>
              <span>{t("canvas.opacity")}</span>
              <div className="canvas-group-range-value">
                <input type="range" min="0" max="100" value={appearance.opacity} onChange={(event) => onAppearanceChange({ opacity: Number(event.currentTarget.value) })} />
                <output>{appearance.opacity}%</output>
              </div>
            </label>
            <div className="canvas-group-corners">
              <span>{t("canvas.cornerRadius")}</span>
              <div className="canvas-group-corner-grid">
                {cornerKeys.map((key) => (
                  <label className={`is-${key}`} key={key}>
                    <span aria-hidden="true" />
                    <input aria-label={t(`canvas.corner.${key}` as "canvas.corner.topLeft")} type="number" min="0" max="120" value={corners[key]} onChange={(event) => updateCorner(key, Number(event.currentTarget.value))} />
                  </label>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="canvas-group-inspector-section">
          <div className="canvas-group-inspector-section-heading">
            <strong>{t("canvas.fill")}</strong>
            <button type="button" className="canvas-group-style-toggle" aria-label={appearance.fillVisible ? t("canvas.hideFill") : t("canvas.addFill")} onClick={() => onAppearanceChange({ fillVisible: !appearance.fillVisible })}>
              <Icon name={appearance.fillVisible ? "minus" : "plus"} size={16} />
            </button>
          </div>
          {appearance.fillVisible ? (
            <div className="canvas-group-style-row">
              <div className="canvas-group-color-input">
                <input type="color" aria-label={t("canvas.color")} value={appearance.fill} onChange={(event) => onAppearanceChange({ fill: event.currentTarget.value })} />
                <code>{appearance.fill.toUpperCase().replace("#", "")}</code>
                <span className="canvas-group-style-opacity">
                  <input aria-label={t("canvas.fillOpacity")} type="number" min="0" max="100" value={appearance.fillOpacity} onChange={(event) => onAppearanceChange({ fillOpacity: Number(event.currentTarget.value) })} />%
                </span>
              </div>
              <button type="button" className="canvas-group-style-visibility" aria-label={t("canvas.hideFill")} onClick={() => onAppearanceChange({ fillVisible: false })}><Icon name="eye" size={16} /></button>
            </div>
          ) : null}
        </section>

        <section className="canvas-group-inspector-section">
          <div className="canvas-group-inspector-section-heading">
            <strong>{t("canvas.stroke")}</strong>
            <button type="button" className="canvas-group-style-toggle" aria-label={appearance.strokeVisible ? t("canvas.hideStroke") : t("canvas.addStroke")} onClick={() => onAppearanceChange({ strokeVisible: !appearance.strokeVisible })}>
              <Icon name={appearance.strokeVisible ? "minus" : "plus"} size={16} />
            </button>
          </div>
          {appearance.strokeVisible ? (
            <div className="canvas-group-style-row">
              <div className="canvas-group-color-input">
                <input type="color" aria-label={t("canvas.color")} value={appearance.stroke} onChange={(event) => onAppearanceChange({ stroke: event.currentTarget.value })} />
                <code>{appearance.stroke.toUpperCase().replace("#", "")}</code>
                <span className="canvas-group-style-opacity">
                  <input aria-label={t("canvas.strokeWidth")} type="number" min="0" max="12" step="0.5" value={appearance.strokeWidth} onChange={(event) => onAppearanceChange({ strokeWidth: Number(event.currentTarget.value) })} />
                </span>
              </div>
              <button type="button" className="canvas-group-style-visibility" aria-label={t("canvas.hideStroke")} onClick={() => onAppearanceChange({ strokeVisible: false })}><Icon name="eye" size={16} /></button>
            </div>
          ) : null}
        </section>
      </div>
      </div>
    </aside>
  );
}
