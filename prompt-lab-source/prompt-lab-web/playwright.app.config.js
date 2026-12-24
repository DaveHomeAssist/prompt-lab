import { defineConfig } from '@playwright/test';

const port = 4175;
const baseURL = `http://127.0.0.1:${port}`;

// The main server has no Clerk key, so it opens the app without a sign-in
// step. pro-sign-in.spec.js needs the signed-out screen, so it gets a second
// server with a key. A publishable key is only the encoded public Clerk host,
// and the spec stubs every request to that host.
const signInPort = 4176;
export const SIGN_IN_BASE_URL = `http://127.0.0.1:${signInPort}`;
const signInKey = `pk_live_${Buffer.from('clerk.promptlab.tools$').toString('base64')}`;

export default defineConfig({
  testDir: './tests/app',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  outputDir: '/tmp/promptlab-app-playwright-results',
  reporter: 'line',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.env.PL_BROWSER_CHANNEL || 'chrome',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  webServer: [
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${port}`,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${signInPort}`,
      url: SIGN_IN_BASE_URL,
      env: { VITE_CLERK_PUBLISHABLE_KEY: signInKey },
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
