// Reduced motion (task 3.1): with prefers-reduced-motion: reduce the app
// must not run infinite animations and visible durations must be <= 50ms.
import { test, expect } from '@playwright/test'
import { mockBackend, openPortal, openDetail } from './fixtures.js'

test.describe('prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test.beforeEach(async ({ page }) => {
    await mockBackend(page)
  })

  async function assertNoMotion(page, label) {
    const report = await page.evaluate(() => {
      const bad = []
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el)
        const dur = cs.animationDuration || ''
        const iter = cs.animationIterationCount || ''
        if (iter === 'infinite' && dur !== '0s') {
          bad.push(`${el.className || el.tagName}: infinite ${dur}`)
        } else if (dur && dur !== '0s') {
          const seconds = dur.split(',').map((d) => parseFloat(d)).filter((n) => !Number.isNaN(n))
          if (seconds.some((s) => s > 0.05)) {
            bad.push(`${el.className || el.tagName}: animation ${dur}`)
          }
        }
        const tdur = cs.transitionDuration || ''
        if (tdur && tdur !== '0s') {
          const seconds = tdur.split(',').map((d) => parseFloat(d)).filter((n) => !Number.isNaN(n))
          if (seconds.some((s) => s > 0.05)) {
            bad.push(`${el.className || el.tagName}: transition ${tdur}`)
          }
        }
      }
      return bad
    })
    expect(report, `${label}: elements with motion under reduced motion`).toEqual([])
  }

  test('portal reports no infinite/long animations', async ({ page }) => {
    await openPortal(page)
    await page.waitForTimeout(800)
    await assertNoMotion(page, 'portal')
  })

  test('detail reports no infinite/long animations', async ({ page }) => {
    await openDetail(page, 'gpu-box')
    await page.waitForTimeout(800)
    await assertNoMotion(page, 'detail')
  })
})