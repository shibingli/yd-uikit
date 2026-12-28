# React 入口说明

`@yd-uikit/react` 复用 `@yd-uikit/tokens`、共享 CSS 与 `@yd-uikit/headless`，提供核心 React 组件。完整能力矩阵见 `React复用设计.md`。

## 1. 入口

| 入口 | 内容 | ESM | CJS |
|---|---|---|---|
| `@yd-uikit/react` | 核心组件、Provider、表单、数据、浮层、日志、聊天、Chart；不包含工作流设计器 | ✅ | ✅ |
| `@yd-uikit/react/flow` | 原生工作流设计器与视口类型 | ✅ | ✅ |
| `@yd-uikit/react/a2ui` | A2UI v1.0/v0.9/v0.8 渲染器 | ✅ | ✅ |
| `@yd-uikit/react/markdown` | Markdown 渲染器/编辑器 | ✅ | ✅ |

React 不提供 `resolver` 子入口。工作流设计器已从核心入口拆到 `@yd-uikit/react/flow`，避免设计器与画布代码进入首屏包；使用 `flow` 入口时额外引入 `@yd-uikit/react/flow.css`。

工作流脚本条件不新增 React 入口：宿主从 `@yd-uikit/headless/script/go` 创建 Go 服务客户端（服务端优先），或从 `@yd-uikit/headless/script` 创建 QuickJS 运行时（浏览器/离线），再作为 `scriptRuntime` 传给 `YdWorkflowDesigner`（`@yd-uikit/react/flow`）。Go 服务需单独运行 `services/workflow-script-runtime`，不支持 `scriptFunctions` 回调；QuickJS 的 `quickjs-emscripten@^0.32`、`acorn@^8` 为可选 peer。未注入运行时时，`javascript` 条件显示 `script_runtime_missing` 非阻断警告，并在运行时以 `flow.script_runtime_missing` 失败。

## 2. 样式与 SSR

- 必须引入 Token 与共享样式（构建产物或源 CSS），不要在业务侧复制颜色/圆角变量。
- 动态尺寸/定位通过 `applyYdStyle`/`useYdDomStyle` 使用 CSSOM，SSR 不输出内联 `style` 属性。
- 严格 CSP（`style-src-attr 'none'`）下可直接使用；自行注入 Markdown HTML 时需调用 `prepareInlineStyleHtml`/`restoreInlineStyles`/`adoptInlineStyleElements`。
- Provider 的 `themeMode`/`density` 仅在显式传入时覆盖持久化值；未传时优先 localStorage。持久化语言/主题在挂载后的副作用中采纳，SSR 与首帧使用确定性默认值，避免水合不一致。

## 3. 已知差异

- 已提供：DatePicker/TimePicker/CheckboxGroup/Wizard/MenuTree/NavMenu/CommandPalette/Transfer/Tooltip/UnauthorizedState/Message；SearchSelect 支持异步 `search(query, signal)`；DatePicker/TimePicker 支持 F2 单元格编辑（Enter 提交，Escape/失焦/Tab 取消）。
- ChatPanel 受控：流式增量需通过 `onMessagesChange` 回写；`onEdit`/`onRetry` 与 Vue 对齐，`onRetry` 未提供时回退 `onRegenerate`；区域定制提供 `renderHeader`/`renderHeaderActions`/`renderEmpty`/`renderAvatar`/`renderMessageActions`/`renderComposerActions`，并保留 `renderMessage`/`renderReasoning`/`renderA2ui`。`windowSize` 默认 100（`0` 关闭），超出时只渲染最近一窗并提供“加载更早消息”，展开时保持滚动位置；`stream.reconnect` 与 Vue 共用 headless 重连接口。
- `YdMessage` 两端已对齐：行内 `message`/`title`/`tone` 与 ref 命令式 `show`/`open`/`dismiss`/`close`/`clear`/`success`/`error`/`warning`/`info`；共享 `.yd-message-region`/`.yd-message` 与 `status`/`alert` 角色，React 保留 `.yd-toast` 兼容类。
- `WorkflowDesigner` 为原生 React 画布：`viewport`/`defaultViewport`/`onViewportChange`、`ref` 的 `getViewport`/`setViewport`/`fitView`/`zoomIn`/`zoomOut`/`resetZoom`/`centerOn`、`showMinimap`（绘制节点与连线）、`scriptRuntime`/`scriptFunctions`/`scriptTimeoutMs`/`scriptMemoryLimitMb`、`diagnosticFilter`（仅影响问题面板，运行阻断使用全量 issue）、`onValidate`/`onNodeSelect`/`onRunStart`/`onRun`/`onImportWarning`/`onImportError`/`onSave`；节点菜单提供重命名（聚焦并选中检查器标题）与 `aria-expanded`。Vue 设计器基于 Baklava 画布，但同样提供迷你地图、受控 `viewport`/`update:viewport`/`viewport-change`、脚本属性与键盘居中。
- 脚本沙箱：React 侧不复制运行逻辑，统一使用 `WorkflowScriptRuntime`。服务端优先 `@yd-uikit/headless/script/go` 连接纯 Go Goja 服务；浏览器/离线或需要宿主回调时使用 `@yd-uikit/headless/script` 的 QuickJS WASM 运行时与 acorn 审计。QuickJS 浏览器打包器必须输出 wasm 资产；可选 peer 未安装时核心、`flow` 与 `markdown` 入口均可正常使用。库自身不会自动加载 wasm/启动服务；只有宿主显式创建运行时才会连接，`safe` 模式不会执行租户代码。

## 4. 质量门禁

`pnpm --filter @yd-uikit/react build`、`typecheck`、`test`；发布包同时校验 ESM/CJS 入口、`flow.css` 与类型声明。`verify:flow-esm` 按包名导入 core/flow/a2ui/markdown，`verify:size` 确认核心包不含设计器。CJS 使用需 Node 22.13+。