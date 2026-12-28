// Talks to the account-sync RPCs through Supabase's REST endpoint with plain
// fetch (no new runtime dependency). The Clerk session token is the bearer;
// Supabase verifies it through Clerk third-party auth and RLS keys rows on its
// `sub`. Only the publishable key ships in the client.
import { SyncHttpError, isMissingRpc, pageMayContinue } from './syncEngine.js';

export function createSupabaseTransport({ url, publishableKey, getToken, fetchImpl = (...args) => fetch(...args) }) {
  async function request(path, { method = 'POST', body } = {}) {
    const token = await getToken();
    if (!token) throw new SyncHttpError(401, 'Not signed in.');
    let response;
    try {
      response = await fetchImpl(`${url}/rest/v1/${path}`, {
        method,
        headers: { apikey: publishableKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw Object.assign(new Error('Network unavailable.'), { status: 0, cause: error });
    }
    // Refusals arrive as HTTP status codes either way: PostgREST maps raised
    // PTnnn errors (not signed in, paused, too many) to nnn, and the RPCs set
    // response.status for refusals they return as data (R-08), with the message
    // in the JSON body. Only that short server message is surfaced.
    if (!response.ok) {
      let payload = {};
      try { payload = await response.json(); } catch { /* no body */ }
      const message = typeof payload?.error === 'string' ? payload.error : typeof payload?.message === 'string' ? payload.message : undefined;
      throw new SyncHttpError(response.status, message ? String(message).slice(0, 200) : undefined, payload?.code);
    }
    return response.status === 204 ? null : response.json();
  }
  return {
    pull: (cursor, limit) => request('rpc/sync_pull', { body: { p_cursor: cursor, p_limit: limit } }),
    push: (deviceId, changes) => request('rpc/sync_push', { body: { p_device_id: deviceId, p_changes: changes } }),
    fetchItems: (keys) => request('rpc/sync_fetch', { body: { p_keys: keys } }),
    manifest: async () => {
      const rows = [];
      let afterKind = null;
      let afterId = null;
      for (;;) {
        let page;
        try {
          page = await request('rpc/sync_manifest', {
            body: { p_after_kind: afterKind, p_after_id: afterId, p_limit: 500 },
          });
        } catch (error) {
          // Production still exposes the zero-arg sync_manifest() until the
          // additive migration is applied. Fall back only on the first page.
          if (afterKind === null && afterId === null && isMissingRpc(error)) {
            const legacy = await request('rpc/sync_manifest', { body: {} });
            return Array.isArray(legacy) ? legacy : [];
          }
          throw error;
        }
        const list = Array.isArray(page) ? page : [];
        rows.push(...list);
        const last = list.at(-1);
        if (!last?.page_truncated && list.length < 500) return rows;
        if (!last) return rows;
        afterKind = last.kind;
        afterId = last.item_id;
      }
    },
    status: () => request('rpc/sync_status', { body: {} }),
    reenable: async () => {
      try {
        return await request('rpc/sync_reenable', { body: {} });
      } catch (error) {
        // Un-migrated production has no sync_reenable(); lift the local pause.
        if (isMissingRpc(error)) return { erasure_active: false, legacy: true };
        throw error;
      }
    },
    // Tables are not readable directly (no SELECT grant); conflicts come from an RPC
    // with the same rate limit, kill switch and download budget as every read.
    listConflicts: () => request('rpc/sync_list_conflicts', { body: { p_limit: 100 } }),
    deleteMyData: () => request('rpc/sync_delete_my_data', { body: {} }),
  };
}

export const SYNCED_LIBRARY_EXPORT_FILENAME = 'prompt-lab-synced-library.json';

/** "Export my data": every synced row, including tombstones, as plain JSON. */
export async function exportAccountData(transport) {
  const items = [];
  let cursor = 0;
  for (;;) {
    const page = await transport.pull(cursor, 1000);
    items.push(...page);
    if (!pageMayContinue(page, 1000)) break;
    cursor = Math.max(...page.map((row) => Number(row.change_seq)));
  }
  return { format: 'prompt-lab-account-export', version: 1, exportedAt: new Date().toISOString(), items, conflicts: await transport.listConflicts() };
}

/** Download an account export. The file is the signed-in account's rows only. */
export function downloadAccountExport(data, {
  createUrl = URL.createObjectURL,
  click = (anchor) => anchor.click(),
  revoke = URL.revokeObjectURL,
  filename = SYNCED_LIBRARY_EXPORT_FILENAME,
} = {}) {
  const json = JSON.stringify(data, null, 2);
  const url = createUrl(new Blob([json], { type: 'application/json' }));
  const anchor = globalThis.document
    ? Object.assign(globalThis.document.createElement('a'), { href: url, download: filename })
    : { href: url, download: filename };
  click(anchor);
  setTimeout(() => revoke(url), 0);
  return json;
}
