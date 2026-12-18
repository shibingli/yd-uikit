# AGENTS.md — YD-UIKit（企业级 UI/UX 组件系统）

本文件是 YD-UIKit 仓库的代理契约与工程规范。开始任何任务前，先读本文件、`CLAUDE.md` 与 `docs/文档总览.md` 的相关章节。

## 0. 项目身份与基线

| 项 | 值 |
|---|---|
| 产品 | **YD-UIKit**：企业级 UI/UX 组件系统与设计规范 |
| 包作用域 | `@yd-uikit/*`（tokens / icons / headless / vue / react） |
| 品牌前缀 | 组件 `Yd*`、CSS 类 `yd-*`、CSS 变量 `--yd-*`、存储键 `yd-uikit:*` |
| 原生优先 | **Vue 3**（Composition API + `<script setup>`）；React 18/19 复用同一 Token、样式与无头核心 |
| 样式 | **Tailwind CSS v4** CSS-first；`@theme` 是设计 Token 唯一真源 |
| 图标 | **Iconify 离线**：本地 `@iconify-json/lucide` 构建期子集化；禁止运行时图标 API |
| 重依赖 | BaklavaJS、Markdown/KaTeX/DOMPurify/highlight.js/Mermaid 为**可选入口** |
| 包管理 | **pnpm 优先**；消费端支持 npm、yarn、bun；发布包不得依赖 pnpm 专有协议 |
| 许可证 | Apache License 2.0；`LICENSE`、`NOTICE`、`THIRD-PARTY-NOTICES.md` |
| 规范真源 | 本文件 + `CLAUDE.md`；冲突取更严格者 |

## 1. 不可违反的边界

- 不得引入 CDN、Google Fonts、远程 Iconify API、外部遥测、远程 source map。
- 不得在组件中写裸 `#hex`、`rgb()`、`hsl()`（Token 定义与品牌资源除外）；不得引入第二套 CSS 框架或组件库。
- 不得绕过 `@yd-uikit/tokens` 定义颜色、圆角、阴影、字体；不得用 `tailwind.config.js` 重复主题。
- 不得在文档、提交、代码注释中使用 AI 作者/共同作者署名。
- 不得删除/弱化测试、跳过验证、修改受控基线或 `docs/05-归档/`。
- 不得提交密钥、Token、`.env`、构建产物、SBOM 私钥或大文件。
- 不得在前端日志、控制台、错误上报、URL 中输出 Token、PII、Prompt/输出原文。
- 不得使用 `eval`、`new Function`、内联脚本；`v-html`/`dangerouslySetInnerHTML` 只允许受控、已净化内容且需注释来源。
- 不得把未实现能力写成已上线/已可用；文档中的性能、兼容性与完成度必须有证据。

## 2. 仓库结构

```text
yd-uikit/
  packages/
    tokens/       # @theme 语义 Token、共享组件 CSS（components.css）
    icons/        # 离线 Iconify 子集、SVG 渲染核心
    headless/     # 虚拟化、分页、模糊检索、主题、i18n、流、A2UI、工作流
    vue/          # Vue 3 组件库；可选入口 flow / markdown / a2ui / resolver
    react/        # React 组件库；可选入口 markdown / a2ui
  apps/
    playground/   # Vue 全组件演练场
  scripts/        # 离线/图标门禁、清理
  docs/           # 中文目录与文件名的 CMMI 文档体系
  AGENTS.md
  CLAUDE.md
```

- 组件必须位于 `packages/vue/src/components/<layer>/<YdName>/`，包含 SFC、`index.ts`、必要测试与示例。
- React 组件按职责文件组织（`primitives.tsx`、`feedback.tsx`、`overlays.tsx`、`data.tsx`、`log.tsx`、`chat.tsx` 等），通过 `src/index.ts` 与子入口导出。
- 公共 API 只从包入口或明确声明的子入口导入；禁止业务页面深层导入内部文件。

## 3. 构建、测试与验证

开发与 CI 统一使用 pnpm；Node 22.13+。

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm verify             # lint + typecheck + test + build + offline + icons
pnpm build:lib
pnpm --filter @yd-uikit/vue build
pnpm --filter @yd-uikit/react build
pnpm verify:offline
pnpm verify:icons
pnpm verify:size
```

- 修改组件后至少运行：`pnpm typecheck`、`pnpm test`、对应包 `build`、`pnpm verify:offline`、`pnpm verify:icons`。
- 新增/修改交互必须同步：组件示例、i18n（中/英）、明暗主题表现、键盘与 ARIA、测试、文档。
- 视觉变更必须检查 1366×768、1920×1080、宽屏（≥2560）与移动端；100%–200% 缩放无横向页面滚动。
- 性能预算：核心入口按需引用后首屏 JS 目标 ≤ 45 KB gzip；Markdown/Flow/A2UI 不得进入核心首屏。
- 构建产物不得包含 source map；`verify:offline` 阻断外部资源。

### 包管理器兼容

- 开发：pnpm；锁文件 `pnpm-lock.yaml` 提交。
- 发布：包清单使用标准 semver；不得让 pnpm-only lifecycle、绝对路径或 `workspace:` 协议进入发布 tarball。
- 消费：npm、yarn、bun 均可安装；文档中的安装命令必须覆盖四种选择。

## 4. 前端架构规范

### 4.1 Vue 3

- 仅使用 Composition API + `<script setup lang="ts">`；禁止 Options API。
- 所有 props/emits 类型化；禁止 `any`；禁止隐式 `$attrs` 透传安全属性；`v-model` 显式。
- 业务逻辑放 composable/service；组件只做展示与交互编排。
- 公共组件命名 `YdXxx`，文件名与导出一致；事件使用 kebab-case 或明确的 `update:modelValue`。
- 组件支持 `class`/`style` 合并、`aria-*` 透传与 `disabled/readonly/loading` 状态。
- 状态区域统一 `YdStateShell`；表格统一 `YdTable`/`YdVirtualTable`；分页统一 `YdPagination`/`YdVirtualPagination`；禁止页面自写同名实现。
- 禁止裸 `<button>/<input>/<select>/<textarea>/<table>/<dialog>/<progress>`（组件内部实现除外）。

### 4.2 React

- React 18.3/19；函数组件 + hooks；`forwardRef` 用于可聚焦控件。
- `YdProvider` 提供 i18n/主题/尺寸/Toast；组件禁止自建第二套主题状态。
- React 与 Vue 共用 `.yd-*` 组件样式与 `@yd-uikit/headless` 行为；禁止复制业务状态逻辑。
- React 组件对齐矩阵见 `docs/02-设计工程/React复用设计.md`；未提供的能力必须明确标注，不得静默缺失。

### 4.3 Tailwind v4 与 Token

- Token 只在 `packages/tokens/src/theme.css` 的 `@theme` 定义；暗色覆盖同名变量。
- 共享组件样式在 `packages/tokens/src/components.css`；Vue/React 各自 `styles.css` 只负责引入与 `@source`。
- 组件使用语义类：`bg-surface`、`text-foreground`、`text-muted`、`border-border`、`text-danger` 等。
- 动态类必须使用完整映射；禁止 `bg-${color}`。
- 可选供应商 CSS（KaTeX/Baklava）必须拆分为独立入口，不得进入核心样式。

### 4.4 交互与视觉策略

- **悬停与指针焦点不产生装饰性高亮**：不得使用 hover 背景/阴影/颜色高亮；选中、激活、错误等状态仍必须可辨。
- **键盘焦点例外**：`:focus-visible` 必须保留最小可见指示（WCAG 2.2 / 2.4.7）；不得以“无高亮”为由完全移除键盘焦点。
- 鼠标点击后的焦点不得残留高亮；组件使用 `:focus-visible`，不使用 `:focus` 做装饰。
- 触控目标 ≥44px（`@media (pointer: coarse)`），输入框与按钮在 200% 缩放下不裁切文字。
- 动效必须尊重 `prefers-reduced-motion`；不得用动画表达唯一信息。
- 页面工作台默认流式铺满；阅读型页面才显式设置 `YdPage` 的 `maxWidth`，宽屏两侧不得无意义留白。

### 4.5 表单与数据

- 表单字段四件套：label、control、hint、error；`for/id` 配对，错误通过 `aria-describedby` 关联。
- 搜索选择使用 `YdSearchSelect`（长列表/异步）；短枚举使用 `YdSelect`。
- 超过约 200 行或持续追加的数据使用 `YdVirtualTable`/`YdVirtualList`/`YdLogViewer`；常量 DOM 分页使用 `YdVirtualPagination`。
- 排序/分页/筛选默认由调用方驱动；组件不在内部静默改写服务端语义。
- 图表必须提供可访问数据表（`YdChart` 已内建）；颜色来自 `--color-chart-*`。

### 4.6 i18n、主题与可访问性

- 默认 `zh-CN`，内建 `en-US`；所有可见文案、`aria-label`、`title`、`placeholder` 走 `t()`。
- Key 使用英文 `snake_case`；值保持单语；不得 `中文 | English` 拼接。
- 语言切换不刷新、不丢状态；同步 `<html lang>`；持久化用户偏好。
- 主题 `light/dark/system`；首屏无闪烁；尊重 `prefers-color-scheme`；持久化。
- 主题/语言切换必须支持单按钮与下拉两种形态（`YdThemeSwitch`/`YdLocaleSwitch`）。

## 5. 图标与离线资产

- 只使用 `@iconify-json/lucide` 本地数据；图标清单在 `packages/icons/scripts/icon-manifest.mjs`。
- 新增图标：加入清单 → `pnpm icons:build` → 提交生成子集 → `pnpm verify:icons`。
- 禁止远程 sprite、字体图标、`api.iconify.design`、`cdn.jsdelivr.net/npm/@iconify-json`。
- 字体只允许本地 WOFF2；KaTeX 字体随 `markdown.css` 复制。
- 所有构建资产必须通过 `pnpm verify:offline`；禁止远程 source map 与内联 eval。

## 6. AI 会话、Markdown 与 A2UI

### 6.1 会话

- 消息体支持 Markdown（含 KaTeX 公式与 Mermaid 图表）与内嵌 A2UI；Vue 使用 `YdMarkdownChat`，React 使用 `YdMarkdownChat` 子入口。
- 输入区支持单行/多行（`multiline`）；默认提示 **Enter 发送，Shift+Enter 换行**；发送按钮垂直居中。
- 发送区提供 **深度思考** 开关（`v-model:thinking` / `thinking` + `onThinkingChange`）。
- 消息悬停/键盘聚焦时在气泡下方显示工具栏：**复制、上大拇指、下大拇指**为默认项；可追加重新生成、编辑等。
- 流式响应必须增量更新，不整段替换；滚动策略：跟随底部，用户上滚暂停，显示“新消息”入口。
- 原生 SSE/WebSocket 由 `createChatStream`（headless）提供；事件归一化支持 OpenAI、Anthropic、Gemini、DeepSeek、Qwen、vLLM 等常见 `delta/reasoning_content/thinking_delta/thought` 结构。
- 深度思考内容实时追加到 `message.reasoning`，流式时展开、完成后折叠；使用 `<details>` 保持可访问。
- SSE 请求默认 POST JSON，事件为 `data:`（支持 `delta`/`message`/`done`/`error`），结束可发送 `[DONE]`；WebSocket 发送 JSON 载荷并接收同等事件。
- 未配置 `stream` 时，组件只发出 `send`，由调用方负责传输与消息更新；配置 `stream` 时组件托管助手消息（React 需提供 `onMessagesChange`）。

### 6.2 Markdown

- 管道：markdown-it（`html:false`）→ KaTeX → highlight.js → DOMPurify；Mermaid 动态导入、`securityLevel:'strict'`。
- 禁止原始 HTML；禁止 `eval`；链接统一 `noopener noreferrer`。
- 公式：行内 `$...$`、块级 `$$...$$`；Mermaid 围栏 ` ```mermaid `；渲染失败退化为可读代码块。
- 图表也应可通过 A2UI `Chart` 扩展渲染（`chartType/categories/series`），颜色使用 Token。

### 6.3 A2UI

- 支持 v1.0、v0.9 消息与 v0.8 归一化：`createSurface`/`updateComponents`/`updateDataModel`/`deleteSurface`；v0.8 `beginRendering`/`surfaceUpdate`/`dataModelUpdate`。
- 数据绑定 `{'@path': '/x'}`，模板子列表 `{componentId,path}`，动作 `{event:{name,context}}`。
- 基础目录组件：Text、Image、Icon、Video、AudioPlayer、Row、Column、List、Card、Tabs、Modal、Divider、Button、TextField、CheckBox、ChoicePicker、Slider、DateTimeInput；扩展 Chart。
- 未知组件显式降级为警示，不得静默丢弃；协议数据禁止当代码执行。
- 动作回传格式：`{version:'1.0',action:{name,surfaceId,sourceComponentId,timestamp,context}}`。

## 7. 工作流编排

- 基于 BaklavaJS；模型/校验/执行计划来自 `@yd-uikit/headless`。
- 节点目录、端口、配置字段必须显式定义；未知类型、悬空边、环路、缺失必填配置必须阻断运行。
- 设计器必须支持：节点面板、画布、属性检查、删除/复制、撤销/重做、自动布局、适应画布、JSON 导入导出、结构校验、执行/停止、执行日志。
- 执行器由调用方注入；默认模拟执行仅用于演示。浏览器不得执行租户任意代码。
- 保存图必须保留节点 ID、端口、配置与布局；加载不可信 JSON 必须限长、清洗、丢弃未知字段。

## 8. 安全

- 默认转义；Markdown/Mermaid/A2UI 内容必须净化或使用安全配置。
- 剪贴板、下载、上传、SSE/WS 必须失败关闭并给出可操作错误。
- 认证 Token 不进入 localStorage（长期）、URL、日志、错误消息；优先 HttpOnly Cookie 或内存刷新。
- 前端权限判定仅影响体验；服务端逐端点鉴权。
- 依赖锁定、SBOM、许可证检查；禁止来源不明的包。

## 9. 注释、日志与文案

- 单行/行末注释：`English | 中文`，英文在前。
- 多行注释：英文块在上、中文块在下，两种语言都必须有。
- 用户可见文案不得中英混排；技术缩写可保留。
- 日志字段 `snake_case`；状态码/错误码 ASCII。
- 禁止在注释/日志/示例/测试夹具中出现密钥、Token、PII、Prompt/输出原文。
- 生成文件需 `Code generated by <tool>; DO NOT EDIT.`。

## 10. PowerShell 与终端规范（Windows）

- Windows 构建、测试、脚本一律使用 **PowerShell 7.x（`pwsh`）**；禁止 `cmd.exe`、Git Bash/MSYS/Cygwin/WSL bash 执行项目命令。
- 脚本显式 UTF-8：

```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$PSDefaultParameterValues['*:Encoding'] = 'utf8NoBOM'
```

- 含中文 `.ps1` 使用 UTF-8 BOM；TS/JSON/YAML/MD/CSS 使用 UTF-8 无 BOM。
- 每条原生命令后检查 `$LASTEXITCODE`；失败立即停止，不得用 `cmd /c` 或 `bash -c` 绕过。
- 路径使用原生绝对路径；不得把 MSYS 路径传给 Node/Go/外部工具。
- 下载/解压的第三方文件放入独立目录，不执行其中脚本；运行 Python 时使用 `-I`，并避免从不受信任目录加载模块。

## 11. 变更、提交与 PR

- 分支：`feat/<scope>`、`fix/<scope>`、`chore/<scope>`；不直接提交默认分支。
- 提交信息：中文 Conventional Commits：`<类型>(<范围>): <中文简述>`；类型限 `feat/fix/refactor/perf/test/docs/chore/build/ci/style`；简述动词开头、≤50 字、句末不加句号。
- 提交前设置作者身份：

```powershell
git -c user.name="Eric Shi" -c user.email="shibingli@sina.com" commit -m "..."
```

- 提交信息末尾按组织现行约定：

```text
Co-Authored-By: Eric Shi <shibingli@sina.com>
Generated with [Yun-Dev](https://yun-dev.cn)
```

- 禁止使用 Claude、ChatGPT 等 AI 作者/共同作者署名；提交、PR、分支名、代码注释与文档不得出现 AI 标识。
- PR 描述末尾添加：

```text
Generated with [Yun-Dev](https://yun-dev.cn)
```

- PR 必须包含：目的、影响范围、测试证据、风险与回滚、关联需求/设计/验证章节与截图（视觉变更）。
- 不提交生成物、密钥、大文件；不修改 `LICENSE` 版权行与归档文档。

## 12. 代理工作流

1. 读 `AGENTS.md` → `CLAUDE.md` → `docs/文档总览.md` 与本次相关章节。
2. 明确变更属于哪个包/组件/规范域，是否影响公共 API、Token、离线资产、A2UI/工作流契约。
3. 先写/补测试，再实现；计划不超过 10 步。
4. 运行第 3 节验证；最多 3 轮；未收敛输出诊断报告（现象、复现、日志、已尝试、怀疑点）。
5. 更新组件示例、i18n、文档、RTM 与变更记录。
6. 提交/PR；附证据与回滚方案。
7. 不确定时停止提问，不猜测高风险设计（安全、权限、协议契约、数据删除）。

## 13. 何时停下来问

- 需要改变设计 Token 契约、公共组件 API、A2UI/工作流协议语义。
- 需要新增重型依赖或改变离线/安全策略。
- 需要访问敏感数据、删除数据、修改权限或网络配置。
- 发现需求冲突、验证无法收敛、或需要把候选能力写成已交付。

## 14. 参考文档索引

| 主题 | 文档 |
|---|---|
| 文档体系与 CMMI | `docs/文档总览.md` |
| 需求规格与追溯 | `docs/01-需求工程/软件需求规格说明书.md`、`需求追溯矩阵.md` |
| 架构/设计系统/组件 | `docs/02-设计工程/软件架构设计.md`、`设计系统规范.md`、`组件设计规范.md` |
| A2UI/工作流/React | `docs/02-设计工程/A2UI适配设计.md`、`工作流编排设计.md`、`React复用设计.md` |
| 验证/验收 | `docs/03-验证与确认/验证与确认计划.md`、`测试用例.md`、`验收标准.md` |
| 用户文档 | `docs/06-用户文档/快速开始.md`、`组件使用指南.md` |
| 项目/质量/风险 | `docs/00-项目管理/`、`docs/04-质量保证/` |

---

_本文件与 `CLAUDE.md` 配套；冲突时以更严格的安全、合规与可访问性要求为准。_