import { expect, test, type Page } from '@playwright/test'

/*
 * Approximates 200% browser zoom. Playwright exposes no browser-zoom API: a 1366x768 window
 * at 200% zoom has a 683x384 CSS viewport, and media queries reflow against that width.
 * `deviceScaleFactor` only changes DPR without affecting layout, and CSS `zoom` on <html>
 * scales paint without updating media queries, so halving the viewport is the faithful,
 * cross-browser model. The test asserts no page-level horizontal overflow and that every
 * critical header control stays inside the viewport instead of being clipped.
 * 近似 200% 浏览器缩放。Playwright 没有浏览器缩放 API：1366×768 窗口在 200% 缩放下
 * CSS 视口为 683×384，媒体查询按该宽度回流。`deviceScaleFactor` 只改变 DPR 而不影响布局，
 * 根元素 CSS `zoom` 只缩放绘制而不更新媒体查询，因此视口减半是跨浏览器且忠实的模型。
 * 用例断言不存在页面级横向溢出，且每个关键页眉控件都保持在视口内而非被裁切。
 */
const ZOOM_FACTOR = 2
const NOMINAL = { width: 1366, height: 768 } as const
const EFFECTIVE = {
  width: NOMINAL.width / ZOOM_FACTOR,
  height: NOMINAL.height / ZOOM_FACTOR,
} as const

const CRITICAL_CONTROLS = [
  { label: 'sidebar toggle', name: /打开侧栏|Open sidebar|收起导航|Collapse navigation/ },
  { label: 'tenant switch', name: /切换租户|Switch tenant/ },
  { label: 'locale switch', name: /切换语言|Switch language/ },
  { label: 'theme switch', name: /切换主题|Switch theme/ },
  { label: 'logout', name: /退出登录|Sign out/ },
] as const

async function settle(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Wait for fonts and two frames so header wrapping and page metrics have settled.
  // 等待字体与两帧，确保页眉换行与页面指标稳定。
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

async function expectNoPageOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(
    metrics.scrollWidth,
    `documentElement.scrollWidth=${metrics.scrollWidth} exceeds clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1)
}

async function expectControlWithinViewport(page: Page, name: RegExp, label: string): Promise<void> {
  const control = page.getByRole('button', { name })
  await expect(control, `${label} should be visible`).toBeVisible()
  const box = await control.boundingBox()
  if (!box) throw new Error(`${label}: bounding box unavailable`)
  expect(box.width, `${label}: width`).toBeGreaterThan(0)
  expect(box.height, `${label}: height`).toBeGreaterThan(0)
  expect(box.x, `${label}: left edge`).toBeGreaterThanOrEqual(-1)
  expect(box.x + box.width, `${label}: right edge`).toBeLessThanOrEqual(EFFECTIVE.width + 1)
}

test(`200% zoom: ${EFFECTIVE.width}x${EFFECTIVE.height} effective viewport stays usable`, async ({
  page,
}) => {
  await page.setViewportSize(EFFECTIVE)
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await settle(page)

  await expectNoPageOverflow(page)
  await expect(page.locator('.yd-overlay')).toHaveCount(0)

  for (const control of CRITICAL_CONTROLS) {
    await expectControlWithinViewport(page, control.name, control.label)
  }

  // Main content must keep a non-zero width after reflow, not collapse under the header.
  // 回流后主内容必须保持非零宽度，不能被页眉挤塌。
  const main = page.locator('#yd-main-content')
  await expect(main).toBeVisible()
  const mainBox = await main.boundingBox()
  if (!mainBox) throw new Error('main content: bounding box unavailable')
  expect(mainBox.width, 'main content width').toBeGreaterThan(0)
  expect(mainBox.height, 'main content height').toBeGreaterThan(0)
})
