// Per-theme axe accessibility checks (task 2.2): zero violations across all
// 9 themes on portal and host detail.
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mockBackend, openPortal, openDetail, setTheme, THEMES } from './fixtures.js'

for (const theme of THEMES) {
  test.describe(`a11y theme=${theme}`, () => {
    test.use({ viewport: { width: 1280, height: 900 } })

    test.beforeEach(async ({ page }) => {
      await mockBackend(page)
      await openPortal(page)
      await setTheme(page, theme)
    })

    test('portal has no axe violations', async ({ page }) => {
      await page.waitForTimeout(600)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([])
    })

    test('host detail has no axe violations', async ({ page }) => {
      await openDetail(page, 'gpu-box')
      await page.waitForTimeout(600)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([])
    })
  })
}