import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createDesktopFixtureServer } from '../../scripts/desktop-fixture-server.mjs';
import { exerciseLibrary, checkLibraryPersisted } from './native-library-acceptance.mjs';
import { exerciseWorkspace, checkWorkspacePersisted } from './native-workspace-acceptance.mjs';

// Runs only on disposable CI runners, against an installed application binary.
assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Use the operator checklist outside disposable CI.');
const application = process.env.PL_NATIVE_APP;
assert.ok(application && path.isAbsolute(application), 'PL_NATIVE_APP must identify the installed binary.');
const phase = process.env.PL_NATIVE_PHASE || 'exercise';
assert.ok(['exercise', 'retention'].includes(phase));
const evidenceDir = path.resolve(process.env.PL_NATIVE_EVIDENCE || 'native-evidence');
await mkdir(evidenceDir, { recursive: true });
const evidence = { application, phase, platform: process.platform, os: { release: os.release(), version: os.version(), arch: os.arch() }, sha: process.env.GITHUB_SHA, checks: [] };
evidence.binarySHA256 = createHash('sha256').update(await readFile(application)).digest('hex');
const tauriOptions = { application };
if (process.platform === 'win32') {
  assert.ok(process.env.LOCALAPPDATA, 'Windows local app data directory is required');
  const config = JSON.parse(await readFile(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  // The directly launched app retains Tauri's default LocalData/identifier.
  const userDataFolder = path.join(process.env.LOCALAPPDATA, config.identifier);
  await mkdir(userDataFolder, { recursive: true });
  evidence.userDataFolder = userDataFolder;
}
const driver = process.platform === 'win32'
  ? spawn('msedgedriver.exe', ['--port=4444', '--verbose'], { stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn('tauri-driver', ['--port', '4444'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let driverOutput = '';
let driverError;
driver.on('error', error => { driverError = error; });
// Counted separately because driverOutput is a capped tail.
let driverGtkInitFailures = 0;
for (const stream of [driver.stdout, driver.stderr]) stream.on('data', chunk => {
  driverOutput = (driverOutput + chunk).slice(-32_000);
  driverGtkInitFailures += String(chunk).split('Failed to initialize gtk backend').length - 1;
});
let session;
let fixture;
let nativeApp;
let nativeAppPid;
let launchNumber = 0;
// R-22: once launch 1 of the exercise phase seeds the synthetic settings and
// sync keys, every later launch (and every retention launch) must still have them.
let seededSettings = phase === 'retention';
let nativeAppError;
let nativeOutput = '';
const events = [];
const arrivals = [];

async function checkpoint(label) {
  evidence.checks.push(label);
  // Progress is deliberately separate from the final acceptance result.
  await writeFile(path.join(evidenceDir, `${phase}-progress.json`), JSON.stringify({ ...evidence, status: 'running' }, null, 2));
}
function recordDiagnostic(label, value) {
  (evidence.diagnostics ||= {})[label] = value;
  return value;
}
async function stopOwnedProcess(child, group = false) {
  if (!child?.pid) return;
  try {
    if (child.exitCode === null && child.signalCode === null) {
      if (process.platform === 'win32') {
        const result = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8', timeout: 10_000 });
        if (result.error) throw result.error;
        assert.equal(result.status, 0, result.stderr || result.stdout || 'Owned process cleanup failed');
      } else {
        try { process.kill(group ? -child.pid : child.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
      const deadline = Date.now() + 5000;
      while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) await delay(100);
      assert.ok(child.exitCode !== null || child.signalCode !== null, 'Owned process did not exit');
    }
  } finally {
    // A descendant can retain inherited pipe handles after its parent exits.
    // Detach test-owned pipes after the bounded exit check; any failed cleanup
    // is recorded as failure, never converted into a passing lifecycle check.
    child.stdout?.destroy();
    child.stderr?.destroy();
    child.unref();
  }
}

async function command(method, route, body) {
  evidence.lastCommand = `${method} ${route}`;
  const response = await fetch(`http://127.0.0.1:4444${route}`, {
    method, headers: { 'Content-Type': 'application/json' },
    // Cold WebView2 startup can exceed an ordinary command's deadline. Allow
    // the native driver to return its session-creation diagnostic first.
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(method === 'POST' && route === '/session' ? 120_000 : 30_000),
  });
  const result = await response.json();
  // W3C errors carry {error, message, stacktrace}. A script result that merely has an
  // `error` field (for example a journal boot outcome) is data, not a driver error.
  const w3cError = result.value && typeof result.value === 'object' && typeof result.value.error === 'string' && 'stacktrace' in result.value;
  if (!response.ok || w3cError) throw new Error(`${route}: ${result.value?.error || response.status} ${result.value?.message || ''}`);
  return result.value;
}
async function waitFor(probe, label, timeout = 20_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    if (driverError) throw driverError;
    if (nativeAppError) throw nativeAppError;
    try { const result = await probe(); if (result) return result; } catch (error) { last = error; }
    await delay(200);
  }
  throw new Error(`Timed out: ${label}${last ? ` (${last.message})` : ''}`);
}
const execute = (script, args = []) => command('POST', `/session/${session}/execute/sync`, { script, args });
// Synthetic account-sync keys (sync is off in CI), so the Windows fallback's
// intact check compares real pl2-sync-* data instead of an empty set.
const SYNC_FIXTURE_KEYS = {
  'pl2-sync-device-id': 'native-acceptance-device',
  'pl2-sync-owner': 'user_nativeAcceptance',
  'pl2-sync-state:user_nativeAcceptance': JSON.stringify({ initialized: true, cursor: 42, clock: 7, lastManifestAt: 0, shadow: { 'prompt:native-fixture': { version: 3, hash: 'fixture' } }, oversize: {}, lost: {} }),
  'pl2-sync-queue:user_nativeAcceptance': JSON.stringify([]),
};
const readLibrary = () => execute('return JSON.parse(localStorage.getItem("pl2-library") || "[]");');
// Library row ids, the saved source row, and every account-sync key (pl2-sync-*) as stored.
const readDurableLocalState = (parentId) => execute(`
  const library = JSON.parse(localStorage.getItem('pl2-library') || '[]');
  const sync = Object.keys(localStorage).filter(key => key.startsWith('pl2-sync-')).sort();
  return { ids: library.map(row => row.id).sort(), parent: library.find(row => row.id === arguments[0]) || null,
    sync: Object.fromEntries(sync.map(key => [key, localStorage.getItem(key)])) };`, [parentId]);
const SEEDED_SETTINGS = { provider: 'ollama', consent: 'denied', billingPlan: 'pro' };
const readSeededSettings = () => execute(`
  const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return 'unreadable'; } };
  const sync = Object.keys(localStorage).filter(key => key.startsWith('pl2-sync-')).sort();
  return { sync: Object.fromEntries(sync.map(key => [key, localStorage.getItem(key)])),
    settings: { provider: read('pl2-provider-settings')?.provider ?? null, consent: localStorage.getItem('pl_telemetry_consent'),
      billingPlan: read('pl2-billing')?.plan ?? null } };`);
// R-22: the fixture sync keys and seeded settings hold exactly on this launch,
// on every platform, whether Local Storage kept them or a journal restored them.
async function assertSeededSettings(context) {
  const state = await readSeededSettings();
  (evidence.seededSettingsChecks ||= []).push({ launch: launchNumber, context, ...state.settings, syncKeys: Object.keys(state.sync) });
  assert.deepEqual(state.sync, SYNC_FIXTURE_KEYS, `Seeded sync keys are intact (${context})`);
  assert.deepEqual(state.settings, SEEDED_SETTINGS, `Seeded provider, consent and billing settings are intact (${context})`);
  console.log(`[native-acceptance] launch ${launchNumber} seeded sync keys and settings intact (${context})`);
}
const describeNode = `const describeNode = node => {
  if (!(node instanceof Element)) return node ? String(node.nodeName || node) : null;
  const testId = node.getAttribute('data-testid');
  const label = node.getAttribute('aria-label');
  return node.tagName.toLowerCase() + (testId ? '[data-testid=' + testId + ']' : '') + (label ? '[aria-label=' + label.slice(0, 60) + ']' : '');
};`;
// Diagnostics only: records console errors, pointer events reaching the page
// and fetches to the loopback fixture. Reinstalled after every document load.
const installPageProbe = () => execute(`${describeNode}
  if (window.__plNativeProbe) return 'present';
  const probe = window.__plNativeProbe = { installedAt: Date.now(), console: [], pointer: [], fetches: [] };
  const keep = (list, entry) => { list.push(entry); if (list.length > 60) list.shift(); };
  const text = value => {
    try { return (value instanceof Error ? value.name + ': ' + value.message : typeof value === 'string' ? value : JSON.stringify(value)).slice(0, 500); }
    catch { return String(value).slice(0, 500); }
  };
  for (const level of ['error', 'warn']) {
    const original = console[level];
    console[level] = function (...args) { keep(probe.console, { at: Date.now(), level, text: args.map(text).join(' ') }); return original.apply(this, args); };
  }
  addEventListener('error', event => keep(probe.console, { at: Date.now(), level: 'uncaught', text: text(event.error || event.message) }));
  addEventListener('unhandledrejection', event => keep(probe.console, { at: Date.now(), level: 'unhandledrejection', text: text(event.reason) }));
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    document.addEventListener(type, event => keep(probe.pointer, {
      at: Date.now(), type, target: describeNode(event.target), trusted: event.isTrusted,
      onEnhance: Boolean(event.target?.closest?.('[data-testid="refine-action"]')), x: Math.round(event.clientX), y: Math.round(event.clientY),
    }), true);
  }
  // Origin and path only: a query string can carry a provider key.
  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    let target;
    try { const url = new URL(String(input?.url || input), location.href); target = url.origin + url.pathname; } catch { target = 'unparsed'; }
    const entry = { at: Date.now(), method: init?.method || input?.method || 'GET', target, outcome: 'pending' };
    keep(probe.fetches, entry);
    return originalFetch.apply(this, arguments).then(
      response => { entry.outcome = response.status; entry.settledAt = Date.now(); return response; },
      error => { entry.outcome = String(error?.name + ': ' + error?.message).slice(0, 200); entry.settledAt = Date.now(); throw error; },
    );
  };
  return 'installed';`).catch(error => {
  (evidence.pageProbeErrors ||= []).push(error.message);
  return 'failed';
});
const enhanceState = () => execute(`${describeNode}
  const visible = node => Boolean(node.getClientRects().length);
  const buttons = [...document.querySelectorAll('[data-testid="refine-action"]')];
  const button = buttons.find(visible) || buttons[0];
  const rect = button?.getBoundingClientRect();
  const hit = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
  const probe = window.__plNativeProbe;
  return {
    at: Date.now(),
    viewport: { width: innerWidth, height: innerHeight },
    buttonCount: buttons.length,
    button: button ? {
      visible: visible(button), disabled: button.disabled, ariaBusy: button.getAttribute('aria-busy'), text: button.innerText.trim().slice(0, 60),
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      centerHit: describeNode(hit), centerHitInside: Boolean(hit && button.contains(hit)),
    } : null,
    cancelVisible: [...document.querySelectorAll('button')].some(node => node.innerText.trim() === 'Cancel' && visible(node)),
    inputs: [...document.querySelectorAll('[data-testid="prompt-input"]')].map(node => ({ visible: visible(node), length: node.value.length, start: node.value.slice(0, 60) })),
    activeElement: describeNode(document.activeElement),
    providerSettings: (() => {
      try { const { provider, ollamaBaseUrl, ollamaModel } = JSON.parse(localStorage.getItem('pl2-provider-settings') || 'null') || {}; return { provider, ollamaBaseUrl, ollamaModel }; }
      catch (error) { return { error: String(error) }; }
    })(),
    dialogs: [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(visible).map(node => (node.getAttribute('aria-label') || node.innerText).slice(0, 120)),
    alerts: [...document.querySelectorAll('[role="alert"], [role="status"]')].map(node => node.innerText.trim()).filter(Boolean).slice(-5).map(value => value.slice(0, 160)),
    probeInstalled: Boolean(probe),
    pointer: probe?.pointer.slice(-12) || [],
    fetches: probe?.fetches.slice(-8) || [],
    console: probe?.console.slice(-20) || [],
  };`);
// Records whether Refine was enabled and clicked, the in-flight state right
// after the click, and the page and fixture state if the outcome never comes.
async function enhance(description, outcome) {
  const attempt = { description, launch: launchNumber, fixtureEventsBefore: events.length, arrivalsBefore: arrivals.length };
  (evidence.enhanceAttempts ||= []).push(attempt);
  const state = () => enhanceState().catch(error => ({ error: error.message }));
  attempt.beforeClick = await state();
  try {
    const id = await element('[data-testid="refine-action"]');
    attempt.webdriverEnabled = await command('GET', `/session/${session}/element/${id}/enabled`).catch(error => ({ error: error.message }));
    await click('[data-testid="refine-action"]');
    attempt.clicked = true;
  } catch (error) {
    attempt.clicked = false;
    attempt.clickError = error.message;
    throw error;
  }
  attempt.afterClick = await state();
  try {
    const result = await waitFor(outcome, description);
    attempt.outcome = 'observed';
    return result;
  } catch (error) {
    attempt.outcome = 'timed out';
    attempt.atTimeout = await state();
    attempt.fixtureEvents = events.slice(attempt.fixtureEventsBefore);
    attempt.fixtureArrivals = arrivals.slice(attempt.arrivalsBefore);
    throw error;
  }
}
async function refreshPage() {
  await command('POST', `/session/${session}/refresh`, {});
  await installPageProbe();
}
// Reads the desktop Library journal without ever creating its database, so a
// missing journal is reported rather than masked.
const readLibraryJournal = () => command('POST', `/session/${session}/execute/async`, { args: [], script: `
  const done = arguments[arguments.length - 1];
  const library = localStorage.getItem('pl2-library');
  const local = { revision: Number(localStorage.getItem('pl2-library-journal-revision')) || 0, libraryRows: JSON.parse(library || '[]').length };
  const request = indexedDB.open('prompt_lab_durable');
  request.onupgradeneeded = () => request.transaction.abort();
  request.onerror = () => done({ local, journal: { error: String(request.error?.name || request.error) } });
  request.onsuccess = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('journal')) { db.close(); return done({ local, journal: { error: 'journal store missing' } }); }
    const transaction = db.transaction('journal', 'readonly');
    const read = transaction.objectStore('journal').get('library');
    transaction.oncomplete = () => {
      db.close();
      const record = read.result;
      done({ local, journal: record ? {
        revision: record.revision, savedAt: record.savedAt,
        libraryRows: JSON.parse(record.entries['pl2-library'] || '[]').length,
        matchesLocalLibrary: record.entries['pl2-library'] === library,
      } : null });
    };
    transaction.onerror = () => { db.close(); done({ local, journal: { error: String(transaction.error) } }); };
  };` });

const readScratchJournal = () => command('POST', `/session/${session}/execute/async`, { args: [], script: `
  const done = arguments[arguments.length - 1];
  const request = indexedDB.open('prompt_lab_durable');
  request.onupgradeneeded = () => request.transaction.abort();
  request.onerror = () => done({ error: String(request.error) });
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction('journal', 'readonly');
    const read = tx.objectStore('journal').get('scratch');
    tx.oncomplete = () => {
      db.close();
      done(read.result ? { revision: read.result.revision, notes: JSON.parse(read.result.entries['pl2-pads'] || 'null') } : null);
    };
    tx.onerror = () => { db.close(); done({ error: String(tx.error) }); };
  };` });
async function element(value, using = 'css selector') {
  const result = await waitFor(() => command('POST', `/session/${session}/element`, { using, value }), value);
  return result['element-6066-11e4-a52e-4f735466cecf'] || result.ELEMENT;
}
async function click(selector, using) {
  const id = await element(selector, using);
  await waitFor(() => command('GET', `/session/${session}/element/${id}/enabled`), `${selector} enabled`);
  let previousRect;
  await waitFor(async () => {
    // Centering a visible control can move it underneath the sticky Library
    // toolbar in a short native window. Reveal only the missing portion.
    const hit = await execute(`
      const target = arguments[0];
      target.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
      const box = target.getBoundingClientRect();
      const x = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2;
      const y = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2;
      let cover = document.elementFromPoint(x, y);
      const rail = cover?.closest?.('.pl-library-rail');
      if (rail && !target.closest('.pl-library-rail')) {
        rail.querySelector('[aria-label="Hide Library drawer"]')?.click();
        cover = document.elementFromPoint(x, y);
      }
      const toolbar = cover?.closest('.pl-library-toolbar');
      const scroller = target.closest('.pl-library-index');
      if (toolbar && scroller && !target.contains(cover)) {
        // Sort selection can scroll a pack summary behind the sticky toolbar.
        // Scroll it back into the usable area; the next poll still requires a hit.
        scroller.scrollTop -= toolbar.getBoundingClientRect().bottom - box.top + 8;
      }
      // Native option popups do not participate in the document's hit test.
      return { uncovered: target.tagName === 'OPTION' || target.contains(cover),
        x, y, cover: cover?.tagName + '.' + cover?.className };
    `, [{ 'element-6066-11e4-a52e-4f735466cecf': id }]);
    if (!hit.uncovered) recordDiagnostic('clickOcclusion', { selector, ...hit });
    const rect = JSON.stringify(await command('GET', `/session/${session}/element/${id}/rect`));
    const stable = rect === previousRect;
    previousRect = rect;
    return stable && hit.uncovered;
  }, `${selector} position stable and unobscured`);
  await command('POST', `/session/${session}/element/${id}/click`, {});
  if (selector.startsWith('[aria-label="Sort prompts"] option[')) {
    // Dismiss only the Library sort popup: Escape in an import select can close its dialog.
    const selectId = await element(selector.slice(0, selector.indexOf(' option[')));
    await command('POST', `/session/${session}/element/${selectId}/value`, { text: '\uE00C' });
  }
}
// Focus an input for typing. Waits up to 10 s until it is in view, its
// position is stable and nothing covers its centre, then clicks it. A brief
// layout shift (for example the Library rail heading reflowing when its web
// font loads) is waited out, and an intercepted click is retried twice. An
// overlay that stays on top fails the run and names the cover (R-23): typing
// into an input a user cannot reach would hide a real UI bug.
async function focusForTyping(selector, id) {
  const ref = { 'element-6066-11e4-a52e-4f735466cecf': id };
  await waitFor(() => command('GET', `/session/${session}/element/${id}/enabled`), `${selector} enabled`);
  let lastHit = null;
  const waitUnobscured = async () => {
    let previousRect;
    await waitFor(async () => {
      const hit = await execute(`
        const target = arguments[0];
        target.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
        const box = target.getBoundingClientRect();
        const x = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2;
        const y = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2;
        let cover = document.elementFromPoint(x, y);
        const rail = cover?.closest?.('.pl-library-rail');
        if (rail && !target.closest('.pl-library-rail')) {
          rail.querySelector('[aria-label="Hide Library drawer"]')?.click();
          cover = document.elementFromPoint(x, y);
        }
        return { uncovered: target.contains(cover), x, y, cover: cover?.tagName + '.' + cover?.className };
      `, [ref]);
      lastHit = hit;
      if (!hit.uncovered) recordDiagnostic('fillOcclusion', { selector, ...hit });
      const rect = JSON.stringify(await command('GET', `/session/${session}/element/${id}/rect`));
      const stable = rect === previousRect;
      previousRect = rect;
      return stable && hit.uncovered;
    }, `${selector} position stable and unobscured`, 10_000).catch((error) => {
      throw new Error(`${selector} stayed covered or moving for 10 s; cover: ${lastHit?.cover ?? 'unknown'} at (${lastHit?.x}, ${lastHit?.y}) (${error.message})`);
    });
  };
  for (let attempt = 1; ; attempt += 1) {
    await waitUnobscured();
    try {
      await command('POST', `/session/${session}/element/${id}/click`, {});
      break;
    } catch (error) {
      const message = String(error?.message || error);
      if (!/click intercepted|not clickable/i.test(message) || attempt > 2) {
        throw new Error(`${selector} click failed after ${attempt} attempt(s); last cover: ${lastHit?.cover ?? 'unknown'} (${message})`);
      }
      recordDiagnostic('fillClickRetry', { selector, attempt, error: message.slice(0, 300) });
    }
  }
  assert.ok(await execute('return document.activeElement === arguments[0];', [ref]), `${selector} is focused before typing`);
}
async function fill(selector, text) {
  const id = await element(selector);
  await focusForTyping(selector, id);
  // WebKit's element clear does not update React's controlled input state.
  // Ctrl+A / Backspace produces the same input events as operator replacement.
  await command('POST', `/session/${session}/element/${id}/value`, { text: '\uE009a\uE000\uE003' });
  // Backspace already completes an empty replacement; WebKit rejects empty send-keys.
  if (text.length > 0) await command('POST', `/session/${session}/element/${id}/value`, { text });
  assert.equal(await command('GET', `/session/${session}/element/${id}/property/value`), text, 'Native input contains exactly the requested fixture text');
}
async function screenshot(name) {
  const data = await command('GET', `/session/${session}/screenshot`);
  await writeFile(path.join(evidenceDir, `${phase}-${name}.png`), Buffer.from(data, 'base64'));
}
async function windowsStartupDiagnostics() {
  if (process.platform !== 'win32') return;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', `
    foreach ($root in @('HKLM:', 'HKCU:')) {
      $policy = Get-ItemProperty -LiteralPath "$root\\SOFTWARE\\Policies\\Microsoft\\Edge" -Name RemoteDebuggingAllowed -ErrorAction SilentlyContinue
      $arguments = Get-Item -LiteralPath "$root\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments" -ErrorAction SilentlyContinue
      [pscustomobject]@{Root=$root; RemoteDebuggingAllowed=$policy.RemoteDebuggingAllowed; AdditionalBrowserArgumentsPolicyPresent=($null -ne $arguments)} | ConvertTo-Json
    }
    Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('prompt-lab-desktop.exe', 'msedgewebview2.exe', 'msedgedriver.exe') } |
      Select-Object Name,ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Depth 3
    $probe = $null
    try {
      if (!(Get-Process -Name 'prompt-lab-desktop' -ErrorAction SilentlyContinue)) {
        $probe = Start-Process -FilePath $env:PL_NATIVE_APP -PassThru -RedirectStandardError "$env:PL_NATIVE_DIAGNOSTIC_SCREEN.stderr.txt" -RedirectStandardOutput "$env:PL_NATIVE_DIAGNOSTIC_SCREEN.stdout.txt"
        Start-Sleep -Seconds 5
        $probe.Refresh()
        $probe | Select-Object Id,HasExited,ExitCode,MainWindowTitle,Responding | ConvertTo-Json
      }
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $window = Get-Process -Name 'prompt-lab-desktop' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
      if ($window) {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($window.MainWindowHandle)
        $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) |
          Select-Object -First 120 | ForEach-Object { [pscustomobject]@{Name=$_.Current.Name; AutomationId=$_.Current.AutomationId; ControlType=$_.Current.ControlType.ProgrammaticName; Enabled=$_.Current.IsEnabled} } | ConvertTo-Json -Depth 3
      }
      $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $bitmap = New-Object System.Drawing.Bitmap $bounds.Width,$bounds.Height
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      try {
        $graphics.CopyFromScreen($bounds.Left,$bounds.Top,0,0,$bitmap.Size)
        $bitmap.Save($env:PL_NATIVE_DIAGNOSTIC_SCREEN, [System.Drawing.Imaging.ImageFormat]::Png)
      } finally { $graphics.Dispose(); $bitmap.Dispose() }
    } catch { Write-Warning $_.Exception.Message }
    finally {
      if ($probe -and !$probe.HasExited) {
        $null = $probe.CloseMainWindow()
        if (!$probe.WaitForExit(5000)) { $probe.Kill() }
      }
    }
  `], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, PL_NATIVE_DIAGNOSTIC_SCREEN: path.join(evidenceDir, `${phase}-windows-desktop.png`) } });
  await writeFile(path.join(evidenceDir, `${phase}-windows-processes.log`), `${result.stdout || ''}\n${result.stderr || ''}\n${result.error?.message || ''}`);
}
async function openCreate() {
  // The compact inspector deliberately overlays workspace navigation.
  // Dismiss it through the same visible control a user must use first.
  if (await execute('return Boolean(document.querySelector(`[aria-label="Close prompt inspector"]`));')) {
    await click('[aria-label="Close prompt inspector"]');
  }
  await click('//*[@data-testid="nav-create"] | //nav[@aria-label="Primary mobile navigation"]//button[normalize-space(.)="Write"]', 'xpath');
}
// Linux runs under `xvfb-run -a`. #302 (run 41358152026) failed when the
// relaunched app panicked with "Failed to initialize gtk backend!" and
// WebKitWebDriver then sat on POST /session until its 120 s deadline. Before
// every Linux launch, prove the X display the app will inherit is still
// there: DISPLAY is set, its socket exists, it accepts a connection, and the
// Xvfb process is alive. Each probe is kept as evidence.
function xvfbProcesses() {
  try {
    return spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', timeout: 5_000 }).stdout
      .split('\n').map(line => line.trim()).filter(line => /\bXvfb\b/.test(line));
  } catch { return []; }
}
async function probeLinuxDisplay() {
  const display = process.env.DISPLAY || '';
  const number = /^:(\d+)/.exec(display)?.[1];
  const socketPath = number === undefined ? '' : `/tmp/.X11-unix/X${number}`;
  const probe = { at: new Date().toISOString(), launch: launchNumber, display, socketPath, xauthority: Boolean(process.env.XAUTHORITY), xvfb: xvfbProcesses() };
  probe.socketExists = Boolean(socketPath) && await stat(socketPath).then(() => true, () => false);
  probe.accepts = probe.socketExists && await new Promise((resolve) => {
    const socket = net.createConnection(socketPath);
    const finish = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(2_000, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
  probe.ok = Boolean(display) && probe.socketExists && probe.accepts && probe.xvfb.length > 0;
  return probe;
}
async function waitForLinuxDisplay(context) {
  const started = Date.now();
  let probe;
  for (;;) {
    probe = await probeLinuxDisplay();
    if (probe.ok || Date.now() - started > 15_000) break;
    await delay(250);
  }
  probe.context = context;
  probe.waitedMs = Date.now() - started;
  (evidence.linuxDisplayProbes ||= []).push(probe);
  console.log(`[native-acceptance] launch ${launchNumber} X display ${probe.display || '(unset)'} ${probe.ok ? 'ready' : 'NOT READY'} before ${context} (socket ${probe.socketExists ? 'present' : 'missing'}, ${probe.accepts ? 'accepting' : 'not accepting'}, ${probe.xvfb.length} Xvfb process(es), waited ${probe.waitedMs} ms)`);
  if (!probe.ok) throw new Error(`X display is not usable before ${context}: ${JSON.stringify(probe)}`);
  return probe;
}
async function createNativeSession(capabilities) {
  if (process.platform !== 'linux') return command('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
  await waitForLinuxDisplay('POST /session');
  const gtkFailuresBefore = driverGtkInitFailures;
  try {
    return await command('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
  } catch (error) {
    const gtkInitFailed = driverGtkInitFailures > gtkFailuresBefore;
    const after = await probeLinuxDisplay();
    (evidence.linuxDisplayProbes ||= []).push({ ...after, context: 'after failed POST /session' });
    // Exactly one retry, and only for the GTK-init panic while the display is
    // provably healthy. Any other failure, or a dead display, fails as before.
    if (!gtkInitFailed || !after.ok || evidence.gtkInitRetry) throw error;
    evidence.gtkInitRetry = { launch: launchNumber, firstError: error.message, displayAfterFailure: after, at: new Date().toISOString() };
    console.error(`[native-acceptance] !!! GTK INIT FAILURE on launch ${launchNumber} with a healthy X display (${after.display}); retrying POST /session ONCE. This is recorded in evidence.gtkInitRetry and must be investigated if it recurs. !!!`);
    await waitForLinuxDisplay('POST /session retry after GTK init failure');
    return command('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
  }
}
async function openSession() {
  let capabilities = { 'tauri:options': tauriOptions };
  if (process.platform === 'win32') {
    const privilegesFile = path.join(evidenceDir, `${phase}-launch-${++launchNumber}-privileges.json`);
    nativeApp = spawn('powershell.exe', ['-NoProfile', '-File', fileURLToPath(new URL('./windows-native-standard-user.ps1', import.meta.url))], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PL_NATIVE_PROCESS_EVIDENCE: privilegesFile, TAURI_WEBVIEW_AUTOMATION: 'true', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' },
    });
    nativeApp.on('error', error => { nativeAppError = error; });
    for (const stream of [nativeApp.stdout, nativeApp.stderr]) stream.on('data', chunk => { nativeOutput = (nativeOutput + chunk).slice(-32_000); });
    // The launcher compiles its C# helper with Add-Type before it starts the
    // app, which took ~20 s on a cold windows-latest runner (#302: the file
    // landed at +20.1 s, just after the old 20 s default). Wait up to 120 s,
    // stop at once if the launcher itself exits, and log the elapsed time.
    const launcherStarted = Date.now();
    const privileges = await waitFor(async () => {
      if (nativeApp.exitCode !== null) {
        // waitFor() rethrows nativeAppError on its next poll, so this fails
        // fast instead of retrying until the timeout.
        nativeAppError = new Error(`Standard-user launcher exited with ${nativeApp.exitCode} before writing ${path.basename(privilegesFile)}: ${nativeOutput.slice(-2000)}`);
        throw nativeAppError;
      }
      return JSON.parse(await readFile(privilegesFile, 'utf8'));
    }, 'standard user app launch', 120_000).catch((error) => {
      error.message += ` [launcher ${nativeApp.exitCode === null ? 'still running' : `exit ${nativeApp.exitCode}`}; output: ${nativeOutput.slice(-1500) || 'none'}]`;
      throw error;
    });
    const launcherElapsedMs = Date.now() - launcherStarted;
    (evidence.standardUserLaunchWaits ||= []).push({ launch: launchNumber, elapsedMs: launcherElapsedMs });
    console.log(`[native-acceptance] launch ${launchNumber} standard-user launcher wrote privileges after ${launcherElapsedMs} ms`);
    assert.equal(privileges.childIntegrity, 'S-1-16-8192');
    assert.equal(privileges.childAdministrator, false);
    assert.equal(privileges.ownedObjectAccess, true);
    assert.ok(Number.isSafeInteger(privileges.childPid) && privileges.childPid > 1);
    nativeAppPid = privileges.childPid;
    (evidence.nativeProcessPrivileges ||= []).push(privileges);
    // A cold first launch on a loaded Windows runner can take well over the
    // default 20 s to open WebView2's debugging port (#289, ca3ed29). Allow
    // 90 s on every launch and log how long it took; the readiness test is
    // unchanged (the port answers /json/version with a debugger URL).
    const portWaitStarted = Date.now();
    let portPolls = 0;
    let portReady = false;
    try {
      await waitFor(async () => {
        portPolls += 1;
        if (nativeApp.exitCode !== null) throw new Error(`Installed app exited with ${nativeApp.exitCode}`);
        const response = await fetch('http://127.0.0.1:9222/json/version', { signal: AbortSignal.timeout(1500) });
        if (!response.ok) return false;
        const version = await response.json();
        evidence.debuggingVersion = version;
        portReady = Boolean(version.webSocketDebuggerUrl);
        return portReady;
      }, 'installed WebView2 debugging endpoint', 90_000);
    } finally {
      const elapsedMs = Date.now() - portWaitStarted;
      (evidence.debuggingPortWaits ||= []).push({ launch: launchNumber, elapsedMs, polls: portPolls, ready: portReady });
      console.log(`[native-acceptance] launch ${launchNumber} WebView2 debugging endpoint ${portReady ? 'ready' : 'not ready'} after ${elapsedMs} ms (${portPolls} polls)`);
    }
    capabilities = { browserName: 'webview2', 'ms:edgeOptions': { debuggerAddress: '127.0.0.1:9222' } };
  }
  if (process.platform === 'linux') launchNumber += 1;
  const result = await createNativeSession(capabilities);
  session = result.sessionId;
  assert.ok(session, 'Native session created');
  await command('POST', `/session/${session}/window/rect`, { width: 1180, height: 900 });
  await waitFor(() => execute(`return Boolean(window.__TAURI_INTERNALS__ && document.querySelector('[data-testid="nav-library"]'));`), 'native application rendered');
  await installPageProbe();
  (evidence.libraryJournalBoots ||= []).push({ launch: launchNumber, ...await execute(`
    const mark = performance.getEntriesByName('prompt-lab:library-journal-boot').at(-1);
    const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return 'unreadable'; } };
    // Synthetic setup is not journaled; record whether each launch still has it.
    return { ...(mark ? mark.detail : { action: 'not recorded' }), setup: {
      provider: read('pl2-provider-settings')?.provider ?? null, billingPlan: read('pl2-billing')?.plan ?? null,
    } };`).catch(error => ({ error: error.message })) });
  { const boot = evidence.libraryJournalBoots.at(-1);
    console.log(`[native-acceptance] launch ${launchNumber} library journal boot: ${boot.action || 'unknown'}, ${boot.attempts ?? '?'} attempt(s)${boot.error ? `, ${boot.error}` : ''}`); }
  // Inspect after startup only. A readonly IndexedDB transaction before close
  // can wait behind a pending write and accidentally give it time to commit.
  (evidence.libraryJournalsAtBoot ||= []).push({ launch: launchNumber, ...await readLibraryJournal().catch(error => ({ error: error.message })) });
  (evidence.scratchJournalsAtBoot ||= []).push({ launch: launchNumber,
    boot: await execute(`return performance.getEntriesByName('prompt-lab:scratch-journal-boot').at(-1)?.detail || null;`),
    record: await readScratchJournal().catch(error => ({ error: error.message })),
  });
  { const boot = evidence.scratchJournalsAtBoot.at(-1).boot;
    console.log(`[native-acceptance] launch ${launchNumber} scratch journal boot: ${boot?.action || 'not recorded'}, ${boot?.attempts ?? '?'} attempt(s)${boot?.error ? `, ${boot.error}` : ''}`); }
  (evidence.settingsJournalBoots ||= []).push({ launch: launchNumber,
    ...(await execute(`return performance.getEntriesByName('prompt-lab:settings-journal-boot').at(-1)?.detail || { action: 'not recorded' };`)
      .catch(error => ({ error: error.message }))) });
  { const boot = evidence.settingsJournalBoots.at(-1);
    console.log(`[native-acceptance] launch ${launchNumber} settings journal boot: ${boot.action || 'unknown'}, ${boot.attempts ?? '?'} attempt(s)${boot.error ? `, ${boot.error}` : ''}`); }
  if (seededSettings) await assertSeededSettings(`${phase} launch ${launchNumber}`);
  // WebView2 can restore a compact native window despite the driver rect request.
  // Readiness and navigation must follow the app's actual responsive surface.
  (evidence.viewports ||= []).push(await execute(`return {width: innerWidth, height: innerHeight, compact: Boolean(document.querySelector('[aria-label="Primary mobile navigation"]'))};`));
  await openCreate();
  await waitFor(() => execute('return Boolean(document.querySelector("[data-testid=prompt-input]"));'), 'Create editor visible');
}
// Read-only PowerShell probes on a loaded Windows runner can take far longer
// than usual to start (the a698d24/d83e4b9 runs timed out at 30 s). Give each
// attempt 90 s and retry up to twice; every attempt is logged and kept as
// evidence. Callers still assert on the final attempt's status and output.
function runPowerShellWithRetry(label, script, env = {}, { timeout = 90_000, retries = 2 } = {}) {
  const attempts = [];
  let result;
  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    const started = Date.now();
    result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8', timeout, env: { ...process.env, ...env },
    });
    const record = {
      attempt, ms: Date.now() - started, status: result.status, signal: result.signal,
      error: result.error ? { code: result.error.code, message: result.error.message } : null,
      stderr: String(result.stderr || '').slice(-500),
    };
    attempts.push(record);
    console.log(`[native-acceptance] ${label}: attempt ${attempt}/${retries + 1} ${result.status === 0 ? 'ok' : 'failed'} in ${record.ms} ms` +
      (result.status === 0 ? '' : ` (status ${result.status}, signal ${result.signal}, ${record.error?.code || 'no spawn error'})`));
    if (result.status === 0) break;
  }
  (evidence.powershellAttempts ||= {})[label] = [...(evidence.powershellAttempts?.[label] || []), ...attempts];
  return Object.assign(result, { attempts });
}
async function closeSession() {
  let browserPids = [];
  const shutdown = { launch: launchNumber };
  if (session) shutdown.libraryBeforeClose = await readLibrary().catch(error => ({ error: error.message }));
  (evidence.nativeShutdowns ||= []).push(shutdown);
  if (nativeAppPid) {
    const probe = runPowerShellWithRetry('owned WebView2 process discovery', `
      $processes = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'")
      $roots = @($processes | Where-Object { $_.ParentProcessId -eq [int]$env:PL_NATIVE_OWNED_PID } |
        Select-Object -ExpandProperty ProcessId)
      $owned = [System.Collections.Generic.HashSet[int]]::new()
      $parents = @([int]$env:PL_NATIVE_OWNED_PID)
      do {
        $children = @($processes | Where-Object { $parents -contains $_.ParentProcessId -and !$owned.Contains([int]$_.ProcessId) } |
          Select-Object -ExpandProperty ProcessId)
        foreach ($child in $children) { $null = $owned.Add([int]$child) }
        $parents = $children
      } while ($parents.Count)
      @{ roots = $roots; all = @($owned | Sort-Object) } | ConvertTo-Json -Compress
    `, { PL_NATIVE_OWNED_PID: String(nativeAppPid) });
    shutdown.processDiscovery = {
      status: probe.status, signal: probe.signal,
      error: probe.error ? { code: probe.error.code, message: probe.error.message } : null,
      stderr: probe.stderr, attempts: probe.attempts,
    };
    assert.equal(probe.status, 0, `Owned WebView2 process discovery failed: ${JSON.stringify(shutdown.processDiscovery)}`);
    const owned = JSON.parse(probe.stdout.trim());
    browserPids = owned.all;
    shutdown.browserRootPids = owned.roots;
    assert.ok(owned.roots.length && browserPids.length, 'Owned WebView2 process tree must be identified before restart');
  }
  const closingSession = session;
  const closeNativeWindowFirst = Boolean(nativeAppPid);
  try {
    // Attached EdgeDriver may close WebView2 when its session ends. Exercise
    // the user's native window close before releasing that driver session.
    if (session && !closeNativeWindowFirst) await command('DELETE', `/session/${session}`);
  } finally {
    session = null;
    if (nativeApp && nativeApp.exitCode === null && nativeApp.signalCode === null && !nativeAppPid) await stopOwnedProcess(nativeApp);
    if (nativeApp && nativeApp.exitCode === null && nativeApp.signalCode === null && nativeAppPid) {
      const close = spawnSync('powershell.exe', ['-NoProfile', '-Command', '$app = Get-Process -Id $env:PL_NATIVE_OWNED_PID -ErrorAction Stop; if (!$app.CloseMainWindow()) { throw "Native window refused close" }; if (!$app.WaitForExit(10000)) { throw "Native window did not exit" }'], {
        encoding: 'utf8', timeout: 15_000, env: { ...process.env, PL_NATIVE_OWNED_PID: String(nativeAppPid) },
      });
      assert.equal(close.status, 0, close.stderr || 'Native window close failed');
      await waitFor(() => nativeApp.exitCode !== null || nativeApp.signalCode !== null, 'native launcher exit after window close');
      shutdown.launcherExitCode = nativeApp.exitCode;
      shutdown.launcherSignal = nativeApp.signalCode;
      assert.equal(nativeApp.exitCode, 0, `Native launcher did not report a clean app exit: ${nativeOutput.slice(-2000)}`);
    }
    nativeApp?.stdout?.destroy();
    nativeApp?.stderr?.destroy();
    nativeApp?.unref();
    nativeApp = null;
    nativeAppPid = null;
    if (browserPids.length) {
      const exited = spawnSync('powershell.exe', ['-NoProfile', '-Command', `
        $owned = @($env:PL_NATIVE_BROWSER_PIDS.Split(',') | ForEach-Object { [int]$_ })
        $roots = @($env:PL_NATIVE_BROWSER_ROOT_PIDS.Split(',') | ForEach-Object { [int]$_ })
        $started = Get-Date
        $deadline = (Get-Date).AddSeconds(20)
        $childOutlivedBrowser = $false
        do {
          $remaining = @(Get-Process -Id $owned -ErrorAction SilentlyContinue)
          if (!$remaining.Count) { break }
          if (!@($remaining | Where-Object { $roots -contains $_.Id }).Count) { $childOutlivedBrowser = $true }
          Start-Sleep -Milliseconds 100
        } while ((Get-Date) -lt $deadline)
        if ($remaining.Count) { throw 'Owned WebView2 processes did not finish shutdown' }
        @{ elapsedMs = [int]((Get-Date) - $started).TotalMilliseconds; childOutlivedBrowser = $childOutlivedBrowser } | ConvertTo-Json -Compress
      `], { encoding: 'utf8', timeout: 25_000, env: { ...process.env, PL_NATIVE_BROWSER_PIDS: browserPids.join(','), PL_NATIVE_BROWSER_ROOT_PIDS: shutdown.browserRootPids.join(',') } });
      assert.equal(exited.status, 0, exited.stderr || 'Owned WebView2 shutdown failed');
      Object.assign(shutdown, JSON.parse(exited.stdout.trim()), { browserPids, exited: true, method: 'native-window-and-owned-webview-tree-before-driver-session' });
      // Read only the disposable profile's storage-engine log, never its raw
      // databases. This distinguishes recovery errors from frontend writes.
      const storageDir = path.join(evidence.userDataFolder, 'EBWebView', 'Default', 'Local Storage', 'leveldb');
      shutdown.storageEngineLogs = {};
      for (const name of ['LOG', 'LOG.old']) {
        shutdown.storageEngineLogs[name] = await readFile(path.join(storageDir, name), 'utf8')
          .then(text => text.slice(-8000)).catch(error => ({ error: error.code }));
      }
    }
    if (closingSession && closeNativeWindowFirst) await command('DELETE', `/session/${closingSession}`);
  }
}
// R-22: prove the desktop journals natively. Close the app, move WebView2's
// Local Storage folder out of the profile (to the app, it is deleted), relaunch
// and require both journals to restore the Library, sync keys and settings.
// The original folder is put back afterwards so retention runs on the profile
// the exercise left, as before. WebView2's profile path is Windows-only here.
async function relaunchWithoutLocalStorage(expectedLibrary) {
  if (process.platform !== 'win32') {
    const skipped = { ran: false, reason: `${process.platform}: the Local Storage folder path is only known for WebView2 (Windows)` };
    console.log(`[native-acceptance] Local Storage loss relaunch skipped: ${skipped.reason}`);
    return skipped;
  }
  const folder = path.join(evidence.userDataFolder, 'EBWebView', 'Default', 'Local Storage');
  const aside = `${folder}.rr6-aside`;
  const moveWithRetry = async (from, to) => {
    for (let attempt = 1; ; attempt += 1) {
      try { await rename(from, to); return attempt; } catch (error) {
        if (!['EBUSY', 'EPERM', 'EACCES'].includes(error.code) || attempt >= 50) throw error;
        await delay(200);
      }
    }
  };
  await closeSession();
  await stat(folder);
  await rm(aside, { recursive: true, force: true });
  const moveAttempts = await moveWithRetry(folder, aside);
  console.log(`[native-acceptance] Local Storage moved out of the profile (attempt ${moveAttempts}); relaunching`);
  await openSession();
  const libraryBoot = evidence.libraryJournalBoots.at(-1);
  const settingsBoot = evidence.settingsJournalBoots.at(-1);
  const restoredIds = (await readLibrary()).map(row => row.id);
  const result = { ran: true, launch: launchNumber, libraryBoot: libraryBoot.action, settingsBoot: settingsBoot.action, ids: restoredIds.length };
  console.log(`[native-acceptance] Local Storage loss relaunch: library ${libraryBoot.action}, settings ${settingsBoot.action}, ${restoredIds.length} Library rows`);
  assert.equal(libraryBoot.action, 'restore', 'The Library journal restored after Local Storage was deleted');
  assert.equal(settingsBoot.action, 'restore', 'The settings journal restored after Local Storage was deleted');
  assert.deepEqual(restoredIds, expectedLibrary.map(row => row.id), 'The restored Library has every row, in order');
  // openSession already asserted the seeded sync keys and settings on this launch.
  await closeSession();
  await rm(folder, { recursive: true, force: true });
  await moveWithRetry(aside, folder);
  result.originalRestored = true;
  return result;
}
async function startFixture(mode, responseKind = 'enhancement') {
  if (fixture) { fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve)); }
  fixture = createDesktopFixtureServer({
    mode, responseKind, onEvent: event => events.push(event),
    onRequest: request => arrivals.push({ at: Date.now(), mode, ...request }),
  });
  fixture.listen(11434, '127.0.0.1');
  await once(fixture, 'listening');
}
async function checkPersisted() {
  const library = await readLibrary();
  const saved = library.filter(row => row.original === 'Summarize this synthetic native acceptance note.');
  assert.equal(saved.length, 1, 'Exactly one acceptance prompt persists alongside bundled starters');
  assert.match(saved[0].enhanced, /Fixture enhanced prompt/);
  const notes = await execute('return JSON.parse(localStorage.getItem("pl2-pads") || "null");');
  assert.ok(notes?.pads.some(pad => pad.content.includes('Survives native restart')));
  await click('[data-testid="nav-library"]');
  await fill('[data-testid="library-search"]', 'Fixture enhanced prompt');
  await waitFor(() => execute(`return [...document.querySelectorAll('.pl-library-card')].some(card => card.innerText.includes(${JSON.stringify(saved[0].title)}));`), 'persisted prompt visible in hydrated Library');
  await screenshot('persisted-library');
  await openCreate();
  return saved[0];
}

async function checkFollowUpPersisted(expected) {
  const library = await readLibrary();
  const child = library.find(row => row.id === expected.child.id);
  // Inspecting an entry records access and recomputes completeness timestamps.
  // Compare every other field, including semantic completeness and provenance.
  const persistentContent = row => {
    assert.ok(row, 'Follow-up record exists');
    const { updatedAt, updated_at, lastAccessedAt, completeness, ...content } = row;
    const { updatedAt: completenessCheckedAt, ...assessment } = completeness || {};
    return { ...content, completeness: assessment };
  };
  assert.deepEqual(persistentContent(child), persistentContent(expected.child), 'Follow-up identity, body and provenance persist');
  assert.deepEqual(library.find(row => row.id === expected.parent.id), expected.parent, 'Source prompt remains unchanged');
  await click('[data-testid="nav-library"]');
  await fill('[data-testid="library-search"]', child.title);
  await click(`//button[@aria-label="Inspect ${child.title}"]`, 'xpath');
  await waitFor(() => execute('return [...document.querySelectorAll("[aria-label=\\"Follow-up provenance\\"]")].some(node => node.innerText.includes("Saved run output"));'), 'saved run provenance visible in Library');
  await screenshot('follow-up-provenance');
  await openCreate();
}

async function exerciseFollowUp(parentId) {
  const parent = (await readLibrary()).find(row => row.id === parentId);
  assert.ok(parent?.currentVersionId, 'Saved source has a version');
  // Seed only synthetic upstream run data. Generation and saving below use the
  // installed app's UI, transport and persistence without adapter substitution.
  const source = { id: 'native-follow-up-source', promptId: parent.id, promptVersionId: parent.currentVersionId,
    promptTitle: parent.title, mode: 'ab', status: 'success', input: parent.original,
    output: 'Native saved answer: prioritize the measured acceptance gaps.', provider: 'ollama', model: 'promptlab-fixture', createdAt: new Date().toISOString() };
  const seedSourceRun = () => command('POST', `/session/${session}/execute/async`, { script: `
    const record = arguments[0], done = arguments[arguments.length - 1];
    const request = indexedDB.open('prompt_lab_local', 4);
    request.onerror = () => done({error: String(request.error)});
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('eval_runs', 'readwrite');
      transaction.objectStore('eval_runs').put(record);
      transaction.oncomplete = () => { db.close(); done({ok: true}); };
      transaction.onabort = () => { db.close(); done({error: String(transaction.error)}); };
    };`, args: [source] });
  const seeded = await seedSourceRun();
  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  // After the Windows reopen (below), opening the prompt resets the follow-up
  // source and reloads its saved runs asynchronously; an option click can land
  // before that settles and be reset, so Suggest uses the enhanced prompt
  // (seen on windows-latest, #285). Select the saved run through React's
  // change event, re-seed it if the reopened prompt does not list it, and wait
  // until the panel reports the saved run as the source and keeps it.
  const sourceSelect = '[aria-label="Follow-up source"]';
  const sourceState = () => execute(`
    const select = document.querySelector(arguments[0]);
    const panel = document.querySelector('[data-testid=follow-up-panel]');
    return { value: select?.value ?? null, hasOption: Boolean(select?.querySelector('option[value="' + arguments[1] + '"]')),
      savedRun: Boolean(panel?.innerText.includes('Saved run output. ')) };`, [sourceSelect, source.id]);
  const readSavedRunExists = async () => {
    const found = await command('POST', `/session/${session}/execute/async`, { script: `
      const id = arguments[0], done = arguments[arguments.length - 1];
      const request = indexedDB.open('prompt_lab_local', 4);
      request.onerror = () => done({ error: String(request.error) });
      request.onsuccess = () => {
        const db = request.result;
        const get = db.transaction('eval_runs', 'readonly').objectStore('eval_runs').get(id);
        get.onsuccess = () => { db.close(); done({ ok: Boolean(get.result) }); };
        get.onerror = () => { db.close(); done({ error: String(get.error) }); };
      };`, args: [source.id] });
    if (found.error) throw new Error(`Saved run lookup failed: ${found.error}`);
    return found.ok;
  };
  async function selectReopenedSource() {
    await element(sourceSelect);
    let reloaded = false;
    await waitFor(async () => {
      let state = await sourceState();
      if (!state.hasOption) {
        // Re-review 4: never re-seed here. A saved run missing after the
        // restart is an IndexedDB loss and fails the run; a run that is stored
        // but not listed yet gets one reload of the editor's saved runs.
        assert.equal(await readSavedRunExists(), true, 'The saved run survived the restart in IndexedDB');
        if (!reloaded) {
          reloaded = true;
          recordDiagnostic('followUpSourceReloaded', true);
          await click('[data-testid="nav-library"]');
          await openCreate();
        }
        return false;
      }
      if (state.value !== source.id || !state.savedRun) {
        await execute(`
          const select = document.querySelector(arguments[0]);
          const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setValue.call(select, arguments[1]);
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));`, [sourceSelect, source.id]);
        await delay(300);
        state = await sourceState();
        if (state.value !== source.id || !state.savedRun) return false;
      }
      // Still selected a moment later: no pending reset or reload undid it.
      await delay(750);
      state = await sourceState();
      return state.value === source.id && state.savedRun;
    }, 'reopened prompt uses the saved run as follow-up source', 30_000);
    recordDiagnostic('followUpSourceSelected', await sourceState());
  }
  const durableBefore = await readDurableLocalState(parent.id);
  await refreshPage();
  // The open editor draft is not part of the durable Library journal. After the
  // three hard restarts above, WebView2 can drop the tail of its Local Storage
  // log ("Corruption: partial record without end", seen on windows-latest), and
  // the draft comes back empty while the Library itself is intact. This step is
  // about follow-up provenance, so open the saved source from the Library the
  // way a user would whenever the draft did not survive.
  let panelVisible = false;
  for (let attempt = 0; attempt < 20 && !panelVisible; attempt++) {
    panelVisible = await execute('return Boolean(document.querySelector(\'[aria-label="Follow-up source"]\'));');
    if (!panelVisible) await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!panelVisible) {
    // R-15: only the WebView2 log corruption explains a missing draft, so the
    // fallback runs on Windows alone, and only when everything durable came
    // back exactly: every Library row and the account-sync keys.
    assert.equal(process.platform, 'win32', 'The open draft must survive a restart outside Windows');
    assert.deepEqual(await readDurableLocalState(parent.id), durableBefore, 'Library and sync state are intact after the restart');
    // Sync is off in CI, so launch 1 seeds fixture pl2-sync-* keys; they must
    // still hold exactly what was written before the hard restarts.
    assert.deepEqual(durableBefore.sync, SYNC_FIXTURE_KEYS, 'Seeded sync keys survived the hard restarts');
    assert.equal(await readSavedRunExists(), true, 'The saved run survived the restart in IndexedDB');
    recordDiagnostic('followUpDraftReopened', { parentId: parent.id, input: await execute('return document.querySelector("[data-testid=prompt-input]")?.value || "";') });
    await click('[data-testid="nav-library"]');
    await fill('[data-testid="library-search"]', parent.title);
    await click(`//button[@aria-label="Inspect ${parent.title}"]`, 'xpath');
    await click('//button[normalize-space(.)="Open in Write"]', 'xpath');
    await selectReopenedSource();
  } else {
    await click('[aria-label="Follow-up source"]');
    const sourceOption = await element('[aria-label="Follow-up source"] option[value="native-follow-up-source"]');
    await command('POST', `/session/${session}/element/${sourceOption}/click`, {});
  }
  await startFixture('error', 'follow-up');
  await click('[data-testid="suggest-follow-ups"]');
  await waitFor(() => execute('return Boolean(document.querySelector("[data-testid=follow-up-panel] .text-red-400")?.textContent.trim());'), 'follow-up provider failure visible');
  await startFixture('success', 'follow-up');
  await click('[data-testid="suggest-follow-ups"]');
  const prompt = `Continue from this saved answer:\n${source.output}`;
  await waitFor(() => execute('return document.querySelector("[data-testid=follow-up-panel]")?.innerText.includes(arguments[0]);', [prompt]), 'suggestion derived from selected saved output');
  const baseline = await readLibrary();
  const beforeRequests = events.filter(event => event === 'request').length;
  await execute(`
    const original = Storage.prototype.setItem;
    window.__nativeFailFollowUpSave = true;
    window.__nativeRejectedSaves = 0;
    Storage.prototype.setItem = function(key, value) {
      if (window.__nativeFailFollowUpSave && key === 'pl2-library') {
        window.__nativeRejectedSaves++;
        throw new DOMException('Synthetic native quota failure', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    }; return true;`);
  const saveButton = '//*[@data-testid="follow-up-panel"]//button[normalize-space(.)="Save to Library"]';
  await click(saveButton, 'xpath');
  await waitFor(() => execute('return window.__nativeRejectedSaves > 0;'), 'follow-up write rejected');
  assert.deepEqual(await readLibrary(), baseline, 'Rejected save does not acknowledge or change Library');
  await execute('window.__nativeFailFollowUpSave = false; return true;');
  await click(saveButton, 'xpath');
  const child = await waitFor(async () => (await readLibrary()).find(row => row.original === prompt), 'follow-up saved after retry');
  assert.notEqual(child.id, parent.id);
  const origin = child.metadata?.followUpOrigin;
  assert.equal(origin?.sourceKind, 'run-output');
  assert.equal(origin.sourcePromptId, parent.id);
  assert.equal(origin.sourcePromptVersionId, parent.currentVersionId);
  assert.equal(origin.sourceRunId, source.id);
  assert.equal(origin.generationProvider, 'ollama');
  assert.equal(origin.generationModel, 'promptlab-fixture');
  assert.equal((await readLibrary()).length, baseline.length + 1);
  assert.equal(events.filter(event => event === 'request').length, beforeRequests, 'Storage retry does not repeat provider generation');
  await click('//*[@data-testid="follow-up-panel"]//button[normalize-space(.)="Use in Write"]', 'xpath');
  assert.equal(await execute('return document.querySelector("[data-testid=prompt-input]").value;'), prompt);
  const expected = { child, parent: baseline.find(row => row.id === parent.id) };
  await writeFile(path.join(evidenceDir, `${phase}-follow-up-before-restart.json`), JSON.stringify(expected, null, 2));
  await closeSession();
  await openSession();
  await checkFollowUpPersisted(expected);
  evidence.followUp = expected;
  await checkpoint('saved-output follow-up survives native restart; rejected save retry preserves parent and makes no provider call');
}

const executeAsync = script => command('POST', `/session/${session}/execute/async`, { script, args: [] });
async function uploadJson(selector, data) {
  const file = path.join(evidenceDir, 'workspace-import.json');
  await writeFile(file, JSON.stringify(data, null, 2));
  const id = await element(selector);
  await command('POST', `/session/${session}/element/${id}/value`, { text: file });
}
async function prepareDownload() {
  const startedAt = Date.now();
  const location = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', '(New-Object -ComObject Shell.Application).NameSpace("shell:Downloads").Self.Path'], { encoding: 'utf8', timeout: 30_000 })
    : spawnSync('xdg-user-dir', ['DOWNLOAD'], { encoding: 'utf8', timeout: 10_000 });
  recordDiagnostic('downloadDirectoryResolution', {
    elapsedMs: Date.now() - startedAt,
    status: location.status,
    signal: location.signal,
    error: location.error ? { code: location.error.code, message: location.error.message } : null,
    stdout: location.stdout,
    stderr: location.stderr,
  });
  assert.equal(location.status, 0, location.error?.message || location.stderr || 'Could not resolve the native Downloads directory');
  const directory = location.stdout.trim();
  assert.ok(path.isAbsolute(directory), 'Native Downloads directory must be absolute');
  const runnerDownloads = path.join(os.homedir(), 'Downloads');
  const xdgConfigFile = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'user-dirs.dirs');
  const list = async target => {
    try { return { exists: true, entries: (await readdir(target)).sort() }; }
    catch (error) {
      if (error.code === 'ENOENT') return { exists: false, entries: [], error: error.code };
      return { exists: null, entries: [], error: `${error.code || error.name}: ${error.message}` };
    }
  };
  const snapshot = async () => ({
    resolved: { directory, ...await list(directory) },
    runnerDownloads: { directory: runnerDownloads, ...await list(runnerDownloads) },
  });
  let xdgUserDirs;
  if (process.platform !== 'win32') {
    try { xdgUserDirs = { file: xdgConfigFile, exists: true, content: await readFile(xdgConfigFile, 'utf8') }; }
    catch (error) { xdgUserDirs = { file: xdgConfigFile, exists: false, error: `${error.code || error.name}: ${error.message}` }; }
  }
  const beforeListings = await snapshot();
  const before = new Set(beforeListings.resolved.entries);
  evidence.exportDownload = {
    status: 'waiting',
    resolution: {
      command: process.platform === 'win32' ? 'Shell.Application shell:Downloads' : 'xdg-user-dir DOWNLOAD',
      status: location.status,
      stdout: location.stdout,
      stderr: location.stderr,
      error: location.error?.message,
      resolvedDirectory: directory,
      runnerHome: os.homedir(),
      runnerDownloads,
      xdgConfigHome: process.env.XDG_CONFIG_HOME || null,
      xdgUserDirs,
    },
    listings: { before: beforeListings, after: beforeListings },
  };
  return async expected => {
    const downloaded = await waitFor(async () => {
      const afterListings = await snapshot();
      evidence.exportDownload.listings.after = afterListings;
      for (const name of afterListings.resolved.entries) {
        if (before.has(name) || !/^prompt-lab-workspace-\d{4}-\d{2}-\d{2}(?: \(\d+\))?\.json$/.test(name)) continue;
        const file = path.join(directory, name);
        const bytes = await readFile(file);
        assert.deepEqual(JSON.parse(bytes.toString('utf8')), expected, 'Downloaded workspace matches the complete export');
        return { file, bytes };
      }
      return false;
    }, `workspace export file completed in ${directory}`);
    await writeFile(path.join(evidenceDir, 'downloaded-workspace.json'), downloaded.bytes);
    evidence.exportDownload = {
      ...evidence.exportDownload,
      status: 'passed',
      path: downloaded.file,
      bytes: downloaded.bytes.length,
      sha256: createHash('sha256').update(downloaded.bytes).digest('hex'),
    };
    await checkpoint('native workspace export completed on disk and matches serialized workspace');
  };
}
const libraryApi = { execute, executeAsync, uploadJson, prepareDownload, click, fill, waitFor, readLibrary, closeSession, openSession, screenshot, checkpoint, recordDiagnostic };

try {
  await checkpoint('native harness started');
  await waitFor(() => command('GET', '/status'), 'native WebDriver ready');
  await openSession();
  await checkpoint('installed native binary rendered a Tauri window');
  await screenshot('launch');
  if (phase === 'retention') {
    const restored = await checkPersisted();
    const previous = JSON.parse(await readFile(path.join(evidenceDir, 'exercise.json'), 'utf8'));
    assert.equal(restored.id, previous.savedPromptId, 'Reinstall preserves the exact saved identity');
    evidence.savedPromptId = restored.id;
    await checkpoint('Library and Scratch survived OS uninstall and reinstall');
    assert.ok(previous.followUp, 'Exercise must include follow-up acceptance');
    await checkFollowUpPersisted(previous.followUp);
    evidence.followUp = previous.followUp;
    await checkpoint('follow-up identity and provenance survived OS uninstall and reinstall');
    assert.ok(previous.libraryMatrix, 'Exercise must include Library acceptance');
    await checkLibraryPersisted(libraryApi, previous.libraryMatrix);
    evidence.libraryMatrix = previous.libraryMatrix;
    await checkpoint('Library matrix identities, order and collection cleanup survived OS uninstall and reinstall');
    assert.ok(previous.workspaceImport, 'Exercise must include native workspace import');
    await checkWorkspacePersisted(libraryApi, previous.workspaceImport);
    evidence.workspaceImport = previous.workspaceImport;
    await checkpoint('imported versions, mapped runs/test cases and provenance survived OS uninstall and reinstall');
  } else {
    // Disposable CI profile only: prove the native thread keeps observing while
    // JavaScript is blocked, then verify privacy and the exact reviewed export.
    await waitFor(() => execute('return Boolean(window.PromptLabDiagnosticsNative);'), 'native diagnostics bridge');
    await click('button[aria-label="More actions"]');
    await click('[aria-label="Report a problem"]');
    await waitFor(() => execute('return Boolean(document.querySelector("[data-testid=open-diagnostic-report]"));'), 'report dialog');
    await click('[data-testid="open-diagnostic-report"]');
    await waitFor(() => execute('return document.activeElement?.id === "pl-report-description";'), 'report initial keyboard focus');
    await fill('#pl-report-description', 'Synthetic report UI acceptance');
    await click('.pl-report-body > button');
    await waitFor(() => execute('return Boolean(document.querySelector(".pl-report-body pre"));'), 'complete report preview');
    assert.equal(await execute('const r=document.querySelector(".pl-report-dialog").getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight;'), true, 'Report fits native viewport');
    await screenshot('diagnostic-report-preview');
    await click('[aria-label="Close problem report"]');
    await execute('window.PromptLabDiagnosticsNative.heartbeat({visible:true,heapBytes:null}); return true;');
    await delay(2200);
    await executeAsync(`
      const done = arguments[arguments.length - 1];
      setTimeout(() => {
        const until = performance.now() + 19000;
        while (performance.now() < until) { /* deliberately block disposable renderer */ }
        done(true);
      }, 0);
    `);
    const nativeDiagnostics = await waitFor(async () => {
      const result = await executeAsync('const done=arguments[arguments.length-1]; window.PromptLabDiagnosticsNative.read().then(done);');
      return result.events.some(e => e.code === 'renderer_recovered') ? result : false;
    }, 'native watchdog recovery evidence');
    assert.ok(nativeDiagnostics.events.some(e => e.code === 'renderer_hang_suspected'), 'Native watchdog observed renderer stall');
    const exported = await executeAsync(`
      const done=arguments[arguments.length-1];
      (async () => {
        await window.PromptLabDiagnosticsNative.record({code:'operation_error',metadata:{apiKey:'sk-PRIVATE_CANARY',prompt:'PRIVATE_CANARY',provider:'openai'},frames:['secret-customer.js:1:1']});
        const native=await window.PromptLabDiagnosticsNative.read();
        const report=await window.PromptLabDiagnosticsNative.prepare({reportId:crypto.randomUUID(),description:'Synthetic user report',events:[],native,warnings:[]});
        const path=await window.PromptLabDiagnosticsNative.export(report);
        done({path,report});
      })().catch(() => done({failed:true}));
    `);
    assert.ok(exported.path, 'Native export acknowledged saved path');
    const exportedText = await readFile(exported.path, 'utf8');
    assert.deepEqual(JSON.parse(exportedText), exported.report, 'Saved bytes match complete preview');
    assert.ok(!exportedText.includes('PRIVATE_CANARY') && !exportedText.includes('secret-customer'), 'Automatic diagnostic data is allowlisted');
    evidence.diagnostics = { stallDetected:true, recovered:true, reviewedExportMatches:true, privateCanaryExcluded:true };
    await checkpoint('native diagnostics stall, recovery, privacy and reviewed export passed');
    const baseline = await readLibrary();
    assert.ok(!baseline.some(row => row.original === 'Summarize this synthetic native acceptance note.'), 'Disposable runner must not contain a previous acceptance prompt');
    evidence.baselinePromptCount = baseline.length;
    // The Library matrix needs the synthetic Pro entitlement in later launches.
    // Seed it with the other launch-1 settings, which every later launch already
    // depends on, rather than only in the launch that also tests persistence.
    await execute('localStorage.setItem("pl_telemetry_consent", "denied"); localStorage.setItem("pl2-provider-settings", JSON.stringify({provider:"ollama",ollamaBaseUrl:"http://127.0.0.1:11434",ollamaModel:"promptlab-fixture"})); localStorage.setItem("pl2-billing", JSON.stringify({plan:"pro",status:"active",productName:"Prompt Lab Pro"})); for (const [key, value] of Object.entries(arguments[0])) localStorage.setItem(key, value); return true;', [SYNC_FIXTURE_KEYS]);
    seededSettings = true;
    await refreshPage();
    await assertSeededSettings('exercise after seeding');
    await startFixture('success');
    await fill('[data-testid="prompt-input"]', 'Summarize this synthetic native acceptance note.');
    // Fault injection belongs only to this disposable fixture profile. Abort
    // the completed run's automatic write, then retry through the Save button.
    await execute(`
      window.__nativeLibraryDurability = { fail: true, aborted: 0, completed: 0, prematureReceipt: false };
      const libraryTransactions = new WeakSet();
      const originalTransaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = originalTransaction.apply(this, args);
        tx.addEventListener('complete', () => {
          if (libraryTransactions.has(tx)) window.__nativeLibraryDurability.completed++;
        });
        tx.addEventListener('abort', () => {
          if (libraryTransactions.has(tx)) window.__nativeLibraryDurability.aborted++;
        });
        return tx;
      };
      const originalPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(value, ...args) {
        const tx = this.transaction;
        if (tx.db.name === 'prompt_lab_durable' && value?.id === 'library') {
          libraryTransactions.add(tx);
          if (window.__nativeLibraryDurability.fail) queueMicrotask(() => tx.abort());
        }
        return originalPut.call(this, value, ...args);
      };
      new MutationObserver(() => {
        const receipt = document.querySelector('#save-receipt-title');
        if (receipt && !window.__nativeLibraryDurability.completed) window.__nativeLibraryDurability.prematureReceipt = true;
      }).observe(document.body, { childList: true, subtree: true });
      return true;
    `);
    await enhance('fixture enhancement', () => execute('return document.body.innerText.includes("Fixture enhanced prompt");'));
    await waitFor(() => execute('return document.querySelector("[data-testid=library-save-error]")?.textContent.includes("Save failed");'), 'durable autosave failure visible');
    const staged = (await readLibrary()).find(row => row.original === 'Summarize this synthetic native acceptance note.');
    assert.ok(staged?.id, 'Failed durable write keeps recoverable staged content');
    assert.equal(await execute('return Boolean(document.querySelector("#save-receipt-title"));'), false, 'Aborted commit must not produce a Saved receipt');
    assert.equal(await execute('return document.querySelector("[data-testid=prompt-input]").value;'), 'Summarize this synthetic native acceptance note.', 'Failed save keeps editor draft');
    await screenshot('durable-save-failed');
    await execute('window.__nativeLibraryDurability.fail = false; return true;');
    await click('[data-testid="save-to-library"]');
    await waitFor(() => execute('return Boolean(document.querySelector("#save-receipt-title"));'), 'durable Saved receipt');
    evidence.libraryDurability = await execute('return window.__nativeLibraryDurability;');
    assert.ok(evidence.libraryDurability.aborted > 0, 'Failure scenario aborted a real journal transaction');
    assert.ok(evidence.libraryDurability.completed > 0, 'Saved follows a completed strict journal transaction');
    assert.equal(evidence.libraryDurability.prematureReceipt, false, 'No Saved receipt before strict commit');
    const saved = await waitFor(async () => { const rows = await readLibrary(); return rows.length === baseline.length + 1 && rows.find(row => row.original === 'Summarize this synthetic native acceptance note.'); }, 'acknowledged Library save');
    assert.equal(saved.id, staged.id, 'Retry preserves the staged identity without a duplicate');
    assert.equal(saved.currentVersionId, staged.currentVersionId, 'Retry does not create another version');
    assert.match(saved.enhanced, /Fixture enhanced prompt/);
    evidence.savedPromptId = saved.id;
    await checkpoint('Enhance reached only the loopback fixture and saved through the native UI');
    await click('//*[@data-testid="nav-scratch"] | //nav[@aria-label="Primary mobile navigation"]//button[normalize-space(.)="Scratch"]', 'xpath');
    await waitFor(() => execute('return ["idle", "saved"].includes(document.querySelector("[data-testid=scratch-save-status]")?.dataset.saveState);'), 'initial Scratch storage ready');
    await execute(`
      window.__nativeScratchDurability = { fail: true, aborted: 0, completed: 0, prematureSaved: false, prematureObservations: [], watch: false, durability: [] };
      const scratchTransactions = new WeakSet();
      const originalTransaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = originalTransaction.apply(this, args);
        // Observe completion before the app registers its promise-resolving
        // handler. Microtasks can render Saved before a later event listener.
        tx.addEventListener('complete', () => {
          if (scratchTransactions.has(tx)) window.__nativeScratchDurability.completed++;
        });
        return tx;
      };
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(value, ...args) {
        const tx = this.transaction;
        if (tx.db.name === 'prompt_lab_durable' && value?.id === 'scratch') {
          const probe = window.__nativeScratchDurability;
          probe.durability.push(tx.durability || 'not exposed');
          scratchTransactions.add(tx);
          if (probe.fail) { probe.aborted++; queueMicrotask(() => tx.abort()); }
        }
        return original.call(this, value, ...args);
      };
      new MutationObserver(() => {
        const probe = window.__nativeScratchDurability;
        const status = document.querySelector('[data-testid=scratch-save-status]');
        if (probe.watch && !probe.completed && (status?.dataset.saveState === 'saved' || status?.textContent.trim().startsWith('Saved'))) {
          probe.prematureSaved = true;
          if (probe.prematureObservations.length < 20) probe.prematureObservations.push({ state: status?.dataset.saveState, label: status?.textContent.trim(), aborted: probe.aborted, at: performance.now() });
        }
      }).observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true });
      return true;
    `);
    await fill('textarea[aria-label="Scratchpad"]', 'Survives native restart');
    await execute('window.__nativeScratchDurability.watch = true; return true;');
    await waitFor(() => execute('return document.querySelector("[data-testid=scratch-save-status]")?.dataset.saveState === "error";'), 'Scratch strict commit failure visible');
    assert.equal(await execute('return document.querySelector("textarea[aria-label=Scratchpad]").value;'), 'Survives native restart', 'Failed strict Scratch commit retains editor buffer');
    await screenshot('scratch-save-failed');
    await execute('window.__nativeScratchDurability.fail = false; return true;');
    await click('//button[normalize-space(.)="Retry saving"]', 'xpath');
    await waitFor(() => execute('return document.querySelector("[data-testid=scratch-save-status]")?.dataset.saveState === "saved";'), 'Scratch strict commit acknowledged');
    evidence.scratchDurability = await execute('return window.__nativeScratchDurability;');
    assert.ok(evidence.scratchDurability.aborted > 0, 'Scratch failure aborted a real journal write');
    assert.ok(evidence.scratchDurability.completed > 0, 'Scratch Saved follows strict completion');
    assert.equal(evidence.scratchDurability.prematureSaved, false, 'No Scratch Saved before strict commit');
    if (process.platform === 'win32') assert.ok(evidence.scratchDurability.durability.every(value => value === 'strict'), 'Windows Scratch uses strict transaction durability');
    assert.ok(await execute('return JSON.parse(localStorage.getItem("pl2-pads") || "null")?.pads.some(pad => pad.content.includes("Survives native restart"));'), 'Scratch mirror contains acknowledged content');
    await screenshot('saved');
    for (let restart = 0; restart < 3; restart++) {
      await closeSession();
      await openSession();
      const restored = await checkPersisted();
      assert.equal(restored.id, saved.id);
      await click('//*[@data-testid="nav-scratch"] | //nav[@aria-label="Primary mobile navigation"]//button[normalize-space(.)="Scratch"]', 'xpath');
      assert.equal(await execute('return document.querySelector("textarea[aria-label=Scratchpad]").value;'), 'Survives native restart', 'Scratch content visibly survives repeated full app restarts');
      await openCreate();
    }
    await checkpoint('full native app close and relaunch preserved Library identity/body and Scratch content');
    await screenshot('restarted');
    await exerciseFollowUp(saved.id);
    await startFixture('slow');
    const priorRequests = events.filter(event => event === 'request').length;
    await fill('[data-testid="prompt-input"]', 'Cancel this synthetic native request.');
    await enhance('slow provider request', () => events.filter(event => event === 'request').length > priorRequests);
    await click('//button[normalize-space(.)="Cancel"]', 'xpath');
    await waitFor(() => events.includes('connection-closed'), 'native cancellation closed upstream connection');
    await checkpoint('native Cancel closed the loopback provider connection');
    await startFixture('error');
    await fill('[data-testid="prompt-input"]', 'Fail this synthetic native request.');
    await enhance('visible provider failure', () => execute('return document.body.innerText.includes("ollama request failed (400)");'));
    await checkpoint('native UI displayed terminal provider failure');
    await screenshot('failure');
    evidence.libraryMatrix = await exerciseLibrary(libraryApi);
    evidence.workspaceImport = await exerciseWorkspace(libraryApi, saved.id);
    // Import deliberately replaces Alpha and adds two records. Retention must
    // verify this acknowledged post-import state, not the pre-import fixture.
    const afterImport = await readLibrary();
    evidence.libraryMatrix.order = afterImport.map(row => row.id);
    evidence.libraryMatrix.entries = afterImport.filter(row => evidence.libraryMatrix.entries.some(entry => entry.id === row.id));
    evidence.localStorageLossRestore = await relaunchWithoutLocalStorage(afterImport);
  }
  evidence.status = 'passed';
} catch (error) {
  evidence.status = 'failed';
  evidence.error = error.message;
  evidence.failedCommand = evidence.lastCommand;
  await windowsStartupDiagnostics().catch(error => { evidence.diagnosticError = error.message; });
  if (session) evidence.failureState = await execute(`return {
    input: document.querySelector('[data-testid="prompt-input"]')?.value,
    probe: window.__plNativeProbe ? { console: window.__plNativeProbe.console, fetches: window.__plNativeProbe.fetches, pointer: window.__plNativeProbe.pointer.slice(-12) } : null,
    library: JSON.parse(localStorage.getItem('pl2-library') || '[]').map(({id,title,original}) => ({id,title,original}))
  };`).catch(() => null);
  if (session) await screenshot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  await closeSession().catch(error => { evidence.cleanupError = error.message; evidence.status = 'failed'; process.exitCode = 1; });
  if (fixture) { fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve)); }
  for (const child of [driver, nativeApp]) {
    await stopOwnedProcess(child, child === driver).catch(error => {
      evidence.cleanupError = [evidence.cleanupError, error.message].filter(Boolean).join('; ');
      evidence.status = 'failed';
      process.exitCode = 1;
    });
  }
  evidence.fixtureEvents = events;
  evidence.fixtureArrivals = arrivals;
  evidence.remainingResources = process.getActiveResourcesInfo();
  await writeFile(path.join(evidenceDir, `${phase}.json`), JSON.stringify(evidence, null, 2));
  await writeFile(path.join(evidenceDir, `${phase}-driver.log`), driverOutput);
  if (process.platform === 'win32') await writeFile(path.join(evidenceDir, `${phase}-native.log`), nativeOutput);
  console.log(JSON.stringify(evidence, null, 2));
}
