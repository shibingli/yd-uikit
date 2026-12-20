import { expect, test } from '@playwright/test'

/*
 * Demo navigation should always start the next page at the top of the window.
 * 演示页切换后，下一页应从窗口顶部开始。
 */
test('resets window scroll when switching demos', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '数据展示' }).click()
  await expect(page.locator('h1')).toContainText('数据展示')

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const scrolled = await page.evaluate(() => window.scrollY)
  expect(scrolled).toBeGreaterThan(0)

  await page.getByRole('button', { name: '总览与品牌' }).click()
  await expect(page.locator('h1')).toContainText('企业级组件系统')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
})