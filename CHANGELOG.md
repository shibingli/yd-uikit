# 变更日志

## 0.6.0 — 2026-12-28

### 新增

- 工作流设计器新增诊断过滤 API：`@yd-uikit/headless` 导出 `YdWorkflowDiagnostic`/`YdWorkflowDiagnosticFilter`、`createWorkflowDiagnostics` 与 `filterWorkflowDiagnostics`；Vue/React `YdWorkflowDesigner` 新增 `diagnosticFilter`，统一过滤校验 issue 与 `code:detail` 加载警告。仅显式返回 `false` 时隐藏，过滤器抛错保持可见；过滤只影响问题面板与计数，运行阻断、`validate`/`onValidate`、`import-warning`/`onImportWarning` 仍保留全量。被隐藏项显示 `flow.diagnostics_filtered` 计数，存在隐藏诊断时不显示“工作流结构有效”。
- React 设计器导入警告内部保留原始代码供过滤，`onImportWarning` 与面板展示继续提供本地化文案；Vue/React 加载警告过滤字段对齐（`source: 'load'`、`code`、`detail`、`message`）。

### 文档

- 同步工作流编排设计 §6、接口与事件契约 §4、高级组件指南 §4.2、React 复用设计/入口说明、安全设计与兼容性 §1、RTM FR-FLOW-14 与 TC-U-58。

### 验证

- `pnpm install --frozen-lockfile`、`pnpm verify` exit 0（lint、构建、类型、108 文件/1150 Vitest 用例 + 12 个 Node 门禁、CJS 14 入口/9 样式、233 声明、Flow ESM、40 WOFF2/7 样式、195 离线资产、218 图标/13 别名、体积、供应链）。
- `pnpm verify:go`（55 测试/4 包）与 `pnpm go:build` 通过；本次未修改 Go 服务。
- Playwright 三引擎 54/54 通过（单 worker；首轮 8 worker 出现 3 项 WebKit 主题按钮等待超时，隔离复跑 WebKit responsive 7/7 通过）。
- 体积：`vue-core` 46.7 KB gzip（高于 45 KB 目标、低于 50 KB 硬上限，按告警接受）；`vue-flow` 69.4、`react-flow` 62.0、`vue-a2ui` 62.2、`react-a2ui` 48.3 KB gzip。

## 0.5.1 — 2026-12-28

### 文档

- 5 个发布包新增 `README.md`：安装、入口、A2UI 文件预览、安全边界与文档链接；npm 包页面不再显示 “No README data found”。
- 对齐 README、SRS、组件清单/React 矩阵、验证报告、验证计划、验收标准、测试用例、项目跟踪、质量保证与发布清单到 0.5.x 当前基线（108 文件/1142 用例、195 离线资产、233 声明、218/13/47 图标、54 项 Playwright、体积基线）。
- 补充 AC-18 与 A2UI FilePreview 发布说明；历史 0.3.x/0.4.x 记录保持不变。

### 验证

- `pnpm install --frozen-lockfile`、`pnpm verify` exit 0（108 文件/1142 Vitest + 12 Node 门禁、CJS 14/9、233 声明、195 离线资产、218/13/47 图标、体积、供应链）；`pnpm verify:go`（55 测试/4 包）；Playwright 三引擎 54 项通过。
- 本版本仅文档与包元数据变更，运行时与 0.5.0 一致。

## 0.5.0 — 2026-12-28

### 新增

- A2UI 新增 `FilePreview` 扩展：在消息/聊天窗口内限高预览 PDF、TXT 与 png/jpg/jpeg/gif/webp/avif/bmp/svg/ico 图片；工具栏提供 50%–300% 缩放（步进 25%）、重置、打开原文件与最大化，最大化复用近全屏 `YdDialog`。PDF 使用浏览器内置查看器（`view=FitH&pagemode=none`，默认收起目录/书签面板，不打包 PDF.js）；TXT 通过有界 `fetch`（512 KiB、UTF-8 字符边界截断）读取并以 `<pre>` 文本渲染，不注入 HTML；未知/不安全 URL 显式降级。
- A2UI `Image` 新增可选 `preview: true` 灯箱：保留原尺寸与布局，点击后在近全屏对话框中缩放查看；未开启时行为不变。
- `@yd-uikit/headless` 新增并导出 `resolvePreviewKind`、`previewFileName`、`readPreviewText`、`clampPreviewZoom`/`stepPreviewZoom`/`formatPreviewZoom`、`PREVIEW_*` 常量与 `PreviewError`，Vue/React 共用类型识别、缩放边界与文本读取语义；React `YdDialog` 增加与 Vue 对齐的 `panelClass`。
- 内建词表新增 `a2ui.file_preview`、`a2ui.preview_*` 中英文 Key；演练场新增 PDF/TXT/`Image.preview` 会话内示例与本地样例资产。

### 文档

- 同步 A2UI 适配设计 §4/§4.2/§7/§8、安全设计与兼容性 §1、AGENTS/CLAUDE A2UI 目录、SRS FR-A2UI-08、RTM、TC-U-57、高级组件指南 §3 与主题/i18n 文档。

### 验证

- `pnpm install --frozen-lockfile`、`pnpm verify`（exit 0：lint、构建、类型、108 文件/1142 Vitest 用例、12 个 Node 门禁、CJS 14 入口/9 样式、233 声明、Flow ESM、40 WOFF2/7 样式、195 离线资产、218 图标/13 别名、体积、供应链）、`pnpm verify:go`（55 测试/4 包）与 `pnpm go:build` 通过。
- Playwright 三引擎 54 项通过；首次全量运行 WebKit 375×667 主题按钮等待超时，隔离复跑通过；高级组件页 axe 在修复预览视口键盘可达性后三引擎通过。体积仍为 `vue-core` 46.6 KB gzip 告警（低于 50 KB 硬上限）；`vue-a2ui` 62.2 KB、`react-a2ui` 48.3 KB gzip。

## 0.4.0 — 2026-12-24

### 新增

- A2UI Host Kit：`@yd-uikit/headless` 新增并导出 `A2uiComponentContext`（node/data/scope/surfaceId/catalogId/readonly/resolveText/resolveValue/dispatch/setData，仅类型与纯函数）。Vue `YdA2uiRenderer`/`YdA2uiSurface` 与 React `YdA2uiRenderer` 新增 `catalogs`，查找顺序为 `catalogs[surface.catalogId]` → `catalogs.basic` → 内建基础目录；自定义组件仅作叶子渲染，不暴露可变 store，只读时 `dispatch`/`setData` 无效，异常由错误边界降级为可见警告（`a2ui.component_error`）。Vue 新增可选 `renderText`；未知类型继续显式降级，递归/深度/组件数/字符串上限不变。未新增业务组件、包入口或重写渲染器。

### 文档

- 同步 A2UI 适配设计 §4.1/§6/§8、接口与事件契约 §3、高级组件指南 §3.1、React 复用设计矩阵；新增 FR-A2UI-07 与 RTM/TC-U-56，明确宿主组件为可信代码、只使用 Yd 组件/安全 URL、协议数据不得作为 HTML、SSR 不访问 `window`。

### 验证

- `pnpm typecheck`、`pnpm test`（105 个 Vitest 文件/1114 用例 + 12 个 Node 门禁）、Vue/React 构建、`verify:offline`、`verify:icons` 通过；完整 `pnpm verify`、Playwright E2E 与 Go 验证未在本轮复跑。

## 0.3.2 — 2026-12-21

### 新增

- 新增 `.github/workflows/release.yml`：推送 `v*` tag 后从 `CHANGELOG.md` 提取对应版本段落创建 GitHub Release，自动判定 Latest，缺少版本段落时任务失败。npm 发布仍为人工操作，且应在推送 tag 前完成。

### 文档

- 发布清单新增“发布与归档”检查项，明确 npm、Git tag 与 GitHub Release 的一致性核对；版本策略、变更记录、文档总览与需求/设计文档同步到 0.3.2。
- 修正 `@yd-uikit/headless/script` 的依赖说明：`acorn` 为运行时依赖，`quickjs-emscripten` 仍为可选 peer（仅 QuickJS 后端）。

### 验证

- `.github/workflows/release.yml` 通过 Prettier/YAML 解析；本地模拟 0.3.1/0.3.0 说明提取、Latest 判定与缺失版本拒绝；`git diff --check` 通过。
- 本次为文档与 CI 变更，未改变运行时组件；0.3.1 验证基线（103 文件/1097 Vitest + 12 Node 门禁、55 Go 测试/4 包、Playwright 54/54）继续适用。

## 0.3.1 — 2026-12-20

### 修复

- `@yd-uikit/headless` 将 `acorn` 从可选 peer 改为运行时依赖，修复干净安装下 `@yd-uikit/headless/script/go` 因缺少 `acorn` 无法导入的问题；`quickjs-emscripten` 仍为可选 peer，仅 QuickJS 后端需要。

## 0.3.0 — 2026-12-20

### 破坏性变更

- React 工作流设计器从 `@yd-uikit/react` 核心入口移至 `@yd-uikit/react/flow`（样式为 `@yd-uikit/react/flow.css`）；请将 `import { YdWorkflowDesigner } from '@yd-uikit/react'` 改为从 `@yd-uikit/react/flow` 导入。迁移后可减小核心首屏并避免设计器代码进入主包。

### 新增

- 工作流条件引入安全表达式引擎：支持字面量、作用域路径、算术、比较（`==`/`===` 均为严格相等）、`&&`/`||`/`??`、三元、属性/索引、`.length` 与白名单纯方法；限制 2000 字符/512 token/48 层/8 参数，不执行 `eval`/`new Function`，不调用数据中的函数，并阻断原型污染键。
- 工作流引擎补齐 `branchPolicy`（condition/approval 缺失或未知分支显式失败）、`maxParallel` 1–16、30 分钟/1000 次尝试运行预算（调用方仅可下调）、`rootIds`（空集合拒绝）、配置类型/范围校验、结果完整性（未运行节点均为 `skipped`）、归一化警告、坐标钳制与安全的 `onEvent`；触发器被跳过时不再预激活下游；原型类节点 ID 与结果/输入映射使用空原型防护；默认执行器支持中止。
- React `YdWorkflowDesigner` 拆分为 `@yd-uikit/react/flow` 可选入口并提供 `flow.css`，核心入口不再打包设计器；新增受控 `viewport`/`defaultViewport`/`onViewportChange`、命令式画布句柄、带连线的迷你地图、导入警告与 `onValidate`/`onNodeSelect`/`onRunStart`/`onRun`/`onImportError`/`onSave` 事件；完善指针捕获、菜单焦点归还、只读/编辑时取消运行与未知节点过滤。
- Vue `YdWorkflowDesigner` 快照撤销/重做覆盖配置、标题、连线、拖拽、自动布局与图名；新增背景取消连线选中、运行中切只读取消、`role="region"`/问题区 `aria-live`、循环安全配置序列化与窗口级 pointerup/pointerId 过滤。
- Vue 与 React `YdMessage` 同时支持行内消息与 ref 命令式消息栈（`show`/`open`、`dismiss`/`close`、`clear`、`success`/`error`/`warning`/`info`），共享 `.yd-message-region`/`.yd-message` 类、`status`/`alert` 角色及悬停/焦点暂停；React 保留 `.yd-toast` 兼容类。
- 会话与 A2UI：聊天流保留原始空白/基元 token、冲刷 SSE 尾块、单事件 1 MiB 上限且 `done` 后不再派发；A2UI 增加 64 surface/2000 组件等硬限额、模板根推断、JSON Pointer 转义、超长 ID 拒绝、Vue 布尔绑定、只读对齐与 Tabs 环检测。
- 聊天面板新增 `submitOnEnter`、附件数量/总量/MIME 限制、无冲突附件 ID、对象 URL 释放、乐观反馈与 ARIA、错误指示与实时区调整；Markdown 改为 100 KB/512 KB 有界缓存与流式节流，KaTeX 样式去重，Vue 编辑器补齐撤销/重做与 `aria-pressed`。
- 数据/导航/表单/SSR：Transfer 栏标题可配置，React MenuTree 增量索引与虚拟化、Tabs 方向/关闭/新增、LogViewer `wrapLines`/`virtual`/`overscan`，Vue Table 粘性表头与列宽/固定列、分页钳制、Tooltip 传送目标；React Input 支持 Escape 清除与密码显隐，Select 搜索框可访问名称与浮层 Escape 栈，Vue 表单尺寸传播；控制器挂载后再采纳持久化语言/主题，修复 SSR 水合不一致。
- Vue `YdWorkflowDesigner` 新增迷你地图（`showMinimap` 默认 `true`）：绘制节点、连线与视口矩形，支持点击/拖拽居中与键盘 Enter/Space 居中内容；新增受控 `viewport` 与 `update:viewport`/`viewport-change`（屏幕像素，含 `scale`）、`ResizeObserver` 画布尺寸测量与极端坐标/视口钳制，Vue 与 React 设计器的迷你地图能力对齐。React 节点菜单新增“重命名”（聚焦并选中检查器标题），菜单触发器输出 `aria-expanded`。
- React `YdChatPanel` 新增 `renderHeader`、`renderHeaderActions`、`renderEmpty`、`renderAvatar`、`renderMessageActions`、`renderComposerActions` 渲染属性，补齐 Vue 区域插槽等价能力；Vue/React 面板新增 `windowSize`（默认 100，`0` 关闭）窗口化渲染，“加载更早消息”保持滚动位置与焦点（React 以消息 ID 锚定已展开窗口），Vue 插槽载荷继续使用原始消息索引。React 图标渲染将 kebab-case SVG 属性映射为 camelCase，开发态不再输出 “Invalid DOM property” 警告。
- 会话流新增可选重连 `ChatStreamOptions.reconnect`（`attempts` 0–5、`baseDelayMs`、`maxDelayMs`，默认关闭）与 `reconnect` 事件 `{ attempt, delayMs }`；SSE 重连携带 `Last-Event-ID`，WebSocket 仅在尚未产生输出时安全重试，面板等待期间显示 `chat.reconnecting`。默认值保持关闭，不改变既有调用方行为。
- DatePicker/TimePicker（Vue + React）新增 F2 单元格编辑：日期单元格与时间时/分/秒均可切换为数字输入，Enter 提交，Escape/失焦/Tab 取消，非法输入以 `aria-invalid` 与 `role="alert"` 错误文案反馈并恢复焦点。
- 新增 `pnpm bench`（支持 `--json`）可复现性能基准，覆盖虚拟化、模糊检索、分页、工作流校验/运行、A2UI、图标查找/渲染、Vue resolver 与会话 SSE 解析；仅输出参考数据，不设阈值、不阻断构建。
- 新增可选工作流脚本沙箱入口 `@yd-uikit/headless/script`：`createQuickJsWorkflowRuntime`（QuickJS WASM）、`auditWorkflowScript`（acorn AST 审计）、`WorkflowScriptError`、`WORKFLOW_SCRIPT_AUDIT_LIMITS`/`WORKFLOW_SCRIPT_RUNTIME_LIMITS` 与契约类型。loop 新增 `conditionMode: 'safe' | 'javascript'`（默认 `safe`），condition 新增 `mode: 'executor' | 'safe' | 'javascript'`（默认 `executor`）；`javascript` 仅通过 `RunWorkflowOptions.scriptRuntime` 启用，支持 `scriptFunctions`（同步、JSON、≤32 个）、`scriptTimeoutMs`（默认 500，最大 5000）与 `scriptMemoryLimitMb`（默认 16，最大 64）。静态审计覆盖禁用语法/标识符/成员/构造器与宿主函数白名单，QuickJS 每次求值使用全新运行时/上下文并限制内存、栈、中断、调用次数与结果大小；缺失运行时、非布尔结果分别以 `flow.script_runtime_missing`/`flow.script_result_invalid` 失败。可选 peer：`quickjs-emscripten@^0.32`、`acorn@^8`；浏览器需随包发布 wasm 资产，同步执行可能阻塞主线程，不可信多租户建议服务端隔离执行。Vue/React 设计器同步接受 `scriptRuntime`/`scriptFunctions`/`scriptTimeoutMs`/`scriptMemoryLimitMb`，无运行时且选择 `javascript` 时显示非阻断警告。
- 新增纯 Go Goja 工作流脚本服务 `services/workflow-script-runtime`（模块 `github.com/yd-uikit/workflow-script-runtime`，Go 1.27.5，`github.com/dop251/goja`，`CGO_ENABLED=0`，加载 `goja` 编译缓存）。HTTP：`GET /healthz`、`POST /v1/audit`、`POST /v1/evaluate`；Bearer 常量时间比较、2 MiB 请求体、并发信号量满 `429`、默认 `127.0.0.1:8787`、非回环绑定必须配置令牌、可选精确 CORS 源、请求日志仅 `method/path/status/duration_ms/error_code`。服务版本 `1.0.0`；策略版本 `2026-12-20.1`；源码 10,000 字符/AST 5,000 节点/64 层；单次默认 500 ms/16 MiB，服务端硬上限 5 s/64 MiB；栈 1,024；宿主调用 1,000、参数 64 KiB、结果 1 MiB；作用域/结果各 1 MiB。内置 11 个启用宿主函数（`len`/`contains`/`startsWith`/`endsWith`/`lower`/`upper`/`trim`/`number`/`string`/`bool`/`jsonGet`），`now` 描述符保留但禁用；`seed/samples.json` 10 个示例、`seed/workflows/approval-loop.json` 与 `quality-gate.json` 2 个工作流示例；`-policy/-functions/-samples` 可覆盖，拒绝优先于允许，未知函数不启用。新增 JS 客户端 `createGoWorkflowRuntime`（`@yd-uikit/headless/script/go` 与 `@yd-uikit/headless/script`）：默认 `http://127.0.0.1:8787`、可选健康检查、本地 acorn 预审后调用服务、只发送函数名、映射 401/429/网络/超时，**不支持 JavaScript 宿主回调**。新增 `pnpm go:test`/`go:vet`/`go:build`/`go:bench`/`verify:go`；CI 新增 `go-runtime` 任务（Go 1.27.x、`CGO_ENABLED=0`、静态门禁、vet/test/build、二进制产物）。

### 修复

- 修复图标子集紧凑化后无引号数值属性紧邻 `/>` 被浏览器解析为 `r="8/"` 的问题（例如圆角/圆形几何失真）；构建脚本在自闭合斜杠前保留空格并增加校验，新增浏览器解析回归测试。
- 修复 `YdFormField` 在网格中被拉伸时行高分配不均，导致同一行有提示与无提示的输入框顶部/高度不一致；`.yd-field` 改为 `align-content: start`。
- 修复演练场切换演示页未重置窗口滚动、下一页面从中部开始的问题；新增跨三引擎的滚动复位 E2E 断言。

### 验证

- `pnpm typecheck`、`pnpm lint`、`pnpm build` 与 `pnpm verify` exit 0；`pnpm test`（103 文件/1097 Vitest 用例，另 12 个 Node 门禁测试）、`pnpm verify:go`（55 测试/4 包）、`verify:cjs/types/offline/size/icons/fonts`、Playwright 三引擎 54/54 均通过；新增脚本审计/QuickJS 沙箱/Goja 服务/Go HTTP 客户端/工作流集成/设计器警告测试。
- `pnpm verify:go` 通过：55 个 Go 测试/4 个包，静态门禁（拒绝 cgo、`os/exec`、`plugin`、QuickJS/v8go/duktape 依赖）、`go vet`、`go test`、`CGO_ENABLED=0 go build`；CI `go-runtime` 任务使用 Go 1.27.x。
- `verify:cjs` 14 个入口/9 个样式（含 `@yd-uikit/headless/script` 与 `@yd-uikit/headless/script/go`）、`verify:types` 224 个声明、`verify:fonts` 40 个 WOFF2、`verify:offline` 191 个资产、`verify:icons` 218 图标/13 别名/45 资产与 `verify:supply-chain` 通过。
- Goja 基准（Windows amd64 / i9-10980HK，`CGO_ENABLED=0`，`-count=3`）：简单表达式约 139–143 µs/op、56.4 KB/op、705 allocs；箭头函数约 128–132 µs、60.1 KB、741 allocs；宿主函数约 129–136 µs、60.8 KB、771–772 allocs；编译缓存命中约 106–112 µs、55.0 KB、672 allocs；未命中约 126–131 µs、62.3 KB、793 allocs。
- 图标子集 JSON 采用无损压缩（重复描边默认值提升到根 SVG、紧凑属性、移除运行时不使用的元数据），由 64,186 B 降至 33,209 B；图标、别名与发布资产数量不变。
- 体积：`vue-core` 46.4 KB gzip（高于 45 KB 目标 约 1.4 KB、低于 50 KB 硬上限，告警）、`vue-button` 26.5 KB（30/32 KB 预算）、`react-core` 44.5 KB；可选入口 `vue-flow` 68.8、`vue-markdown` 87.0、`vue-a2ui` 56.9、`react-flow` 61.3、`react-markdown` 93.8、`react-a2ui` 43.9 KB。
- Playwright：Chromium、Firefox、WebKit 三引擎 54/54 通过（每引擎 18 项：7 个响应式视口 375/683/960/1366/1920/2560/3840、6 个演示页 axe、1 个 200% 缩放模型、3 个视觉证据截图、1 个演示页切换滚动复位）；CI 安装三浏览器，WebKit DPR 固定为 1。
- `pnpm bench` 输出虚拟化/检索/分页/工作流/A2UI/图标/会话解析参考数据；基准不设阈值。

### 已知边界

- 工作流条件默认使用安全表达式子集（`safe`），`==` 与 `===` 行为一致；任意 JavaScript 为显式可选沙箱，仅在注入 `WorkflowScriptRuntime` 后启用，并受静态审计、资源上限与宿主函数白名单约束。可选后端为纯 Go Goja 服务（服务端优先）与 QuickJS WASM（浏览器/离线）。
- Go 服务为纯 Go：无 cgo、QuickJS、v8go、duktape 或 purego；`CGO_ENABLED=0` 由脚本与 CI 强制。服务只执行脚本条件，不执行工作流图；`seed/workflows/*.json` 仅为宿主映射示例。种子策略/函数/示例是示例数据，不是租户数据。
- Goja 静态审计是纵深防御，动态属性/反射可能绕过审计；权威边界是全新 Goja 运行时、JSON/宿主函数边界与资源限额，被绕过的代码仍不能访问宿主对象、DOM、网络或文件。内存看门狗基于进程级 `HeapAlloc` 近似采样（约 10 ms），不是 cgroup，并发求值共享基线；不可信多租户应使用容器/进程隔离与内存限制。Goja 原生内建（超大字符串操作、复杂正则等）在返回前可能无法被中断，进程内截止时间不是恶意代码的硬墙钟保证。
- HTTP 客户端只发送函数名，不支持 JavaScript 宿主回调；需要 `scriptFunctions` 时使用 QuickJS 运行时。Go 服务只注册 11 个纯函数，`now` 禁用；拒绝列表与基线拒绝不可被覆盖移除。
- QuickJS 沙箱在调用线程同步执行，可能阻塞浏览器主线程；浏览器打包器必须自行发布 QuickJS wasm 资产。该沙箱不构成正式安全认证。
- acorn/Goja 审计均可被动态反射绕过；被绕过的代码仍受各自运行时、JSON 边界与资源上限约束。不要以“审计不可绕过”或“构造器已移除”作为安全前提。
- 脚本宿主函数必须是显式注册的同步函数，参数/结果为 JSON 值；脚本不能访问 DOM、网络、文件或 Node 全局对象，QuickJS 宿主函数自身仍拥有宿主权限，需最小权限审查。
- `vue-core` 46.4 KB gzip 仍高于 45 KB 目标 约 1.4 KB，主要来自共享离线图标子集与中英词表；低于 50 KB 硬上限，继续按告警跟踪。
- 真实屏幕阅读器走查与真实业务 SSE/WS 端点（鉴权、错误流、停流）仍需人工/外部联调；本地已有真实 WebSocket 集成测试与模拟端点。
- Playwright 视觉用例只采集 1366/1920/3840 审查截图，不做像素差异基线；200% 缩放以 683×384 CSS 视口模型近似，浏览器原生缩放与读屏仍需人工确认。
- axe 浏览器扫描仍禁用布局相关的对比度规则，对比度需独立工具或人工复核。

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

### 修复

- 修复图标子集紧凑化后无引号数值属性紧邻 `/>` 被浏览器解析为 `r="8/"` 的问题（例如圆角/圆形几何失真）；构建脚本在自闭合斜杠前保留空格并增加校验，新增浏览器解析回归测试。
- 修复 `YdFormField` 在网格中被拉伸时行高分配不均，导致同一行有提示与无提示的输入框顶部/高度不一致；`.yd-field` 改为 `align-content: start`。
- 修复演练场切换演示页未重置窗口滚动、下一页面从中部开始的问题；新增跨三引擎的滚动复位 E2E 断言。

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
- 体积优化：中英词表改为共享键表 + 按序值串；最小离线图标渲染器下沉到 `@yd-uikit/icons`，Vue/React 共用，`@iconify/utils` 转为仅测试 devDependency。`vue-core` 降至 44.5 KB gzip、`react-core` 40.6 KB、`vue-button` 13.6 KB。
- 新增本地真实 WebSocket 集成测试（`ws`，仅 devDependency）与 axe-core 结构可访问性测试（Vue/React 各 6 个核心组件）；测试中发现的结构/ARIA 问题已修复。
- Vue peer 依赖提升为 `^3.5.0`（使用 `useId` 等 3.5 API）；文档更新 ESM/CJS 双格式、React SSR 的 CSSOM 方案与 Markdown/KaTeX 的 CSP 注意事项。

### 修复

- 修复图标子集紧凑化后无引号数值属性紧邻 `/>` 被浏览器解析为 `r="8/"` 的问题（例如圆角/圆形几何失真）；构建脚本在自闭合斜杠前保留空格并增加校验，新增浏览器解析回归测试。
- 修复 `YdFormField` 在网格中被拉伸时行高分配不均，导致同一行有提示与无提示的输入框顶部/高度不一致；`.yd-field` 改为 `align-content: start`。
- 修复演练场切换演示页未重置窗口滚动、下一页面从中部开始的问题；新增跨三引擎的滚动复位 E2E 断言。

### 验证

- `pnpm typecheck`、`pnpm lint`、`pnpm test`（341 个单元测试）通过；新增本地真实 WebSocket 集成与 axe-core 结构可访问性测试。
- Vue/React/演练场构建、`verify:offline`、`verify:icons`、`verify:fonts`、`verify:flow-esm`、`verify:cjs`、`verify:types` 通过；`vue-core` 44.5 KB gzip（目标 ≤45 KB），`react-core` 40.6 KB，`vue-button` 13.6 KB。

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