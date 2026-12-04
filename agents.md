# Scatter Agent 说明

更新时间：2026-10-24

这份文件给后续参与 Scatter 的 AI agent 使用，记录项目概况、命令、目录、约定和容易踩坑的位置。修改架构、命令或协作规则时要同步更新。

## 项目概况

Scatter 是一个本地 Electron 桌面应用，用任务画布把节点、附件和连线关系转换成结构化提示词。项目数据保存在用户选择的本地文件夹 `.scatter` 目录中，附件会复制到 `.scatter/assets`，运行时把生成的 Markdown 发送给当前设置里的 AI 运行器。当前运行器支持 Codex 和 Claude CLI。

主要技术栈：

- Electron 39 + Electron Vite。
- React 19 + TypeScript。
- React Flow 作为画布。
- Zustand 管理 renderer 状态。
- Radix UI 用于 dropdown、dialog 和 switch。
- 本地 SVG 图标注册在 `src/renderer/src/components/ui/icon.tsx`。

## 常用命令

从仓库根目录运行：

```bash
npm run dev
npm run build:accessibility-guide
npm run typecheck
npm run build
npm run preview
npm run pack
npm run dist:mac
npm run dist:mac:publish
npm run dist:win
npm run dist:win:publish
```

代码改动至少运行 `npm run typecheck`。参考素材别名/角色的纯函数回归用 `npm run test:reference-assignments`（用 esbuild 转译领域模块后直接断言，不引入测试框架）。涉及原生辅助功能权限引导时运行 `npm run build:accessibility-guide`；该脚本在非 macOS 环境会跳过。涉及 UI 或交互时，运行 `npm run dev` 并手动验证相关流程。需要生成 macOS 可安装包时运行 `npm run dist:mac`，产物输出到 `release/`。需要生成 Windows x64 NSIS 安装包时运行 `npm run dist:win`。发布到 GitHub Releases 使用 `npm run dist:mac:publish` 和 `npm run dist:win:publish`，需要 `GH_TOKEN`。macOS 包使用 Developer ID 签名、hardened runtime 和公证；本机执行 `APPLE_KEYCHAIN_PROFILE=Asky npm run dist:mac`。签名身份和发布凭据配置见 README 的发布章节，不得恢复为 ad-hoc 或跳过公证。

## 目录地图

- `package.json`：脚本和依赖。
- `native/accessibility-guide/AccessibilityGuide.swift`：macOS 原生辅助功能拖拽授权引导 helper。
- `scripts/build-accessibility-guide.mjs`：编译 `ScatterAccessibilityGuide` helper 到 `build/accessibility-guide/`。
- `release/`：Electron Builder 输出目录，包含本地打包出的 `.dmg`、`.zip` 和 unpacked app。
- `.github/workflows/release.yml`：tag 或手动触发的 macOS / Windows GitHub Releases 发布流程。
- `electron.vite.config.ts`：main、preload、renderer 构建入口。
- `tsconfig.json`：严格 TypeScript 配置。
- `resources/app-icon.png`、`resources/app-icon.icns`、`resources/app-icon.ico`、`resources/app-icon.iconset`：应用图标资源。
- `src/shared/types.ts`：main、preload、renderer 共享的数据契约。
- `src/main/index.ts`：Electron 启动和 IPC 注册。
- `src/main/projectStore.ts`：项目文档、最近项目、附件持久化，以及提示词生成结果文件的受控准备和读取。
- `src/main/accessibilityPermission.ts`：macOS 辅助功能权限检查、申请、原生引导 helper 启动和旧 TCC 授权重置。
- `src/main/assistantBridge.ts`：AI 运行器分发。
- `src/main/codexBridge.ts`：Codex Desktop 集成。
- `src/main/claudeBridge.ts`：Claude CLI / Terminal 集成。
- `src/main/settingsStore.ts`：应用级设置持久化。
- `src/main/updateService.ts`：electron-updater 自动更新状态、检查、下载和安装重启。
- `src/main/i18n.ts`：main process 用户可见文案。
- `src/preload/index.ts`：类型化的 `window.scatter` API，包括提示词结果文件的受控 IPC。
- `src/renderer/src/App.tsx`：renderer 顶层逻辑。
- `src/renderer/src/store/scatterStore.ts`：Zustand 状态和 mutator。
- `src/renderer/src/lib/markdown.ts`：执行范围遍历和 Markdown 生成；通用提示词节点要求 AI 将最终提示词写入本地结果文件并在回复中展示，renderer 监听后自动回填。
- `src/renderer/src/lib/achievements.ts`：成就静态资源、名称、条件和展示顺序。
- `src/renderer/src/lib/translations.ts`：renderer 中英文词典。
- `src/renderer/src/lib/i18n.tsx`：renderer i18n context。
- `src/renderer/src/components`：业务组件。
- `src/renderer/src/components/WorkflowNode.tsx`：Seedance 工作流专用节点（图片/视频素材、绑定、逐帧分析和深度转换）；通用提示词与 Seedance 生成节点复用任务节点 UI。
- `src/renderer/src/components/nodeRuntimeActions.ts`：工作流节点共用的上传、连接、运行和节点操作回调。
- `src/renderer/src/domain/seedanceWorkflow.ts`：Seedance 节点默认值、媒体类型、分析分类和分析提示词。
- `src/main/depthConversion.ts`：本地 Depth Anything V2 转换编排，负责校验路径、模型和保存结果；不调用 PixVerse。
- `src/main/depthWorker.ts`：Electron utility process 中的 FFmpeg 解码/编码与 ONNX Runtime 推理，持续回传转换进度，避免阻塞 Electron 主进程。
- `src/renderer/src/components/AchievementsWall.tsx`：成就墙视图。
- `src/renderer/src/components/AchievementToast.tsx`：成就达成 toast。
- `src/renderer/src/components/AccessibilityPermissionDialog.tsx`：macOS 辅助功能权限引导弹窗。
- `src/renderer/src/components/AssistantProviderPreferenceDialog.tsx`：首次打开客户端时选择默认 AI 工具的偏好弹窗。
- `src/renderer/src/components/SearchDialog.tsx`：居中项目搜索弹窗。
- `src/renderer/src/components/SettingsDialog.tsx`：居中设置弹窗。
- `src/renderer/src/components/Topbar.tsx`：工作区顶部操作栏和更新按钮。
- `src/renderer/src/assets/achievements`：成就墙静态图片资源。
- `src/renderer/src/components/ui`：共享 UI primitive。
- `src/renderer/src/styles/app.css`：设计 token 和样式。

## 编辑约定

- 不要覆盖用户已有改动；这个仓库可能有未提交的无关修改。
- 改动范围尽量贴近当前请求。
- 数据契约变化优先改 `src/shared/types.ts`。
- Renderer 不直接使用 Node API，需要通过 preload IPC 调 main process。
- 项目数据默认保留在用户选择的本地项目文件夹里。
- 持久化 schema 尽量保持向后兼容；缺失字段在 `projectStore.ts` hydrate 时补齐。
- 新 UI 样式优先复用现有 CSS 变量和组件 primitive。
- UI 文案默认中文优先；新增或修改 Scatter 生成的 UI、空状态、状态、aria、title 或 Markdown 模板文案时，必须同步维护 `src/renderer/src/lib/translations.ts` 的中英文词条，不能在组件里写死单一语言。
- 图标优先使用现有 `Icon` 名称；需要新增时放到 `src/renderer/src/assets/icons`。
- 图标按钮必须复用 `src/renderer/src/components/ui/icon-button.tsx` 的 `IconButton`，不要在业务组件里手写 icon-only `<button>`；需要悬停说明或快捷键时复用 `src/renderer/src/components/ui/tooltip.tsx` 的 `TooltipAnchor`/`Tooltip`。

## 常见改动路径

数据模型变化：

- 更新 `src/shared/types.ts`。
- 更新 `src/main/projectStore.ts` 的默认值和 hydrate 逻辑。
- 更新 `src/renderer/src/store/scatterStore.ts`。
- 更新 `src/renderer/src/App.tsx` 中的保存和加载使用方式。
- 如果影响运行器上下文，更新 `src/renderer/src/lib/markdown.ts`。
- 同步更新 `design.md` 和 `agents.md`。

新增 IPC 能力：

- 在 `src/main/index.ts` 注册 handler。
- 在 main process 模块中实现需要权限的逻辑。
- 在 `src/preload/index.ts` 暴露类型化方法。
- 必要时更新 renderer 全局类型声明。
- Renderer 只能通过 `window.scatter` 调用。

应用设置变化：

- 更新 `src/shared/types.ts` 的 `AppSettings`、`AssistantProvider`、`LanguagePreference` 或 `ThemePreference`。
- 更新 `src/main/settingsStore.ts` 的默认值和 hydrate 逻辑。
- 更新 `src/main/index.ts` 和 `src/preload/index.ts` 的设置 IPC。
- 更新 `src/renderer/src/lib/translations.ts`、`src/renderer/src/lib/i18n.tsx` 和相关组件。
- 同步更新 `design.md` 和 `agents.md`。
- PixVerse 图片默认模型保存在 `AppSettings.pixverseImageDefaultModel`；节点的 `pixverseModelSource` 用 `default | custom` 区分继承值与手动选择。设置弹窗草稿预览不能提交图片默认值；保存后跟随默认值的图片节点用无撤销历史的状态同步更新并由画布自动保存，手动选择保持不变，视频继续使用 CLI 自身默认。图片节点运行时使用已提交设置值，避免异步节点同步竞态。

更新流程变化：

- 从 `src/main/updateService.ts`、`src/preload/index.ts`、`src/renderer/src/App.tsx` 和 `src/renderer/src/components/Topbar.tsx` 开始。
- 更新状态契约优先改 `src/shared/types.ts`，Renderer 只能通过 `window.scatter.updates` 调用。
- macOS 自动更新依赖 `dmg + zip`，不能移除 zip target；Windows 自动更新使用 x64 NSIS，不发布 portable 作为自动更新载体。
- 打包应用启动后静默检查更新；没有新版本时不显示更新按钮。检测到可更新版本后，顶部栏左侧显示“更新”按钮；点击后才开始下载；下载或安装准备期间按钮进入 loading 状态；下载完成后按钮文案变为“重启”，点击后进入 `installing` 状态。不要恢复侧边栏底部检查更新入口、更新弹窗或更新 toast。
- macOS 下载和 sha512 校验仍由 electron-updater 完成，但安装阶段不要调用 Squirrel.Mac `quitAndInstall()`。历史 ad-hoc 版本的 Designated Requirement 绑定 cdhash；为保留升级兼容，继续使用 `updateService.ts` 里的自定义安装器：解压 zip，校验 `com.scatter.desktop` bundle 和 code signature，退出当前 app 后用后台 shell 脚本替换 `.app` 并重新打开。
- 更新安装成功后必须删除 updater 下载缓存和同目录下全部 `.Scatter.app.previous-*` 历史备份，只保留最新 `Scatter.app`；新版本启动时继续兜底清理已安装版本的缓存和历史备份，但不能删除尚未安装的更高版本下载包。清理回归用例运行 `npm run test:update-cleanup`。
- GitHub Releases 发布配置在 `package.json` 的 `build.publish`，目标仓库是 `Niall-Young/Scatter`，release 默认 draft。
- Windows 当前 unsigned，用户可能看到 SmartScreen / 未知发布者提示；macOS 当前使用 Developer ID 签名和公证，从历史 ad-hoc 版本迁移时辅助功能权限可能失效，继续复用“权限管理”自动重置和拖拽授权引导。

Markdown 或执行范围变化：

- 从 `src/renderer/src/lib/markdown.ts` 开始。
- 同时验证 `flow` 和 `node` 两种模式。
- 检查环形 flow 的行为。
- 确保附件路径对当前运行器仍然明确可用。
- Markdown 模板文案属于语言切换范围；修改模板标题、说明、警告或状态时要同时覆盖中英文。

画布撤销/重做变化：

- 从 `src/renderer/src/store/scatterStore.ts` 开始，历史栈只保存在 renderer 内存中。
- 文档编辑使用 `commitCanvasChange`；选中态、hover 等 UI 状态使用 `replaceCanvasLive` 或普通 UI setter。
- 拖拽、文本编辑、粘贴/拖拽自动创建节点这类组合操作用 `beginHistoryTransaction` 和 `commitHistoryTransaction` 合并为一步。
- 不要把 `selected`、抽屉、主题、视口、保存状态或 `data.lastRunAt` 做成撤销历史。
- 左下角撤销/重做按钮必须由 `canUndo`、`canRedo` 控制禁用态；快捷键保持 `⌘Z` 和 `⌘⇧Z`。新增或调整全局快捷键时同步更新 `src/renderer/src/lib/shortcuts.ts`、相关 tooltip 和 `design.md`。快捷键展示必须使用 macOS 符号：`⌘`、`⇧`、`⌥`、`⌃`，不要写成英文按键名称。

AI 运行器启动行为变化：

- 从 `src/main/assistantBridge.ts`、`src/main/codexBridge.ts` 和 `src/main/claudeBridge.ts` 开始。
- Codex 正常运行必须走可见新线程路径：先用 app-server 同步本次起始节点的推理强度，默认 control socket 可用时先试 `codex app-server proxy`，否则用 `codex app-server --listen stdio://`；随后打开 `codex://threads/new?path=<projectPath>&prompt=<markdown>` 或打开空新线程后粘贴长 Markdown，并在可见输入框中提交。不要用 app-server 的 `thread/start` 或 `turn/start` 作为正常运行提交路径。
- Claude CLI 优先复用 Terminal.app 里已经运行 `claude` 的 tab，或 Scatter 标记为 `Scatter Claude CLI`、标题/内容可识别为 Claude Code 且仍由 Claude 相关进程承载的 tab；没有现有 tab 时通过 `claude` CLI 启动新会话，启动过程需要用 in-flight promise 去重，新会话必须先 `do script` 再激活 Terminal，避免额外空 shell 窗口；`xhigh` 映射到 `--effort max`，计划模式映射到 `--permission-mode plan`。
- 不提供 Claude 桌面客户端运行器。Claude Desktop 没有类似 Codex `app-server proxy` 的本地接口，`claude://code/new?folder=...` 只能打开 Code tab，不能稳定提交完整 Markdown，且 UI 自动化会被“Trust this folder / 信任此文件夹”等弹窗打断。
- 启动后且首启运行器偏好弹窗结束后，renderer 通过 `window.scatter.accessibility.getStatus()` 检查 macOS 辅助功能权限；未授权时每次启动显示一次权限引导。运行 Codex 或 Claude CLI 前也要复查，未授权时阻止发送并显示同一弹窗。用户可打开 Swift/AppKit 原生引导小窗，把当前 Scatter.app 拖到系统设置的辅助功能列表；如果本地 ad-hoc 包旧授权失效，可先执行 `tccutil reset Accessibility com.scatter.desktop` 的一键重置，再重新授权。
- 注意 Codex 可见提交依赖 macOS 辅助功能权限；使用 `com.openai.codex` bundle identifier 定位客户端，不要假定其进程名一定是 `Codex`。提交前确认辅助功能焦点落在 `AXTextArea` 提示词输入区、确认提示词已写入，再点击可访问树里的发送按钮（不可用时只按一次 Return）；提交后等待输入内容清空或出现停止按钮确认任务已启动。未确认时应报错，不可重复提交，以免重复触发生成。Claude CLI 路径通过 Terminal.app 打开临时脚本提交初始 prompt。
- Windows 不自动启动或操作 Codex/Claude；点击运行只生成当前范围 Markdown、复制到剪贴板，并提示用户手动粘贴到 Codex 或 Claude。Windows 不显示 macOS 辅助功能权限弹窗。
- 保持 `cwd` 指向当前项目文件夹。

视觉改动：

- 优先从 `src/renderer/src/styles/app.css` 调整。
- 复用 `Button`、`Switch`、`Icon`。
- 保持界面紧凑、工具型。
- 左侧栏“搜索”按钮打开居中搜索项目弹窗，只搜索左侧最近项目列表；不要恢复成系统文件夹选择器。
- 左侧栏“成就”按钮打开工作区内成就墙，成就墙不依赖当前项目，不写入项目文件；已达成成就展示无背景资源和达成日期，点击后打开居中弹窗展示带背景资源、名称、达成条件、达成日期和“继续加油”按钮；未达成成就展示 fade 资源和达成条件；选择或创建项目时切回画布。成就刚达成时弹出专用 toast，图片使用 default 带背景资源，主文案是“{成就名}已达成！”，副文案是达成条件，“查看”按钮打开成就墙。
- 左侧栏“设置”按钮打开居中设置弹窗，不要恢复成直接切换主题。
- 顶部栏左侧“更新”按钮只在检测到可更新版本后出现，且是唯一更新入口；不要恢复左侧栏底部检查更新、设置内更新入口、更新弹窗或更新 toast。
- 首次打开客户端且尚未生成 `settings.json` 时，主窗口显示“偏好选择”弹窗，让用户选择 Codex 或 Claude；选择结果写入应用设置里的默认运行器。关闭弹窗会保留当前默认 Codex 并标记首启偏好已完成。已有旧设置文件缺少首启标记时视为已完成，不要打断升级用户。
- macOS 辅助功能权限引导弹窗必须等“偏好选择”弹窗结束后再出现，避免两个居中弹窗叠加；弹窗标题为“权限管理”，正文说明权限仅用于操作 Codex 客户端发送消息，底部只保留“前往开启”按钮，不要显示红色未授权提示或单独的重置按钮。用户点击“前往开启”时先自动执行 `tccutil reset Accessibility com.scatter.desktop` 清掉旧授权，再打开原生权限引导。用户关闭弹窗后，本次会话不再因启动检查反复弹出，但运行前缺权限仍要拦截并展示。打开权限引导时 main process 会启动 `ScatterAccessibilityGuide` helper；helper 文案跟随 Scatter 当前语言设置，亮暗外观跟随 Scatter 当前主题设置，拖拽预览必须是完整 app cell 而不是被拉伸的图标；授权检测通过或用户关闭权限弹窗时要关闭 helper。
- Windows 启动窗口和主窗口必须使用不透明纯色背景，不启用透明窗口、磨砂或背景模糊；设置弹窗隐藏“半透明背景”开关，renderer 强制按纯色背景渲染。
- 任务节点正文保留最小高度；正文超过最小高度时节点自动增高，不在节点内部出现滚动条。
- 验证启动页、无项目空状态、画布、任务节点、右侧侧边栏和深色模式。
- 顶部栏左侧的侧栏按钮使用 `IconButton`；展开态显示侧栏收起按钮，收起态显示侧栏展开按钮和添加项目按钮。侧栏切换快捷键是 `⌘B`，任务清单是 `⌘⇧T`，Markdown 预览是 `⌘⇧M`，运行当前任务是 `⌘↩`。

画布交互变化：

- 节点容器按实际渲染尺寸避让。新增、尺寸变化、移动、对齐及撤销重做后如产生重叠，自动挪到最近可用位置；编组按整体避让。拖动过程中允许预览交叠，松开后修复；自动避让不单独增加撤销步骤，打开旧画布时也会修复已有重叠。
- 从 `src/renderer/src/App.tsx` 的 React Flow props 开始。
- 普通滚轮不要缩放画布；触控板双指滑动平移画布，触控板捏合缩放画布，`⌘` 加滚轮也可以缩放画布。
- 手形工具进入画布平移模式；按住空格键临时进入同一平移状态。
- 缩放比例按钮必须打开下拉菜单，提供 50%、75%、100%、150%、200%。
- 节点右侧加号拖线松开到空白画布时创建下游节点并连接为当前节点 -> 新节点；没有上游节点时，左侧加号拖线松开到空白画布创建上游节点并连接为新节点 -> 当前节点。新节点的对应连接点要贴近松手点，必要时只做小范围挪动，不能因为通用避让逻辑跳到远处；该组合操作必须作为一步进入撤销/重做历史。不要改变左侧加号已有上游时隐藏的原有规则。
- 按住 `⌥` 拖拽任意单个节点会在松手位置复制该节点，原节点保留在原位；该复制操作必须作为一步进入撤销/重做历史，拖拽过程中的临时位置不能写入项目文件。
- `⇧` 框选只在框选过程中显示选框；结束后只保留节点选中态，不显示持续存在的群组选框。

## Viggle Remake / 结果库 / 模特图库约定

- 独立 Viggle Image 生图节点调用 Viggle Image `POST /v1/images`，不提供模型切换字段；每次运行固定生成 1 张，最多接收 8 张参考图。运行前原子记录 run ID、预留输出节点和输入快照；持久化 job ID 与 API 响应，启动恢复只轮询已提交 job，不重复 POST。每次运行都保留独立结果和历史记录。
- Viggle 密钥绝不在聊天、日志、设置文件或项目目录中出现；只经 SettingsDialog 的密码框写入 `viggle-api.key`（safeStorage 加密），renderer 只读取是否已配置与余额。
- Viggle 的 Remake、Demo 与 Demo2 运行必须在请求发出前写入项目 `.scatter/viggle-runs/` 原子日志，保存画布/节点/输出目标、输入快照和 run ID；每次 API 响应写入日志，恢复仅轮询已知 job ID，不得因恢复而重复提交付费 POST。旧画布中仍标为运行中/待确认且带 job ID 的节点，打开时要迁移为恢复日志并查询同一任务；不能因旧节点没有 Animate 输出记录而漏掉已完成任务。生成附件先本地落盘，再由日志合并回原画布与输出媒体节点；优先填充已连接的空媒体节点，已有媒体不得被覆盖；结果媒体需保留可确认的参考素材、提示词、参数、请求和响应溯源，无法从旧画布还原的提交请求须明确标注未知。
- 预设与“复用配置”只复制设置，不复制素材路径；生成结果的复用通过复制生成节点实现，素材仍以当前项目附件为准。
- 历史快照只在节点/连线变化时写，`.scatter/history/` 最多 20 份；回退必须先快照当前版本。
- 模特图库元数据随项目文档保存（`ScatterDocument.modelLibrary`），文件复用 `.scatter/assets` 附件，不另建存储。
- 结果库、模特图库、快捷选素材的筛选共用 `mediaFilters.ts`（来源/种类/时间/搜索/排序可叠加），不要各自另写一套。

## 需要保留的当前行为

- 打开或创建文件夹时初始化 `.scatter/scatter.json` 和 `.scatter/assets`。
- 最近项目保存在 Electron `userData`，不是每个项目里；已有项点击、打开和保存不改变顺序，新项目仍进顶部，用户拖整行排序后持久化到 `recent-projects.json`。
- 应用启动先显示独立无边框启动窗口；主窗口隐藏加载，ready 后也要等启动窗口至少显示 5 秒再打开。
- macOS 启动窗口和主窗口保留透明 Electron 窗口、背景模糊和带透明度的应用/画布背景色；Windows 启动窗口和主窗口使用不透明纯色背景。
- 主窗口未打开项目时仍显示主应用壳和左侧项目列表；工作区中间显示文件夹图标和随语言切换的“选择或新建你的项目”/“Select or create your project”；没有最近项目时左侧列表为空。从无项目状态打开或创建项目时，画布需要从左到右展开出现；已打开项目之间切换时不要触发这个进入动画。
- 最近项目列表项不显示通知徽标或 loading 图标状态；悬停或聚焦时显示“移除项目”图标按钮，只移除最近项目记录，不删除用户项目文件夹，也不能修改项目目录里的 `.scatter/scatter.json` 节点内容。启动、刷新最近项目和窗口重新聚焦时检查项目根文件夹；已删除的项目保留但置灰，禁用点击切换和拖拽，只能通过移除按钮清理。
- 左侧栏“添加项目”或 `⌘⇧N` 打开添加项目流程。
- 左侧栏“搜索”或 `⌘F` 打开居中项目搜索弹窗，输入框默认聚焦，按项目名称或路径过滤仍可打开的最近项目；点击结果关闭弹窗并打开对应项目。
- 左侧栏“成就”打开成就墙视图，侧边栏中成就入口显示选中态；成就墙展示标题、搜索框和成就卡片，右侧任务清单和 Markdown 预览按钮在该视图中禁用。每个成就资源保留无背景、带背景和 fade 三态；英文名以资源文件名前缀为准。已达成成就可点击打开居中详情弹窗，未达成成就不可点击。成就状态保存在 Electron `userData/achievements.json`，项目数量成就按成功进入画布的唯一项目路径计数，连续使用成就按本机本地日期记录，首次移出项目和首次成功联动 Codex 在对应操作成功后解锁；成就一旦达成不回退。本次操作新解锁的成就会弹出 toast，初始加载已有成就不补弹。
- 左侧栏“设置”或 `⌘,` 打开居中设置弹窗，包含主题、语言、默认运行器、半透明背景、恢复默认和保存设置；Windows 隐藏半透明背景项并强制使用纯色背景。设置项切换后实时预览，未保存关闭时回退到打开弹窗前的设置；保存后的设置写入 Electron `userData/settings.json`，不写入项目文件。
- 打包应用启动后自动调用 `window.scatter.updates.check()` 静默检查；`available` 状态才显示顶部栏“更新”按钮。点击“更新”调用 `window.scatter.updates.download()` 下载；下载或安装准备期间显示 loading；下载完成后文案变为“重启”，点击后调用 `window.scatter.updates.install()` 安装并重启；状态不写入设置文件。
- 第一次打开客户端且没有历史设置文件时，会弹出居中的“偏好选择”弹窗；点击 Codex 或 Claude 后点“选好了”会同步写入设置的默认运行器，并把首启偏好标记为已完成。关闭弹窗不改变默认 Codex，但同样不再重复弹出。
- 左侧栏可以通过顶部栏按钮收起；收起状态只保存在 renderer 内存中，不写入项目文件。收起后工作区铺满窗口宽度并保留左右 12px 边距，顶部栏左侧保留侧栏按钮和添加项目按钮；检测到可更新版本时同组右侧显示更新按钮，展开/收起需要有短过渡动画。
- 顶部栏右侧的任务清单和 Markdown 预览按钮打开工作区右侧侧边栏，不使用浮层。右侧侧边栏展开和收起需要有短过渡动画。顶部栏运行按钮和 Markdown 预览按钮必须依赖当前选中节点；没有选中节点时禁用。顶部栏运行始终发送选中节点及其下游子节点，Markdown 预览也只展示选中节点及其下游子节点，不在未选中时生成全画布 Markdown。任务清单侧栏固定 288px 并复用 `TaskItem`；清单只展示没有入边且有出边的 `flow` 流程起始节点任务，以及没有任何连线的 `node` 落单节点任务。被连接的子节点不要单独显示；落单节点有正文时显示可发送给运行器，没有正文时显示暂未编辑。Markdown 预览侧栏和画布并排占用剩余空间，只提供源码/渲染预览、下载和复制，不放发送按钮；对应顶部栏按钮要显示选中态。
- Markdown 预览侧栏和画布之间需要有可拖拽分隔条；悬停和拖拽时使用横向 resize 光标，比例状态只保存在 renderer 内存中。
- 节点和连线变化后会短防抖自动保存；打开或切换项目后的首次 hydrate 不做无变化自动保存。
- 附件先复制到项目目录，再挂到节点上；节点上传按钮必须走 main process 的附件选择 IPC，让系统文件选择和复制发生在同一次主进程流程里，避免 macOS 重复请求同一文件权限。拖拽和粘贴附件继续走 renderer 收集输入后交给 main process 保存的路径。
- 双击附件项会在 Finder 中显示文件。
- 节点保存推理强度 `data.effort`，旧文档缺失时 hydrate 为 `xhigh`。
- 画布缩放使用触控板捏合、`⌘` + 滚轮或缩放比例下拉菜单；画布平移使用触控板双指滑动、手形工具或空格键临时进入；框选使用 `⇧` + 拖拽，复制节点可按住 `⌥` 拖拽任意节点。节点右侧加号、以及没有上游节点时的左侧加号，拖线松开到空白画布会自动创建并连接下游或上游节点，且新节点连接点贴近松手点。选中连线后按 `Backspace` 或 `Delete` 删除该连线，方便重新连接父节点。画布快捷键包括 `⌘N` 新建节点、`⌘0` 定位画布、`V` 选择工具、`H` 手形工具。
- 画布撤销/重做历史不写入项目文件；打开或切换项目时清空。
- 撤销附件操作只移除节点引用，不删除 `.scatter/assets` 中的文件。
- 运行当前运行器时，计划模式和推理强度只读取本次运行起始节点的配置。`flow` 模式的下游节点只提供上下文，下游节点自己的计划模式和推理强度不影响本次运行。
- 使用 Codex 运行且起始节点开启计划模式时，必须在可见 Codex 输入框里触发真实 `⇧Tab` 计划模式，不要用 prompt 前缀模拟计划模式，也不要用 app-server `collaborationMode: plan` 后台提交。该路径下附件通过 Markdown 中的 `.scatter/assets` 路径提供给 Codex 访问。
- 使用 Claude CLI 运行时，必须优先复用 Terminal.app 里已有的 `claude` tab，或 Scatter 标记为 `Scatter Claude CLI`、标题/内容可识别为 Claude Code 且仍由 Claude 相关进程承载的 tab；没有现有 tab 才启动 `claude`，启动中要去重且不要在 `do script` 前激活 Terminal，避免多个 Terminal tab 或额外空 shell 窗口，计划模式使用 `--permission-mode plan`，Markdown 通过现有 tab 粘贴或新会话临时 prompt 文件传入，附件通过 Markdown 路径提供。
- Windows 点击运行时只复制 Markdown 到剪贴板，不调用 `window.scatter.runAssistant`，也不解锁首次 Codex 联动成就；用户手动粘贴到 Codex 或 Claude。
- 更新检查只在 packaged app 启动后静默触发；开发模式下不会检查或下载更新。检测到新版本后显示顶部栏“更新”按钮，点击后下载，下载完成后按钮文案变成“重启”；用户点击后调用 updater 安装，并在安装器准备期间显示 loading。macOS 包继续使用兼容历史 ad-hoc 版本的自定义安装器替换 `.app`，不走 Squirrel.Mac 原生签名校验。
- `flow` 模式包含下游节点；`node` 模式只包含当前节点。
- Markdown 导出会复制当前生成结果到剪贴板。

## 已知风险和空缺

- 文档 schema 里有 viewport，但 React Flow 视口还没实际持久化。
- 还没有附件移除和 asset 清理。
- 暂无针对项目持久化、Markdown 遍历或撤销/重做历史的自动化测试。
- Codex 可见提交依赖 macOS Accessibility 权限；Claude CLI 路径依赖 macOS 允许 Scatter 打开 Terminal。Windows 运行器交接依赖剪贴板写入，自动运行器集成暂不支持。
- macOS 已配置 Apple Developer ID 签名和公证，Windows 仍没有代码签名证书。从旧 ad-hoc 版本更新后辅助功能权限可能需要通过现有权限引导重新授权；Windows 安装或更新可能出现 SmartScreen / 未知发布者提示。
- 当前是桌面应用最小尺寸设计，不是响应式移动网页。

## Seedance 反推工作流约定

- `data.nodeKind` 区分图片/视频素材、参考绑定、角色绑定、逐帧分析、深度转换、通用提示词和 Seedance 生成等节点；旧节点仍保持 `task` 以兼容既有项目。逐帧分析不自动生成 12 个审核节点；通用提示词是独立可编辑节点，生成结果自动回填，再连接给 Seedance 生成节点。
- 普通视频节点通过连线作为目标视频或其他参考视频输入。图片节点只接受图片，视频节点只接受视频，并在画布中预览媒体；素材节点本身不持有全局编号。
- 图片/视频素材可以直接连线到普通任务节点，无需“参考绑定”中转。每个任务节点用 `data.referenceAssignments`（以素材节点 ID 为键）独立维护 `{ kind, alias, purpose, order }`：别名形如 `@图N` / `@视频N`，同一素材连到两个任务可各自使用不同别名。新增连线由 `src/renderer/src/domain/referenceAssignments.ts` 的 `normalizeTaskAssignments` 自动播种下一个可用编号（深度转换输出视频优先 `@视频1`），断线/删素材/复制任务后统一清理悬空记录；已有别名、顺序、用途不会因画布移动或其他任务变化被重排。任务节点内有可折叠“参考素材”区域，可编辑别名/用途、上移下移、断开连线和把别名插入提示词；改别名时用负向先行断言精确替换本任务正文中的 token（不会误伤 `@图10`）。
- 运行上下文（`src/renderer/src/lib/markdown.ts`）按任务节点独立生成参考映射，不再使用整张图的全局序号表：每个任务正文区块列出自己的别名、素材文件路径和用途，连接图也使用该任务的别名。只有"实际连到选中任务的深度输出"对应的深度转换节点才被纳入本次上下文，其输入视频按任务标注为"分析来源"、不编号；其他无关深度节点的目标视频不会进入单节点运行，也不会被全局取消编号。深度转换输出视频在该任务范围内优先 `@视频1`，若 `@视频1` 已被普通视频占用则顺延为 `@视频2`，绝不重排已有别名。视频在每个任务里有独立角色（参考素材/仅分析来源），由任务节点"参考素材"区下拉选择；选"仅分析来源"时不分配 `@视频N`、不插入提示词，同一视频连到不同任务可承担不同角色。旧项目缺少 `referenceAssignments` 时在打开项目时统一规整，不报错。
- 参考绑定字段有独立的 React Flow handle；未独立连接的字段默认跟随目标视频。连线句柄会持久化，并在 Markdown 连接关系里显示。
- 逐帧分析节点要求当前可见运行器读取 `.scatter/assets` 的本地视频并输出结构化分析，不虚构看不清的细节。通用提示词节点合并分析结果、用户补充和节点 Skills，生成一份完整可复用的 Seedance 提示词；结果写入 `.scatter/prompt-runs/<nodeId>.md` 后由 main IPC 安全读取并回填为可编辑文本。每次运行先删除该节点旧结果文件，读取时仅接受受控目录中的常规文件并限制大小。用户编辑后的提示词由 Seedance 生成节点读取；分析用目标视频不自动赋予 `@视频N`，深度视频必须明确连到生成节点才作为参考素材。Seedance 生成 API 尚未接通时，节点不显示虚假的运行成功状态。
- 深度转换通过 preload IPC 调用 main process 编排，再由独立 Electron utility process 执行 FFmpeg + ONNX Runtime 推理；子进程按帧批次回传进度，避免转换期间拖慢画布移动和缩放；macOS CoreML 子进程异常退出时会用 CPU 子进程重试，避免原生推理崩溃直接关闭 Scatter。模型优先读取 `~/.canvasight/models/depth-anything-v2/<model>`，也支持项目 `.scatter/models/depth-anything-v2/<model>`；首次运行所选模型时从固定 revision 的 ONNX Community 仓库下载对应 FP16/q8 权重到全局模型目录。输入预处理保留纵横比，最长边 518、尺寸对齐 14 倍数并使用 Lanczos；深度图按抽样 min/max 归一化、反色后缩放。处理模式对齐 Depthu 浏览器本地路径：质量优先以输入帧率分析（最高 60 FPS）并按所选分辨率输出；速度优先以最高 12 FPS 分析，源帧率高于 12 时复制帧补至 24 FPS，并固定输出 720p（不放大低分辨率源视频）。输出固定不保留原声或其他音轨。参考浏览器本地路径没有应用时序平滑滑块，因此 Scatter 为保持处理结果一致也不把该值混入帧间；macOS FP16 的 CoreML、q8/其他平台的 CPU 与浏览器 WebGPU/WASM 属于不同推理后端，数值输出可能略有差异，不能承诺逐像素相同。转换结果保存为 `.scatter/assets` 内的生成视频，优先写入深度节点右侧已连接的普通视频节点；没有时才自动创建普通视频节点。旧版“深度视频输出”节点会在迁移或重新运行时归一为普通视频节点。

## 文档维护规则

当产品行为或架构变化时：

- 更新 `design.md`：产品、架构、数据和流程变化。
- 更新 `agents.md`：命令、约定、目录导航和协作规则变化。
- 两份文档都优先记录已经存在或明确决定的内容，避免写太多猜测。
