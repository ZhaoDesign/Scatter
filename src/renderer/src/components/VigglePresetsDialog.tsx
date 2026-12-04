import { useEffect, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { VigglePreset, VigglePresetSettings } from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { IconButton } from "./ui/icon-button";
import { KitButton } from "./ui/kit-button";

interface VigglePresetsDialogProps {
  open: boolean;
  currentSettings: VigglePresetSettings;
  onOpenChange: (open: boolean) => void;
  onApply: (settings: VigglePresetSettings) => void;
  onApplyNew: (settings: VigglePresetSettings) => void;
}

export function VigglePresetsDialog({ open, currentSettings, onOpenChange, onApply, onApplyNew }: VigglePresetsDialogProps): ReactElement {
  const { t } = useI18n();
  const [presets, setPresets] = useState<VigglePreset[]>([]);
  const [name, setName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    if (!open) return;
    void window.scatter.listVigglePresets().then(setPresets).catch(() => setPresets([]));
  }, [open ]);

  async function save(): Promise<void> {
    const next = await window.scatter.saveVigglePreset({ name: name.trim() || "Viggle Remake", settings: currentSettings });
    setPresets(next);
    setName("");
  }

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="settings-dialog-overlay" />
        <RadixDialog.Content className="settings-dialog-content presets-dialog" aria-describedby={undefined}>
          <header className="settings-dialog-header">
            <RadixDialog.Title className="settings-dialog-title">{t("presets.title")}</RadixDialog.Title>
            <RadixDialog.Close asChild>
              <IconButton className="settings-dialog-close" filled={false} icon="x" size="sm" aria-label={t("presets.close")} />
            </RadixDialog.Close>
          </header>
          <div className="settings-dialog-body presets-dialog-body">
            <div className="settings-dialog-pixverse-controls presets-dialog-controls">
              <input className="media-filter-search" value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder={t("presets.namePlaceholder")} aria-label={t("presets.namePlaceholder")} />
              <KitButton filled size="sm" onClick={() => void save()}>{t("presets.saveCurrent")}</KitButton>
            </div>
            {presets.length === 0 ? <p className="empty-copy">{t("presets.empty")}</p> : presets.map((preset) => (
              <article key={preset.id} className="history-version-row preset-version-row">
                <div className="preset-version-copy">
                  {renamingId === preset.id ? (
                    <input className="media-filter-search" value={renameValue} onChange={(e) => setRenameValue(e.currentTarget.value)} onBlur={() => { void window.scatter.renameVigglePreset(preset.id, renameValue).then(setPresets); setRenamingId(null); }} autoFocus />
                  ) : <strong>{preset.name}</strong>}
                  <p className="settings-dialog-pixverse-description preset-version-description">{preset.settings.enhanceMode}{preset.settings.watermark ? ` · ${t("workflow.viggleWatermark")}` : ""}{preset.settings.prompt ? ` · ${preset.settings.prompt}` : ""}</p>
                </div>
                <div className="settings-dialog-pixverse-actions preset-version-actions">
                  <KitButton filled size="sm" className="preset-action-primary" onClick={() => { onApply(preset.settings); onOpenChange(false); }}>{t("presets.apply")}</KitButton>
                  <KitButton filled={false} size="sm" onClick={() => { onApplyNew(preset.settings); onOpenChange(false); }}>{t("presets.applyNew")}</KitButton>
                  <KitButton filled={false} size="sm" onClick={() => { setRenamingId(preset.id); setRenameValue(preset.name); }}>{t("presets.rename")}</KitButton>
                  <KitButton filled={false} alert size="sm" onClick={() => void window.scatter.deleteVigglePreset(preset.id).then(setPresets)}>{t("presets.delete")}</KitButton>
                </div>
              </article>
            ))}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
