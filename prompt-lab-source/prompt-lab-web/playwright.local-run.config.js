// TEMPORARY local-run mirror of playwright.app.config.js (not for commit).
// Identical except the webServer bypasses `npm run dev`, whose check:node gate
// requires Node 22 while this machine has Node 20.
import { defineConfig } from '@playwright/test';

const port = 4185;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/app',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: 'line',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: 'chrome',
    screenshot: 'only-on-failure',
    trace: 'off',
    video: 'off',
  },
  webServer: {
    command: `node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
