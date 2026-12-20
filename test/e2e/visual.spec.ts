import { expect, test, type Page } from '@playwright/test'

/*
 * Captures desktop overview evidence at common corporate resolutions and asserts layout
 * invariants instead of pixel diffs: cross-OS baselines are unreliable, so the screenshots
 * are artifacts for human review while geometry is checked programmatically. Each viewport
 * is captured once and viewport-only; a 4K full-page image would be both slow and enormous.
 * 在常见企业分辨率下采集桌面首页视觉证据，并断言布局不变量而非像素差异：跨系统基线不可靠，
 * 因此截图仅作人工审查产物，几何关系由断言校验。每个视口只截一次且仅截视口；
 * 4K 整页截图既慢又庞大。
 */
const VIEWPORTS = [
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'full-hd', width: 1920, height: 1080 },
  { name: 'ultra-hd', width: 3840, height: 2160 },
] as const

const CRITICAL_CONTROLS = [
  { label: 'tenant switch', name: /切换租户|Switch tenant/ },
  { label: 'locale switch', name: /切换语言|Switch language/ },
  { label: 'theme switch', name: /切换主题|Switch theme/ },
  { label: 'logout', name: /退出登录|Sign out/ },
] as const

// The explicit evidence shot is the artifact; automatic failure screenshots would duplicate
// multi-megapixel 4K images, so they stay off and traces remain available.
// 显式证据截图即产物；自动失败截图会重复写出数百万像素的 4K 图，因此关闭，trace 仍然保留。
test.use({ screenshot: 'off' })

async function settle(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Wait for fonts and two frames so text metrics and async demo content have settled.
  // 等待字体与两帧，确保文本度量与异步示例内容稳定。
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

for (const viewport of VIEWPORTS) {
  test(`overview layout at ${viewport.width}x${viewport.height}`, async ({
    page,
    browserName,
  }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await settle(page)

    await page.screenshot({
      path: testInfo.outputPath(
        `overview-${viewport.name}-${viewport.width}x${viewport.height}-${browserName}.png`,
      ),
      fullPage: false,
      animations: 'disabled',
    })

    // Header stays visible and inside the viewport at every supported desktop width.
    // 页眉在所有支持的桌面宽度下保持可见且位于视口内。
    const header = page.locator('header.yd-shell-header')
    await expect(header).toBeVisible()
    const headerBox = await header.boundingBox()
    if (!headerBox) throw new Error('header: bounding box unavailable')
    expect(headerBox.width, 'header width').toBeGreaterThan(0)
    expect(headerBox.height, 'header height').toBeGreaterThan(0)
    expect(headerBox.x, 'header left edge').toBeGreaterThanOrEqual(0)
    expect(headerBox.x + headerBox.width, 'header right edge').toBeLessThanOrEqual(
      viewport.width + 1,
    )

    // Critical header actions must not be clipped horizontally.
    // 关键页眉操作不得被横向裁切。
    for (const control of CRITICAL_CONTROLS) {
      const locator = page.getByRole('button', { name: control.name })
      await expect(locator, `${control.label} should be visible`).toBeVisible()
      const box = await locator.boundingBox()
      if (!box) throw new Error(`${control.label}: bounding box unavailable`)
      expect(box.x, `${control.label}: left edge`).toBeGreaterThanOrEqual(-1)
      expect(box.x + box.width, `${control.label}: right edge`).toBeLessThanOrEqual(
        viewport.width + 1,
      )
    }

    // No overlay should cover the shell, and the page must not scroll horizontally.
    // 不应有浮层覆盖外壳，页面也不得横向滚动。
    await expect(page.locator('.yd-overlay')).toHaveCount(0)
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(
      metrics.scrollWidth,
      `documentElement.scrollWidth=${metrics.scrollWidth} exceeds clientWidth=${metrics.clientWidth}`,
    ).toBeLessThanOrEqual(metrics.clientWidth + 1)

    // Main content keeps a real box below the header rather than collapsing or sitting under it.
    // 主内容在页眉下方保持真实尺寸，既不塌陷也不被页眉覆盖。
    const main = page.locator('#yd-main-content')
    await expect(main).toBeVisible()
    const mainBox = await main.boundingBox()
    if (!mainBox) throw new Error('main content: bounding box unavailable')
    expect(mainBox.width, 'main content width').toBeGreaterThan(0)
    expect(mainBox.height, 'main content height').toBeGreaterThan(0)
    expect(mainBox.y, 'main content top edge').toBeGreaterThanOrEqual(
      headerBox.y + headerBox.height - 1,
    )
  })
}
