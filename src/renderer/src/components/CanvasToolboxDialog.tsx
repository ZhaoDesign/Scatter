import { useEffect, useMemo, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { CanvasGroupToolboxSummary } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import type { TranslationKey } from "../lib/translations";
import characterOutfitImage from "../assets/toolbox-presets/character-outfit.webp";
import sceneMultiCameraImage from "../assets/toolbox-presets/scene-multicamera.webp";
import partialRedrawImage from "../assets/toolbox-presets/partial-redraw.webp";
import sceneAtmosphereImage from "../assets/toolbox-presets/scene-atmosphere.webp";
import characterMultiViewImage from "../assets/toolbox-presets/character-multiview.webp";
import upscale480pImage from "../assets/toolbox-presets/upscale-480p.webp";
import { Icon } from "./ui/icon";
import { TooltipAnchor } from "./ui/tooltip";

type ToolboxLayout = "grid" | "list";
type ToolboxTab = "preset" | "personal";

interface CanvasToolboxPreset {
  id: string;
  titleKey: TranslationKey;
  descriptionKey: TranslationKey;
  image: string;
}

const PRESETS: CanvasToolboxPreset[] = [
  { id: "outfit", titleKey: "canvas.toolboxPresetOutfit", descriptionKey: "canvas.toolboxPresetOutfitDescription", image: characterOutfitImage },
  { id: "multi-camera", titleKey: "canvas.toolboxPresetMultiCamera", descriptionKey: "canvas.toolboxPresetMultiCameraDescription", image: sceneMultiCameraImage },
  { id: "partial-redraw", titleKey: "canvas.toolboxPresetPartialRedraw", descriptionKey: "canvas.toolboxPresetPartialRedrawDescription", image: partialRedrawImage },
  { id: "atmosphere", titleKey: "canvas.toolboxPresetAtmosphere", descriptionKey: "canvas.toolboxPresetAtmosphereDescription", image: sceneAtmosphereImage },
  { id: "multi-view", titleKey: "canvas.toolboxPresetMultiView", descriptionKey: "canvas.toolboxPresetMultiViewDescription", image: characterMultiViewImage },
  { id: "upscale", titleKey: "canvas.toolboxPresetUpscale", descriptionKey: "canvas.toolboxPresetUpscaleDescription", image: upscale480pImage }
];

interface CanvasToolboxDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyPreset: (presetId: string) => void;
  onInsertPersonal: (templateId: string) => Promise<void>;
  selectedNodeCount: number;
  onSaveSelection: (name: string) => Promise<CanvasGroupToolboxSummary[]>;
}

export function CanvasToolboxDialog({ open, onOpenChange, onApplyPreset, onInsertPersonal, selectedNodeCount, onSaveSelection }: CanvasToolboxDialogProps): ReactElement {
  const { t, language } = useI18n();
  const [canvasPosition, setCanvasPosition] = useState<{ left: number; bottom: number } | null>(null);
  const [tab, setTab] = useState<ToolboxTab>("preset");
  const [layout, setLayout] = useState<ToolboxLayout>("grid");
  const [query, setQuery] = useState("");
  const [personalEntries, setPersonalEntries] = useState<CanvasGroupToolboxSummary[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [loadingPersonal, setLoadingPersonal] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingSelection, setSavingSelection] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const canvas = document.querySelector<HTMLElement>(".canvas-shell");
    if (!canvas) return;
    const updatePosition = (): void => {
      const bounds = canvas.getBoundingClientRect();
      setCanvasPosition({
        left: bounds.left + bounds.width / 2,
        bottom: Math.max(16, window.innerHeight - bounds.bottom + 60)
      });
    };
    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(canvas);
    window.addEventListener("resize", updatePosition);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updatePosition);
    };
  }, [open]);

  useEffect(() => {
    if (!open || tab !== "personal") return;
    let active = true;
    setLoadingPersonal(true);
    setError("");
    void window.scatter.listCanvasGroupToolbox().then((entries) => {
      if (active) setPersonalEntries(entries);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : t("canvas.toolboxLoadFailed"));
    }).finally(() => {
      if (active) setLoadingPersonal(false);
    });
    return () => { active = false; };
  }, [open, tab, t]);

  useEffect(() => {
    if (open) return;
    setQuery("");
    setError("");
  }, [open]);

  const normalizedQuery = query.trim().toLocaleLowerCase(language === "zh" ? "zh-CN" : "en-US");
  const filteredPresets = useMemo(() => PRESETS.filter((preset) => {
    if (!normalizedQuery) return true;
    return `${t(preset.titleKey)} ${t(preset.descriptionKey)}`.toLocaleLowerCase(language === "zh" ? "zh-CN" : "en-US").includes(normalizedQuery);
  }), [language, normalizedQuery, t]);
  const filteredPersonal = useMemo(() => personalEntries.filter((entry) => !normalizedQuery || entry.name.toLocaleLowerCase(language === "zh" ? "zh-CN" : "en-US").includes(normalizedQuery)), [language, normalizedQuery, personalEntries]);

  async function insertPersonal(templateId: string): Promise<void> {
    setBusyId(templateId);
    setError("");
    try {
      await onInsertPersonal(templateId);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.toolboxInsertFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function saveSelection(): Promise<void> {
    if (!templateName.trim() || !selectedNodeCount) return;
    setSavingSelection(true);
    setError("");
    try {
      setPersonalEntries(await onSaveSelection(templateName.trim()));
      setTemplateName("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.toolboxSaveFailed"));
    } finally {
      setSavingSelection(false);
    }
  }

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <RadixDialog.Portal>
        <RadixDialog.Content
          className="xyq-toolbox-dialog"
          aria-describedby="xyq-toolbox-description"
          style={canvasPosition ? { left: `${canvasPosition.left}px`, bottom: `${canvasPosition.bottom}px` } : undefined}
        >
          <header className="xyq-toolbox-header">
            <div className="xyq-toolbox-heading-row">
              <RadixDialog.Title className="xyq-toolbox-title">{t("canvas.presetToolboxTitle")}</RadixDialog.Title>
              <div className="xyq-toolbox-layout-switch" role="group" aria-label={t("canvas.toolboxLayout")}>
                <button type="button" className={layout === "list" ? "is-active" : ""} aria-label={t("canvas.toolboxListView")} aria-pressed={layout === "list"} onClick={() => setLayout("list")}>
                  <Icon name="xyq-list" size={20} />
                </button>
                <button type="button" className={layout === "grid" ? "is-active" : ""} aria-label={t("canvas.toolboxGridView")} aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}>
                  <Icon name="xyq-grid" size={20} />
                </button>
              </div>
            </div>
            <div className="xyq-toolbox-header-actions">
              <TooltipAnchor label={t("canvas.toolboxUsageHint")}>
                <button type="button" className="xyq-toolbox-icon-button" aria-label={t("canvas.toolboxUsageHint")}>
                  <Icon name="question-mark-circle" size={20} />
                </button>
              </TooltipAnchor>
              <RadixDialog.Close asChild>
                <button type="button" className="xyq-toolbox-icon-button" aria-label={t("canvas.toolboxClose")}>
                  <Icon name="x" size={20} />
                </button>
              </RadixDialog.Close>
            </div>
          </header>
          <RadixDialog.Description id="xyq-toolbox-description" className="xyq-toolbox-description">{t("canvas.toolboxUsageHint")}</RadixDialog.Description>

          <div className="xyq-toolbox-controls">
            <div className="xyq-toolbox-tabs" role="tablist" aria-label={t("canvas.presetToolboxTitle")}>
              <button type="button" role="tab" aria-selected={tab === "preset"} className={tab === "preset" ? "is-active" : ""} onClick={() => setTab("preset")}>{t("canvas.toolboxPresetsTab")}</button>
              <button type="button" role="tab" aria-selected={tab === "personal"} className={tab === "personal" ? "is-active" : ""} onClick={() => setTab("personal")}>{t("canvas.toolboxPersonalTab")}</button>
            </div>
            <label className="xyq-toolbox-search">
              <Icon name="search" size={18} />
              <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder={t("canvas.toolboxSearchByName")} />
            </label>
          </div>

          {tab === "preset" ? (
            <div className={`xyq-toolbox-cards is-${layout}`} role="tabpanel" aria-label={t("canvas.toolboxPresetsTab")}>
              {filteredPresets.map((preset) => (
                <article className={`xyq-toolbox-card xyq-toolbox-card-${preset.id}`} key={preset.id}>
                  <button type="button" className="xyq-toolbox-card-main" onClick={() => { onApplyPreset(preset.id); onOpenChange(false); }} aria-label={`${t("canvas.toolboxUsePreset")}: ${t(preset.titleKey)}`}>
                    <span className={`xyq-toolbox-preview xyq-toolbox-preview-${preset.id}`} aria-hidden="true">
                      <img src={preset.image} alt="" loading="lazy" draggable={false} />
                    </span>
                    <span className="xyq-toolbox-card-caption">
                      <strong>{t(preset.titleKey)}</strong>
                      {layout === "list" ? <span>{t(preset.descriptionKey)}</span> : null}
                    </span>
                  </button>
                </article>
              ))}
              {!filteredPresets.length ? <p className="xyq-toolbox-empty">{t("canvas.toolboxNoMatches")}</p> : null}
            </div>
          ) : (
            <div className="xyq-toolbox-personal-panel" role="tabpanel" aria-label={t("canvas.toolboxPersonalTab")}>
              {selectedNodeCount > 0 || personalEntries.length > 0 ? (
                <form className="xyq-toolbox-save-selection" onSubmit={(event) => { event.preventDefault(); void saveSelection(); }}>
                  <div className="xyq-toolbox-save-copy">
                    <strong>{t("canvas.toolboxPersonalSaveTitle")}</strong>
                    <span>{t("canvas.toolboxPersonalSaveCount", { count: selectedNodeCount })}</span>
                  </div>
                  <input value={templateName} maxLength={80} onChange={(event) => setTemplateName(event.currentTarget.value)} placeholder={t("canvas.toolboxPersonalNamePlaceholder")} />
                  <button type="submit" disabled={savingSelection || !selectedNodeCount || !templateName.trim()}>{savingSelection ? t("canvas.toolboxSaving") : t("canvas.toolboxSaveSelection")}</button>
                </form>
              ) : null}
              <div className={`xyq-toolbox-cards xyq-toolbox-personal-cards is-${layout}`}>
                {loadingPersonal ? <p className="xyq-toolbox-empty">{t("canvas.toolboxLoading")}</p> : null}
                {!loadingPersonal && !filteredPersonal.length ? (
                  <div className="xyq-toolbox-empty-personal">
                    <strong>{t(normalizedQuery ? "canvas.toolboxNoMatches" : "canvas.toolboxPersonalEmpty")}</strong>
                    {!normalizedQuery ? <span>{t("canvas.toolboxPersonalSaveHint")}</span> : null}
                  </div>
                ) : null}
                {filteredPersonal.map((entry) => (
                  <article className="xyq-toolbox-personal-card" key={entry.id}>
                    <span className="xyq-toolbox-personal-icon"><Icon name="xyq-toolbox" size={22} /></span>
                    <div className="xyq-toolbox-personal-copy">
                      <strong title={entry.name}>{entry.name}</strong>
                      <span>{t("canvas.toolboxCounts", { nodes: entry.nodeCount, groups: entry.groupCount })} · {new Date(entry.updatedAt).toLocaleDateString(language === "zh" ? "zh-CN" : "en-US")}</span>
                    </div>
                    <button type="button" className="xyq-toolbox-personal-insert" disabled={busyId === entry.id} onClick={() => void insertPersonal(entry.id)}>{busyId === entry.id ? t("canvas.toolboxInserting") : t("canvas.toolboxInsert")}</button>
                  </article>
                ))}
              </div>
            </div>
          )}
          {error ? <p className="xyq-toolbox-error" role="alert">{error}</p> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
