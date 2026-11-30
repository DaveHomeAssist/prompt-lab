import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
