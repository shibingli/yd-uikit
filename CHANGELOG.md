# 变更日志

## 0.2.0 — 2026-12-19

本版本完成 0.1.7 后的多轮全仓审计、React 对等补全、工作流引擎/画布、可访问性与浏览器回归。

### 修复

- 通信/状态：日志 WS 旧连接身份守卫与重连幂等；SSE 1 MiB 上限、4xx 失败关闭、`Last-Event-ID` 与有界 id 去重、连接超时；聊天 SSE 无 `event` 默认 delta、显式 `event: message` 整段替换、Anthropic `text_delta`、OpenAI Responses `.done`、Gemini 多 part/finishReason、Anthropic `message_stop`；WS 握手失败清空 pending、连接/空闲超时、done 后关闭不误报；聊天面板外部追加不抢阅读位置，卸载/流配置变化前 flush 缓冲。
- 虚拟化：按 key 缓存测量值，前插保持行高；新增 `resetMeasurements()`；React hook 稳定 options，避免内联 estimate/getKey 触发重置与 O(n) 重算。
- 日志/表格：Vue 日志使用单调 `receivedCount`，封顶后仍能显示新行数；React 表格 WeakMap 稳定 rowKey，rowIds/selectedSet/getKey memo；Vue 表格补 `aria-rowindex`；滚动尊重 reduced-motion。
- 工作流：Stop 只 abort 不收取代次，当前 run 收尾并 emit cancelled；definitions 与 builtin 合并；卸载/模型替换使旧 run 失效；标题本地化；JSON 可选字段校验、按端口基数校验、重复边 error；默认配置深拷贝、构造器按定义指纹缓存；warnings-only/成功态面板、issue 失效、失败原因展示、只读 Save 守卫、导入大小预检与 `import-warning`；删除节点确认；节点 timeout/retries、inputs 数据流、loop 安全表达式迭代、parallel 汇合；节点/连线键盘 roving tabindex 与菜单焦点；非法连接即时回滚并告警。
- i18n：模块导入不再改写宿主 `<html lang>`；Provider 默认 `detect:false`（zh-CN），新增 detect 选项；修复 issue field/execution messageKey 泄漏；A2UI 错误本地化；英文复数无歧义；Provider 动态 messages/fallbackLocale；Markdown 插入占位词本地化；Switch/Spinner/Input/Pagination/Progress/Chart/Log 计数接线；跨标签 locale 同步；`has()` 回退链一致。
- UX/可访问性：浮层 Escape 栈（Dialog/Drawer/Popover 仅栈顶响应）、Vue Popover 焦点与方向键、Input/Select/Tabs/Date/Time 键盘可达、aria-* 落真实控件、Select/CommandPalette listbox 语义、触控目标 ≥44px、`:focus-visible`、invalid/disabled/readonly 视觉、A2UI 主题对比度成对校验、Playground 表单绑定与 FormField 关联；NavMenu 严格 roving tabindex、Select 虚拟分组语义、LogViewer wrapLines 虚拟化、MenuTree 增量勾选索引。
- React 对等：补齐 DatePicker/TimePicker/CheckboxGroup/Wizard/MenuTree/NavMenu/CommandPalette/Transfer/Tooltip/UnauthorizedState/Message 与原生 React WorkflowDesigner（拖拽/连线/检查器/校验/运行/导入导出/键盘/只读/缩放/平移/迷你地图/自动布局/撤销重做）；SearchSelect 支持异步 `search(query, signal)`、去抖/加载/错误/竞态；Chart 支持指针/键盘 tooltip、窄容器适配。
- A2UI/安全：surfaceId/catalogId 长度与 theme 限额；删除 surface 清理版本表；React A2UI `ChoicePicker.filterable` 与 `DateTimeInput` ISO 拆分对齐 Vue；functionCall args 递归解析、`@call` 显式 warning；图标新增 `color`；Markdown 注册 C 语言；Vue 公式对话框 ID 唯一；工作流删除节点确认。
- 无障碍/Token：修正 subtle 文本对比度（浅/深色均 ≥4.5:1）；修复 Playwright axe 发现的租户切换、分页首/尾页、日志滚动区、Wizard 进度条、Select/DatePicker 可访问名称与嵌套交互；新增 FormField labelId/aria-labelledby。
- 质量基础设施：新增 Playwright + @axe-core/playwright 浏览器回归（4 视口无横向滚动 + 5 演示页 axe）并接入 GitHub Actions CI。
- 文档：React 能力矩阵更新为全量覆盖（WorkflowDesigner 为原生画布（含高级画布交互））；验证报告版本/测试计数/体积更新；新增界面实施说明、React 入口说明、可访问性测试；RTM 补 NFR 行并修正悬空引用；Token/FAQ/按需引入/工作流/A2UI/契约同步。

### 验证

- `pnpm typecheck`、`pnpm lint`、`pnpm test`（87 文件/680 测试）、`pnpm build`、`pnpm verify`（CJS/types/flow ESM/fonts/offline/icons/size）全部通过。
- `pnpm test:e2e`：9/9 通过（375/683/960/2560 响应式 + 5 个演示页 axe）。
- `vue-button` 13.7 KB gzip；`vue-core` 46.1 KB（高于 45 KB 目标、低于 50 KB 硬上限并告警）；`react-core` 43.0 KB。

### 已知边界

- 工作流 loop 条件为安全表达式子集，不支持任意 JS/函数调用；timeout ≤600s、retries ≤10、迭代 ≤100。
- React WorkflowDesigner 视口状态为本地态、迷你地图不绘制连线；`YdMessage` 为 ref imperative 消息栈。
- Playwright 浏览器 E2E 已纳入 CI；真实屏幕阅读器与视觉截图基线仍人工走查。

## 0.1.7 — 2026-12-19

再次吸收 icon 反馈，并完成全仓功能、安全、性能与发布缺陷审计后的修复。

### 修复

- `YdWorkflowDesigner` 只读模式真正不可变：保留节点/连线选中与属性查看，禁用拖拽、端口连线、改宽、菜单、导入与 Baklava 编辑快捷键；只读图不再回写 `modelValue`/`change`。补全 vendor 主题恢复 `pointer-events` 的覆盖规则。
- `node-select` 按节点实例而非 ID 比较，缺失/复用 ID 的模型仍逐个上报；外部模型重载会清除失效选中与 JSON 草稿缓存；可编辑模式不再重复执行撤销/删除快捷键。
- 工作流执行按调用方 `definitions` 解析分支端口；未知类型/端口、悬空边、环路、必填缺失均阻断运行；无入边的非根节点不再执行；Webhook 与 Start 统一作为根节点校验；重复节点/边 ID 报错；导入保留图 id/name/metadata。
- 工作流运行使用令牌隔离并发 run，Stop 后旧 run 不会清空新 run 的 AbortController。
- `YdVirtualList`（Vue/React）新增 `active-change`/`onActiveChange`，挂载即交付 `{ index, id, item }`，活动项失效时交付 `null`；React 补齐 `itemKey`、`onScroll` 与 `ref` 命令式 `scrollToIndex`/`scrollToBottom`/`scrollTop`/`getItemId`/`getActiveDescendantId`；普通列表不再输出 listbox 专用 `aria-setsize`/`aria-posinset`。
- A2UI 对消息数、组件数、字符串、深度、模板展开与数据节点设置硬上限；循环/超深组件图降级为可见警示；React 只读模式不再派发动作；React 补齐 surface 主题与媒体 URL 白名单。
- 聊天引用与附件仅渲染 http(s)/同源相对链接，`javascript:`/`data:` 等降级为纯文本；React 补齐引用列表；SSE 收到 `[DONE]` 后取消读取且只发送一次 `done`；WebSocket 连接中发送改为有序排队，避免重建连接与丢消息；流地址/请求头变化时重建控制器并复位状态。
- React：`YdConfirmDialog` 支持 `closeOnConfirm`（默认关闭）与 `hideCancel`/`onCancel`；`YdTabs` 支持非受控 `defaultActiveKey` 并在回退时同步模型；`YdSelect` 支持分组与只读、禁用时自动关闭；Toast 尊重 `dismissible`；`YdLogViewer` 达到 `maxEntries` 后仍能跟随并计数；StrictMode 下主题控制器可恢复监听。
- Vue：`YdTimePicker` 的 `min` 边界不再屏蔽整点小时；时/分/秒列支持 roving tabindex 与方向键/Home/End/Enter/Space；`YdTransfer` 过滤后不移动隐藏选中项；命令面板焦点可返回打开者；A2UI runtime 响应 `readonly`/`surfaceId` 变化；Locale/Theme 下拉选择后关闭；DatePicker 输出合法 `role="row"` 结构；Markdown 编辑器支持 Esc 后 Tab 移出；工作流图加载警告与执行日志映射为本地化文案；连线标记 rAF 在卸载时取消。
- React：新增 `YdVirtualTable` 与 `YdLayout`；`YdProvider` 的 `size` 传播到基础控件；`YdPopover` 打开聚焦、菜单方向键/Home/End 漫游、Esc 关闭并归还焦点；Dialog/Drawer 读取最新关闭策略且不重建陷阱；表格 `rowKey` 支持函数、补 `actionsWidth`/虚拟行 `aria-rowindex`/可点击行名称、分页跳页标签；聊天消息 ref 移出渲染期写入。
- React 新增 `YdMarkdownEditor`（工具栏、分栏/预览、公式对话框、全屏、撤销/重做、快捷键）与 `YdChart`（line/area/bar/pie/sparkline，可访问数据表），A2UI Chart 扩展改为原生 React 渲染；React 未提供的 Vue 组件（DatePicker/TimePicker/Wizard/MenuTree/NavMenu/CommandPalette/Transfer/CheckboxGroup/Tooltip/UnauthorizedState/Message）在 0.1.7 复用矩阵中显式标注；未发布版本已补齐。
- React 动态尺寸、定位、栅格与主题变量全部改由 CSSOM 在挂载后写入；SSR 与客户端首帧不再输出 `style` 属性，组件外壳兼容严格 `style-src-attr 'none'`（Markdown/KaTeX 公式内联样式除外）。
- Vue：表格无显式 `rowKey` 时对象行使用 `WeakMap` 稳定内部 ID；TimePicker 支持 ArrowLeft/Right 跨时/分/秒列；DatePicker 补齐跨行跨列、跨月与禁用日期边界；Checkbox/RadioGroup/Slider/Textarea 输出 `data-size` 并在 Token CSS 中提供 sm/lg 变体；修复 YdChart/DemoOverview 的既有 lint 警告。
- Markdown：Mermaid 的 encode/decode 增加安全封装，异常图表退化为代码块；SSR 与客户端首次渲染共用确定性占位输出，hydration 后再升级为净化 HTML，消除水合不匹配。
- Markdown/KaTeX 严格 CSP：插入前将 `style` 属性迁移为 `data-yd-style`、抽取 `<style>` 块；挂载后通过 CSSOM 与 `adoptedStyleSheets` 恢复 KaTeX 排版和 Mermaid 图表样式。KaTeX/Markdown 不再触发 CSP inline style 告警；Mermaid 库内部临时节点告警不影响最终样式。
- 虚拟滚动器统一固定/可变高度的内边距坐标，修正 `scrollToIndex` 重复叠加；非法行高/数量归一化，避免 NaN/空白列表。

### 安全与发布

- `verify:offline` 不再预先删除允许域名，新增 fetch/beacon/WebSocket 等遥测端点与内联处理器检测，并要求全部构建目录存在且实际扫描资产。
- `verify:icons` 双向校验清单与子集（允许别名父图标），递归扫描全部发布资产；`verify:fonts` 扫描全部发布 CSS；`verify:flow-esm` 通过临时消费目录按包名导入 core/flow/a2ui/markdown/resolver。
- `@yd-uikit/icons` 构建前清理 `dist` 并排除测试文件；图标渲染器内置，运行时不再依赖 `@iconify/utils`；各发布包附带 `THIRD-PARTY-NOTICES.md`，根声明补充 KaTeX/Lucide/BaklavaJS/Iconify 完整许可证文本。
- `verify:size` 为 vue-button/react-core 增加硬上限；Vue/React Markdown 在 SSR 下统一使用占位输出，水合后升级。
- 全部发布包增加 CJS 产物与 `require` 导出条件：headless/icons/tokens 输出 `dist/cjs`，Vue/React 输出 `.cjs` 入口；`flow.cjs` 内联 BaklavaJS 依赖，CJS 消费不再触发 ESM-only require 失败。新增 `verify:cjs` 门禁覆盖 11 个入口。
- 体积优化：中英词表改为共享键表 + 按序值串；最小离线图标渲染器下沉到 `@yd-uikit/icons`，Vue/React 共用，`@iconify/utils` 转为仅测试 devDependency。`vue-core` 降至 44.2 KB gzip、`react-core` 40.6 KB、`vue-button` 13.6 KB。
- 新增本地真实 WebSocket 集成测试（`ws`，仅 devDependency）与 axe-core 结构可访问性测试（Vue/React 各 6 个核心组件）；测试中发现的结构/ARIA 问题已修复。
- Vue peer 依赖提升为 `^3.5.0`（使用 `useId` 等 3.5 API）；文档更新 ESM/CJS 双格式、React SSR 的 CSSOM 方案与 Markdown/KaTeX 的 CSP 注意事项。

### 验证

- `pnpm typecheck`、`pnpm lint`、`pnpm test`（341 个单元测试）通过；新增本地真实 WebSocket 集成与 axe-core 结构可访问性测试。
- Vue/React/演练场构建、`verify:offline`、`verify:icons`、`verify:fonts`、`verify:flow-esm`、`verify:cjs`、`verify:types` 通过；`vue-core` 44.2 KB gzip（目标 ≤45 KB），`react-core` 40.6 KB，`vue-button` 13.6 KB。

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