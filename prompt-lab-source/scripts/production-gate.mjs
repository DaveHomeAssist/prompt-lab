#!/usr/bin/env node
// Decides whether a main commit may go live. Vercel Deployment Checks requires
// the `production-gate` job that runs this file (.github/workflows/production-gate.yml).
//
// Several workflows skip a push that does not touch their paths, so Vercel cannot
// require them directly: a check that never starts would hold a deploy forever.
// For each watched workflow this takes the newest main run that belongs to this
// commit or one of its ancestors. A docs-only commit therefore cannot carry an
// earlier commit past a check that is failing or still running.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const WATCHED_WORKFLOWS = [
  'api-safety.yml',
  'version-consistency.yml',
  'landing-ci.yml',
  'extension-ci.yml',
];

export function latestAncestorRun(runs, ancestors) {
  return runs
    .filter((run) => ancestors.has(run.head_sha))
    .sort((a, b) => b.run_number - a.run_number)[0] ?? null;
}

// 'wait' while anything is unfinished, 'fail' as soon as one run did not succeed.
// A workflow with no run on record fails, so a lookup problem cannot open the gate.
export function decide(selected) {
  const entries = Object.entries(selected);
  const failed = entries.filter(([, run]) => !run
    || (run.status === 'completed' && run.conclusion !== 'success'));
  if (failed.length) return { verdict: 'fail', failed: failed.map(([name]) => name) };
  const pending = entries.filter(([, run]) => run.status !== 'completed');
  if (pending.length) return { verdict: 'wait', pending: pending.map(([name]) => name) };
  return { verdict: 'pass' };
}

export async function waitForGate({
  loadRuns,
  ancestors,
  workflows = WATCHED_WORKFLOWS,
  sleep = (ms) => new Promise((done) => { setTimeout(done, ms); }),
  now = Date.now,
  settleMs = 60_000,
  pollMs = 30_000,
  timeoutMs = 60 * 60_000,
  log = console.log,
}) {
  const deadline = now() + timeoutMs;
  // GitHub creates the runs for one push a few seconds apart. Without this wait,
  // the previous push's green run could be read before the new run exists.
  await sleep(settleMs);
  for (;;) {
    const selected = {};
    for (const workflow of workflows) {
      selected[workflow] = latestAncestorRun(await loadRuns(workflow), ancestors);
    }
    const result = decide(selected);
    if (result.verdict !== 'wait') {
      for (const [name, run] of Object.entries(selected)) {
        log(`${name}: ${run ? `${run.conclusion ?? run.status} on ${run.head_sha.slice(0, 8)} ${run.html_url}` : 'no run found'}`);
      }
      return result;
    }
    if (now() >= deadline) return { verdict: 'fail', failed: result.pending, timedOut: true };
    log(`Waiting for ${result.pending.join(', ')}`);
    await sleep(pollMs);
  }
}

export function createRunLoader({ repository, token, fetchImpl = fetch }) {
  return async (workflow) => {
    const url = `https://api.github.com/repos/${repository}/actions/workflows/${workflow}/runs?branch=main&event=push&per_page=50`;
    const response = await fetchImpl(url, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${workflow}`);
    return (await response.json()).workflow_runs;
  };
}

// One failed lookup should not hold a good deploy, so retry before giving up.
export function withRetry(load, { attempts = 4, delayMs = 10_000, sleep = (ms) => new Promise((done) => { setTimeout(done, ms); }) } = {}) {
  return async (workflow) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await load(workflow);
      } catch (error) {
        if (attempt >= attempts) throw error;
        await sleep(delayMs);
      }
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_TOKEN } = process.env;
  if (!GITHUB_REPOSITORY || !GITHUB_SHA || !GITHUB_TOKEN) {
    throw new Error('GITHUB_REPOSITORY, GITHUB_SHA and GITHUB_TOKEN are required');
  }
  const ancestors = new Set(
    execFileSync('git', ['rev-list', GITHUB_SHA], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim().split('\n'),
  );
  const result = await waitForGate({
    loadRuns: withRetry(createRunLoader({ repository: GITHUB_REPOSITORY, token: GITHUB_TOKEN })),
    ancestors,
  });
  if (result.verdict === 'pass') {
    console.log('Production gate passed.');
  } else {
    console.error(`Production gate ${result.timedOut ? 'timed out on' : 'failed on'}: ${result.failed.join(', ')}`);
    process.exitCode = 1;
  }
}
