# @yd-uikit/vue

YD-UIKit 的 Vue 3 组件库：企业级、离线优先，复用统一设计 Token、`.yd-*` 样式与 `@yd-uikit/headless` 无头核心。

当前发布版本：`0.6.0`。

## 安装

```bash
pnpm add @yd-uikit/vue vue@^3.5
# 或 npm install @yd-uikit/vue vue@^3.5
```

```ts
import { createApp } from 'vue'
import YdUIKit from '@yd-uikit/vue'
import '@yd-uikit/vue/style.css'

createApp(App).use(YdUIKit).mount('#app')
```

组件支持按需导入与摇树：

```vue
<script setup lang="ts">
import { YdButton, YdCard, YdPageHeader } from '@yd-uikit/vue'
</script>
```

## 可选入口

| 入口 | 用途 | 样式 |
|---|---|---|
| `@yd-uikit/vue/flow` | BaklavaJS 工作流设计器与节点 | `@yd-uikit/vue/flow.css` |
| `@yd-uikit/vue/markdown` | Markdown/KaTeX/Mermaid 与 `YdMarkdownChat` | `@yd-uikit/vue/markdown.css` |
| `@yd-uikit/vue/a2ui` | `YdA2uiRenderer`、`YdA2uiSurface` 与 A2UI 协议导出 | 共享 `style.css` |
| `@yd-uikit/vue/resolver` | 组件解析器 | 共享 `style.css` |

Markdown 相关 peer（`markdown-it`、`katex`、`dompurify`、`highlight.js`、`mermaid`）与 `baklavajs` 均为可选，仅在使用对应入口时安装。

## A2UI 文件与图片预览

A2UI 扩展组件 `FilePreview` 支持 PDF、TXT 与 png/jpg/gif/webp 等图片：默认在会话消息内限高显示，支持 50%–300% 缩放、打开原文件与近全屏最大化。PDF 使用浏览器原生查看器（`view=FitH&pagemode=none`，默认收起目录）；TXT 以纯文本渲染，不注入 HTML。`Image` 可设置 `preview: true` 启用灯箱。

```ts
import { YdA2uiRenderer } from '@yd-uikit/vue/a2ui'
```

## 文档

- [快速开始](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/快速开始.md)
- [组件使用指南](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/组件使用指南.md)
- [高级组件（A2UI / 工作流 / Markdown）](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/高级组件指南.md)
- [按需引入与包管理](https://github.com/shibingli/yd-uikit/blob/main/docs/06-用户文档/按需引入与包管理.md)

## 许可证

Apache License 2.0。第三方声明见包内 `THIRD-PARTY-NOTICES.md`。
