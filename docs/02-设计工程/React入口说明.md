# React 入口说明

`@yd-uikit/react` 复用 `@yd-uikit/tokens`、共享 CSS 与 `@yd-uikit/headless`，提供核心 React 组件。完整能力矩阵见 `React复用设计.md`。

## 1. 入口

| 入口 | 内容 | ESM | CJS |
|---|---|---|---|
| `@yd-uikit/react` | 核心组件、Provider、表单、数据、浮层、日志、聊天、Chart | ✅ | ✅ |
| `@yd-uikit/react/a2ui` | A2UI v1.0/v0.9/v0.8 渲染器 | ✅ | ✅ |
| `@yd-uikit/react/markdown` | Markdown 渲染器/编辑器 | ✅ | ✅ |

React 不提供 `flow`/`resolver` 子入口；原生 `YdWorkflowDesigner` 随核心入口导出。

## 2. 样式与 SSR

- 必须引入 Token 与共享样式（构建产物或源 CSS），不要在业务侧复制颜色/圆角变量。
- 动态尺寸/定位通过 `applyYdStyle`/`useYdDomStyle` 使用 CSSOM，SSR 不输出内联 `style` 属性。
- 严格 CSP（`style-src-attr 'none'`）下可直接使用；自行注入 Markdown HTML 时需调用 `prepareInlineStyleHtml`/`restoreInlineStyles`/`adoptInlineStyleElements`。
- Provider 的 `themeMode`/`density` 仅在显式传入时覆盖持久化值；未传时优先 localStorage。

## 3. 已知差异

- 已提供：DatePicker/TimePicker/CheckboxGroup/Wizard/MenuTree/NavMenu/CommandPalette/Transfer/Tooltip/UnauthorizedState/Message；SearchSelect 支持异步 `search(query, signal)`。
- ChatPanel 受控：流式增量需通过 `onMessagesChange` 回写；`onEdit`/`onRetry` 与 Vue 对齐，`onRetry` 未提供时回退 `onRegenerate`。
- `WorkflowDesigner` 为原生 React 画布，支持缩放/平移/迷你地图/自动布局/撤销重做。

## 4. 质量门禁

`pnpm --filter @yd-uikit/react build`、`typecheck`、`test`；发布包同时校验 ESM/CJS 入口与类型声明。CJS 使用需 Node 22.13+。