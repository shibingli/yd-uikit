# 浏览器回归测试

本目录包含 Playwright 浏览器回归用例，覆盖演练场的页面级横向溢出、200% 缩放、
视觉证据与可访问性检查，并同时在 Chromium、Firefox 与 WebKit 三种引擎上运行。

## 浏览器矩阵

| Project    | 引擎     | 配置                                                      |
| ---------- | -------- | --------------------------------------------------------- |
| `chromium` | Chromium | `devices['Desktop Chrome']`                               |
| `firefox`  | Firefox  | `devices['Desktop Firefox']`                              |
| `webkit`   | WebKit   | `devices['Desktop Safari']`，`deviceScaleFactor` 固定为 1 |

所有 spec 在三个项目上执行，没有引擎级跳过。WebKit 的 Desktop Safari 描述符默认
DPR 为 2；为保持布局断言一致，并避免 4K 证据截图变成 7680×4320，配置中固定为 1x。

## 前置条件

- Node.js 22.13+ 与 pnpm（与仓库根 `package.json` 一致）。
- 首次运行前安装三种浏览器：

```bash
pnpm exec playwright install chromium firefox webkit
```

`pnpm test:e2e:install` 仅安装 Chromium；需要完整矩阵时使用上面的命令。
Linux/CI 环境需要系统依赖时使用：

```bash
pnpm exec playwright install --with-deps chromium firefox webkit
```

## 运行

```bash
# 运行全部浏览器回归（三个项目）
pnpm test:e2e

# 仅运行指定引擎
pnpm exec playwright test --project=firefox

# 仅列出用例，不启动浏览器
pnpm exec playwright test --list

# 运行单个文件
pnpm exec playwright test test/e2e/responsive.spec.ts

# 调试模式
pnpm exec playwright test --debug
```

配置见根目录 `playwright.config.ts`。测试会自动启动演练场开发服务器
（`pnpm --filter @yd-uikit/playground dev --port 4173 --host 127.0.0.1`），地址为
`http://127.0.0.1:4173`；本地已存在该端口服务时会复用。CI 使用单 worker，并针对
生产预览构建（`playground preview`）运行，因此需要先构建工作区。

## 用例范围

### 响应式溢出 — `responsive.spec.ts`

在 375×667、683×384、960×540、1366×768、1920×1080、2560×1440 与 3840×2160
七种视口下访问首页，断言 `document.documentElement.scrollWidth <= clientWidth + 1`；
切换明/暗主题与中/英语言后再次检查。该用例文件仅读取布局指标并关闭失败截图
（保留 trace），避免 4K 视口失败时生成大图。

### 200% 缩放 — `zoom.spec.ts`

用 683×384 有效视口模拟 1366×768 窗口在 200% 浏览器缩放下的布局：

- 真实浏览器缩放会把 CSS 视口缩小一半，媒体查询按 683×384 求值并触发回流，
  因此视口减半是跨浏览器且确定性的近似方式。
- Playwright 没有浏览器缩放 API；`deviceScaleFactor` 只改变 DPR，不影响布局；
  根元素 `style.zoom = '2'` 只缩放绘制而不更新媒体查询，二者都不能忠实模拟缩放。
- 断言：无页面级横向溢出、无浮层遮挡、页眉中的侧栏开关/租户/语言/主题/退出控件
  全部可见且水平边界位于视口内、主内容宽高大于 0。

### 视觉证据 — `visual.spec.ts`

在 1366×768、1920×1080 与 3840×2160 下打开首页，每个引擎的每个视口截图一次
（`fullPage: false`，关闭动画），写入 Playwright 输出目录 `test-results/`。
截图仅作人工审查证据，不做像素比对（跨操作系统基线不可靠）；用例改为断言布局
不变量：页眉可见且位于视口内、关键页眉控件未被裁切、无 `.yd-overlay` 浮层、
页面无横向滚动、主内容宽高大于 0 且位于页眉下方。

截图文件名形如
`overview-<name>-<width>x<height>-<browser>.png`，例如
`overview-ultra-hd-3840x2160-chromium.png`。每个引擎的 4K 只截视口且仅一次，
产物约 200 KiB，避免 CI 变慢。

### 可访问性 — `a11y.spec.ts`

用 `@axe-core/playwright` 扫描首页、表单、数据、浮层、导航与高级演示，
禁用依赖绘制颜色的 `color-contrast` / `color-contrast-enhanced`，并排除 Mermaid
生成的 SVG 与 BaklavaJS 工作流节点；失败时打印违规规则、节点选择器与 HTML。
三种引擎执行相同的规则集。

## 视口总览

| 用例                 | 视口                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| `responsive.spec.ts` | 375×667、683×384、960×540、1366×768、1920×1080、2560×1440、3840×2160 |
| `zoom.spec.ts`       | 683×384（1366×768 的 200% 缩放）                                     |
| `visual.spec.ts`     | 1366×768、1920×1080、3840×2160                                       |

## 产物

- HTML 报告：`.cache/playwright-report/`（已被忽略）。
- 截图、失败截图、trace：`test-results/`（已被忽略）。
- CI 始终上传 `playwright-visual` 工件（`test-results/**/*.png`）；失败时额外上传
  `playwright-report` 工件（HTML 报告与 `test-results/`），保留 7 天。

## 已知排除

- `color-contrast` / `color-contrast-enhanced`：与 jsdom 套件保持一致，依赖布局
  与绘制颜色的检查在真实浏览器中波动较大，暂不纳入阻断规则。
- `.yd-mermaid` 与 `.baklava-node`：第三方库生成的 SVG/画布产物，不纳入 axe 扫描。
- 视觉用例不做像素差异断言，也不使用 `fullPage` 截图；这是跨系统基线与 4K
  成本的取舍，不是覆盖缺失。
- 当前没有按浏览器跳过的用例；若未来出现确属引擎专有的行为，必须用
  `test.skip(browserName === '...')` 并注明原因，不得静默删除覆盖。

## CI

`.github/workflows/ci.yml` 的 `Browser regression` 作业：

1. 按 `pnpm-lock.yaml` 缓存 `~/.cache/ms-playwright`；
2. 缓存未命中时执行
   `pnpm exec playwright install --with-deps chromium firefox webkit`，命中时
   仅补装系统依赖；
3. 执行 `pnpm build` 构建库与演练场，再运行 `pnpm test:e2e`（预览构建）；
4. 上传视觉截图，失败时上传报告与 trace。作业超时 45 分钟。
