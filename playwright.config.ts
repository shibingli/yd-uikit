import { defineConfig, devices } from '@playwright/test'

/*
 * Browser regression suite: responsive overflow, 200% zoom, visual evidence and
 * accessibility checks against the playground, run on Chromium, Firefox and WebKit.
 * CI runs against the production preview build; local runs use the dev server,
 * and CI uses one worker to keep runs stable.
 * 浏览器回归套件：针对演练场执行响应式溢出、200% 缩放、视觉证据与可访问性检查，
 * 覆盖 Chromium、Firefox 与 WebKit。CI 使用生产预览构建，本地使用开发服务器；
 * CI 单 worker 保证运行稳定。
 */
const isCI = Boolean(process.env.CI)

export default defineConfig({
  testDir: './test/e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  // WebKit's first context can exceed the 30s default on cold starts; 60s keeps the
  // suite deterministic without masking slow assertions.
  // WebKit 首次创建上下文在冷启动时可能超过默认 30 秒；提高到 60 秒以保证确定性，
  // 同时不会掩盖缓慢的断言。
  timeout: 60_000,
  workers: isCI ? 1 : undefined,
  reporter: [
    [isCI ? 'github' : 'list'],
    ['html', { outputFolder: '.cache/playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      // Desktop Safari defaults to DPR 2; pin 1x so layout is unchanged and 4K evidence
      // screenshots stay at viewport resolution instead of 7680x4320.
      // Desktop Safari 默认 DPR 2；固定为 1x，布局不变，且 4K 证据截图保持视口分辨率而非 7680×4320。
      name: 'webkit',
      use: { ...devices['Desktop Safari'], deviceScaleFactor: 1 },
    },
  ],
  webServer: {
    command: isCI
      ? 'pnpm --filter @yd-uikit/playground preview --port 4173 --host 127.0.0.1'
      : 'pnpm --filter @yd-uikit/playground dev --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
})
