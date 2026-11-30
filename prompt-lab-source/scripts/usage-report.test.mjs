import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchUsageRows,
  formatUsageReport,
  reportWindow,
  resolveUsageReportConfig,
  summarizeUsage,
} from './usage-report.mjs';

const NOW = new Date('2026-11-30T15:00:00.000Z');

test('the report config fails closed without printing a secret', () => {
  assert.throws(
    () => resolveUsageReportConfig({ SUPABASE_URL: 'https://evil.example.com', SUPABASE_SECRET_KEY: 'sb_secret_hidden' }),
    /SUPABASE_URL/,
  );
  try {
    resolveUsageReportConfig({ SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_SECRET_KEY: 'sb_publishable_hidden' });
    assert.fail('publishable key should be refused');
  } catch (error) {
    assert.equal(error.message.includes('sb_publishable_hidden'), false);
    assert.equal(error.message.includes('sb_secret'), false);
  }
});

test('summarizeUsage counts active installs, shells, and core events', () => {
  const summary = summarizeUsage([
    { install_id: 'pldev-a', event_name: 'app.opened', shell: 'web', day: '2026-11-30' },
    { install_id: 'pldev-a', event_name: 'daily_active', shell: 'web', day: '2026-11-30' },
    { install_id: 'pldev-a', event_name: 'editor.enhance_requested', shell: 'web', day: '2026-11-30' },
    { install_id: 'pldev-b', event_name: 'app.opened', shell: 'extension', day: '2026-11-24' },
    { install_id: 'pldev-c', event_name: 'library.prompt_saved', shell: 'desktop', day: '2026-11-02' },
    { install_id: 'pldev-old', event_name: 'app.opened', shell: 'web', day: '2026-10-01' },
    { install_id: 'pldev-a', event_name: 'billing.checkout_started', shell: 'web', day: '2026-11-30' },
    { install_id: 'pldev-a', event_name: 'upgrade_clicked', shell: 'web', day: '2026-11-30' },
  ], { now: NOW });

  assert.equal(summary.window.start, '2026-11-01');
  assert.equal(summary.window.end, '2026-11-30');
  assert.equal(summary.active.dau, 1);
  assert.equal(summary.active.wau, 2);
  assert.equal(summary.active.mau, 3);
  assert.deepEqual(summary.shells, [['desktop', 1], ['extension', 1], ['web', 1]]);
  assert.equal(summary.core.find(([name]) => name === 'app_open')[1], 2);
  assert.equal(summary.core.find(([name]) => name === 'enhance_run')[1], 1);
  assert.equal(summary.core.find(([name]) => name === 'library_save')[1], 1);
  assert.equal(summary.core.find(([name]) => name === 'upgrade_clicked')[1], 2);
  assert.equal(summary.days.length, 30);
  assert.equal(summary.days.at(-1).installs, 1);

  const text = formatUsageReport(summary);
  assert.match(text, /DAU\s+1/);
  assert.match(text, /enhance_run\s+1/);
  assert.equal(text.includes('pldev-a'), false);
  assert.equal(reportWindow(NOW).days, 30);
});

test('the report reads only the production partition and pages by id', async () => {
  const config = resolveUsageReportConfig({
    SUPABASE_URL: 'https://abcd.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
  });
  assert.equal(config.environment, 'promptlab');
  const preview = resolveUsageReportConfig({
    SUPABASE_URL: 'https://abcd.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
    PROMPTLAB_TELEMETRY_PREFIX: 'promptlab-preview',
  });
  assert.equal(preview.environment, 'promptlab-preview');

  const urls = [];
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: index + 1,
    install_id: 'pldev-a',
    event_name: 'app.opened',
    shell: 'web',
    day: '2026-11-30',
  }));
  const fetchImpl = async (url) => {
    urls.push(String(url));
    const body = urls.length === 1 ? firstPage : [{
      id: 1001,
      install_id: 'pldev-b',
      event_name: 'app.opened',
      shell: 'desktop',
      day: '2026-11-30',
    }];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const rows = await fetchUsageRows(config, { now: NOW, fetchImpl });
  assert.equal(rows.length, 1001);
  assert.match(urls[0], /environment=eq\.promptlab(&|$)/);
  assert.match(urls[0], /order=id\.asc/);
  assert.match(urls[0], /id=gt\.0/);
  assert.equal(urls[0].includes('offset='), false);
  assert.match(urls[1], /id=gt\.1000/);
  assert.equal(urls[1].includes('promptlab-preview'), false);
});
