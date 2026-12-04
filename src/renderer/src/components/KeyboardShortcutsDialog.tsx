import { useMemo, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { shortcuts } from "../lib/shortcuts";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui/icon";
import { IconButton } from "./ui/icon-button";

interface ShortcutEntry {
  category: "general" | "canvas" | "selection" | "nodes";
  name: { zh: string; en: string };
  keys: string;
}

const entries: ShortcutEntry[] = [
  { category: "general", name: { zh: "搜索项目", en: "Search projects" }, keys: shortcuts.openSearch },
  { category: "general", name: { zh: "打开设置", en: "Open settings" }, keys: shortcuts.openSettings },
  { category: "general", name: { zh: "打开快捷键面板", en: "Open shortcuts" }, keys: "⌘/" },
  { category: "general", name: { zh: "新建项目", en: "Create project" }, keys: shortcuts.addProject },
  { category: "general", name: { zh: "新建节点", en: "Create node" }, keys: shortcuts.addNode },
  { category: "general", name: { zh: "切换侧边栏", en: "Toggle sidebar" }, keys: shortcuts.toggleSidebar },
  { category: "canvas", name: { zh: "适应画布", en: "Fit canvas" }, keys: shortcuts.fitCanvas },
  { category: "canvas", name: { zh: "选择工具", en: "Select tool" }, keys: shortcuts.selectTool },
  { category: "canvas", name: { zh: "平移工具", en: "Pan tool" }, keys: shortcuts.panTool },
  { category: "canvas", name: { zh: "创建分区", en: "Create section" }, keys: shortcuts.sectionTool },
  { category: "canvas", name: { zh: "撤销", en: "Undo" }, keys: shortcuts.undo },
  { category: "canvas", name: { zh: "重做", en: "Redo" }, keys: shortcuts.redo },
  { category: "canvas", name: { zh: "切换任务清单", en: "Toggle task list" }, keys: shortcuts.taskList },
  { category: "canvas", name: { zh: "打开提示词预览", en: "Open prompt preview" }, keys: shortcuts.openMarkdown },
  { category: "selection", name: { zh: "复制节点或分区", en: "Copy nodes or sections" }, keys: shortcuts.copySelection },
  { category: "selection", name: { zh: "剪切节点或分区", en: "Cut nodes or sections" }, keys: shortcuts.cutSelection },
  { category: "selection", name: { zh: "粘贴节点或分区", en: "Paste nodes or sections" }, keys: shortcuts.pasteSelection },
  { category: "nodes", name: { zh: "运行当前节点", en: "Run selected node" }, keys: shortcuts.runCurrentTask },
  { category: "selection", name: { zh: "编组", en: "Group" }, keys: shortcuts.group },
  { category: "selection", name: { zh: "取消编组", en: "Ungroup" }, keys: shortcuts.ungroup },
  { category: "selection", name: { zh: "自动布局", en: "Auto layout" }, keys: shortcuts.autoLayout }
];

const categoryTitles = {
  zh: { general: "常用", canvas: "画布", selection: "选择与布局", nodes: "节点" },
  en: { general: "General", canvas: "Canvas", selection: "Selection & layout", nodes: "Nodes" }
};

export function KeyboardShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): ReactElement {
  const { language } = useI18n();
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return entries.filter((entry) => !needle || `${entry.name.zh} ${entry.name.en} ${entry.keys}`.toLocaleLowerCase().includes(needle));
  }, [query]);
  const languageKey = language === "zh" ? "zh" : "en";
  const categoryOrder: ShortcutEntry["category"][] = ["general", "canvas", "selection", "nodes"];
  const emptyText = languageKey === "zh" ? "没有匹配的快捷键" : "No matching shortcuts";

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="settings-dialog-overlay" />
        <RadixDialog.Content className="settings-dialog-content shortcuts-dialog" aria-describedby={undefined}>
          <header className="shortcuts-dialog-header">
            <div>
              <RadixDialog.Title className="shortcuts-dialog-title">{languageKey === "zh" ? "键盘快捷键" : "Keyboard shortcuts"}</RadixDialog.Title>
              <p>{languageKey === "zh" ? "搜索并查看 Scatter 快捷键" : "Search and browse Scatter shortcuts"}</p>
            </div>
            <RadixDialog.Close asChild>
              <IconButton className="settings-dialog-close" filled={false} icon="x" size="sm" aria-label={languageKey === "zh" ? "关闭快捷键" : "Close shortcuts"} />
            </RadixDialog.Close>
          </header>
          <label className="shortcuts-search">
            <Icon name="search" size={17} />
            <input autoFocus value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder={languageKey === "zh" ? "搜索快捷键" : "Search shortcuts"} aria-label={languageKey === "zh" ? "搜索快捷键" : "Search shortcuts"} />
            {query ? <button type="button" onClick={() => setQuery("")} aria-label={languageKey === "zh" ? "清除搜索" : "Clear search"}><Icon name="x" size={14} /></button> : null}
          </label>
          <div className="shortcuts-dialog-list">
            {categoryOrder.map((category) => {
              const categoryEntries = visible.filter((entry) => entry.category === category);
              if (!categoryEntries.length) return null;
              return (
                <section className="shortcuts-category" key={category}>
                  <h3>{categoryTitles[languageKey][category]}</h3>
                  {categoryEntries.map((entry) => <div className="shortcut-row" key={`${entry.category}:${entry.name.en}`}><span>{entry.name[languageKey]}</span><kbd>{entry.keys}</kbd></div>)}
                </section>
              );
            })}
            {!visible.length ? <p className="shortcuts-empty">{emptyText}</p> : null}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
