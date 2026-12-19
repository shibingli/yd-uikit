# 浏览器回归测试

本目录包含 Playwright 浏览器回归用例，覆盖演练场的页面级横向溢出与可访问性。

## 前置条件

- Node.js 22.13+ 与 pnpm（与仓库根 `package.json` 一致）。
- 首次运行前安装 Chromium：

```bash
pnpm test:e2e:install
```

Linux/CI 环境需要系统依赖时使用：

```bash
pnpm exec playwright install --with-deps chromium
```

## 运行

```bash
# 运行全部浏览器回归
pnpm test:e2e

# 仅列出用例，不启动浏览器
pnpm exec playwright test --list

# 运行单个文件
pnpm exec playwright test test/e2e/responsive.spec.ts

# 调试模式
pnpm exec playwright test --debug
```

配置见根目录 `playwright.config.ts`。测试会自动启动演练场开发服务器
（`pnpm --filter @yd-uikit/playground dev --port 4173 --host 127.0.0.1`），地址为
`http://127.0.0.1:4173`；本地已存在该端口服务时会复用。CI 使用单 worker。

## 用例范围

- `responsive.spec.ts`：375×667、683×384、960×540、2560×1440 下访问首页，
  断言 `document.documentElement.scrollWidth <= clientWidth + 1`；切换明/暗主题与
  中/英语言后再次检查。
- `a11y.spec.ts`：用 `@axe-core/playwright` 扫描首页、表单、数据、导航与高级演示，
  禁用依赖绘制颜色的 `color-contrast` / `color-contrast-enhanced`，并排除 Mermaid
  生成的 SVG 与 BaklavaJS 工作流节点；失败时打印违规规则、节点选择器与 HTML。

## 产物

- HTML 报告：`.cache/playwright-report/`（已被忽略）。
- 失败截图、trace：`test-results/`（已被忽略）。

CI 在 `.github/workflows/ci.yml` 中执行 `pnpm verify`、安装 Chromium 后运行
`pnpm test:e2e`，失败时上传 HTML 报告。
