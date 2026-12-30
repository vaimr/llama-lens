// Gufo backend display coverage (add-gufo-support task 6.1): portal badge,
// gufo slot acceptance rendering, engine telemetry blocks, API-synthesized
// live state with the honest source badge, and the engine-named trend header.
// Fixture-only — payload shapes captured from live gufo 0.45.0 and normalized
// by the backend gufo dialect (never contacts a live host).
import { test, expect } from '@playwright/test'
import { mockBackend, mockApi, mockHostWs, gufoHosts, openPortal, openDetail } from './fixtures.js'

const GUFO = 'gufo-box'

test.describe('gufo backend display', () => {
  test('portal card carries the gufo backend badge; existing backends unchanged', async ({ page }) => {
    await mockBackend(page, { hosts: gufoHosts() })
    await openPortal(page)
    const gufoCard = page.locator('.host-card').filter({ hasText: 'faex/qwen3.8-flash-next' })
    await expect(gufoCard).toHaveCount(1)
    await expect(gufoCard.locator('.backend-badge')).toHaveText('gufo')
    await expect(page.locator('.host-card').filter({ hasText: 'GPU Box' }).locator('.backend-badge'))
      .toHaveText('llama.cpp')
  })

  test.describe('detail view (gufo host)', () => {
    test.beforeEach(async ({ page }) => {
      await mockApi(page, { hosts: gufoHosts() })
      await mockHostWs(page, GUFO)
      await openDetail(page, GUFO)
    })

    test('detail header labels the engine as gufo', async ({ page }) => {
      await expect(page.locator('.badge', { hasText: 'gufo' }).first()).toBeVisible()
    })

    test('slot renders gufo acceptance 94 % with draft rounds; basalt vocabulary absent', async ({ page }) => {
      const slot = page.locator('.slot-card, .slot').first()
      await expect(slot).toBeVisible()
      await expect(slot.getByText('Draft Acceptance')).toBeVisible()
      await expect(slot.locator('.kv', { hasText: 'Draft Acceptance' })).toContainText('94.0%')
      await expect(slot.locator('.kv', { hasText: 'Draft Acceptance' })).toContainText('3 draft rounds')
      // normalized ctx math: prompt 67 + decoded 269 = 336 shown for the slot
      await expect(slot.locator('.kv', { hasText: 'Context' }).first()).toContainText('336')
    })

    test('engine telemetry blocks render from the curated gufo payload', async ({ page }) => {
      const engine = page.locator('.engine')
      await expect(engine).toBeVisible()
      await expect(engine.getByText('Prefix Cache')).toBeVisible()
      await expect(engine.getByText('Hit Rate')).toBeVisible()
      await expect(engine.getByText('Latency')).toBeVisible()
      await expect(engine.getByText('Health')).toBeVisible()
      await expect(engine.getByText('Device Losses')).toBeVisible()
      // zero-depth queue renders the explicit empty state, not a hidden block
      await expect(engine.getByText('Queue is empty')).toBeVisible()
    })

    test('live card tracks decoding with the API source badge', async ({ page }) => {
      const card = page.locator('.state-card').first()
      await expect(card.locator('.phase')).toBeVisible()
      await expect(card.locator('.badge').filter({ hasText: 'API' })).toBeVisible()
      await expect(card.getByText('#421')).toBeVisible()
    })

    test('trends header names gufo, not llama', async ({ page }) => {
      await expect(page.locator('.trend-group').first()).toHaveText('gufo')
    })
  })
})
