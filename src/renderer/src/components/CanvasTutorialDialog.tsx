import * as RadixDialog from "@radix-ui/react-dialog";
import type { ReactElement } from "react";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";

interface CanvasTutorialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CanvasTutorialDialog({ open, onOpenChange }: CanvasTutorialDialogProps): ReactElement {
  const { t, language } = useI18n();
  const sections = [
    { title: language === "zh" ? "创建节点" : "Create nodes", description: t("canvas.tutorial.addNodes"), icon: "xyq-add" },
    { title: language === "zh" ? "连接节点" : "Connect nodes", description: t("canvas.tutorial.connectNodes"), icon: "xyq-pointer" },
    { title: language === "zh" ? "节点操作" : "Node actions", description: t("canvas.tutorial.nodeMenu"), icon: "dots-horizontal" },
    { title: language === "zh" ? "多轨编辑" : "Multitrack editing", description: t("canvas.tutorial.multitrack"), icon: "xyq-multitrack" }
  ];

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="settings-dialog-overlay" />
        <RadixDialog.Content className="settings-dialog-content xyq-canvas-tutorial-dialog" aria-describedby="xyq-canvas-tutorial-description">
          <header className="xyq-canvas-tutorial-header">
            <div>
              <RadixDialog.Title className="xyq-canvas-tutorial-title">{t("canvas.tutorial.title")}</RadixDialog.Title>
              <RadixDialog.Description id="xyq-canvas-tutorial-description">
                {language === "zh" ? "快速了解画布中的常用操作" : "A quick guide to common canvas actions"}
              </RadixDialog.Description>
            </div>
            <RadixDialog.Close asChild>
              <button type="button" className="xyq-canvas-tutorial-close" aria-label={t("canvas.tutorial.close")}>
                <Icon name="x" size={18} />
              </button>
            </RadixDialog.Close>
          </header>
          <div className="xyq-canvas-tutorial-sections">
            {sections.map((section, index) => (
              <section className="xyq-canvas-tutorial-step" key={section.title}>
                <span className="xyq-canvas-tutorial-step-icon" aria-hidden="true"><Icon name={section.icon} size={18} /></span>
                <div>
                  <h3>{section.title}</h3>
                  <p>{section.description}</p>
                </div>
                <span className="xyq-canvas-tutorial-step-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              </section>
            ))}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
