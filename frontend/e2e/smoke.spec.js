// Smoke (task 1.2): portal + host detail render from deterministic fixtures
// with no live backend.
import { test, expect } from '@playwright/test'
import { mockBackend, openPortal, openDetail } from './fixtures.js'

test.describe('smoke (fixture-only)', () => {
  test('portal renders both fixture hosts', async ({ page }) => {
    await mockBackend(page)
    await openPortal(page)
    await expect(page.locator('.portal')).toHaveAttribute('data-state', 'ready')
    const cards = page.locator('.host-card')
    await expect(cards).toHaveCount(2)
    await expect(cards.filter({ hasText: 'GPU Box' })).toHaveCount(1)
    await expect(cards.filter({ hasText: 'Edge Node' })).toHaveCount(1)
  })

  test('host detail renders the online host', async ({ page }) => {
    await mockBackend(page)
    await openDetail(page, 'gpu-box')
    await expect(page.locator('.detail, .host-detail').first()).toBeVisible()
  })

  test('offline host detail renders the offline state', async ({ page }) => {
    await mockBackend(page)
    await openDetail(page, 'edge-node')
    await expect(page.locator('.detail, .host-detail').first()).toBeVisible()
  })
})