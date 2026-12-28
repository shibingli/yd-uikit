# @yd-uikit/react

YD-UIKit 的 React 18/19 组件库：与 Vue 共享同一套设计 Token、`.yd-*` 样式与 `@yd-uikit/headless` 无头核心。

当前发布版本：`0.5.1`。

## 安装

```bash
pnpm add @yd-uikit/react react@^18.3 react-dom@^18.3
# 或 npm install @yd-uikit/react react@^18.3 react-dom@^18.3
```

```tsx
import { YdProvider, YdButton, YdCard, useToast } from '@yd-uikit/react'
import '@yd-uikit/react/style.css'

export function App() {
  return (
    <YdProvider>
      <YdCard>
        <YdButton>开始</YdButton>
      </YdCard>
    </YdProvider>
  )
}
```

组件支持按需导入与摇树。

## 可选入口

| 入口 | 用途 | 样式 |
|---|---|---|
| `@yd-uikit/react/flow` | 原生 React 工作流设计器 | `@yd-uikit/react/flow.css` |
| `@yd-uikit/react/markdown` | Markdown/KaTeX/Mermaid 与 `YdMarkdownChat` | `@yd-uikit/react/markdown.css` |
| `@yd-uikit/react/a2ui` | `YdA2uiRenderer` 与 A2UI 协议导出 | 共享 `style.css` |

Markdown 相关 peer（`markdown-it`、`katex`、`dompurify`、`highlight.js`、`mermaid`）为可选，仅在使用 Markdown 入口时安装。

## A2UI 文件与图片预览

A2UI 扩展组件 `FilePreview` 支持 PDF、TXT 与 png/jpg/gif/webp 等图片：默认在会话消息内限高显示，支持 50%–300% 缩放、打开原文件与近全屏最大化。PDF 使用浏览器原生查看器（`view=FitH&pagemode=none`，默认收起目录）；TXT 以纯文本渲染，不注入 HTML。`Image` 可设置 `preview: true` 启用灯箱。

```tsx
import { YdA2uiRenderer } from '@yd-uikit/react/a2ui'
```

## 文档

- [React 复用设计](https://github.com/shibingli/yd-uikit/blob/main/docs/02-设计工程/React复用设计.md)
- [快速开始](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/快速开始.md)
- [高级组件（A2UI / 工作流 / Markdown）](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/高级组件指南.md)
- [按需引入与包管理](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/按需引入与包管理.md)

## 许可证

Apache License 2.0。第三方声明见包内 `THIRD-PARTY-NOTICES.md`。
