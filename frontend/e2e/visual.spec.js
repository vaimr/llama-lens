// Visual regression baselines (task 11.1): portal + host detail across all
// 9 themes on desktop and mobile, plus data-state snapshots.
// Baselines are generated with: npx playwright test visual.spec.js --update-snapshots
import { test, expect } from '@playwright/test'
import { mockBackend, mockApi, mockHostWs, gufoHosts, openPortal, openDetail, setTheme, THEMES } from './fixtures.js'

// threshold/maxDiffPixelRatio are in the 0..1 range (pixelmatch). Clock text
// and freshness-age ticks change between runs; the small ratio absorbs them
// while real style regressions (theme colors, layout) still fail.
const SNAP_OPTS = { maxDiffPixelRatio: 0.002, threshold: 0, animations: 'disabled' }

test.describe('visual: theme matrix', () => {
  for (const theme of THEMES) {
    test.describe(`theme=${theme}`, () => {
      test.beforeEach(async ({ page }) => {
        await mockBackend(page)
        await openPortal(page)
        await setTheme(page, theme)
        await page.waitForTimeout(1200) // let ECharts intro animations settle
      })

      test(`portal desktop ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 })
        await page.waitForTimeout(300)
        await expect(page).toHaveScreenshot(`portal-${theme}-desktop.png`, SNAP_OPTS)
      })

      test(`detail desktop ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 })
        await openDetail(page, 'gpu-box')
        await page.waitForTimeout(1200)
        await expect(page).toHaveScreenshot(`detail-${theme}-desktop.png`, SNAP_OPTS)
      })

      // gufo host detail (add-gufo-support task 6.2): badge, gufo slot extras,
      // engine telemetry blocks, API-synthesized live card. The gufo payloads
      // are registered on top of the default mock (later routes win); the
      // default portal baselines above stay byte-identical.
      test(`detail gufo desktop ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 })
        await mockApi(page, { hosts: gufoHosts() })
        await mockHostWs(page, 'gufo-box')
        await openDetail(page, 'gufo-box')
        await page.waitForTimeout(1200)
        await expect(page).toHaveScreenshot(`detail-gufo-${theme}-desktop.png`, SNAP_OPTS)
      })

      test(`portal mobile ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 })
        await page.waitForTimeout(300)
        await expect(page).toHaveScreenshot(`portal-${theme}-mobile.png`, SNAP_OPTS)
      })
    })
  }
})

test.describe('visual: data states', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
  })

  test('portal loading skeleton', async ({ page }) => {
    await mockBackend(page)
    // WS accepts but stays silent → status remains 'loading'.
    await page.routeWebSocket('**/ws/portal', (ws) => { ws.onMessage(() => {}) })
    await page.goto('/')
    await expect(page.locator('.portal')).toHaveAttribute('data-state', 'loading')
    await expect(page).toHaveScreenshot('portal-loading.png', SNAP_OPTS)
  })

  test('portal empty state', async ({ page }) => {
    await mockBackend(page, { hosts: [] })
    await page.routeWebSocket('**/ws/portal', (ws) => {
      ws.onMessage(() => {})
      ws.send('[]')
    })
    await openPortal(page)
    await expect(page.locator('.portal-empty')).toBeVisible()
    await expect(page).toHaveScreenshot('portal-empty.png', SNAP_OPTS)
  })

  test('portal error state with retry', async ({ page }) => {
    await mockBackend(page)
    await page.route('**/api/hosts', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }))
    await page.routeWebSocket('**/ws/portal', (ws) => { ws.close() })
    await page.goto('/')
    await expect(page.locator('.portal-error')).toBeVisible()
    await expect(page).toHaveScreenshot('portal-error.png', SNAP_OPTS)
  })

  test('detail paused watermark', async ({ page }) => {
    await mockBackend(page)
    await page.addInitScript(() => localStorage.setItem('llamalens.mode.gpu-box', 'paused'))
    await openDetail(page, 'gpu-box')
    await page.waitForTimeout(600)
    await expect(page).toHaveScreenshot('detail-paused.png', SNAP_OPTS)
  })

  test('detail offline host', async ({ page }) => {
    await mockBackend(page)
    await openDetail(page, 'edge-node')
    await page.waitForTimeout(600)
    await expect(page).toHaveScreenshot('detail-offline.png', SNAP_OPTS)
  })
})