import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

// Fixture-only e2e: the app is served by the vite dev server and every
// /api/** + /ws/** endpoint is intercepted by e2e/fixtures.js — no live host.
// Browser resolution: PLAYWRIGHT_CHROMIUM_EXECUTABLE env wins; else the
// Playwright-managed chromium if installed; else a detected system browser.
const candidates = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable'
].filter(Boolean)
const CHROME = candidates.find((p) => existsSync(p)) || undefined

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  outputDir: 'test-results/artifacts',
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/results.json' }]
  ],
  use: {
    baseURL: 'http://127.0.0.1:5199',
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
    launchOptions: CHROME
      ? { executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] }
      : { args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'npm run dev -- --port 5199 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5199',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000
  },
  projects: [
    { name: 'chromium' }
  ]
})