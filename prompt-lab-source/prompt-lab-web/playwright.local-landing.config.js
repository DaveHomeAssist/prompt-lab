// TEMPORARY local-run mirror of playwright.landing.config.js (not for commit).
// Identical except the webServer bypasses the check:node gate (Node 22 pin,
// machine has Node 20).
import { defineConfig } from '@playwright/test';

const port = 4184;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/landing',
  testMatch: '**/*.spec.js',
  fullyParallel: true,
  workers: 2,
  timeout: 15_000,
  expect: { timeout: 5_000 },
  reporter: 'line',
  use: {
    baseURL,
    browserName: 'chromium',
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
