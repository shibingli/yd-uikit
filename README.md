# YD-UIKit

企业级、AI 友好、开箱即用的 UI/UX 组件系统。沉淀自 flux-y、fluxy-iot、agent_os、icon、kv、radarlore、ppt2html 等多个企业项目的成功实践；**Vue 3 原生优先**，React 18/19 复用同一套设计 Token、样式与无头核心。内建离线 Iconify、中英文、明暗主题、A2UI、BaklavaJS 工作流编排、Markdown/公式/Mermaid 与 AI 会话，并提供从设计规范、组件、演练场到测试与离线门禁的完整工程基线。

当前发布：`0.6.0`（npm latest；GitHub Release v0.6.0）。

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
- **企业级交互**：表单、数据表/虚拟表、两种分页、实时日志、图表、AI 会话、导航、布局、浮层与状态组件；日期/时间支持 F2 键盘单元格输入。
- **AI 原生**：SSE/WebSocket 流式响应、深度思考实时折叠、Markdown/KaTeX/Mermaid、内嵌 A2UI 与 A2UI Chart/FilePreview 扩展；FilePreview 支持 PDF、TXT 与图片的缩放和最大化，PDF 默认收起原生目录；长会话窗口化渲染，可选断线自动重连。
- **工作流对等**：Vue/React 设计器均提供迷你地图、受控视口、键盘操作、只读模式与 `diagnosticFilter` 诊断过滤（仅影响面板展示，不绕过运行校验）；React 设计器从独立的 `flow` 入口加载。
- **可选脚本条件沙箱**：工作流默认使用 `safe` 表达式；确需任意 JavaScript 时，通过 `@yd-uikit/headless/script` 显式注入运行时。服务端/不可信租户优先使用纯 Go Goja 服务（`services/workflow-script-runtime`，无 cgo、无 QuickJS、无 purego），浏览器/离线可使用 QuickJS WASM；两者均强制静态审计、资源上限与宿主函数白名单，默认不执行租户代码。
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
| `@yd-uikit/react`          | React 核心组件（不含工作流设计器）         | `@yd-uikit/react/style.css`                                  |
| `@yd-uikit/react/flow`     | React 原生工作流设计器                     | `style.css` + `@yd-uikit/react/flow.css`                     |
| `@yd-uikit/react/markdown` | Markdown 编辑器、渲染器与 Markdown 会话     | `style.css` + `@yd-uikit/react/markdown.css`                 |
| `@yd-uikit/react/a2ui`     | A2UI 协议渲染                              | `style.css`                                                  |

选项依赖（`markdown-it`、`katex`、`dompurify`、`highlight.js`、`mermaid`、`baklavajs`）为可选 peer，仅安装用到的入口。React 核心入口不再导出或打包工作流设计器，需从 `@yd-uikit/react/flow` 引入并额外加载 `flow.css`。

工作流脚本条件使用独立的 `@yd-uikit/headless/script` 入口。推荐服务端/不可信租户使用纯 Go Goja 服务；浏览器/离线可使用 QuickJS WASM。QuickJS 额外 peer 为 `quickjs-emscripten@^0.32` 与 `acorn@^8`（两者均标记为可选），Go 服务与 HTTP 客户端不增加前端 peer：

```bash
# pnpm（推荐）
pnpm add @yd-uikit/headless quickjs-emscripten acorn

# npm
npm install @yd-uikit/headless quickjs-emscripten acorn

# yarn
yarn add @yd-uikit/headless quickjs-emscripten acorn

# bun
bun add @yd-uikit/headless quickjs-emscripten acorn
```

```ts
import { createQuickJsWorkflowRuntime } from '@yd-uikit/headless/script'

const scriptRuntime = await createQuickJsWorkflowRuntime({ timeoutMs: 300, memoryLimitMb: 16 })
```

- Node 从 `node_modules` 解析 QuickJS wasm；浏览器打包器必须把 `quickjs-emscripten` 的 wasm 资产随运行时可选分块发布。
- 同步求值可能阻塞调用线程（浏览器主线程）；请使用服务端/Worker 或较短的超时。
- 只有显式注册的同步 `scriptFunctions` 可在脚本中以 `functions.name(...)` 调用；参数与返回值必须为 JSON 值，异步函数会被拒绝。
- 未注入运行时、但节点选择 `javascript` 时，设计器显示非阻断警告，运行期节点以 `flow.script_runtime_missing` 失败。安全边界与限制见 `docs/02-设计工程/安全设计与兼容性.md` 与 `docs/02-设计工程/工作流编排设计.md` §5.2。

### 纯 Go Goja 脚本服务（推荐服务端）

`services/workflow-script-runtime` 是 Go 1.27.5 + `github.com/dop251/goja` 的独立服务，`CGO_ENABLED=0`，不使用 cgo、QuickJS 或 purego。它只执行脚本条件，不执行工作流图。

```bash
# 构建；产物位于 .cache/go-workflow-script-runtime（Windows 为 .exe）
pnpm go:build

# 直接运行；默认 127.0.0.1:8787
# Windows PowerShell: .\.cache\go-workflow-script-runtime.exe -addr 127.0.0.1:8787
# Linux/macOS:       ./.cache/go-workflow-script-runtime -addr 127.0.0.1:8787

# 也可在服务目录直接构建
cd services/workflow-script-runtime
CGO_ENABLED=0 go build -o workflow-script-runtime .
./workflow-script-runtime -addr 127.0.0.1:8787 -token "$YD_WORKFLOW_SCRIPT_TOKEN"
```

```ts
import { createGoWorkflowRuntime } from '@yd-uikit/headless/script/go'

const scriptRuntime = await createGoWorkflowRuntime({
  url: 'http://127.0.0.1:8787',
  token: process.env.YD_WORKFLOW_SCRIPT_TOKEN,
  healthCheck: true,
})
```

- HTTP：`GET /healthz`（匿名）、`POST /v1/audit`、`POST /v1/evaluate`；`/v1/*` 使用 Bearer 令牌，请求体 ≤2 MiB，并发满返回 `429`。默认绑定 `127.0.0.1:8787`，非回环绑定必须配置 `-token`，公网部署还应使用 TLS 反向代理。
- 限额：源码 10,000 字符/AST 5,000 节点/64 层；单次默认 500 ms/16 MiB，硬上限 5 s/64 MiB；栈 1,024；宿主调用 1,000、参数 64 KiB、结果 1 MiB；作用域/结果各 1 MiB。标志：`-addr -token -policy -functions -samples -max-concurrent -timeout -memory-mb -allowed-origin -version`。
- 宿主函数：种子启用 `len`、`contains`、`startsWith`、`endsWith`、`lower`、`upper`、`trim`、`number`、`string`、`bool`、`jsonGet`；`now` 描述符存在但禁用。策略版本 `2026-12-20.1`；`seed/samples.json` 含 10 个示例，`seed/workflows/*.json` 含 2 个工作流示例，可用 `-policy`/`-functions`/`-samples` 覆盖。种子是示例与默认策略，不是租户数据；拒绝优先于允许，未知函数不会启用。
- HTTP 客户端先执行本地 acorn 预审，再发送源码、模式、作用域数据、**函数名**与资源上限；JavaScript 宿主回调无法跨 HTTP，**不支持 `scriptFunctions`**，需要回调时使用 QuickJS。服务端会再次审计并执行。
- 浏览器不要打包长期令牌：通过同源反向代理注入 `Authorization`，或仅在服务端/Node 客户端使用令牌；不要把令牌放进 URL、日志或 localStorage。
- 静态审计是纵深防御：Goja 反射可能绕过审计，但代码仍在全新运行时、JSON/宿主函数边界与限额内。内存看门狗是进程级近似值，不是 cgroup；不可信多租户应使用容器/进程隔离、CPU/内存配额与每租户限流。Goja 原生内建在返回前可能无法被中断。
- 验证：`pnpm verify:go`（当前 55 个测试/4 个包，`CGO_ENABLED=0`）、`pnpm go:test`、`pnpm go:bench`；CI `go-runtime` 任务使用 Go 1.27.x 并上传二进制产物。

> 发布包同时提供 **ESM 与 CJS**（`exports` 的 `import`/`require` 条件）；推荐 ESM。`verify:cjs` 覆盖 14 个入口与 9 个样式导出：Vue `core`/`flow`/`a2ui`/`markdown`/`resolver`，React `core`/`flow`/`a2ui`/`markdown`，headless `core`/`script`/`script/go`，以及 icons/tokens。Vue `flow.cjs` 内联 BaklavaJS，React `flow` 不引入额外运行时依赖；图标渲染器已内置，CJS 不再依赖 ESM-only 包。Node 需 22.13+。

## 仓库结构

```text
yd-uikit/
  packages/   # tokens / icons / headless / vue / react
  apps/       # playground 演练场
  services/   # workflow-script-runtime：纯 Go Goja 脚本服务（可选）
  scripts/    # 离线/图标/体积/CJS/类型/Go 门禁
  docs/       # 中文 CMMI 文档体系
  test/       # Playwright 回归
```

## 验证基线

- `pnpm verify` exit 0：Lint、类型检查、构建、应用构建、单元测试与全部门禁；`pnpm verify:go`（55 测试/4 包）与 Playwright 三引擎 54 项通过（WebKit 375×667 首次等待超时，隔离复跑通过）。
- 单元测试：108 个测试文件 / 1150 个 Vitest 用例，另有 12 个 Node 门禁测试。
- Go 服务：55 个 Go 测试 / 4 个包，`pnpm verify:go` 通过（`CGO_ENABLED=0`；静态门禁、vet、test、build）。CI 另有 `go-runtime` 任务（Go 1.27.x，安装依赖缓存，运行静态门禁、vet、test、build 并上传二进制）。
- Playwright：Chromium、Firefox、WebKit 三引擎 54 项（每个引擎 18 项：6 个演示页 axe、7 个响应式视口 375/683/960/1366/1920/2560/3840、1 个 200% 缩放模型、3 个视觉证据截图 1366/1920/3840、1 个演示页切换滚动复位）。CI 安装三种浏览器，WebKit DPR 固定为 1。
- 门禁：离线 195 个资产、图标 218 个/13 个别名/47 个资产（子集 JSON 由 64,186 B 无损压缩到 33,209 B，图标数量与别名不变）、类型声明 233 个、字体 40 个 WOFF2 引用、CJS 14 个入口/9 个样式（含 `@yd-uikit/headless/script/go`）、ESM Flow 导入与供应链检查。
- 体积（gzip）：`vue-core` 46.6 KB（高于 45 KB 目标 约 1.6 KB，低于 50 KB 硬上限，按告警处理）、`vue-button` 26.8 KB（30 KB 目标/32 KB 硬上限）、`react-core` 44.7 KB。
- 可选入口（gzip）：`vue-flow` 69.0、`vue-markdown` 87.3、`vue-a2ui` 62.2、`react-flow` 61.6、`react-markdown` 94.1、`react-a2ui` 48.3 KB；可选样式：Vue core 15.5/flow 4.9/markdown 3.3，React core 15.2/flow 2.7/markdown 3.3 KB。
- 性能基准：`pnpm bench`（支持 `--json`）汇总虚拟化、模糊检索、分页、工作流、A2UI、图标与会话解析的参考数据；`pnpm go:bench` 输出 Goja 审计/编译/求值参考数据。两者仅作信息参考，不设阈值、不阻断构建。

> 已知边界：工作流条件默认使用安全表达式子集；任意 JavaScript 为显式可选沙箱，可选纯 Go Goja 服务（服务端优先）或 QuickJS WASM（浏览器/离线）。Goja/QuickJS 静态审计均可被动态反射绕过，但代码仍受全新运行时、JSON/宿主函数边界与资源上限约束。Go 服务无 cgo/QuickJS/purego；内存看门狗为进程级近似值，Goja 原生内建在返回前可能不可中断；HTTP 客户端只传函数名，不支持 JavaScript 宿主回调。QuickJS 浏览器同步执行可能阻塞主线程且需自行发布 wasm 资产。不可信多租户应在服务端使用容器/进程隔离与配额执行；沙箱不构成正式安全认证。真实屏幕阅读器与真实业务 SSE/WS 端点仍需人工/外部联调；视觉截图仅作审查产物，不做像素差异基线；axe 布局对比度规则仍由人工复核。

> 安全声明：YD-UIKit 自身不使用 `eval`/`new Function` 执行租户代码。工作流 `javascript` 模式仅在宿主显式注入 `WorkflowScriptRuntime` 时启用，静态审计、资源上限与宿主函数白名单为强制项；默认 `safe` 模式与既有安全规则不变。服务端优先使用纯 Go Goja 服务（默认回环、Bearer 令牌、2 MiB 请求体、并发满 `429`、请求日志不含源码/作用域），浏览器/离线可使用 QuickJS WASM。静态审计是纵深防御，动态原型反射可能绕过；权威隔离边界是全新 Goja/QuickJS 运行时、JSON 边界、宿主函数桥与资源限额，被绕过的代码仍无法触达宿主对象。种子数据是示例与默认策略，不是租户数据；服务只执行脚本，不执行工作流图。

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
pnpm verify         # lint + 构建/类型 + 测试 + 应用构建 + CJS/types/ESM/字体/离线/图标/体积/供应链门禁
pnpm verify:go      # Go 服务门禁：无 cgo/子进程/QuickJS 依赖、种子 JSON、vet、test、build
pnpm go:test        # Go 单元测试
pnpm go:build       # 构建 Go 服务到 .cache/
pnpm go:bench       # Goja 审计/编译/求值基准（参考数据）
pnpm bench          # 前端性能基准（参考数据，不设阈值；--json 输出机器可读结果）
pnpm exec playwright install chromium firefox webkit  # 安装三种浏览器（首次）
pnpm test:e2e         # Playwright 三引擎响应式 + axe + 200% 缩放模型 + 视觉证据
```

Windows 使用 PowerShell 7（`pwsh`），UTF-8 无 BOM；详见 `AGENTS.md`。

## 文档

- 文档总览：`docs/文档总览.md`
- 用户文档：`docs/06-用户文档/`
- 需求/设计/验证：`docs/01-需求工程/`、`docs/02-设计工程/`、`docs/03-验证与确认/`
- Go 脚本服务：`services/workflow-script-runtime/README.md`
- AI 协作：`AGENTS.md`、`CLAUDE.md`

## 许可

本项目以 **Apache License 2.0** 开源发布。许可证全文见 [`LICENSE`](./LICENSE)，版权与来源声明见 [`NOTICE`](./NOTICE)。

- 任何个人、组织或企业均可免费使用、修改、分发，包括商业使用，无需支付许可费。
- 再分发或商用引用时，请保留 `LICENSE`、`NOTICE` 与 `THIRD-PARTY-NOTICES.md`，并在产品文档、关于页面或发布说明中声明来源：**YD-UIKit（https://github.com/shibingli/yd-uikit）**。
- 不得使用本项目名称、作者或贡献者名义为产品或服务背书。
- 第三方组件的许可证与版权归各自权利人所有，详见 `THIRD-PARTY-NOTICES.md` 与随包许可证文件。

以上说明不构成对 Apache License 2.0 所授予权利的额外限制。
