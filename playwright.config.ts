import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4196'
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: '.cache/playwright-results',
  timeout: 45_000,
  expect: { timeout: 12_000 },
  workers: 2,
  use: { baseURL, reducedMotion: 'reduce', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL,
      viewport: { width: 1360, height: 900 }, launchOptions: { args: ['--enable-unsafe-swiftshader'] } } },
    {
      name: 'mobile',
      use: {
        browserName: 'webkit', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
        // WebKit trace frames can exhaust WindowServer surfaces while the display sleeps
        // (microsoft/playwright#43066). Keep action snapshots and explicit screenshots.
        ...(process.platform === 'darwin'
          ? { trace: { mode: 'retain-on-failure', screenshots: false } }
          : {}),
      },
    },
  ],
  webServer: { command: 'npm run preview -- --port 4196 --strictPort', url: baseURL, reuseExistingServer: !process.env.CI },
})
