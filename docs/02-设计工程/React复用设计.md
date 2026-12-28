# React 复用设计

## 1. 目标

React 18.3/19 项目复用 YD 设计 Token、`.yd-*` 样式与 headless 行为，避免出现第二套视觉或两套业务状态逻辑。

## 2. 共享边界

| 资产 | Vue | React |
|---|---|---|
| Token/组件 CSS | ✅ | ✅ 同 `components.css` |
| 图标子集/渲染核心 | ✅ | ✅ |
| 虚拟化/分页/检索/主题/i18n/流/A2UI/工作流 | ✅ | ✅ |
| 组件 SFC | ✅ | 不共享；按 React 原语重写视图层 |
| 工作流设计器 | ✅ BaklavaJS 画布（含迷你地图、受控视口、脚本属性、`diagnosticFilter`） | ✅ 原生 React 画布，`@yd-uikit/react/flow` 可选入口；模型/校验/执行共享 headless；脚本属性与 `diagnosticFilter` 同名 |
| 工作流脚本沙箱 | ✅ 注入 `WorkflowScriptRuntime` | ✅ 同一 `WorkflowScriptRuntime` 契约；服务端优先 `@yd-uikit/headless/script/go`，浏览器/离线 `@yd-uikit/headless/script`（可选 peer/wasm 由宿主提供） |

## 3. Provider 与 Hooks

`YdProvider` 提供 i18n/theme/size/localeOptions/teleport/toast；`useYdI18n`、`useYdTheme`、`useToast`、`useYdConfig` 通过 Context + `useSyncExternalStore` 保持对控制器变更的响应。未使用 Provider 时回落到全局控制器。

## 4. 组件对齐矩阵（0.6.0）

| 能力 | React | 说明 |
|---|---|---|
| Icon/Button/Badge/Avatar/Tag/Spinner/Progress/Skeleton | ✅ | 原生 React |
| Input/Textarea/FormField/Checkbox/RadioGroup/CheckboxGroup/Switch/Slider/Select | ✅ | 受控 |
| SearchSelect | ✅ | 本地过滤 + 异步 `search(query, signal)`、去抖/加载/错误/竞态丢弃 |
| DatePicker/TimePicker | ✅ | 受控 ISO、min/max、禁用日期、月年/时分秒列、键盘 |
| Alert/Empty/Error/Loading/StateShell/Card/StatCard/UnauthorizedState | ✅ | 原生 |
| Dialog/Drawer/ConfirmDialog/Popover/Tooltip/Toast/Message | ✅ | 原生 + headless 焦点/滚动；Message 同时支持行内消息与 ref 命令式消息栈 |
| Tabs/Pagination/VirtualPagination/VirtualList/Table/VirtualTable/Transfer | ✅ | 原生；Transfer 支持过滤/全选/移动与虚拟化 |
| Wizard/MenuTree/NavMenu/CommandPalette | ✅ | 原生；键盘/ARIA/过滤/焦点管理 |
| LogViewer/ChatPanel | ✅ | 原生；SSE/WS 使用 headless ChatStream；ChatPanel 提供六个区域渲染属性与 `windowSize` 窗口化 |
| Layout/AppShell/Page/PageHeader/Breadcrumb/Grid | ✅ | 原生 |
| Theme/Locale/Tenant/Logout/Copy | ✅ | 原生 |
| MarkdownEditor | ✅ | 原生 React 编辑器：工具栏、分栏/预览、公式对话框、全屏、快捷键 |
| MarkdownRenderer/Chat（公式/Mermaid） | ✅ | `@yd-uikit/react/markdown` |
| WorkflowDesigner | ✅ | `@yd-uikit/react/flow`：原生 React 画布、受控视口/命令式画布句柄、带连线的迷你地图、节点菜单重命名与 `aria-expanded`、脚本条件属性（`scriptRuntime`/`scriptFunctions`/`scriptTimeoutMs`/`scriptMemoryLimitMb`）、`diagnosticFilter`（仅展示层，运行阻断使用全量 issue）、事件回调、自动布局与撤销重做；核心入口不打包 |
| A2UI Renderer | ✅ | 基础目录 + Chart 扩展（React `YdChart`）+ 宿主 `catalogs`/`renderText`；context、查找顺序、只读与错误边界与 Vue 一致 |
| Chart | ✅ | 原生 React SVG + 可访问数据表 + 指针/键盘 tooltip + 窄屏适配 |

React 组件覆盖已对齐；剩余差异主要为实现形态：Vue 设计器使用 BaklavaJS 画布，React 设计器为原生画布并从 `@yd-uikit/react/flow` 加载。两者均提供迷你地图、受控视口、键盘操作与只读模式。React ChatPanel 已提供 `renderHeader`/`renderHeaderActions`/`renderEmpty`/`renderAvatar`/`renderMessageActions`/`renderComposerActions` 与 Vue 区域插槽对应，并支持与 Vue 一致的 `windowSize` 窗口化。`YdMessage` 两端均支持行内消息与 ref 命令式消息栈。详见 `React入口说明.md`。

## 5. 差异与约定

- React 受控组件不自动修改 `messages`：原生流模式需提供 `onMessagesChange`。
- React 弹窗/抽屉同样使用焦点陷阱、滚动锁定与 `aria-modal`；打开期间策略变化只读取最新回调，不重建陷阱。
- `YdProvider` 的 `size` 作为基础控件默认尺寸，显式 `size` 优先；Toast 的 `dismissible`、悬停/焦点暂停行为与 Vue 对齐。
- `YdPopover` 打开后聚焦面板，菜单项支持方向键/Home/End 漫游，Esc 关闭并归还焦点。
- `YdTable` 的 `rowKey` 支持字符串或 `(row, index) => id` 函数；虚拟表格/分页/可点击行补齐对应 ARIA。
- CSS 由 `@yd-uikit/react/style.css` 引入；Markdown 额外引入 `markdown.css`，工作流额外引入 `flow.css`。
- React 核心入口不导出工作流设计器；`YdWorkflowDesigner`、`YdWorkflowViewport` 与 `YdWorkflowDesignerHandle` 从 `@yd-uikit/react/flow` 引入。
- React ChatPanel 的区域定制使用渲染属性：`renderHeader(context)` 替换标题与消息数，`renderHeaderActions` 追加头部操作，`renderEmpty` 替换空态，`renderAvatar(message, index)` 与 `renderMessageActions(message, index)` 定制消息行，`renderComposerActions` 追加输入区内容；`renderMessage`/`renderReasoning`/`renderA2ui` 继续可用。
- Vue/React ChatPanel 的 `windowSize` 默认 100，`0` 关闭窗口化；窗口化只限制 DOM 数量，不改变消息数组，Vue 插槽载荷仍使用原始消息索引。
- Vue/React A2UI 渲染器均接受宿主 `catalogs`（`catalogs[surface.catalogId]` → `catalogs.basic` → 内建目录）与可选 `renderText`。React 自定义组件类型为 `ComponentType<A2uiComponentContext>`，与 Vue 使用同一 context 字段、叶子渲染、只读短语义（`dispatch`/`setData` 无效）与错误边界；宿主组件为可信代码，禁止把协议数据作为 HTML 或访问 SSR `window`。
- 工作流脚本条件：React 设计器与 Vue 接收同名 `scriptRuntime`/`scriptFunctions`/`scriptTimeoutMs`/`scriptMemoryLimitMb`，并透传到共享 `runWorkflowGraph`。宿主可优先通过 `@yd-uikit/headless/script/go` 连接纯 Go Goja 服务（服务端隔离、无 cgo，不支持 `scriptFunctions` 回调），或通过 `@yd-uikit/headless/script` 创建 QuickJS 运行时（浏览器/离线，支持宿主回调）。QuickJS 入口与 `quickjs-emscripten`/`acorn` 均为可选，未安装不影响核心与 `flow` 入口。浏览器打包器需随 QuickJS 运行时输出 wasm 资产；同步求值可能阻塞主线程，不可信多租户应在服务端容器/进程中隔离执行。
- 禁止在 React 中复制 Vue 组件的业务状态；新增共享逻辑先进入 headless。

## 6. 验证

- `pnpm --filter @yd-uikit/react typecheck`
- `pnpm --filter @yd-uikit/react build`
- `pnpm verify:flow-esm`、`verify:size`：确认 Flow 可选入口可按包名导入，且设计器未泄漏进核心包。
- 组件行为与 Vue 对齐的单元测试（`packages/react/src/*.test.tsx`）；共享 headless 测试覆盖算法。ChatPanel 窗口化与渲染属性由 `chatWindow.test.tsx` 覆盖，重连由 `packages/headless/src/chatStream.test.ts` 覆盖，设计器菜单重命名与 `aria-expanded` 由 `workflowDesigner.test.tsx` 覆盖；脚本属性透传、非阻断警告、运行失败与 `diagnosticFilter`（过滤展示、全量校验、加载警告转发）也由 `workflowDesigner.test.tsx` 覆盖。