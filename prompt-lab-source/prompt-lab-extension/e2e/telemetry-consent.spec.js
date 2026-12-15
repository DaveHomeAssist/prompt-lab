import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test } from '@playwright/test';

const extensionRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 4179;
const appUrl = `http://127.0.0.1:${port}/panel.html`;

async function waitForServer(child) {
  const started = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Vite did not start.')), 30_000);
    const onData = (chunk) => {
      const text = String(chunk);
      if (text.includes('Local:') || text.includes(`${port}`)) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Vite exited early (${code}).`));
    });
  });
  await started;
}

test('no usage event is sent before consent, and an app open is sent after', async () => {
  const server = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: extensionRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const browser = await chromium.launch();
  const hits = [];
  try {
    await waitForServer(server);
    const page = await browser.newPage();
    await page.route('**/api/telemetry**', async (route) => {
      hits.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
    });
    await page.goto(appUrl);
    await expect(page.getByTestId('telemetry-allow')).toBeVisible();
    await page.waitForTimeout(600);
    expect(hits, 'consent is required before any usage event').toEqual([]);

    await page.getByTestId('telemetry-allow').click();
    await expect.poll(() => hits.length, { timeout: 10_000 }).toBeGreaterThan(0);

    const names = hits.map((hit) => hit?.event);
    expect(names).toContain('app.opened');
    for (const hit of hits) {
      expect(hit.telemetryEnabled).toBe(true);
      expect(hit.contactEmail).toBeUndefined();
      expect(hit.context?.prompt).toBeUndefined();
      expect(hit.context?.output).toBeUndefined();
      expect(JSON.stringify(hit).includes('@')).toBe(false);
    }
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }
});
