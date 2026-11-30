import { pathToFileURL } from 'node:url';
import { telemetryEnvironment } from '../api/_lib/telemetryStore.js';

export const USAGE_RETENTION_DAYS = 90;
export const USAGE_REPORT_DAYS = 30;

// Dave's names, folded onto the event names the clients already send.
export const CORE_EVENT_BUCKETS = Object.freeze([
  ['app_open', ['app_open', 'app.opened']],
  ['daily_active', ['daily_active']],
  ['enhance_run', ['enhance_run', 'editor.enhance_requested']],
  ['follow_up_run', ['follow_up_run']],
  ['library_save', ['library_save', 'library.prompt_saved']],
  ['export', ['export', 'library.export_requested']],
  ['signup_started', ['signup_started']],
  ['upgrade_clicked', ['upgrade_clicked', 'billing.checkout_started']],
  ['checkout_returned', ['checkout_returned', 'billing.checkout_returned']],
]);

const PAGE_SIZE = 1000;
const SUPABASE_ORIGIN = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;

export function resolveUsageReportConfig(env = process.env) {
  const supabaseUrl = readFirst(env, 'SUPABASE_URL').replace(/\/+$/, '');
  const serviceKey = readFirst(env, 'SUPABASE_SECRET_KEY');
  if (!SUPABASE_ORIGIN.test(supabaseUrl) || !serviceKey || serviceKey.startsWith('sb_publishable_')) {
    throw new Error(
      'Usage storage is not configured. Set SUPABASE_URL to https://<project-ref>.supabase.co '
      + 'and SUPABASE_SECRET_KEY to the service-role key (not the publishable key). '
      + 'The table is public.telemetry_events from supabase/migrations/20261130120000_telemetry_events.sql.',
    );
  }
  return {
    supabaseUrl,
    serviceKey,
    // Production partition unless the caller names another one. Preview rows
    // live under promptlab-preview and stay out of this report.
    environment: telemetryEnvironment(readFirst(env, 'PROMPTLAB_TELEMETRY_PREFIX') || 'promptlab'),
  };
}

export function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

export function reportWindow(now = new Date(), days = USAGE_REPORT_DAYS) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { start: utcDay(start), end: utcDay(end), days };
}

export function summarizeUsage(rows, { now = new Date() } = {}) {
  const window = reportWindow(now);
  const inWindow = (Array.isArray(rows) ? rows : []).filter((row) => (
    row && row.day >= window.start && row.day <= window.end
  ));
  const days = [];
  for (let cursor = new Date(`${window.start}T00:00:00.000Z`), index = 0; index < window.days; index += 1) {
    days.push(utcDay(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const activeOn = (dayList) => {
    const allowed = new Set(dayList);
    return new Set(inWindow.filter((row) => allowed.has(row.day)).map((row) => row.install_id)).size;
  };
  const trailing = (count) => days.slice(-count);

  const byShell = new Map();
  const byEvent = new Map();
  const byDay = new Map(days.map((day) => [day, { events: 0, installs: new Set() }]));
  for (const row of inWindow) {
    byEvent.set(row.event_name, (byEvent.get(row.event_name) || 0) + 1);
    const shell = byShell.get(row.shell) || new Set();
    shell.add(row.install_id);
    byShell.set(row.shell, shell);
    const day = byDay.get(row.day);
    if (day) {
      day.events += 1;
      day.installs.add(row.install_id);
    }
  }

  const core = CORE_EVENT_BUCKETS.map(([name, aliases]) => {
    const aliasSet = new Set(aliases);
    const count = inWindow.filter((row) => aliasSet.has(row.event_name)).length;
    return [name, count];
  });

  return {
    window,
    active: {
      dau: activeOn(trailing(1)),
      wau: activeOn(trailing(7)),
      mau: activeOn(trailing(30)),
    },
    shells: [...byShell.entries()]
      .map(([shell, installs]) => [shell, installs.size])
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])),
    core,
    events: [...byEvent.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])),
    days: days.map((day) => ({
      day,
      events: byDay.get(day).events,
      installs: byDay.get(day).installs.size,
    })),
  };
}

export function formatUsageReport(summary) {
  const lines = [
    'Prompt Lab usage (UTC)',
    `window ${summary.window.start} .. ${summary.window.end} (${summary.window.days} days)`,
    '',
    'Active installs (any consented event)',
    `DAU ${String(summary.active.dau).padStart(8)}`,
    `WAU ${String(summary.active.wau).padStart(8)}`,
    `MAU ${String(summary.active.mau).padStart(8)}`,
    '',
    'Installs by shell',
  ];
  if (summary.shells.length === 0) lines.push('(none)');
  summary.shells.forEach(([shell, count]) => {
    lines.push(`${shell.padEnd(12)} ${String(count).padStart(8)}`);
  });
  lines.push('', 'Core events');
  summary.core.forEach(([name, count]) => {
    lines.push(`${name.padEnd(20)} ${String(count).padStart(8)}`);
  });
  lines.push('', 'Event names');
  if (summary.events.length === 0) lines.push('(none)');
  summary.events.forEach(([name, count]) => {
    lines.push(`${name.padEnd(32)} ${String(count).padStart(8)}`);
  });
  lines.push('', 'Last 30 days');
  lines.push(`${'day'.padEnd(12)} ${'installs'.padStart(8)} ${'events'.padStart(8)}`);
  summary.days.forEach((entry) => {
    lines.push(`${entry.day.padEnd(12)} ${String(entry.installs).padStart(8)} ${String(entry.events).padStart(8)}`);
  });
  return `${lines.join('\n')}\n`;
}

export async function fetchUsageRows(config, { now = new Date(), fetchImpl = fetch } = {}) {
  const window = reportWindow(now);
  const environment = telemetryEnvironment(config.environment);
  const rows = [];
  let afterId = 0;
  for (let pageNumber = 0; pageNumber < 1000; pageNumber += 1) {
    const url = new URL(`${config.supabaseUrl}/rest/v1/telemetry_events`);
    url.searchParams.set('select', 'id,install_id,event_name,shell,day');
    url.searchParams.set('environment', `eq.${environment}`);
    url.searchParams.set('day', `gte.${window.start}`);
    url.searchParams.set('id', `gt.${afterId}`);
    url.searchParams.set('order', 'id.asc');
    url.searchParams.set('limit', String(PAGE_SIZE));
    const response = await fetchImpl(url, {
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Usage storage returned HTTP ${response.status}.`);
    }
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('Usage storage returned an unexpected payload.');
    rows.push(...page.filter((row) => row && typeof row.install_id === 'string' && typeof row.event_name === 'string'));
    const lastId = Number(page.at(-1)?.id);
    if (!Number.isSafeInteger(lastId) || lastId <= afterId) break;
    afterId = lastId;
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

export async function runUsageReport({ env = process.env, now = new Date(), fetchImpl = fetch } = {}) {
  const config = resolveUsageReportConfig(env);
  const rows = await fetchUsageRows(config, { now, fetchImpl });
  return formatUsageReport(summarizeUsage(rows, { now }));
}

function readFirst(env, name) {
  const value = env?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

function printHelp() {
  process.stdout.write([
    'Usage: node scripts/usage-report.mjs',
    '',
    'Prints DAU, WAU, MAU, installs by shell, core event counts, and the last 30 UTC days.',
    'Reads the production partition (environment=promptlab). Set PROMPTLAB_TELEMETRY_PREFIX',
    'to read another one, such as promptlab-preview.',
    'Requires SUPABASE_URL and SUPABASE_SECRET_KEY. Does not print those values.',
    'Apply supabase/migrations/20261130120000_telemetry_events.sql before the first run.',
    '',
  ].join('\n'));
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printHelp();
  } else {
    runUsageReport()
      .then((report) => process.stdout.write(report))
      .catch((error) => {
        process.stderr.write(`Usage report failed: ${error.message}\n`);
        process.exitCode = 1;
      });
  }
}
