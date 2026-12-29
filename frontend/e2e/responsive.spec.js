// Responsive width sweep (task 3.4): no horizontal overflow at any
// breakpoint on portal and detail. Also covers task 9.2: long localized
// strings (ru/zh) must not break the layout at the narrowest width.
import { test, expect } from '@playwright/test'
import { mockBackend, openPortal, openDetail, setLocale } from './fixtures.js'

const WIDTHS = [320, 375, 768, 1280, 1920]

test.describe('responsive width sweep', () => {
  test.beforeEach(async ({ page }) => {
    await mockBackend(page)
  })

  for (const width of WIDTHS) {
    test(`portal has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openPortal(page)
      await page.waitForTimeout(400)
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `scrollWidth exceeds viewport by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1)
    })

    test(`detail has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openDetail(page, 'gpu-box')
      await page.waitForTimeout(400)
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `scrollWidth exceeds viewport by ${overflow}px at ${width}px`).toBeLessThanOrEqual(1)
    })
  }
})

// Task 9.2: long localized strings (ru/zh) must not break the 320 px layout.
test.describe('localized strings at 320px', () => {
  for (const loc of ['ru', 'zh']) {
    for (const view of ['portal', 'detail']) {
      test(`${view} has no horizontal overflow in ${loc} at 320px`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 900 })
        await mockBackend(page)
        await page.goto('/')
        await setLocale(page, loc)
        if (view === 'portal') await openPortal(page)
        else await openDetail(page, 'gpu-box')
        await page.waitForTimeout(400)
        const overflow = await page.evaluate(() =>
          document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow, `scrollWidth exceeds viewport by ${overflow}px (${loc} ${view})`).toBeLessThanOrEqual(1)
      })
    }
  }
})