import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import type { Result } from 'axe-core'

/*
 * Runs axe in a real browser across the main playground demos. Layout-driven contrast checks
 * stay disabled, matching the jsdom suite; known third-party output (Mermaid, BaklavaJS nodes)
 * is excluded from the scan.
 * 在真实浏览器中对主要演练场示例运行 axe。与 jsdom 套件一致，禁用依赖布局的对比度检查；
 * 已知第三方产物（Mermaid、BaklavaJS 节点）不纳入扫描。
 */
const DEMOS = [
  { key: 'overview', title: '企业级组件系统，统一每一种交互' },
  { key: 'forms', title: '表单控件' },
  { key: 'data', title: '数据展示' },
  { key: 'feedback', title: '浮层与消息' },
  { key: 'navigation', title: '导航与流程' },
  { key: 'advanced', title: '高级组件' },
] as const

const BLOCKING_IMPACTS = new Set(['serious', 'critical'])

function formatViolations(violations: Result[]): string {
  return violations
    .map((violation) => {
      const nodes = violation.nodes
        .map((node) => {
          const target = node.target
            .map((part) => (Array.isArray(part) ? part.join(' >>> ') : part))
            .join(' ')
          const summary = (node.failureSummary ?? '').split('\n').join(' ').trim()
          const html = node.html.length > 200 ? `${node.html.slice(0, 200)}...` : node.html
          return `${target}${summary ? ` :: ${summary}` : ''}\n      html: ${html}`
        })
        .join('\n    ')
      return `- ${violation.id} [${violation.impact ?? 'unknown'}]: ${violation.help}\n    ${nodes}`
    })
    .join('\n')
}

async function settle(page: Page): Promise<void> {
  // Let async demos paint, then wait for fonts and two frames before scanning.
  // 等待异步示例完成绘制，再等待字体与两帧后扫描。
  await page.locator('.demo-section').first().waitFor({ state: 'visible' })
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

for (const demo of DEMOS) {
  test(`axe: ${demo.key} demo has no blocking violations`, async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: DEMOS[0].title })).toBeVisible()

    if (demo.key !== 'overview') {
      await page.locator(`[data-nav-key="${demo.key}"]`).click()
      await expect(page.getByRole('heading', { level: 1, name: demo.title })).toBeVisible()
    }
    await settle(page)

    if (demo.key === 'forms') {
      // Adjacent fields in the same row must share the control top and height even
      // when only one field has a hint. | 同一行相邻字段即使只有一侧有提示，也必须共享控件顶部与高度。
      const rects = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.yd-field'))
          .slice(0, 2)
          .map((field) => {
            const control = field.querySelector('input, textarea, select')
            const rect = control?.getBoundingClientRect()
            return { top: rect?.top ?? -1, height: rect?.height ?? -1 }
          }),
      )
      expect(rects).toHaveLength(2)
      expect(Math.abs((rects[0]?.top ?? 0) - (rects[1]?.top ?? 0))).toBeLessThan(1)
      expect(Math.abs((rects[0]?.height ?? 0) - (rects[1]?.height ?? 0))).toBeLessThan(1)
    }

    const results = await new AxeBuilder({ page })
      .disableRules(['color-contrast', 'color-contrast-enhanced'])
      .exclude('.yd-mermaid')
      .exclude('.baklava-node')
      .analyze()

    const blocking = results.violations.filter((violation) =>
      BLOCKING_IMPACTS.has(violation.impact ?? ''),
    )
    expect(
      blocking,
      `Blocking accessibility violations in ${demo.key}:\n${formatViolations(blocking)}`,
    ).toEqual([])
  })
}
