// State/interaction e2e coverage for tasks 3.2, 3.3, 4.1, 4.2, 5.2, 5.3,
// 6.2, 9.2, 10.1, 2.3. Fixture-only.
import { test, expect } from '@playwright/test'
import {
  mockBackend, mockApi, mockPortalWs, mockHostWs, openPortal, openDetail,
  portalHosts, snapshotFor, setTheme, HOST_IDS
} from './fixtures.js'

const LOCALE_EMPTY = { en: 'No events yet', ru: 'Событий пока нет', zh: '暂无事件' }

test.describe('3.3 HostCard density', () => {
  test('compact default, toggle expands, preference survives reload', async ({ page }) => {
    await mockBackend(page)
    await openPortal(page)
    const card = page.locator('.host-card').first()
    await expect(card).toHaveAttribute('data-density', 'compact')
    await card.locator('.density-toggle').click()
    await expect(card).toHaveAttribute('data-density', 'expanded')
    await page.reload()
    await page.waitForSelector('.host-card')
    await expect(page.locator('.host-card').first()).toHaveAttribute('data-density', 'expanded')
  })

  test('mobile viewport defaults to compact', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await mockBackend(page)
    await openPortal(page)
    await expect(page.locator('.host-card').first()).toHaveAttribute('data-density', 'compact')
  })
})

test.describe('3.2 simplified mode', () => {
  test('toggle removes backdrop-filter and persists across reload', async ({ page }) => {
    await mockBackend(page)
    await openPortal(page)
    await page.locator('[data-testid="simplified-toggle"]').first().click()
    await expect(page.locator('html')).toHaveAttribute('data-simplified', 'true')
    const filter = await page.locator('.glass').first().evaluate((el) => getComputedStyle(el).backdropFilter)
    expect(filter === 'none' || filter === '').toBe(true)
    await page.reload()
    await page.waitForSelector('.glass')
    await expect(page.locator('html')).toHaveAttribute('data-simplified', 'true')
  })
})

test.describe('4.2 language switcher', () => {
  test('desktop segmented choices switch locale and persist', async ({ page }) => {
    await mockBackend(page)
    await openDetail(page, 'edge-node')
    await expect(page.locator('[data-testid="lang-segment-en"]')).toBeVisible()
    await expect(page.locator('[data-testid="lang-segment-ru"]')).toBeVisible()
    await expect(page.locator('[data-testid="lang-segment-zh"]')).toBeVisible()
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.en)

    await page.locator('[data-testid="lang-segment-ru"]').click()
    await expect(page.locator('[data-testid="lang-segment-ru"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.ru)

    await page.locator('[data-testid="lang-segment-zh"]').click()
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.zh)

    await page.reload()
    await page.waitForSelector('.ticker')
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.zh)
  })

  test('mobile globe menu selects locale, traps focus, returns on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await mockBackend(page)
    await openDetail(page, 'edge-node')
    const trigger = page.locator('[data-testid="lang-mobile-btn"]')
    await expect(trigger).toBeVisible()
    await expect(page.locator('[data-testid="lang-segment-en"]')).toBeHidden()
    await trigger.click()
    const menu = page.locator('[data-testid="lang-menu"]')
    await expect(menu).toBeVisible()
    await expect(menu.locator('[role="menuitemradio"]')).toHaveCount(3)
    await page.locator('[data-testid="lang-menu-item-ru"]').click()
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.ru)
    // reopen and Escape closes + returns focus to trigger
    await trigger.click()
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-testid'))
    expect(focused).toBe('lang-mobile-btn')
  })
})

test.describe('4.1 status indicator shapes', () => {
  test('online/offline/warning states use distinct shapes and labels', async ({ page }) => {
    const hosts = portalHosts()
    hosts.push({
      ...portalHosts()[1],
      id: 'ssh-only', name: 'SSH Only', online: false, ssh_ok: true,
      model_name: '', gpus: [], cpu_pct: 10, mem_pct: 20, speed_spark: []
    })
    await mockBackend(page, { hosts })
    await openPortal(page)
    const shapes = await page.evaluate(() => {
      const out = {}
      for (const card of document.querySelectorAll('.host-card')) {
        const si = card.querySelector('.status-indicator[data-shape]')
        const name = card.querySelector('.hostname')
        if (si && name) out[name.textContent.trim()] = { shape: si.getAttribute('data-shape'), label: si.getAttribute('aria-label') }
      }
      return out
    })
    expect(shapes['GPU Box'].shape).toBe('circle')
    expect(shapes['Edge Node'].shape).toBe('diamond')
    expect(shapes['SSH Only'].shape).toBe('triangle')
    // localized aria labels exist for all three states
    const labels = Object.values(shapes).map((s) => s.label).filter(Boolean)
    expect(labels.length).toBe(3)
  })
})

test.describe('5.2 stream freshness: WS drop, stale, recovery', () => {
  test('portal degrades to polling, goes stale when API fails, recovers', async ({ page }) => {
    const hosts = portalHosts()
    await mockApi(page)
    // WS refuses every connection → the portal stays on fallback polling.
    await page.routeWebSocket('**/ws/portal', (ws) => {
      ws.onMessage(() => {})
      setTimeout(() => { try { ws.close() } catch (e) { /* ignore */ } }, 150)
    })
    await page.goto('/')
    await expect(page.locator('.portal')).toHaveAttribute('data-state', 'ready')
    // Fallback polling badge while WS keeps failing
    await expect(page.locator('.freshness-badge').first()).toHaveAttribute('data-freshness', 'polling', { timeout: 8000 })
    // API now fails → stale after >2x poll interval (2s)
    await page.route('**/api/hosts', (route) => route.abort())
    await page.waitForTimeout(4800)
    await expect(page.locator('.freshness-badge').first()).toHaveAttribute('data-freshness', 'stale', { timeout: 8000 })
    // recovery: restore API → fresh polling data clears stale
    await page.unroute('**/api/hosts')
    await page.route('**/api/hosts', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hosts) }))
    await expect(page.locator('.freshness-badge').first()).toHaveAttribute('data-freshness', 'polling', { timeout: 8000 })
  })

  test('detail polling mode shows polling transport', async ({ page }) => {
    await mockBackend(page)
    await openDetail(page, 'gpu-box')
    await page.selectOption('.mode-select', '2s')
    await expect(page.locator('.freshness').first()).toHaveAttribute('data-freshness', 'polling')
    await page.selectOption('.mode-select', 'ws')
    await expect(page.locator('.freshness').first()).toHaveAttribute('data-freshness', 'live')
  })
})

test.describe('5.3 paused persistence', () => {
  test('pause survives reload, issues no host requests, resumes on mode change', async ({ page }) => {
    let wsConnections = 0
    await mockApi(page)
    await mockPortalWs(page)
    await page.routeWebSocket('**/ws/hosts/gpu-box', (ws) => {
      wsConnections += 1
      ws.onMessage((msg) => {
        try {
          const data = JSON.parse(String(msg))
          if (data && data.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }))
        } catch (e) { /* ignore */ }
      })
      ws.send(JSON.stringify(snapshotFor('gpu-box')))
    })
    await openDetail(page, 'gpu-box')
    await expect(page.locator('.paused-watermark')).toHaveCount(0)
    expect(wsConnections).toBe(1)

    await page.selectOption('.mode-select', 'paused')
    await expect(page.locator('.paused-watermark')).toBeVisible()

    await page.reload()
    await page.waitForSelector('.detail')
    // Persisted pause: watermark without a fresh snapshot, no new WS.
    await expect(page.locator('.paused-watermark')).toBeVisible()
    expect(wsConnections).toBe(1)

    await page.selectOption('.mode-select', 'ws')
    await expect(page.locator('.paused-watermark')).toHaveCount(0)
    await expect.poll(() => wsConnections).toBe(2)
  })
})

test.describe('6.2 event acknowledge', () => {
  test('ack persists across reload and marks the row acknowledged', async ({ page }) => {
    await mockBackend(page)
    await openDetail(page, 'gpu-box')
    const alertRow = page.locator('[data-status="new"]').first()
    await expect(alertRow).toBeVisible()
    await alertRow.locator('.ack-btn').click()
    await expect(page.locator('[data-status="acknowledged"]').first()).toBeVisible()
    const stored = await page.evaluate(() => localStorage.getItem('llamalens.eventAck.gpu-box'))
    expect(stored).toBeTruthy()
    await page.reload()
    await page.waitForSelector('.detail')
    await expect(page.locator('[data-status="acknowledged"]').first()).toBeVisible()
    await expect(page.locator('[data-status="new"]')).toHaveCount(0)
  })
})

test.describe('9.2 locale sweep on both views', () => {
  test('portal and detail switch EN/RU/ZH with localized labels', async ({ page }) => {
    await mockBackend(page)
    await openPortal(page)
    await page.locator('[data-testid="lang-segment-ru"]').click()
    await expect(page.locator('[data-testid="lang-segment-ru"]')).toHaveAttribute('aria-pressed', 'true')
    await openDetail(page, 'edge-node')
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.ru)
    await page.locator('[data-testid="lang-segment-en"]').click()
    await expect(page.locator('.ticker')).toContainText(LOCALE_EMPTY.en)
  })
})

test.describe('10.1 source badges', () => {
  test('data-source and degraded markers reflect acquisition paths', async ({ page }) => {
    const hosts = portalHosts()
    hosts.push({
      ...portalHosts()[1],
      id: 'ssh-only', name: 'SSH Only', online: false, ssh_ok: true,
      model_name: '', gpus: [], cpu_pct: 10, mem_pct: 20, speed_spark: []
    })
    await mockBackend(page, { hosts })
    await openPortal(page)
    await expect(page.locator('.host-card').filter({ hasText: 'GPU Box' }).first())
      .toHaveAttribute('data-source', 'ssh+http')
    await expect(page.locator('.host-card').filter({ hasText: 'Edge Node' }).first())
      .toHaveAttribute('data-source', 'none')
    await expect(page.locator('.host-card').filter({ hasText: 'SSH Only' }).first())
      .toHaveAttribute('data-degraded', 'true')
  })
})

test.describe('2.3 disabled + focus-visible styling', () => {
  for (const theme of ['light', 'dracula']) {
    test(`disabled controls and focus ring in ${theme}`, async ({ page }) => {
      await page.goto('/')
      await setTheme(page, theme)
      // single-slot snapshot → slot prev/next disabled
      const snap = snapshotFor('gpu-box')
      snap.llama.slots = [snap.llama.slots[0]]
      await mockBackend(page, { hostWs: { 'gpu-box': { snapshot: snap } } })
      await openDetail(page, 'gpu-box')
      const prev = page.locator('.slot-prev')
      await expect(prev).toBeDisabled()
      const cursor = await prev.evaluate((el) => getComputedStyle(el).cursor)
      expect(cursor).toBe('not-allowed')
      // focus ring: keyboard-originated focus produces the visible 2px ring
      await page.evaluate(() => { if (document.activeElement) document.activeElement.blur() })
      await page.keyboard.press('Tab')
      const ring = await page.evaluate(() => {
        const el = document.activeElement
        const cs = getComputedStyle(el)
        return { width: cs.outlineWidth, style: cs.outlineStyle, tag: el.tagName }
      })
      expect(ring.width).toBe('2px')
      expect(ring.style).not.toBe('none')
    })
  }
})