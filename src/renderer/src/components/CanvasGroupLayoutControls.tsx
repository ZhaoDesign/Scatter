import type { ReactElement } from "react";
import type { CanvasGroupLayout, CanvasGroupLayoutAxis, CanvasGroupCrossAlignment } from "../../../shared/types";
import { useI18n } from "../lib/i18n";

export interface CanvasGroupLayoutControlsProps {
  layout: CanvasGroupLayout;
  onChange: (patch: Partial<CanvasGroupLayout>) => void;
}

const flows: Array<{ axis: CanvasGroupLayoutAxis; glyph: string; labelKey: string }> = [
  { axis: "vertical", glyph: "↕", labelKey: "canvas.flowVertical" },
  { axis: "horizontal", glyph: "↔", labelKey: "canvas.flowHorizontal" },
  { axis: "grid", glyph: "▦", labelKey: "canvas.flowGrid" }
];

const paddingKeys = ["top", "right", "bottom", "left"] as const;

function clamp(value: number, max = 1200): number {
  return Math.min(max, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
}

export function CanvasGroupLayoutControls({ layout, onChange }: CanvasGroupLayoutControlsProps): ReactElement {
  const { t } = useI18n();
  const alignX = layout.alignX ?? (layout.axis === "vertical" ? layout.alignment : "start");
  const alignY = layout.alignY ?? (layout.axis === "horizontal" ? layout.alignment : "start");
  const gridColumns = Math.max(1, Math.min(50, Math.round(layout.gridColumns || 2)));

  return (
    <div className="canvas-group-layout-controls">
      <div className="canvas-group-layout-block">
        <span className="canvas-group-layout-label">{t("canvas.flow")}</span>
        <div className="canvas-group-flow-options" role="group" aria-label={t("canvas.flow")}>
          {flows.map((flow) => (
            <button
              key={flow.axis}
              className={`canvas-group-flow-option ${layout.axis === flow.axis ? "is-active" : ""}`}
              type="button"
              aria-label={t(flow.labelKey as "canvas.flowVertical")}
              aria-pressed={layout.axis === flow.axis}
              onClick={() => onChange({ axis: flow.axis })}
            >
              <span aria-hidden="true">{flow.glyph}</span>
            </button>
          ))}
        </div>
      </div>

      {layout.axis === "grid" ? (
        <label className="canvas-group-layout-field">
          <span>{t("canvas.gridColumns")}</span>
          <input
            type="number"
            min="1"
            max="50"
            value={gridColumns}
            onChange={(event) => onChange({ gridColumns: clamp(Number(event.currentTarget.value), 50) || 1 })}
          />
        </label>
      ) : null}

      <div className="canvas-group-layout-two-column">
        <div className="canvas-group-layout-block">
          <span className="canvas-group-layout-label">{t("canvas.alignment")}</span>
          <div className="canvas-group-alignment-grid" role="group" aria-label={t("canvas.alignment")}>
            {(["start", "center", "end"] as CanvasGroupCrossAlignment[]).flatMap((y) =>
              (["start", "center", "end"] as CanvasGroupCrossAlignment[]).map((x) => {
                const active = alignX === x && alignY === y;
                return (
                  <button
                    key={`${x}-${y}`}
                    type="button"
                    className={`canvas-group-alignment-option ${active ? "is-active" : ""}`}
                    aria-label={t("canvas.alignmentPosition", { x: t(`canvas.align.${x}` as "canvas.align.start"), y: t(`canvas.align.${y}` as "canvas.align.start") })}
                    aria-pressed={active}
                    onClick={() => onChange({ alignX: x, alignY: y })}
                  >
                    <span aria-hidden="true" />
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="canvas-group-layout-block">
          <span className="canvas-group-layout-label">{t("canvas.spacing")}</span>
          <div className="canvas-group-layout-fields">
            <label className="canvas-group-layout-field is-compact" title={t("canvas.horizontalSpacing")}>
              <span aria-label={t("canvas.horizontalSpacing")}>↔</span>
              <input
                aria-label={t("canvas.horizontalSpacing")}
                type="number"
                min="0"
                max="800"
                value={layout.gapX ?? layout.gap}
                onChange={(event) => onChange({ gapX: clamp(Number(event.currentTarget.value), 800) })}
              />
            </label>
            <label className="canvas-group-layout-field is-compact" title={t("canvas.verticalSpacing")}>
              <span aria-label={t("canvas.verticalSpacing")}>↕</span>
              <input
                aria-label={t("canvas.verticalSpacing")}
                type="number"
                min="0"
                max="800"
                value={layout.gapY ?? layout.gap}
                onChange={(event) => onChange({ gapY: clamp(Number(event.currentTarget.value), 800) })}
              />
            </label>
          </div>
        </div>
      </div>

      <div className="canvas-group-layout-block">
        <span className="canvas-group-layout-label">{t("canvas.padding")}</span>
        <div className="canvas-group-padding-fields">
          {paddingKeys.map((key) => (
            <label className="canvas-group-layout-field is-compact" key={key}>
              <span>{t(`canvas.padding.${key}` as "canvas.padding.top")}</span>
              <input
                aria-label={t(`canvas.padding.${key}` as "canvas.padding.top")}
                type="number"
                min="0"
                max="1200"
                value={layout.padding[key]}
                onChange={(event) => onChange({ padding: { ...layout.padding, [key]: clamp(Number(event.currentTarget.value)) } })}
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
