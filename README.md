# YD-UIKit

企业级、AI 友好、开箱即用的 UI/UX 组件系统。沉淀自 flux-y、fluxy-iot、agent_os、icon、kv、radarlore、ppt2html 等多个企业项目的成功实践；**Vue 3 原生优先**，React 18/19 复用同一套设计 Token、样式与无头核心。内建离线 Iconify、中英文、明暗主题、A2UI、BaklavaJS 工作流编排、Markdown/公式/Mermaid 与 AI 会话，并提供从设计规范、组件、演练场到测试与离线门禁的完整工程基线。

## 界面预览

| 总览与品牌 | 数据展示 |
| --- | --- |
| ![总览与品牌](docs/assets/screenshots/overview.png) | ![数据展示](docs/assets/screenshots/data.png) |

| Markdown / AI / A2UI | 工作流编排 |
| --- | --- |
| ![高级组件](docs/assets/screenshots/advanced.png) | ![工作流编排](docs/assets/screenshots/workflow.png) |

> 截图来自 `pnpm dev` 演练场（1440×900，浅色主题）；演练场同时支持深色主题与中英文切换。

## 定位

- **企业级**：面向中后台与关键业务页面，覆盖 UI 一致性、可访问性、离线安全、性能预算与 CMMI 文档基线。
- **AI 友好**：原生支持 SSE/WS 流式会话、深度思考、Markdown/KaTeX/Mermaid、A2UI 与工作流；同时以 `AGENTS.md`、`CLAUDE.md`、严格类型与测试门禁支持 AI 辅助开发。
- **开箱即用**：默认 Token、明暗主题、中英文、离线图标、Provider、演练场与验证命令齐备，Vue/React 项目可按入口直接接入。
- **多项目沉淀**：将多个 B/S 项目验证过的交互模式、组件实现与工程门禁收敛为可复用资产，减少重复建设。

## 特性

- **Vue 3.5+ / React 18.3+**：同一套语义 Token、`.yd-*` 组件样式与无头核心（Vue 侧使用 `useId` 等 3.5 API）。
- **Tailwind CSS v4 CSS-first**：`@theme` 是颜色、字体、圆角、阴影的唯一真源；禁止裸色值与第二套 CSS 框架。
- **离线图标**：构建期从 Lucide 子集化（218 个图标），无运行时 Iconify API 请求。
- **按需引入**：每个组件可摇树；Markdown、工作流、A2UI 为独立入口与独立可选 CSS。
- **企业级交互**：表单、数据表/虚拟表、两种分页、实时日志、图表、AI 会话、导航、布局、浮层与状态组件。
- **AI 原生**：SSE/WebSocket 流式响应、深度思考实时折叠、Markdown/KaTeX/Mermaid、内嵌 A2UI 与 A2UI Chart 扩展。
- **可访问性**：键盘操作、ARIA、焦点管理、200% 缩放、触控目标；悬停/指针焦点不产生装饰性高亮，键盘焦点保留最小可见指示。
- **包管理器**：开发推荐 pnpm；消费端支持 npm、yarn、bun。

## 安装

```bash
# pnpm（推荐）
pnpm add @yd-uikit/vue @yd-uikit/tokens @yd-uikit/icons

# npm
npm install @yd-uikit/vue @yd-uikit/tokens @yd-uikit/icons

# yarn
yarn add @yd-uikit/vue @yd-uikit/tokens @yd-uikit/icons

# bun
bun add @yd-uikit/vue @yd-uikit/tokens @yd-uikit/icons
```

React：

```bash
pnpm add @yd-uikit/react react react-dom
```

## 快速开始（Vue）

```ts
// main.ts
import { createApp } from 'vue'
import '@yd-uikit/vue/style.css'
import App from './App.vue'

createApp(App).mount('#app')
```

```vue
<!-- App.vue -->
<script setup lang="ts">
import { ref } from 'vue'
import { YdButton, YdConfigProvider, YdSelect } from '@yd-uikit/vue'

const value = ref<string | number | null>(null)
const options = [
  { value: 'a', label: '选项 A' },
  { value: 'b', label: '选项 B' },
]
</script>

<template>
  <YdConfigProvider locale="zh-CN">
    <YdSelect v-model="value" :options="options" searchable />
    <YdButton icon="plus">新建</YdButton>
  </YdConfigProvider>
</template>
```

React：

```tsx
import { useState } from 'react'
import { YdProvider, YdButton, YdSelect } from '@yd-uikit/react'
import '@yd-uikit/react/style.css'

export function App() {
  const [value, setValue] = useState<string | number | null>(null)
  return (
    <YdProvider>
      <YdSelect
        value={value}
        onChange={setValue}
        options={[{ value: 'a', label: '选项 A' }]}
        searchable
      />
      <YdButton icon="plus">新建</YdButton>
    </YdProvider>
  )
}
```

## 样式与入口

| 入口                       | 用途                                       | 额外 CSS                                                     |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| `@yd-uikit/vue`            | Vue 核心组件                               | `@yd-uikit/vue/style.css`                                    |
| `@yd-uikit/vue/markdown`   | Markdown/公式/Mermaid 编辑器、渲染器与会话 | `style.css` + `@yd-uikit/vue/markdown.css` + Mermaid（可选） |
| `@yd-uikit/vue/flow`       | BaklavaJS 工作流编排                       | `style.css` + `@yd-uikit/vue/flow.css`                       |
| `@yd-uikit/vue/a2ui`       | A2UI 协议渲染                              | `style.css`                                                  |
| `@yd-uikit/react`          | React 核心组件                             | `@yd-uikit/react/style.css`                                  |
| `@yd-uikit/react/markdown` | Markdown 编辑器、渲染器与 Markdown 会话     | `style.css` + `@yd-uikit/react/markdown.css`                 |
| `@yd-uikit/react/a2ui`     | A2UI 协议渲染                              | `style.css`                                                  |

选项依赖（`markdown-it`、`katex`、`dompurify`、`highlight.js`、`mermaid`、`baklavajs`）为可选 peer，仅安装用到的入口。

> 发布包同时提供 **ESM 与 CJS**（`exports` 的 `import`/`require` 条件）；推荐 ESM。Vue/React 子入口与 `flow` 均有 CJS 产物，`flow.cjs` 已内联 BaklavaJS 依赖；图标渲染器已内置，CJS 不再依赖 ESM-only 包。Node 需 22.13+。

## 按需自动导入

```ts
import Components from 'unplugin-vue-components/vite'
import { YdResolver } from '@yd-uikit/vue/resolver'

Components({ resolvers: [YdResolver] })
```

## 设计原则

1. 语义 Token 优先：组件只用 `bg-surface`、`text-muted`、`border-border`、`text-danger` 等语义类。
2. 组件契约优先：状态、键盘、ARIA、暗色、缩放与移动端是组件的一部分，不由页面重复实现。
3. 离线优先：无 CDN、外部字体、远程图标、外部遥测。
4. 可访问性优先：悬停/指针焦点不做视觉高亮；键盘焦点只保留最小可见轮廓（WCAG 2.4.7）。
5. 性能优先：长列表虚拟化、常量 DOM 分页、图标子集、独立重依赖入口。

## 开发命令

```bash
pnpm install
pnpm dev            # Vue 演练场 http://localhost:5190
pnpm typecheck
pnpm test
pnpm build
pnpm verify         # lint + typecheck + test + build + types/fonts/offline/icons/size
pnpm test:e2e:install # 安装 Chromium（首次）
pnpm test:e2e         # Playwright 响应式 + axe 浏览器回归
```

Windows 使用 PowerShell 7（`pwsh`），UTF-8 无 BOM；详见 `AGENTS.md`。

## 文档

- 文档总览：`docs/文档总览.md`
- 用户文档：`docs/06-用户文档/`
- 需求/设计/验证：`docs/01-需求工程/`、`docs/02-设计工程/`、`docs/03-验证与确认/`
- AI 协作：`AGENTS.md`、`CLAUDE.md`

## 许可

本项目以 **Apache License 2.0** 开源发布。许可证全文见 [`LICENSE`](./LICENSE)，版权与来源声明见 [`NOTICE`](./NOTICE)。

- 任何个人、组织或企业均可免费使用、修改、分发，包括商业使用，无需支付许可费。
- 再分发或商用引用时，请保留 `LICENSE`、`NOTICE` 与 `THIRD-PARTY-NOTICES.md`，并在产品文档、关于页面或发布说明中声明来源：**YD-UIKit（https://github.com/shibingli/yd-uikit）**。
- 不得使用本项目名称、作者或贡献者名义为产品或服务背书。
- 第三方组件的许可证与版权归各自权利人所有，详见 `THIRD-PARTY-NOTICES.md` 与随包许可证文件。

以上说明不构成对 Apache License 2.0 所授予权利的额外限制。
