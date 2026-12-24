import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createRunLoader,
  decide,
  latestAncestorRun,
  waitForGate,
  WATCHED_WORKFLOWS,
  withRetry,
} from './production-gate.mjs';

const run = (head_sha, run_number, conclusion = 'success', status = 'completed') => ({
  head_sha, run_number, conclusion, status, html_url: `https://example.test/${run_number}`,
});
const quiet = { sleep: async () => {}, log: () => {} };

test('uses the newest run on this commit or an ancestor and ignores later commits', () => {
  const runs = [run('later', 9, 'failure'), run('older', 6), run('parent', 8)];
  assert.equal(latestAncestorRun(runs, new Set(['head', 'parent', 'older'])).run_number, 8);
  assert.equal(latestAncestorRun(runs, new Set(['unrelated'])), null);
});

test('only success on every watched workflow passes', () => {
  assert.equal(decide({ a: run('x', 1), b: run('x', 1) }).verdict, 'pass');
  assert.equal(decide({ a: run('x', 1), b: run('x', 1, null, 'in_progress') }).verdict, 'wait');
  for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped']) {
    assert.deepEqual(decide({ a: run('x', 1), b: run('x', 1, conclusion) }), { verdict: 'fail', failed: ['b'] });
  }
  assert.deepEqual(decide({ a: null }), { verdict: 'fail', failed: ['a'] });
});

test('a docs-only commit cannot carry a failing earlier commit to production', async () => {
  const result = await waitForGate({
    ...quiet,
    workflows: ['api-safety.yml', 'landing-ci.yml'],
    ancestors: new Set(['docs', 'code']),
    loadRuns: async (name) => (name === 'api-safety.yml'
      ? [run('docs', 5), run('code', 4)]
      : [run('code', 4, 'failure'), run('old', 3)]),
  });
  assert.deepEqual(result, { verdict: 'fail', failed: ['landing-ci.yml'] });
});

test('waits for a running check, then passes', async () => {
  let calls = 0;
  const result = await waitForGate({
    ...quiet,
    workflows: ['landing-ci.yml'],
    ancestors: new Set(['head']),
    loadRuns: async () => {
      calls += 1;
      return [calls < 3 ? run('head', 1, null, 'in_progress') : run('head', 1)];
    },
  });
  assert.equal(result.verdict, 'pass');
  assert.equal(calls, 3);
});

test('a check that never finishes fails at the deadline', async () => {
  let clock = 0;
  const result = await waitForGate({
    ...quiet,
    sleep: async (ms) => { clock += ms; },
    now: () => clock,
    workflows: ['landing-ci.yml'],
    ancestors: new Set(['head']),
    loadRuns: async () => [run('head', 1, null, 'queued')],
  });
  assert.deepEqual(result, { verdict: 'fail', failed: ['landing-ci.yml'], timedOut: true });
});

test('a lookup is retried, and one that keeps failing throws', async () => {
  let calls = 0;
  const flaky = createRunLoader({
    repository: 'o/r',
    token: 'fake',
    fetchImpl: async () => {
      calls += 1;
      return calls < 3 ? { ok: false, status: 502 } : { ok: true, json: async () => ({ workflow_runs: [] }) };
    },
  });
  assert.deepEqual(await withRetry(flaky, quiet)('api-safety.yml'), []);
  const down = createRunLoader({ repository: 'o/r', token: 'fake', fetchImpl: async () => ({ ok: false, status: 502 }) });
  await assert.rejects(withRetry(down, quiet)('api-safety.yml'), /502/);
});

test('the gate runs on every main push and every watched workflow runs on main', async () => {
  const read = (name) => readFile(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');
  const gate = await read('production-gate.yml');
  assert.match(gate, /^ {2}push:\n {4}branches:\n {6}- main\n/m);
  assert.doesNotMatch(gate, /paths(-ignore)?:/);
  assert.match(gate, /^ {2}production-gate:$/m);
  for (const name of WATCHED_WORKFLOWS) {
    assert.match(await read(name), /^ {2}push:\n {4}branches:(\n {6}- main| \[main\])/m, name);
  }
});
