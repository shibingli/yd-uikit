# 变更日志

## 0.1.6 — 2026-12-18

修复工作流子入口在 Node ESM 下的导入失败。

### 修复

- `@yd-uikit/vue/flow` 显式导入 BaklavaJS 的 ESM 产物（`baklavajs/dist/esm/index.js`），避免 Node ESM 解析无 `exports` 映射的 CJS 主入口时无法链接 `REDO_COMMAND`、`Components` 等命名导出。
- 新增 `verify:flow-esm` 门禁：构建后直接以 Node ESM 导入 `dist/flow.js`，防止回归。
- 版本升至 0.1.6。

### 验证

- `pnpm verify` 通过；125 个单元测试通过。
- `verify:flow-esm` 通过；发布包可在 Node ESM 中导入 `@yd-uikit/vue/flow`。

## 0.1.5 — 2026-12-18

吸收 icon 项目反馈，补齐工作流选中事件与虚拟列表活动项契约。

### 修复

- `YdWorkflowDesigner` 在选中节点身份变化时发送 `node-select`（纯模型快照，取消选中为 `null`）；删除、撤销或重新加载后不再保留失效选中节点。
- `YdVirtualList`（Vue/React）新增 `activeIndex`、`itemId`：为虚拟行生成或使用稳定 DOM ID，暴露 `activeDescendantId` 与 `getItemId(index)`，并保持活动行挂载；`listbox`/`menu`/`tree` 自动维护 `aria-activedescendant`，适配层无需再用 DOM 选中兜底。
- React `YdVirtualList` 同步 `role`、`itemRole`、`isItemSelected` 契约。
- 新增 `verify:types` 门禁：发布声明不得逃逸包目录或引用 `headless/src` 等未发布源码，避免被 `skipLibCheck` 掩盖。

### 验证

- `pnpm verify` 通过；125 个单元测试通过。
- `verify:types` 扫描 205 个发布声明文件并通过；注入旧版 `headless/src` 引用可被门禁拦截。

## 0.1.4 — 2026-12-18

修复 `markdown.css` 引用未随包发布的 KaTeX 回退字体。

### 修复

- Vue/React 构建后裁剪 `markdown.css` 中的 `.woff`/`.ttf` 回退来源，只保留随包发布的 WOFF2，消除消费端构建告警与运行时字体 404。
- 新增 `verify:fonts` 门禁并纳入 `pnpm verify`，校验 CSS 字体引用均存在且仅使用 WOFF2。

### 验证

- `pnpm verify` 通过；118 个单元测试通过。
- 演练场构建不再出现未解析 KaTeX 字体告警。

## 0.1.3 — 2026-12-18

吸收 fluxy-iot 与 kv 项目反馈，新增向后兼容的组件能力。

### 新增

- `YdPageHeader` 新增 `backHref` 与 `back` 插槽：返回控件可渲染为真实链接，支持中键/新标签打开；`back` 事件回传 `MouseEvent`，调用方可 `preventDefault()` 后保留 SPA 导航。
- `YdTabs` 新增 `autoSelect` 与 `panel`：可保持空选择，不自动选中首项；可关闭 `tabpanel` 渲染，用作纯标签栏或移动端 dock。
- `YdTable` 新增 `actionsWidth`：覆盖默认 `5rem` 操作列宽，支持 `'auto'`、`'7rem'` 或 `120`（按 px）。
- `YdAlert` 新增 `code`、`requestId`：抽屉与行内错误可结构化展示错误码与请求 ID。
- Toast 新增 `action`（`label`/`onClick`/`dismissOnClick`）与悬停、键盘聚焦暂停：离开后按剩余时间恢复自动关闭。
- `YdWizard` 新增 `hideNav`：可隐藏步骤导航与进度条，底部操作独立保留。
- `YdVirtualList` 新增 `itemRole`、`isItemSelected`：虚拟行可正确暴露 `listbox`/`menu`/`tree` 角色与选中状态。
- React 侧同步 `backHref`、`autoSelect`/`panel`、`actionsWidth`、`code`/`requestId` 与 Toast 暂停/操作按钮能力。

### 修复

- 发布声明文件保留 `@yd-uikit/*` 包名，避免被本地源码别名改写。

### 验证

- ESLint 0 错误；TypeScript 全仓通过。
- 118 个单元测试通过。
- Vue、React 与演练场构建成功。
- 离线门禁 129 资产/6 目录、图标门禁 218 图标通过。
- 体积门禁通过；`vue-core` 46.5 KB gzip，仍高于 45 KB 目标（既有告警）。

## 0.1.2 — 2026-12-18

减小 npm 包体积，无公共 API 变更。

### 优化

- KaTeX 字体只随包发布 WOFF2（目标浏览器均支持），移除冗余 WOFF/TTF。
- `@yd-uikit/vue` tarball 由约 993 KB 降至约 445 KB；`@yd-uikit/react` 由约 919 KB 降至约 372 KB。
- Vue 动态样式改为 `v-yd-style` CSSOM 指令，SSR 不输出内联 `style` 属性；静态宽度改用 CSS 类，支持严格 CSP `style-src-attr 'none'`。
- 5 个包及工作区依赖统一升级至 `0.1.2`。

### 验证

- `pnpm verify` 通过；本地 npm pack 体积与 Node ESM 导入冒烟通过。

## 0.1.1 — 2026-12-18

修复发布包在 Node ESM 环境下的导入问题。

### 修复

- `@yd-uikit/headless` 的相对导入补充 `.js` 扩展，避免 Node ESM `ERR_MODULE_NOT_FOUND`。
- `@yd-uikit/icons` 的 Lucide JSON 导入增加 `with { type: 'json' }`，满足 Node ESM import attribute 要求。
- `tokens`、`icons`、`headless`、`vue`、`react` 及工作区依赖统一升级至 `0.1.1`。

### 验证

- `pnpm verify` 通过：96 个单元测试、类型检查、构建、129 资产离线门禁、218 图标门禁与体积门禁。
- 本地 `node --input-type=module` 导入 `headless`、`icons`、`vue`、`react` 均通过。

## 0.1.0 — 2026-12-18

首个工程基线。

### 新增

- pnpm 单仓：`@yd-uikit/tokens`、`icons`、`headless`、`vue`、`react`。
- Tailwind CSS v4 语义 Token、明暗主题、密度、24 列栅格、工作台流式布局。
- 离线 Iconify Lucide 子集（218 图标/13 别名）与构建/校验门禁。
- Vue 3 组件集：表单、按钮、选择/日期/时间、反馈、浮层、数据表/虚拟表、两种分页、虚拟列表、日志、图表、AI 会话、标签页、树、导航、向导、布局、身份控件。
- React 18/19 核心组件、Provider、Toast、数据/日志/会话、A2UI 与 Markdown 子入口。
- AI 会话：SSE/WebSocket 流、深度思考实时折叠、Markdown/KaTeX/Mermaid、内嵌 A2UI、消息悬停工具栏、单行/多行输入。
- Markdown：代码复制、Mermaid 复制源码/导出 SVG、多语言高亮、工具栏优化。
- A2UI：v1.0/v0.9/v0.8、动态绑定、模板子项、动作回传、Chart 扩展。
- BaklavaJS 工作流设计器：节点面板、画布、属性检查、校验、自动布局、JSON 导入导出、执行、本地化节点菜单。
- 中文 CMMI 文档体系、AGENTS.md、CLAUDE.md、用户文档、验证报告。

### 修复

- 虚拟列表/表格/日志：修复总高度不更新、空态后视口未测量、追加时丢失实测高度；新增动态追加回归测试。
- 会话与日志：流式增量按帧合并，WebSocket 正常关闭后正确结束流式状态；React 日志容器始终挂载以测量视口。
- 日志缓冲改为环形窗口 + 摊销压缩，避免每条日志 O(n) 复制；换行日志启用 `content-visibility` 跳过离屏布局。
- Markdown：主题 observer 共享；SSR 无 DOM 时降级为纯文本代码块；编辑器 Tab 不再形成焦点陷阱；流式更新 48ms 合并解析，React 渲染器 memo 化。
- 可访问性：恢复输入/选择器键盘焦点指示；树复选框移出 Tab 序列；补齐 Select/Tabs/表格的键盘与 ARIA 关联。
- A2UI：按 surface 独立版本号刷新，Vue/React 表面只响应当前 surface 的更新；长列表项启用 `content-visibility`。
- 大列表：Vue Select/SearchSelect、YdTransfer、YdMenuTree 与 React YdSelect 超过阈值后启用窗口化虚拟滚动，保留键盘、ARIA、搜索与选择语义。
- 演练场：新增完整中英文词典，App 外壳、导航、租户与六个 Demo 的文案随语言切换实时更新并持久化。
- 工作流：深监听比较改为微任务合并，提交增加脏检查与布局指纹，减少整图 JSON 序列化与重复 loadModel。
- 门禁：新增 `verify:size` 消费端体积检查；新增本地 SSE 端到端集成测试。
- 样式与响应式：修复 24 列栅格窄屏横向滚动、演练场 Tailwind 工具类缺失、小屏头部溢出与租户入口图标化、聊天提示换行、禁用/暗色状态对比度。
- 发布：禁用 declaration map；离线门禁覆盖全部构建目录并阻断 source map。

### 变更

- 项目许可调整为 Apache License 2.0，发布包随附 `LICENSE` 与 `NOTICE`。
- README 与需求/项目文档明确“企业级、AI 友好、开箱即用、多项目成功实践”的产品定位。
- 悬停/指针焦点平面化，不产生装饰性高亮；键盘 `:focus-visible` 保留最小指示。
- 工作台默认铺满宽度，宽屏两侧不留白。
- 分页下拉与输入框高度对齐；选择器选项增加 2px 间距。
- 工作流节点菜单改为 body 级本地化菜单，避免被节点裁剪。
- A2UI 按钮中的文本继承按钮前景色。

### 已知限制

- React 高级视觉组件（工作流设计器、Markdown 编辑器、图表）为 Vue 优先；见 React 复用矩阵。
- SSE/WebSocket 真实端点需接入项目联调。
- 自动化 axe/Playwright/视觉回归列入 0.2.0。
- 移动端与 200% 缩放最终走查待发布前完成。

### 验证

`pnpm verify` 通过：ESLint 0 错误、TypeScript 0 错误、96 个单元测试通过、Vue/React/演练场构建成功、离线门禁（129 资产/6 目录）、图标门禁（218 图标）与体积门禁（vue-core 46.2 KB，45 KB 目标告警）通过。