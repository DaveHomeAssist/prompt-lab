// Q-058 / Q-059 boundary checks against the real migrations in local Postgres.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { asRole, createDb, rpcRunner, shimSql } from './helpers.mjs';

let db; let as; let call;
const U = 'user_Bytes1';
const V = 'user_Bytes2';
const prompt = (id, extra = {}) => ({ kind: 'prompt', item_id: id, base_version: 0, lamport: 1, payload: { state: 'active', entry: { id, title: id, ...extra } } });
const push = async (claims, changes, device = 'dev-1') => (await call(claims, 'select public.sync_push($1, $2::jsonb) as r', [device, JSON.stringify(changes)]))[0].r;
const rpc = (claims, sql, params) => call(claims, sql, params);

before(async () => {
  db = await createDb(); as = asRole(db); call = rpcRunner(db, as);
});
beforeEach(async () => {
  await db.exec('reset role');
  await db.exec('delete from public.sync_items; delete from public.sync_conflicts; delete from sync.rate; delete from sync.egress; delete from sync.accounts; delete from sync.erasures;');
});

test('Q-058: identifiers must be compact ASCII within octet limits', async () => {
  await assert.rejects(push(U, [prompt('bad id')]), /invalid item id/);
  await assert.rejects(push(U, [prompt('snowman-☃')]), /invalid item id/);
  await assert.rejects(push(U, [prompt('a'.repeat(201))]), /invalid item id/);
  await assert.rejects(push(U, [prompt('ok')], 'device id'), /invalid device id/);
  await assert.rejects(push(U, [prompt('ok')], `d${'x'.repeat(100)}`), /invalid device id/);
  assert.equal((await push(U, [prompt('ok.id:1')], 'dev-1')).at(0).status, 'applied');
});

test('Q-058: migration applies when existing rows still use legacy identifiers', async () => {
  const legacy = new PGlite();
  await legacy.exec(shimSql());
  const dir = new URL('../migrations/', import.meta.url);
  const files = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
  for (const file of files) {
    if (file === '20261228160000_sync_byte_limits_and_erasure.sql') break;
    await legacy.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  await legacy.query(
    `insert into public.sync_items (user_id, kind, item_id, payload, device_id)
     values ($1, 'prompt', $2, $3::jsonb, $4)`,
    ['user_Legacy1', 'Imported prompt 1', JSON.stringify({ state: 'active', entry: { id: 'Imported prompt 1', title: 'Legacy' } }), 'dev 1'],
  );
  await legacy.exec(readFileSync(new URL('20261228160000_sync_byte_limits_and_erasure.sql', dir), 'utf8'));
  const kept = (await legacy.query(`select item_id, device_id from public.sync_items where user_id = $1`, ['user_Legacy1'])).rows[0];
  assert.equal(kept.item_id, 'Imported prompt 1');
  assert.equal(kept.device_id, 'dev 1');
  await legacy.query(`update public.sync_items set version = 2 where user_id = $1`, ['user_Legacy1']);
  await assert.rejects(
    legacy.query(
      `insert into public.sync_items (user_id, kind, item_id, payload, device_id)
       values ($1, 'prompt', $2, $3::jsonb, $4)`,
      ['user_Legacy1', 'bad id', JSON.stringify({ state: 'active' }), 'dev-1'],
    ),
    /invalid item id/,
  );
  await legacy.close();
});

test('Q-058: storage accounting includes identifier and row overhead', async () => {
  await push(U, [prompt('acct')]);
  const [{ s }] = await rpc(U, 'select public.sync_status() as s');
  const payload = Number((await db.query(`select octet_length(payload::text)::bigint as n from public.sync_items where user_id = $1`, [U])).rows[0].n);
  assert.ok(s.bytes > payload, `stored ${s.bytes} should exceed payload ${payload}`);
  const [{ n }] = (await db.query(`select sync.user_stored_bytes($1) as n`, [U])).rows;
  assert.equal(Number(n), s.bytes);
});

test('Q-058: sync_fetch rejects oversized or malformed keys before recordset expansion', async () => {
  await push(U, [prompt('a')]);
  await assert.rejects(rpc(U, 'select * from public.sync_fetch($1::jsonb)', [JSON.stringify([{ kind: 'prompt', item_id: 'a', extra: 'nope' }])]), /invalid fetch key/);
  await assert.rejects(rpc(U, 'select * from public.sync_fetch($1::jsonb)', [JSON.stringify([{ kind: 'prompt', item_id: '' }])]), /invalid fetch key/);
  await assert.rejects(rpc(U, 'select * from public.sync_fetch($1::jsonb)', [JSON.stringify([{ kind: 'prompt', item_id: 'a'.repeat(201) }])]), /invalid fetch key/);
  const legacyFetch = await rpc(U, 'select * from public.sync_fetch($1::jsonb)', [JSON.stringify([{ kind: 'prompt', item_id: 'bad id' }])]);
  assert.equal(legacyFetch.length, 0);
  await db.query(`update sync.settings set value = '40' where key = 'max_request_bytes'`);
  const bulky = Array.from({ length: 8 }, (_, i) => ({ kind: 'prompt', item_id: `item-${i}` }));
  await assert.rejects(rpc(U, 'select * from public.sync_fetch($1::jsonb)', [JSON.stringify(bulky)]), /request too large/);
  await db.query(`update sync.settings set value = '2097152' where key = 'max_request_bytes'`);
  const fetched = await rpc(U, 'select * from public.sync_fetch($1::jsonb)', [JSON.stringify([{ kind: 'prompt', item_id: 'a' }])]);
  assert.equal(fetched[0].item_id, 'a');
});

test('Q-058: manifest pages and charges projected JSON bytes', async () => {
  await db.query(`update sync.settings set value = '100000' where key in ('push_per_minute', 'pull_per_minute')`);
  for (let i = 0; i < 3; i += 1) await push(U, [prompt(`m${i}`)]);
  const page = await rpc(U, 'select * from public.sync_manifest(null, null, 2)');
  assert.equal(page.length, 2);
  assert.equal(page.at(-1).page_truncated, true);
  const rest = await rpc(U, 'select * from public.sync_manifest($1, $2, 2)', [page.at(-1).kind, page.at(-1).item_id]);
  assert.ok(rest.length >= 1);
  assert.equal(rest.at(-1).page_truncated, false);
});

test('Q-059: erasure records a generation, blocks stale pushes, and re-enable restores sync', async () => {
  await push(U, [prompt('keep')]);
  const erased = (await rpc(U, 'select public.sync_delete_my_data() as r'))[0].r;
  assert.equal(erased.items, 1);
  assert.equal(erased.erasure_generation, 1);
  const status = (await rpc(U, 'select public.sync_status() as s'))[0].s;
  assert.equal(status.erasure_active, true);
  assert.equal(status.erasure_generation, 1);
  await assert.rejects(push(U, [prompt('keep')]), /deleted/);
  await assert.rejects(rpc(U, 'select * from public.sync_pull(0, 10)'), /deleted/);
  const again = (await rpc(V, 'select public.sync_status() as s'))[0].s;
  assert.equal(again.erasure_active, false);
  const resumed = (await rpc(U, 'select public.sync_reenable() as r'))[0].r;
  assert.equal(resumed.erasure_active, false);
  assert.equal(resumed.erasure_generation, 2);
  assert.equal((await push(U, [prompt('keep')]))[0].status, 'applied');
});

test('Q-059: admin erasure tombstones the subject for the webhook path', async () => {
  await push(U, [prompt('gone')]);
  const result = (await as({ role: 'service_role' }, () => db.query('select public.sync_admin_delete_user($1) as r', [U]), 'service_role')).rows[0].r;
  assert.equal(result.items, 1);
  assert.ok(result.erasure_generation >= 1);
  await assert.rejects(push(U, [prompt('gone')]), /deleted/);
  await assert.rejects(rpc(U, 'select public.sync_reenable() as r'), /deleted/);
  const status = (await rpc(U, 'select public.sync_status() as s'))[0].s;
  assert.equal(status.account_deleted, true);
  assert.equal(status.erasure_active, true);
});
