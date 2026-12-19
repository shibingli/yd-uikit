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
| Baklava 工作流设计器 | ✅ | ❌ 视觉层 Vue 优先；模型/校验/执行可复用 |

## 3. Provider 与 Hooks

`YdProvider` 提供 i18n/theme/size/localeOptions/teleport/toast；`useYdI18n`、`useYdTheme`、`useToast`、`useYdConfig` 通过 Context + `useSyncExternalStore` 保持对控制器变更的响应。未使用 Provider 时回落到全局控制器。

## 4. 组件对齐矩阵（0.1.0）

| 能力 | React | 说明 |
|---|---|---|
| Icon/Button/Badge/Avatar/Tag/Spinner/Progress/Skeleton | ✅ | 原生 React |
| Input/Textarea/FormField/Checkbox/RadioGroup/Switch/Slider/Select/SearchSelect | ✅ | 受控 |
| Alert/Empty/Error/Loading/StateShell/Card/StatCard | ✅ | 原生 |
| Dialog/Drawer/ConfirmDialog/Popover/Toast | ✅ | 原生 + headless 焦点/滚动 |
| Tabs/Pagination/VirtualPagination/VirtualList/Table/VirtualTable | ✅ | 原生 |
| LogViewer/ChatPanel | ✅ | 原生；SSE/WS 使用 headless ChatStream |
| Layout/AppShell/Page/PageHeader/Breadcrumb/Grid | ✅ | 原生 |
| Theme/Locale/Tenant/Logout/Copy | ✅ | 原生 |
| MarkdownEditor | ✅ | 原生 React 编辑器：工具栏、分栏/预览、公式对话框、全屏、快捷键 |
| MarkdownRenderer/Chat（公式/Mermaid） | ✅ | `@yd-uikit/react/markdown` |
| WorkflowDesigner | ❌ 0.1.0 | 视觉层 Vue-first；headless 模型/执行可复用 |
| A2UI Renderer | ✅ | 基础目录 + Chart 扩展（React `YdChart`） |
| Chart | ✅ | 原生 React SVG（line/area/bar/pie/sparkline）+ 可访问数据表 |

未对齐项必须在项目评审中显式确认，不得静默宣称完整对等。当前唯一显式未对齐项为 `WorkflowDesigner`：BaklavaJS 视觉渲染层为 Vue 实现，React 复用 headless 模型/校验/执行，不提供画布设计器。

## 5. 差异与约定

- React 受控组件不自动修改 `messages`：原生流模式需提供 `onMessagesChange`。
- React 弹窗/抽屉同样使用焦点陷阱、滚动锁定与 `aria-modal`；打开期间策略变化只读取最新回调，不重建陷阱。
- `YdProvider` 的 `size` 作为基础控件默认尺寸，显式 `size` 优先；Toast 的 `dismissible`、悬停/焦点暂停行为与 Vue 对齐。
- `YdPopover` 打开后聚焦面板，菜单项支持方向键/Home/End 漫游，Esc 关闭并归还焦点。
- `YdTable` 的 `rowKey` 支持字符串或 `(row, index) => id` 函数；虚拟表格/分页/可点击行补齐对应 ARIA。
- CSS 由 `@yd-uikit/react/style.css` 引入；Markdown 额外引入 `markdown.css`。
- 禁止在 React 中复制 Vue 组件的业务状态；新增共享逻辑先进入 headless。

## 6. 验证

- `pnpm --filter @yd-uikit/react typecheck`
- `pnpm --filter @yd-uikit/react build`
- 组件行为与 Vue 对齐的单元测试（后续补齐）；共享 headless 测试覆盖算法。