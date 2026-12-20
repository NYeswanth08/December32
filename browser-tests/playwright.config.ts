import { defineConfig } from '@playwright/test';

const baseURL = process.env.DEC32_BASE_URL || 'http://127.0.0.1:5173';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    channel: process.env.PW_CHANNEL || 'chrome',
  },
  projects: [
    {
      name: 'desktop-1366',
      use: { viewport: { width: 1366, height: 900 } },
    },
    {
      name: 'tablet-768',
      use: { viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'mobile-360',
      use: { viewport: { width: 360, height: 800 } },
    },
  ],
});
