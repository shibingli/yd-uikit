import { defineConfig, devices } from '@playwright/test'

/*
 * Browser regression suite: responsive overflow and accessibility checks against the
 * playground served by Vite. CI runs one worker to keep the dev server and snapshots stable.
 * 浏览器回归套件：针对 Vite 提供的演练场执行响应式溢出与可访问性检查。
 * CI 使用单 worker，保证开发服务器与快照稳定。
 */
const isCI = Boolean(process.env.CI)

export default defineConfig({
  testDir: './test/e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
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
  ],
  webServer: {
    command: 'pnpm --filter @yd-uikit/playground dev --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
})
