# @yd-uikit/headless

YD-UIKit 的框架无关核心，供 Vue 3、React 18/19 与宿主应用共享同一套行为、协议与安全边界。

当前发布版本：`0.5.1`。

## 安装

```bash
pnpm add @yd-uikit/headless
# 或 npm install @yd-uikit/headless
```

## 能力

- A2UI 协议存储、数据绑定、动作派发与预览辅助（`resolvePreviewKind`、`readPreviewText`、`previewPdfUrl`）。
- 虚拟化、常量 DOM 分页、模糊检索。
- i18n 控制器与中英词表、主题控制器。
- SSE/WebSocket 聊天流、对话事件归一化。
- 工作流模型、校验、执行计划与安全表达式。
- DOM、滚动锁定、焦点陷阱、剪贴板、格式化与定位工具。

## 入口

```ts
import { createA2uiStore, previewPdfUrl, readPreviewText } from '@yd-uikit/headless'
import { auditWorkflowScript, createQuickJsWorkflowRuntime } from '@yd-uikit/headless/script'
import { createGoWorkflowRuntime } from '@yd-uikit/headless/script/go'
```

`./script` 与 `./script/go` 为可选入口：QuickJS 为浏览器/离线可选后端（`quickjs-emscripten` 为可选 peer）；服务端优先使用 `services/workflow-script-runtime` 的纯 Go Goja 服务。

## 安全边界

- A2UI 数据不执行 `@call`，路径仅按 JSON Pointer 解析。
- 文件预览只读取纯文本（默认 512 KiB 上限）并作为文本渲染；PDF 仅进入浏览器原生查看器。
- 工作流默认使用 `safe` 表达式；任意 JavaScript 仅在宿主显式注入沙箱运行时时启用。

完整文档：[GitHub 文档目录](https://github.com/shibingli/yd-uikit/tree/main/docs) · [A2UI 适配设计](https://github.com/shibingli/yd-uikit/blob/main/docs/02-设计工程/A2UI适配设计.md)

## 许可证

Apache License 2.0。第三方声明见包内 `THIRD-PARTY-NOTICES.md`。
