import { expect, test, type Page } from '@playwright/test'

/*
 * Guards the "no page-level horizontal scrolling" contract at the documented breakpoints.
 * Theme and locale switches must not introduce overflow either.
 * 验证各约定断点下不存在页面级横向滚动；切换主题与语言后同样不得溢出。
 */
const VIEWPORTS = [
  { name: 'phone-portrait', width: 375, height: 667 },
  { name: 'phone-landscape', width: 683, height: 384 },
  { name: 'small-desktop', width: 960, height: 540 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'full-hd', width: 1920, height: 1080 },
  { name: 'wide-desktop', width: 2560, height: 1440 },
  { name: 'ultra-hd', width: 3840, height: 2160 },
] as const

// Overflow is asserted from layout metrics, never screenshots; disabling failure capture
// avoids a multi-megapixel image when the 3840x2160 viewport fails. Traces remain enabled.
// 溢出断言基于布局指标而非截图；关闭失败截图以免 4K 视口失败时写出数百万像素的大图，trace 仍保留。
test.use({ screenshot: 'off' })

const THEME_TRIGGER = /切换主题|Switch theme/
const LOCALE_TRIGGER = /切换语言|Switch language/

type Viewport = { readonly name: string; readonly width: number; readonly height: number }

async function expectNoPageOverflow(page: Page, state: string): Promise<void> {
  // Wait for two frames so theme, locale and responsive classes have settled.
  // 等待两帧，确保主题、语言与响应式类已完成布局。
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(
    metrics.scrollWidth,
    `${state}: documentElement.scrollWidth=${metrics.scrollWidth} exceeds clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1)
}

async function chooseTheme(page: Page, name: RegExp): Promise<void> {
  await page.getByRole('button', { name: THEME_TRIGGER }).click()
  await page.getByRole('menuitemradio', { name }).click()
}

async function chooseLocale(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: LOCALE_TRIGGER }).click()
  await page.getByRole('menuitemradio', { name, exact: true }).click()
}

function defineViewportTest(viewport: Viewport): void {
  test(`no page-level horizontal scroll at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expectNoPageOverflow(page, 'initial zh-CN')

    await chooseTheme(page, /^(浅色|Light)$/)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expectNoPageOverflow(page, 'light theme')

    await chooseTheme(page, /^(深色|Dark)$/)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expectNoPageOverflow(page, 'dark theme')

    await chooseLocale(page, 'English')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    await expectNoPageOverflow(page, 'dark theme en-US')
  })
}

for (const viewport of VIEWPORTS) defineViewportTest(viewport)
