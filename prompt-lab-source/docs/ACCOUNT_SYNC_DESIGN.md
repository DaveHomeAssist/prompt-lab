# Account sync design (hosted, Supabase + Clerk)

Status, checked December 26, 2026:

| Where | Account sync |
| --- | --- |
| Code default (`VITE_PL_ACCOUNT_SYNC` unset) | Off |
| Hosted web app, production | On since December 16, 2026, 5:50 AM ET |
| Released extension and desktop builds | Off |

Evidence for production: commit [`49881497`](https://github.com/DaveHomeAssist/prompt-lab/commit/49881497) records the activation, and on December 26 the live `/app/` policy listed the sync project's Supabase host in `connect-src`, which the build adds only when the flag is on. Two server pieces are not configured there: `/api/sync/clerk-webhook` and `/api/sync/desktop-token` both answer 503, so account deletion does not erase synced rows yet (rollout step R7).

The November 27 checkpoint below, when production sync was still off, is history. "Flag off" in the tables below describes the code default when that work was built. The [rollout](#14-rollout) distinguishes merged work, the original database setup, and the remaining hosted acceptance checks.

Request: Dave, relayed 6:09 AM ET: real sync for every user. That is, every promptlab.tools user signs in on web, the extension and desktop, their Library follows them across devices automatically, and clearing site data loses nothing.

Relation to [D-016](DECISIONS.md) and [account-library-sync.md](account-library-sync.md): D-016 sequenced an iCloud folder first and hosted storage second, with hosted mode opt-in. This request puts hosted sync first and on for every signed-in user. That is a change of direction only Dave can record. A draft decision is under [Decision record draft](#decision-record-draft) below. This design keeps the parts of that contract it can meet today and lists the parts it does not meet (runs, evals, Scratch, full history beyond what each entry already carries).

## 1. Storage decision

**Supabase Free (Postgres + PostgREST) with Clerk's native third-party auth integration.**

| Need | Why Supabase + Clerk fits |
| --- | --- |
| One identity everywhere | Clerk already signs users in on web. Supabase accepts Clerk session tokens directly (native third-party auth), so there is no second account system and no shared JWT secret. |
| Per-user isolation | Postgres row-level security keyed on the token's `sub` (the Clerk user id), forced on every table, plus SECURITY DEFINER functions that take the id only from the verified token. |
| Conflict handling | Row versions and a server-side transaction per push give per-item optimistic concurrency and a place to keep the losing copy. |
| Cost | $0. Free tier: 50,000 third-party MAU, matching Clerk Hobby's 50,000 monthly retained users. `get_cost` for a new project on Dave's free org: $0/month (read-only check, Oct 30). |
| No new client dependency for data | The client calls PostgREST with `fetch`. No supabase-js. |

Rejected for now:
- **iCloud folder (#248)**: macOS-only in practice, not per-user, cannot serve "every user" on web or Windows. See section 13.
- **JWT-template integration**: deprecated by Supabase since Apr 1 2025 because it shares the project JWT secret.
- **Supabase Auth as the identity**: it would split users from Clerk billing. Supabase Auth sign-ups and anonymous sign-ins must be turned off (rollout step R3) and the database rejects those tokens anyway.
- **Realtime**: not needed. Pull-on-trigger is enough and keeps us off the 200-connection Realtime cap.

## 2. Data model

Migration: [`supabase/migrations/20261101113124_account_sync.sql`](../supabase/migrations/20261101113124_account_sync.sql).

`public.sync_items`, one row per synced item, primary key `(user_id, kind, item_id)`:

| Column | Meaning |
| --- | --- |
| `user_id` | Clerk user id (`user_...`), from the verified token, never from the client |
| `kind`, `item_id` | `prompt:<entry id>` or `structure:main` |
| `payload` | `prompt`: `{ state: 'active' or 'trash', entry }`. `structure`: `{ collections, folders, loadedPacks }`. At most 256 KiB. |
| `deleted` | tombstone (payload is null) |
| `version` | server row version, +1 per accepted write |
| `lamport` | Lamport clock from the writing device (max seen + 1), capped at 2^53 |
| `device_id` | random per-browser-profile id (`pl2-sync-device-id`) |
| `change_seq` | global monotonic sequence; pull cursor position. Set by trigger, never by clients. |
| `write_xid` | writing transaction id, for the pull visibility guard |

Folders, collections and loaded packs sync as one `structure` record because the app validates the folder tree as a whole (unique ids, unique paths, acyclic parents).

`public.sync_conflicts` keeps the losing side of each conflict (payload, device, clock, winning version). Kept: the newest 5 per item, 200 per user and **2 MiB of payload per user**; older copies are evicted first. Conflict bytes also count against the 10 MiB per-user quota (re-review R-01).

`sync.settings` holds the kill switch, accepted issuer, quotas, rate limits and download budgets. `sync.rate` holds per-user, per-minute call counters. `sync.egress` holds per-user and project-wide daily download counters. None is reachable from the Data API.

Reuse of the existing storage layer:
- Reads and writes the same `pl2-library`, `pl2-library-trash`, `pl2-collections`, `pl2-collection-folders` and `pl2-loaded-packs` keys.
- Applies remote deletions with the existing append-only deletion markers, so the open Library hides them through its normal path. Local deletion markers are authoritative: a remote live copy of a permanently deleted prompt is answered with a tombstone, not resurrected.
- Strips and re-stamps the device-local `libraryGeneration` (Clear Library) stamp.
- Engine writes call `notifyLocalWrite`, so the desktop IndexedDB journal records them like any other write.
- Every key the engine writes is announced with a synthetic `storage` event, so `usePromptLibrary` adopts it through its existing reconcile path and the #251 stale-write guard stays in force. A remote winner applied over a newer local copy gets `updatedAt` bumped by 1 ms so the reconcile keeps it.

Not synced in v1 (stated in the UI copy and the privacy note): runs and evaluations (separate IndexedDB store), Scratch pads, provider keys and settings, telemetry and billing state, artwork bytes not inside an entry.

## 3. Protocol

All calls are PostgREST RPCs with `apikey: <publishable key>` and `Authorization: Bearer <Clerk session token>`. Clients hold **no table privileges at all**, not even SELECT, so `GET /rest/v1/sync_items` is refused (re-review R-01b). Every read is one of the RPCs below, each rate limited, subject to the kill switch, capped at 2 MiB of payload per response and charged against a daily download budget.

| RPC | Purpose |
| --- | --- |
| `sync_pull(cursor, limit)` | rows with `change_seq > cursor`, oldest first, up to 1,000 rows or 2 MiB; a page cut by the byte cap marks its last row `page_truncated` and the client keeps paging |
| `sync_push(device_id, changes[])` | up to 200 changes and 2 MiB per call |
| `sync_manifest(after_kind, after_id, limit)` | `(kind, item_id, version, deleted, page_truncated)` for one page of rows, no payloads; the client pages until the last row is not truncated |
| `sync_fetch(keys[])` | full rows for up to 500 named items, up to 2 MiB; the client asks again for the rest |
| `sync_list_conflicts(limit)` | the caller's unresolved conflict copies, newest first, up to 200 rows or 2 MiB |
| `sync_status()` | usage (including conflict bytes and today's download bytes), limits, kill-switch state; works while paused |
| `sync_delete_my_data()` | erase the caller's rows and conflict copies (limits and budgets stay; R-10) and record a durable erasure generation |
| `sync_reenable()` | explicit account-wide re-enable after a self-erase; advances the generation so devices may upload again |
| `sync_admin_delete_user(user_id)` | service role only, for the Clerk `user.deleted` webhook; writes the same erasure tombstone |

One sync cycle ([`syncEngine.js`](../prompt-lab-extension/src/lib/sync/syncEngine.js)):

1. Once a day, a manifest check: compare server versions with the local shadow, fetch only rows that are newer, and re-upload anything the server no longer has or has at an older version (for example after a restore from backup). This replaced the daily full re-pull (review F-06).
2. Capture: diff local items against the shadow (`{key: {version, hash}}`) and enqueue changed items. Missing prompts become tombstones.
3. Pull since the cursor and apply. Rows for items with a pending local edit are deferred until the push result.
4. Push the outbox in batches of 100.
5. Results: `applied`, `conflict_won` and `unchanged` update the shadow. `conflict_lost` applies the server copy, from the deferred pull or a `sync_fetch`.
6. If anything was pushed, pull again to advance the cursor past our own rows.

Cursor safety (review F-05): `sync_push` holds `pg_advisory_xact_lock` on the user until that transaction commits. `sync_pull` returns only the contiguous prefix of visible rows whose `write_xid` is below the snapshot horizon, and holds back every later row when an earlier one is not. A per-row filter let a higher `change_seq` from an older transaction advance the cursor past a lower `change_seq` while a third transaction sat between their xids.

## 4. Conflict rule

Per item, last writer wins, and the loser is always kept:
- A change applies if its `base_version` equals the stored version.
- Otherwise it is a conflict decided by `(lamport, device_id)`, higher wins. The losing payload goes to `sync_conflicts`.
- Identical content is `unchanged`, not a conflict.

Both devices converge on the winner (tested). Restoring a conflict copy is a normal edit. The restore UI is not built yet (section 12).

## 5. Offline queue

[`syncQueue.js`](../prompt-lab-extension/src/lib/sync/syncQueue.js), persisted in `pl2-sync-queue:<user>`:
- One entry per item; a newer local edit replaces the queued one but keeps the original `base_version`, so a concurrent remote edit is still detected.
- An entry is removed only when the server acknowledges that exact edit (matching Lamport value).
- Backoff on failure: `min(5 min, 2 s × 2^(n-1))` with ±20% jitter, for network, 5xx, 429 and paused (503) errors.
- Status mapping: 401/403 `auth`, 413/507 `quota`, 429 `throttled`, 503 `paused`, other 4xx `error`, network and 5xx `offline`.
- Prompts over 256 KiB stay local and are counted as `tooLarge` instead of blocking the batch.

Triggers ([`useAccountSync.js`](../prompt-lab-extension/src/hooks/useAccountSync.js)): local write (2 s debounce), focus, visibility, `online`, and a 5-minute poll while visible. A `navigator.locks` lock (`pl-sync`) keeps two tabs from syncing at once.

## 6. First sign-in on a device

1. Pull everything.
2. **Snapshot first** (review F-07): copy the raw Library keys to `pl2-sync-snapshot:<user>` in the IndexedDB backup store (`prompt_lab_sync_backup`; localStorage only where IndexedDB is missing). If the snapshot cannot be written, skip de-duplication entirely and upload duplicates instead of dropping anything.
3. Same id, same content: adopt the server version. Same id, different content: the newer `updatedAt` stays live, and the other copy is sent so the server keeps it in `sync_conflicts` (lamport `max seen + 1` to win, or 0 to lose).
4. Local-only prompts whose content matches an account prompt (same title, original, enhanced and collection, or the same starter-pack prompt) are removed locally, not uploaded. The removal uses one batch deletion marker whose key is recorded in the snapshot.
5. Other local-only prompts upload with `base_version` 0.
6. Collections, folders and loaded packs merge as a union. Folders whose id or path collides, or whose parent did not survive, are dropped from the merge.

Restore ([`syncBackup.js`](../prompt-lab-extension/src/lib/sync/syncBackup.js)) merges the snapshot back: missing prompts return, a snapshot copy wins only if it is newer, nothing current is removed, and the recorded dedupe marker is deleted. An early version replaced the Library wholesale. The e2e test caught that this tombstoned every prompt added since the snapshot, and it was fixed.

## 7. Sign-in per surface

### Web (`/app`)
Already on Clerk (`@clerk/clerk-react`). `App` passes `clerkUser` and `clerkGetToken` to `useAccountSync`. The flag adds the project Supabase origin, and only that, to `/app`'s meta CSP `connect-src` at build time. Nothing else in any CSP changes.

### Extension (MV3 side panel)
- [`extensionAccountAuth.js`](../prompt-lab-extension/src/extensionAccountAuth.js) uses `@clerk/chrome-extension` 3.1.102 with Sync Host `https://clerk.promptlab.tools`. The user signs in on promptlab.tools, and the extension reads that session.
- That file is injected into `panel.html` only by sync builds (`accountSyncExtensionEntry`), so normal builds do not bundle the SDK.
- Manifest, sync builds only (`patchExtensionManifest` in `assemble.js`): adds the `cookies` permission and host permissions `https://clerk.promptlab.tools/*` and `https://<ref>.supabase.co/*`. These raise a new Chrome permission warning, which needs a CWS listing and justification update (rollout R9).
- Token storage (re-review, low): the SDK's client token cache is `chrome.storage.session` (memory only, and by default readable only by trusted extension pages, not content scripts), passed as Clerk's `storageCache` option, instead of the SDK default `chrome.storage.local`. With Sync Host the token is re-read from the promptlab.tools cookie on load, so nothing is lost when the browser closes. See [`clerkSessionStorage.js`](../prompt-lab-extension/src/lib/sync/clerkSessionStorage.js).
- Side panel: Clerk documents Sync Host as not fully supported in side panels. Handling: the SDK's cookie listener (`__experimental_syncHostListener`) reloads when the promptlab.tools session changes; the panel re-checks the session whenever it becomes visible; if there is still no session it publishes `needsReopen`, so the UI can say "close and reopen the panel". This has not been tested in a real Chrome profile.
- The published extension id must be added to Clerk `allowed_origins` (Backend API, Dave) and, if the extension will call `/api`, to `PROMPTLAB_PROXY_ALLOWED_ORIGINS`, which `api/_lib/allowedOrigins.js` already supports.

### Desktop (Tauri)
- Browser sign-in with OAuth 2.0 authorization code + PKCE (S256) through a loopback listener on `127.0.0.1` (RFC 8252). The whole flow runs in Rust, `src-tauri/src/account_auth.rs` (re-review R-04):
  - `account_oauth_begin(clientId)` makes the verifier and state, opens the listener, and returns only the authorize URL. The webview opens it with the shell plugin.
  - `account_oauth_finish(timeoutSeconds)` waits for the redirect, exchanges the code in Rust, puts the refresh token in the OS keychain (`keyring`: macOS Keychain, Windows Credential Manager, Secret Service) and returns only `{access_token, expires_in}`.
  - `account_access_token(clientId)` refreshes from the keychain (rotating the stored token, one refresh at a time) and returns only a short-lived access token; a refused refresh deletes the stored token and returns null.
  - `account_sign_out()` deletes the keychain entry.
  - There is no command that reads the keychain, and the verifier, code and refresh token never reach JavaScript. JS side: [`desktopAuth.js`](../prompt-lab-extension/src/lib/sync/desktopAuth.js).
  - The app has a single window, `main`, and its only capability file grants core defaults, zoom and `shell:allow-open` to that window. No remote URL capability exists. Gating the new app commands per window through a Tauri app manifest was not done, because it cannot be build-verified on this box (no webkit2gtk); with the keychain read removed, the commands expose nothing beyond a short-lived access token.
- Loopback listener (re-review R-05): requests on any path other than `/callback`, or with a missing or wrong `state`, get 404 or 400 and are ignored; the listener keeps waiting until the real redirect or the timeout (30 to 900 s). `state` is compared in constant time. An `error=` redirect with the right state ends the sign-in as cancelled.
- Clerk OAuth access tokens are not Clerk session tokens, and Supabase's Clerk integration needs session tokens (with `role: authenticated`). So [`api/sync/desktop-token.js`](../api/sync/desktop-token.js) checks the access token with Clerk's Backend API (`POST /v1/oauth_applications/access_tokens/verify`, the call behind `@clerk/backend`'s `idPOAuthAccessToken.verify`) and returns a 5-minute Clerk sign-in ticket only if (re-review R-02):
  - `client_id` equals `PL_DESKTOP_OAUTH_CLIENT_ID`, so a token minted for any other OAuth app on the instance is refused;
  - its scopes include `PL_DESKTOP_OAUTH_SCOPES` (default `profile email`);
  - it is not revoked or expired, and `subject` is a Clerk user id.
  It is rate limited per IP (10 a minute) and per user (5 tickets per 10 minutes), through Vercel KV / Upstash REST when configured (failing closed with a retryable 503 if KV errors) and per-instance memory only when KV is not configured. Off (503) unless `PL_ACCOUNT_SYNC_DESKTOP=on`, `CLERK_SECRET_KEY` and `PL_DESKTOP_OAUTH_CLIENT_ID` are all set; CORS limited to Tauri origins.
- **Not built** (open, R-03): turning the ticket into a session inside the webview (clerk-js in non-browser mode, `standardBrowser: false`). Its client token must also stay in Rust, like the refresh token. This needs Clerk's Native API setting and a Clerk OAuth application for the desktop (Dave, R8) and a real desktop test. Whether Clerk matches a loopback redirect URI with a random port exactly or by prefix is also unverified (R-03).
- CSP and shell scope: `npm run tauri:build:sync` writes a `--config` overlay that adds `https://clerk.promptlab.tools` and the project Supabase origin to `connect-src` and allows the shell to open only `https://clerk.promptlab.tools/oauth/authorize?...` besides promptlab.tools. Normal `tauri build` is unchanged.

## 8. Authentication rules in the database (review F-02)

`sync.current_user_id()` returns null, which means "not signed in", unless every one of these holds:
- `role` is `authenticated`;
- `iss` equals `sync.settings.issuer` (`https://clerk.promptlab.tools`);
- `sts` is absent or `active` (Clerk pending sessions are refused);
- `is_anonymous` is absent or false;
- `sub` matches `^user_[A-Za-z0-9]{1,64}$` (Clerk ids; Supabase Auth uuids are refused).

## 9. Sign-out, account switch, delete and export

- **Sign-out** stops sync and keeps all local data. Queue, shadow and cursor stay scoped to that user id.
- **Different account on the same device:** `pl2-sync-owner` records the account the local Library was merged with. Another account gets status `owner-mismatch` and nothing is uploaded or merged. **Keep separate** records that decline (`pl2-sync-kept-separate`) and leaves both libraries as they are. Merge and start empty are not built.
- **Switching accounts mid-sync:** the engine checks the signed-in account and `pl2-sync-owner` before every request and after every download, so a late response is dropped instead of written. The owner is recorded before any of the account's rows. Browsers without Web Locks take turns inside the window (`withSyncLock`).
- **Delete my synced data:** `sync_delete_my_data()` erases the caller's rows and conflict copies, even while sync is paused; rate-limit counters, download budgets and the first-seen record stay (R-10), and the call itself is limited to 2 a minute and 10 a day. The same transaction records an erasure generation. For at least the token lifetime, other user RPCs are refused; after that, reads may resume so every device can adopt the generation, but pushes stay refused until `sync_reenable()`. The sync panel asks for confirmation, then suspends uploads on this device and calls that RPC with an empty body so only the signed-in user's rows are deleted. Local data stays. Other signed-in devices adopt the generation from `sync_status` and also stop uploading. A failed erase lifts the suspension. **Turn sync back on** calls `sync_reenable()`, then clears `lastManifestAt` so the next run reconciles the empty account and uploads the retained Library.
- **Account deletion** (review F-09): [`api/sync/clerk-webhook.js`](../api/sync/clerk-webhook.js) handles Clerk `user.deleted`. It verifies the Svix signature (HMAC-SHA256, 5-minute tolerance, constant-time compare) before parsing, then calls `sync_admin_delete_user` with the server-only secret key. Non-2xx responses make Clerk retry, and the delete is idempotent. Off (503) until its env vars exist.
  - Raw body (re-review R-07): the deployed Node entry point reads the raw request stream itself and verifies the HMAC over those exact bytes. If a runtime has already drained the stream it accepts only an unparsed Buffer or string body; a framework-parsed object is refused (400), never re-serialized. It also exports `config = { api: { bodyParser: false } }` for runtimes that honor it.
  - `sync_admin_delete_user` takes the same per-user advisory lock as `sync_push`, so a push in flight cannot land after the erase (re-review, low).
- **Export:** `exportAccountData()` (account rows plus conflict copies, as JSON) and the device snapshot file (`snapshotFileText`). **Export synced Library** downloads that account JSON. The snapshot-file button is not built.

## 10. Security summary

- Clients hold no table privileges (no SELECT either, re-review R-01b). Every read and write goes through SECURITY DEFINER functions owned by `sync_owner`, a non-superuser role without BYPASSRLS, with `search_path = ''`. Those functions are still subject to owner-only RLS. Clients cannot set `change_seq`, `version`, `lamport` or `write_xid` (review F-04).
- RLS is enabled and forced on both tables, and the only policies are owner-only policies for `sync_owner`. The guard test fails on any `using (true)` policy, any policy reaching a role other than `sync_owner`, any non-owner predicate, any table grant to `anon`, `authenticated` or `PUBLIC`, or any executable function beyond the eight client RPCs (review F-08, R-01b). Mutation check: an open SELECT policy plus an INSERT grant failed 9 tests.
- Quotas (review F-01), enforced in the push transaction, so the whole batch rolls back:

| Limit | Default |
| --- | --- |
| Rows per user, including tombstones | 10,000 |
| Live items per user | 5,000 |
| Payload bytes per user | 10 MiB |
| Bytes per push | 2 MiB |
| Bytes per item | 256 KiB |
| Conflict copies | 5 per item, 200 per user, 2 MiB of payload per user (oldest evicted); conflict bytes also count toward the 10 MiB |
| Whole-project size guard | refuses growth above 400 MiB (`PT507`), on item writes and conflict-only writes |
| Bytes per read response | 2 MiB (client pages) |
| Downloads per user | the smallest of 8 MiB, 4 MiB while the account is under 7 days old, and 3 × the user's stored bytes + 1 MiB, per UTC day (`PT429`; re-review 2, R-09) |
| Downloads, whole project | 150 MiB per UTC day, about 4.4 GiB per 30 days, under Free's 5 GB egress (`PT429`) |

  A batch that shrinks usage, for example deletes, is always allowed.
- Rate limits (review F-10, R-01b, R-08): per user per minute, 30 pushes, 12 reads (pull, manifest, fetch and list-conflicts share one counter; a 5-minute poll uses 1 to 3) and 12 status calls (`PT429`). Failing calls count too: each RPC takes the counter first and runs its work in an inner exception block, and a refusal after that point is returned as data (no rows or an `{error, code, status}` body, with `response.status` and `X-Sync-Error` / `X-Sync-Code` headers) so PostgREST commits the counter. Only the three guards (not signed in, paused, too many) still raise. Erasing synced data (2 a minute, 10 per UTC day) leaves every counter, the day's download count and the first-seen record in place (R-10); only account deletion clears them.
- Kill switch (review F-17, R-01b): `update sync.settings set value = 'off' where key = 'enabled'` pauses push and every read RPC for everyone immediately (`PT503`); clients back off and keep local data. Status and erasure still work.
- The project-wide download budget is a single counter row, so enough accounts together can use it up for everyone for the rest of the UTC day. That trades availability for staying inside Free's egress. Since re-review 2 (R-09) it takes about 19 established accounts or 37 new ones, each with a library big enough to earn the budget, instead of 5. `sync_status` reports `project_download_budget_low` once the project has used 70% of the day's budget; the operator check is `select bytes from sync.egress where user_id = '*'`. Clerk bot protection and email verification (R5) remain the main defence against scripted sign-ups.
- Secrets: only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` reach clients. `SUPABASE_SECRET_KEY` and `CLERK_WEBHOOK_SIGNING_SECRET` are server-only, Sensitive, production only.
- Not mitigated in code: sybil sign-ups beyond the project size guard (rely on Clerk bot protection and email verification, R5); revocation lag of about 60 s, because Clerk session tokens are short-lived and Supabase does not check revocation.

## 11. Free-tier capacity

Sources, fetched Oct 30 2026: [supabase.com/pricing](https://supabase.com/pricing), [clerk.com/pricing](https://clerk.com/pricing), [Supabase Clerk third-party auth](https://supabase.com/docs/guides/auth/third-party/clerk).

| Limit (Free / Hobby) | Value |
| --- | --- |
| Supabase database | 500 MB per project; read-only when exceeded |
| Supabase egress | 5 GB per month (plus 5 GB cached) |
| Supabase third-party MAU | 50,000 |
| Clerk Hobby retained users | 50,000 per app |
| Supabase pause | after 1 week of inactivity; 2 active free projects per org |
| Supabase backups | none on Free |

Estimates, from the payload format and this design's polling. These are not measurements.
- **Storage.** A typical prompt entry is 2 to 4 KB of JSON. Postgres row, TOAST and index overhead is about 1.5×. A 300-prompt user is therefore about 1 to 2 MB; a 100-prompt user about 0.3 to 0.6 MB. With the 400 MiB guard that is roughly 200 to 400 heavy users, or 700 to 1,300 typical users. The 10 MiB per-user cap means one account can never take more than about 2.5% of the database.
- **Egress per user per month**, 2 devices:
  - About 100 visible polls a day × about 0.5 KB × 2 devices × 30 days = about 3 MB.
  - Daily manifest: 300 rows × about 60 B × 2 × 30 = about 1 MB.
  - Changed rows from the other device: about 1 MB.
  - Total about 5 MB, which fits about 1,000 active users in 5 GB.
  - Each new device downloads the whole Library once (1 to 2 MB).
  - The daily full re-pull this replaced would have added about 60 MB per user per month at 1 MB × 2 devices (review F-06).
- **Download budgets** (R-01b, R-09) cap the worst case: at most 8 MiB per user per day (4 MiB for new accounts) and 150 MiB per day for the project, about 4.4 GiB per 30 days, so a scripted client cannot push the project past Free's 5 GB egress. The budget counts payload bytes plus a fixed 128 B per row, not HTTP framing, so real egress is somewhat higher; the margin to 5 GB covers it at these numbers, but watch the Supabase usage page after launch.
- **Binding limits:** egress first (about 1,000 active syncing users), then database size. MAU (50,000) is not binding. Beyond that, Supabase Pro is $25 per month. That is a Dave decision, not assumed here.

## 12. Built, stubbed and not built

| Area | State |
| --- | --- |
| Schema, RLS, definer RPCs, quotas, rate limits, kill switch, issuer and claim checks | Built and tested locally |
| Sync engine: capture, pull, push, conflicts, tombstones, offline queue, manifest check, first run, snapshot, restore, owner guard, oversize | Built and tested (engine e2e against real SQL) |
| Web wiring (`useAccountSync` in `App`, `/app` CSP) | Built; flag off |
| Extension Clerk Sync Host bootstrap, manifest additions, side-panel handling | Built; flag off; not run in Chrome |
| Desktop PKCE and token exchange in Rust, loopback state/path checks, keychain, token bridge with client_id/scope checks and rate limit, CSP overlay | Built; Rust module logic compiled and tested standalone with the same crates (the Tauri command wrappers and a full Tauri build need webkit2gtk, not on the build box) |
| Desktop ticket to Clerk session (clerk-js non-browser mode) | Not built |
| UI: status bar, sign-in prompt, "close and reopen the panel" hint, conflict copies with restore (the status bar keeps an "N conflict copies" link, counted on the device from sync results, until the list is opened; re-review 5), owner-mismatch block, sign-out keeping local data ([`AccountSync.jsx`](../prompt-lab-extension/src/AccountSync.jsx)) | Built; flag off |
| UI: Keep separate, delete-my-data (confirm, signed-in user only) and Export synced Library | Built; flag off. Merge, start empty and the snapshot-file button are not built |
| Runs, evals, Scratch, settings | Not synced |
| Telemetry of sync status counts | Not built |

## 13. PR #248 (iCloud folder library) ranking

**Recommendation: keep #248 as a draft and do not merge it. Fold its contracts and fixtures into this work. Close it once account sync ships, unless Dave still wants a folder export target.**

| | #248 iCloud folder | This work |
| --- | --- | --- |
| Serves every user (web, Windows, extension) | No: macOS desktop plus a paired local service | Yes |
| State | Draft, +47,765 / −911, 220 files, 100 commits, last commit Oct 29 7:58 PM ET; not activated | One local commit, flag off |
| Open blockers | Activation, two-device test, Windows fsync EPERM, iCloud propagation never observed | Provisioning and Dave's rollout steps; desktop session step; UI |
| Conflict model | Divergent commit heads | Per-item LWW with the loser kept |

Worth reusing from #248:
- the preservation contract and its tests (lossless fixture with more than 25 versions, unknown metadata, deletion markers), to extend sync to runs, evals and Scratch;
- the conflict-copy and commit-receipt vocabulary for the restore UI;
- the strict-durability IndexedDB outbox idea, if the localStorage queue proves too small;
- the pack and import fixtures for first-run de-duplication tests.

## 14. Rollout

### December 16, 2026 production activation

Sync was turned on for the hosted web app at 5:50 AM ET ([`49881497`](https://github.com/DaveHomeAssist/prompt-lab/commit/49881497)). Scheduled Production Smoke passed the next day with its specs kept local to the browser. Steps R7 (account deletion webhook), R8 (desktop), R9 (extension) and R10 (privacy and terms wording) were still open on December 26.

### November 27, 2026 checkpoint (before activation)

Production ran [`7d558b28`](https://github.com/DaveHomeAssist/prompt-lab/commit/7d558b289984fb21499e6c71f4389dbfcc71fa47), which contains the sync engine and database migrations, the [safe pull cursor](https://github.com/DaveHomeAssist/prompt-lab/commit/777cec92), the preflight and Library controls from [#334](https://github.com/DaveHomeAssist/prompt-lab/pull/334), and the outbox recovery changes from [#342](https://github.com/DaveHomeAssist/prompt-lab/pull/342). The Vercel production environment has Clerk sign-in settings. The Supabase sync settings and build flag are absent. The original project's API hostname did not resolve, and the connected Supabase account could not inspect the project. Its provider state, migration inventory, and contents need live verification.

The later production deployment at [`872ab199`](https://github.com/DaveHomeAssist/prompt-lab/commit/872ab1991ac97566b49d19d197e3fd7ef9b7673f) includes the large Library first-upload recovery from [#347](https://github.com/DaveHomeAssist/prompt-lab/pull/347) and the independently verified Clerk signup settings from [#348](https://github.com/DaveHomeAssist/prompt-lab/pull/348). Hosted activation and the signed-in restore still depend on access to the intended Supabase project.

### December 4, 2026 database checkpoint

The original project recorded the reviewed safe pull cursor migration as `20261204123128`. Its deployed function body matched the repository SQL. The earlier filename used version `20261117125000`. Before pushing migrations to another existing database, check its ledger for the earlier version and compare its function definition with the [reviewed SQL](../supabase/migrations/20261204123128_sync_pull_safe_prefix.sql). If that database already recorded the earlier version, reconcile its migration history through the Supabase CLI after verifying the match. Fresh databases use the recorded production version.

### Provider setup and release order

1. **R1.** Restore access to the original `promptlab-sync` project or select its replacement in the intended Supabase organization. The original project was created November 1, 2026 in `us-east-1` on Free (ref `djoboqvwuojhpqnubnpc`). Record the verified owner, region, and cost for the active project. Confirm its contents and migration history before using it.
2. **R2.** The base migration was applied to the original project on November 1. Use the [migration history readback](https://supabase.com/docs/reference/api/v1-list-migration-history) to compare recorded versions with `supabase/migrations`, including the [safe pull cursor SQL](../supabase/migrations/20261204123128_sync_pull_safe_prefix.sql). Reconcile any migration ledger drift against the actual schema before applying missing migrations in order. Verify forced RLS, client RPC grants, and that `sync` is outside the exposed schemas. Review provider advisors against the documented RPC design in section 10.
3. **R3.** Supabase Auth: turn off "Allow new users to sign up" and anonymous sign-ins. Leave Realtime off.
4. **R4.** Clerk: open "Connect with Supabase", which adds `role: authenticated` to session tokens. In Supabase, add the Clerk third-party provider with domain `clerk.promptlab.tools`. Production instance only. Do not use a JWT template.
5. **R5.** Confirm legacy bot sign-up protection and required sign-up email verification through the [Clerk Frontend API](https://clerk.com/docs/reference/frontend-api/2025-11-10/). The preflight reads the production instance without a secret key, including while Supabase is paused. If the instance switches to a different bot protection mode, verify that mode in the Clerk dashboard.
6. **R6.** Vercel env:
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public).
   - `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `CLERK_WEBHOOK_SIGNING_SECRET` (Sensitive, production only).
   - Keep `VITE_PL_ACCOUNT_SYNC` off in production through the preflight and isolated web acceptance. Set it as part of R12.
7. **R7.** In the [Clerk Webhooks dashboard](https://clerk.com/docs/guides/development/webhooks/overview), confirm the `https://promptlab.tools/api/sync/clerk-webhook` endpoint subscribes to `user.deleted`. Verify delivery to the isolated deployment and erasure from its test database with a disposable test account during isolated acceptance.
8. **R8.** Desktop: a Clerk OAuth application (public client, PKCE, loopback redirect), the Native API setting, then Vercel env `PL_DESKTOP_OAUTH_CLIENT_ID` (that app's client id) and `PL_ACCOUNT_SYNC_DESKTOP=on`, then build the session step. Optional: `PL_DESKTOP_OAUTH_SCOPES`.
9. **R9.** Extension: add the published extension id to Clerk `allowed_origins`; CWS permission justification for `cookies` and the new hosts; then a sync build.
10. **R10.** Approve the privacy and terms additions in [ACCOUNT_SYNC_PRIVACY_NOTE.md](ACCOUNT_SYNC_PRIVACY_NOTE.md); they are not on the live pages.
11. **R11.** Backups: set up the weekly export in [ACCOUNT_SYNC_BACKUP_RUNBOOK.md](ACCOUNT_SYNC_BACKUP_RUNBOOK.md).
12. **R12.** Enable web first after the provider, backup, and policy checks pass. Require the web acceptance below before enabling the extension or desktop. Record the launch policy separately from deployment. D-016 records optional hosted storage, and the draft for automatic sync on every sign-in still needs a recorded decision.

### Web acceptance

1. Run `npm run test:sync` on the candidate revision. With production sync off or unset, run `npm run sync:preflight` using a project-scoped `SUPABASE_ACCESS_TOKEN` with Migrations, Database, Auth Config, and Realtime Config read permissions. The preflight compares migration versions and reads the [auth settings](https://supabase.com/docs/reference/api/v1-get-auth-service-config), [Clerk issuer registration](https://supabase.com/docs/reference/api/v1-list-project-tpa-integrations), [Realtime settings](https://supabase.com/docs/reference/api/v1-get-realtime-config), and database catalogs. Exit code 1 means a check failed. Exit code 2 means a required read could not complete. Exit code 0 means the automated checks passed and the dashboard and signed-in checks still apply. Verify R1 through R7 directly, including the Clerk session role and webhook delivery. Repeat the backup and restore run against a scratch database with the same provider role and pooler configuration.
2. On an isolated web deployment with sync enabled, run `npm run sync:preflight -- --enabled` against that environment. Use disposable signed-in accounts and a synthetic Library with more than 500 prompts, collections, folders, profiles, and a trash entry. Verify the upload count and content hashes with the account export. Sign into an empty browser profile and compare the restored entries and structure with that export. Verify a second account has its own empty Library and cannot see the first one's prompts.
3. After production activation, repeat the signed-in restore with the owner's backed-up Library. Compare counts, IDs, and content hashes, confirm the import preview adds only missing entries, and retain the private backup through acceptance. Record production deployment revision, provider preflight and signed-in restore results. Verify the extension and desktop independently before their respective releases.

Rollback: kill switch (`enabled = off`) for an immediate server pause; unset `VITE_PL_ACCOUNT_SYNC` and redeploy to remove the client. Local data is never deleted by either.

## Decision record draft

Proposed `D-0xx`, for Dave to accept or edit: hosted account sync (Supabase Free + Clerk) ships first and runs automatically for signed-in users; the iCloud folder (D-016 phase A, #248) is deferred. Preservation gaps accepted for v1: runs, evals and Scratch are not synced; version history is whatever each entry carries.

## Tests

| Suite | Where | Covers |
| --- | --- | --- |
| RLS and protocol | `supabase/tests/account-sync.test.mjs` (PGlite) | isolation, anon denied, no-sub token, private conflict copies, LWW, unchanged, tombstones, limits, erase, pull |
| Security and review findings | `supabase/tests/security.test.mjs` (PGlite) | open-policy, table-grant and function-grant guards, definer ownership, direct-write and direct-select denial, issuer and claim rules, item, row, byte, request, conflict and project caps, the 364-copy / 86.8 MiB conflict case, conflict bytes in the quota, size guard on conflict-only writes, read kill switch, list-conflicts RPC, per-user and project download budgets, response byte cap, rate limits, PT codes, manifest and fetch, admin delete |
| Real Postgres 17 | `supabase/tests/concurrency.pg.test.mjs` (embedded-postgres) | 3 writers × 100 items with slow commits, no cursor skip; admin delete waits for an in-flight push; `pg_dump` / `psql` restore rehearsal per the runbook (skipped if `pg_dump` is not installed) |
| Engine end to end | `supabase/tests/sync-engine.e2e.test.mjs` | two devices, first-run merge, dedupe, snapshot and restore, edits, conflicts, delete, offline, fresh device, second user, owner mismatch, manifest repair, paused, quota, oversize, paging through byte-capped reads, export via RPC |
| Client units | `prompt-lab-extension/src/tests/accountSync.test.js` (vitest) | flag off by default, hash, backoff, queue, model, transport headers and list-conflicts RPC, desktop commands never handle secrets, page continuation, extension token cache in session storage, restore merge, status map, bridge |
| API and build | `tests/clerk-sync-webhook.test.mjs`, `tests/desktop-token-bridge.test.mjs`, `tests/account-sync-build.test.mjs` | signature verification, raw-body Node path, bridge client_id/scope/revocation checks and rate limits, CSP and manifest changes only with the flag |
| Rollout preflight | `scripts/sync-preflight.mjs` (`npm run sync:preflight`) | Read-only R2–R7 checks with separate flag modes. Reports failures and incomplete provider reads as nonzero, and identifies dashboard and signed-in checks that remain manual |
| Desktop Rust | `src-tauri/src/account_auth.rs` `#[cfg(test)]` (run standalone) | callback classification, listener ignores bad path/state and keeps waiting, timeout, PKCE vector (RFC 7636), code exchange keeps the refresh token in the store, refresh rotation and forget-on-refusal |

Run: `npm run test:sync` from `prompt-lab-source` (Node 22).

## 15. Review status

Fire Watch's first review (F-01 to F-17) covered the work before commit `e850e79`; its re-review (R-01 to R-07) covered `e850e79`; re-review 2 (R-08, R-09 and lows, in `/workspace/promptlab-review/REVIEW.md` under "Re-review 2 (36b08d6)") covered `36b08d6`. Re-review 3 (R-10 to R-15, same file, "Re-review 3") covered #277 as merged (`2a068ba`). Re-review 4 (R-16 to R-18 and lows, "Re-review 4 (PR #285)") covered #285 (`0be6552..53db584`). This table reflects the review-4 fix branch on top of `ecd6cab`. Earlier versions of this table marked F-10 and R-01b as fixed; re-review 2 showed both held only for well-behaved clients until R-08 and R-09 were fixed. The re-review 2 version then marked R-08, R-09, the #277 local-edit fix and byte-bounded batches as fixed; re-review 3 showed that erasure reset every limit (R-10), that a device losing a conflict re-pushed its losing edit (R-11) and that batches were sized smaller than the server counts them (R-12). Those rows now say what was wrong and when it was fixed.

| Finding | Status | Shown by |
| --- | --- | --- |
| F-01 per-user storage cap | Fixed | security: item, row, byte, request, conflict and project caps |
| F-02 any `authenticated` JWT becomes a user | Fixed in SQL; Supabase Auth sign-ups off is R3 (Dave) | security: F-02 claims test |
| F-03 extension and desktop sign-in undesigned | Built behind the flag; desktop session step open (R-03) | sections 7, 12 |
| F-04 direct table writes | Fixed | security: F-04 direct-write denial, grants guard |
| F-05 cursor skip under concurrent pushes | Fixed | concurrency.pg: F-05 |
| F-06 daily full re-pull egress | Fixed (manifest check) | e2e: daily manifest check |
| F-07 no backups on Free | Mitigated: device snapshots, weekly export runbook (rehearsed locally, R-06); export not set up (R11, Dave) | e2e snapshot tests; concurrency.pg: R-06 |
| F-08 no CI guard on RLS | Fixed: `npm run test:sync` runs in the `test-and-build` job of `extension-ci.yml` (Node 22) on every push that touches sync. The grants guard covered tables and functions but not sequences, so it missed R-13; it now checks every `sync*` sequence too | security: F-08, grants guard, R-13 |
| F-09 no deletion on Clerk account delete | Fixed; webhook endpoint setup is R7 (Dave) | clerk-sync-webhook tests |
| F-10 rate limiting | Fixed after re-review 3: before R-08 a failing call rolled its counter back, and before R-10 "Delete my synced data" cleared the counters, so push/delete/push was never limited | security: F-10, default pull limit, R-08 and R-10 tests |
| F-11 stale GitHub Pages claim | Not in this branch's scope | - |
| F-12 www does not redirect | Not in scope (Vercel setting, Dave) | - |
| F-13 mobile subdomain NXDOMAIN | Not in scope (DNS, Dave) | - |
| F-14 HSTS, CAA, DMARC | Not in scope (DNS / Vercel, Dave) | - |
| F-15 Vercel secrets not Sensitive | Not in scope (Vercel env, Dave); new sync secrets listed as Sensitive in R6 | - |
| F-16 extension id for `/api` | Documented; needs the published id (Dave) | section 7 |
| F-17 server-side kill switch | Fixed; now covers every read RPC | security: F-17, R-01b kill switch |
| R-01 conflict copies outside the quota | Fixed: 2 MiB per-user conflict cap with eviction, 5 per item, conflict bytes in the 10 MiB quota, size guard on every conflict write | security: R-01 (364 copies, 86.8 MiB attempted, at most 2 MiB kept), R-01 quota, R-01 size guard |
| R-01b direct SELECT, read limits, egress | Fixed after re-review 2 (was partly fixed in `36b08d6`): no SELECT grants, `sync_list_conflicts` RPC, read kill switch, 2 MiB response cap, reads 12 a minute that now also count failing reads (R-08), and per-user budgets that no longer let 5 accounts drain the project (R-09) | security: R-01b, R-08 and R-09 tests; e2e: paging; vitest: list-conflicts RPC |
| R-02 desktop-token accepts any OAuth token | Fixed: client_id and scope checks via Clerk's verify endpoint, revoked/expired refused, per-IP and per-user rate limit, 503 without `PL_DESKTOP_OAUTH_CLIENT_ID`; still off by default. Low (re-review 2): the limiter now fails closed (503, retryable) when KV is configured but errors, instead of falling back to per-instance memory | desktop-token-bridge: R-02 tests, KV-outage test |
| R-03 desktop session step, loopback redirect exact-match, real Chrome | Open, High for the desktop and extension launch (re-review 4; web-only sync is not blocked). Needs Dave's Clerk OAuth app and real devices. Fixed part (re-review 2): the sync-build desktop CSP now allows `https://promptlab.tools` in `connect-src`, so the webview can reach the desktop-token bridge | account-sync-build: desktop CSP includes the bridge origin |
| R-04 keychain commands reachable from the webview | Fixed for the token: refresh token held in Rust only, no keychain read command, webview gets short-lived access tokens. Still open (Low): no `AppManifest` in `build.rs` and no app-command entries in `capabilities/desktop.json`, so the commands are not restricted to the `main` window; needs a full Tauri build to verify, not possible on the build box | Rust: r04 tests; vitest: desktop commands never handle secrets |
| R-05 loopback takes the first callback | Fixed: wrong path or state ignored, keeps listening until timeout. Low (re-review 2) fixed: the timeout is checked on every loop iteration, and each connection gets at most 1 s to send its request head | Rust: r05 tests, r05_low flood and silent-connection tests |
| R-06 pg_dump rehearsal | Rehearsed locally: box `pg_dump` 17.11 against the embedded Postgres 17.10 server, restored into a fresh database; found and documented two restore steps (truncate `sync.settings`, set the sequence first). Not rehearsed against a real Supabase project. | concurrency.pg: R-06 |
| R-07 webhook raw body on Vercel | Fixed in code (raw stream read, parsed bodies refused); not run on Vercel itself | clerk-sync-webhook: R-07 tests |
| Low: account deletion without the per-user lock | Fixed | concurrency.pg: LOW admin delete waits |
| #277 Codex P1: in-flight run sends the next account's token | Fixed: each run's token getter is bound to its account and returns nothing after a switch or sign-out | vitest: useAccountSync account binding |
| #277 Codex P1: unqueued local edit overwritten by a newer remote row (manifest before capture, save during pull) | Fixed: local content is re-captured against the shadow right before any remote row is applied. The first version of this fix also re-captured after a lost conflict without settling the shadow, so the losing edit was queued again and pushed over the winner on the next sync (R-11, High); fixed in the review-3 branch | e2e: #277 P1 save during pull, manifest; R-11 tests |
| #277 Codex P1: customized starter copy dropped as a duplicate | Fixed: starter provenance must also match content | e2e: #277 P1 customized starter; vitest |
| #277 Codex P2: 100-item push over the 2 MiB request cap | Fixed in the review-3 branch. The #277 version measured `JSON.stringify` bytes while the server counts `jsonb::text` (a space after every `:` and `,`), so member-heavy batches still got 413 and showed "quota" (R-12) | e2e: #277 P2, R-12 tests; vitest: push batches |
| Migration failed on Supabase (`permission denied for schema sync`: `postgres` is not a superuser there) | Fixed: `sync_owner` gets CREATE on `sync` and `public` only for the migration, revoked at the end | concurrency.pg: non-superuser migration |
| Low: extension Clerk token in `chrome.storage.local` | Fixed: `chrome.storage.session` with trusted-contexts access, memory fallback | vitest: extension token cache |
| R-08 failing calls never rate limited (High) | Fixed, but bypassable until R-10 was fixed (erasure cleared the counter). The counter is taken first; the work runs in an inner exception block and refusals are returned as data with `response.status`, so the counter commits. Repeated failing pushes and reads get 429 | security: R-08 tests (mutation check: re-raising in the wrappers fails all four) |
| R-09 5 accounts drain the project download budget (Medium) | Fixed, but bypassable until R-10 was fixed (erasure cleared the day's download counter and the first-seen record, so each delete gave a fresh new-account budget). Per-user budget 8 MiB (was 32), new accounts 4 MiB for 7 days, both also capped at 3 × stored bytes + 1 MiB; `project_download_budget_low` in `sync_status` at 70% | security: R-09 tests; e2e: paging (a full second-device sync plus export still fits) |
| R-10 erasure resets rate limits, daily budget and first-seen record (High) | Fixed (migration `20261101125531_sync_review3.sql`, applied to promptlab-sync): `sync_delete_my_data` removes items and conflict copies only; counters expire with their window or day and only account deletion clears them. The delete call is limited to 2 a minute (works while paused) and 10 a UTC day, refusals counted | security: R-10 push/delete loop gets 429, budgets kept, delete limits |
| R-11 losing device re-pushes its losing edit (High) | Fixed: a `conflict_lost` result leaves a pending record (winning version, settled hash) until the winner's row is actually applied; the shadow moves only when it is. The device applies the winner and its edit lives only as the conflict copy. If fetching the winner fails, the record survives and the next sync fetches it first (#285 Codex P1: the first version moved the shadow before the fetch, so a failed fetch left the loser in place for good). An edit typed while the push was in flight is still kept and pushed; until R-16 was fixed that edit was based on the winner's version without having applied it, so it silently replaced the winner and no copy of the winner was kept | e2e: R-11 winner on both devices after the next syncs; R-11 in-flight edit kept; failed winner fetch retried |
| R-12 batch and item sizes measured differently from the server | Fixed: sizes are measured as `jsonb::text` would print them (64 KiB margin under 2 MiB per request, 1 KiB under 256 KiB per item). A 413 "request too large" splits the batch and retries; a single item still refused stays on the device as too large. Storage-quota 413s still show "quota" | e2e: R-12 member-heavy batches, R-12 single item, R-12 413 split |
| R-13 anon/authenticated privileges on `sync_conflicts_id_seq` | Fixed: same migration revokes all on every `sync*` sequence in `public` | security: R-13 |
| R-14 repo migration version differs from the live one | Fixed: the base migration file is now `20261101113124_account_sync.sql`, matching the version recorded on promptlab-sync, and the review-3 migration carries its live version, so `supabase db push` sees nothing to apply | `list_migrations` on promptlab-sync |
| R-15 Windows acceptance fallback too broad | Fixed: the reopen-from-Library fallback runs only on Windows. Before reopening it asserts that the Library row ids, the Library row of the source prompt and every `pl2-sync-*` key are unchanged by the restart, that the `pl2-sync-*` keys still equal the fixture launch 1 seeded (sync is off in CI), and that the saved run is still in IndexedDB (`prompt_lab_local` / `eval_runs`). After reopening it selects the saved run through React's change event and waits until the panel keeps "Saved run output" as the source; it never re-seeds the run: if the prompt does not list it, it reloads the editor's run list once, and a run missing from IndexedDB fails the step. The first CI run of #285 showed an option click there could be reset. The fallback fired once since these checks were added (NSIS run on `4d725ec`, #289) and failed its sync-key check: Local Storage had lost the seeded keys (see the Local Storage loss row below). It has not fired since. The sync keys are now also asserted on every relaunch on every platform (R-22), so they no longer depend on the fallback firing | desktop-build (Windows) acceptance (only when the fallback fires); R-22 per-launch assert |
| R-04 window gating (Low) | Still open, unchanged (see the R-04 row above); left for a branch that can run a full Tauri build | - |
| R-03 desktop ticket-to-session (High for the desktop and extension launch; web-only sync is not blocked) | Open: `desktopAuth.js` is still designed but not built, so desktop and extension sign-in cannot ship until it is; see the R-03 row above | - |
| R-16 losing device's next edit replaces the winner (Medium) | Fixed: while a lost record is pending, a newer local edit is based on the last version this device applied (the shadow), not the unseen winner, so the server sees a conflict again and keeps whichever side loses as a conflict copy | e2e: R-11/R-16 in-flight edit (winner kept live or as a copy), R-16 probe E1 (edit during the winner fetch), R-16 probe E2 (failed fetch, then offline edits); all fail on the previous code |
| R-17 pending lost record stuck after erasure (Low) | Fixed: the manifest check and the fetch-first step drop a lost record (and its shadow) when the account has no row for the item, so the prompt uploads again and the fetches stop (the fetch-first path needs one fetch to learn the row is gone; the manifest path needs none) | e2e: R-17 erased item re-uploads, R-17 manifest drops the record (no fetch) |
| R-18 U+0000 or a lone surrogate fails the whole push batch (Low) | Fixed: payloads read for sync replace U+0000 and lone surrogates with U+FFFD (the local copy is unchanged; no re-push loop) | e2e: R-18 |
| Re-review 4 Lows | Fixed: numbers are measured the way `jsonb::text` prints them (no exponent: `1e21`, `1e-7`). The Windows fallback no longer re-seeds a missing saved run: it fails if the run is gone from IndexedDB and only reloads the editor's run list once. Launch 1 seeds fixture `pl2-sync-*` keys so the intact check compares real data | e2e: number sizing against Postgres; desktop-build (Windows) acceptance |
| Desktop Local Storage loss drops sync state (found when the R-15 fallback first fired, NSIS run of #289) | Fixed for the desktop shell: WebView2 lost every write after launch 1, including the `pl2-sync-*` keys. A third strict IndexedDB journal record (`settings`, [`settingsJournal.js`](../prompt-lab-extension/src/lib/settingsJournal.js)) saves and restores the sync identity keys (`pl2-sync-device-id`, `pl2-sync-owner`, conflict counters; not the pre-merge snapshot), the provider settings fields on an allowlist built from `providerRegistry` (provider, model fields, base URLs without credentials; every provider's `apiKeyField` and every other field are left out), the plan and entitlement fields of the cached billing state (`BILLING_ENTITLEMENT_FIELDS`; never the account email, name, Stripe ids or portal link; desktop does not re-check it with the server, see `billing-policy.md`), telemetry consent and redaction settings. Values that look like a token are withheld. The sync state and outbox are journaled with the Library instead (R-21). A journaled value replaces a live one only when the live key is missing or its write stamp is older | settingsJournal unit tests (R-19 to R-25); desktop-build Windows acceptance: per-launch sync and settings asserts and the Local Storage deletion relaunch (R-22) |
| R-19 settings journal secret stripping was a top-level denylist (Medium) | Fixed: provider settings are journaled from an allowlist built from `providerRegistry`, primitive values only. Nested objects, arrays, unknown fields and every `apiKeyField` are dropped, base URLs lose any `user:password@`, and a string that looks like a token (`sk-`, `sb_secret_`, `whsec_`, `ghp_`, JWTs and similar) is dropped. Live fields outside the allowlist (the API keys) are kept when a journaled value is restored | vitest: every provider's `apiKeyField` plus the 12 re-review 6 probe shapes never reach IndexedDB |
| R-20 a write after a failed boot read replaced the whole settings record (Medium) | Fixed: the commit merges per key inside the IndexedDB write transaction (the newer stamp wins; a key that is missing here and has no stamp keeps the journal's value), and removing a key that is already missing is stamped, so the journal records it | vitest: write after an unavailable boot keeps journaled keys; removal of a missing key is not resurrected (mutation check: a whole-record write fails) |
| R-21 sync state and Library restored from different commits (Medium) | Fixed: `pl2-sync-state:*` and `pl2-sync-queue:*` are journaled in the Library record, so they always restore with the Library they describe. A restored Library record without sync state removes the live state, so the engine re-merges safely from the account | vitest: lost Library commit, then Local Storage loss, restores a matching Library and shadow and the engine pushes no stale content or deletes; a control shows the mismatched pair pushes a delete |
| R-22 the sync-key fix was not proven natively (Low) | Fixed: after launch 1 seeds them, the fixture `pl2-sync-*` keys, provider, consent and billing are asserted on every relaunch on every platform, the settings journal boot is logged, and on Windows a final relaunch runs with WebView2's Local Storage folder removed; both journals must report `restore` and bring back the Library rows in order, the sync keys and the settings | desktop-build Windows acceptance (Local Storage deletion relaunch); every platform: per-launch asserts |
| R-23 to R-25 harness and journal Lows | Fixed: `focusForTyping` fails, naming the cover, when an overlay stays on top for 10 s (no silent focus fallback; an intercepted click is retried twice). A withheld value has its own marker and is skipped on restore instead of deleting the live key. A journaled removal beats a live value that has no stamp. The stamp write cannot throw into the caller on a full storage. Settings and scratch timeouts name their own journal | vitest: settingsJournal R-24, R-25, timeout label |
| R-26 billing cache comment (Low, doc accuracy) | Fixed: the journal comment and `billing-policy.md` now say that desktop never re-checks the cached entitlement with the server; the journal only restores the exact cached value (including `lastVerifiedAt`) and grants nothing new | - |
| Library journal write after a failed boot read replaced the whole record (pre-existing, found in re-review 6) | Fixed: until this device has read the Library record, a commit merges inside the write transaction ([`mergeLibraryEntries`](../prompt-lab-extension/src/lib/libraryJournal.js)). Keys only the journal has are kept, and deletion and Clear markers are kept. Prompts, trash, collections, folders and packs are merged per element: this device's copy wins unless the journal's is strictly newer. Collections, folders and packs this device removed while unreconciled stay removed; the removals are kept in `pl2-library-journal-removed` (not journaled) until a commit that leaves them out succeeds, so they also hold across a session whose commit failed (R-32, R-35). A prompt that ends up in both the Library and the trash goes where its newer move puts it (`deletedAt`/`updatedAt`), whichever side made the move; on a tie, this device's placement (R-31). When the journal brings a newer Clear Library, only this device's rows that no Clear newer than this device's generation removed join the newest generation: each marker lists the ids it cleared, and every intervening marker is checked, since each lists only the rows present at its own Clear (R-34, #303 Codex P2). No device clocks are compared. Markers without the list fall back to time: rows changed after the Clear (the marker's time; for older `1` markers, the journal's last commit before the session's first write, taken once per session so later commits cannot move it, #294 Codex P2). Either way, prompts saved after the loss stay visible and rows a rollback brought back stay hidden (#293 Codex P1, R-30). When the journal contributed anything, the record leaves out this device's sync state and outbox, so the next boot restores the merged Library and the engine re-merges safely (R-21). After a successful boot read, writes replace the record as before | vitest: libraryJournal write after an unavailable boot; #293 Codex P1; re-review 8 probes C1 (R-30), T1 (R-31), D2 (R-32) and re-review 9 probes C2, C3 (R-34), D3 (R-35) as tests, each failing without its fix; mergeLibraryEntries cases |
| R-27 provider allowlist trusted every `settingsKeys` entry but the API key (Low) | Fixed: each provider lists its secret fields explicitly (`secretFields`), and the journal allowlist is only the provider id, model fields and base URLs. A guard test fails if any `settingsKeys` entry is not a model field, a base URL or a listed secret field, or if an entry whose name looks secret is not listed | vitest: settingsJournal R-27 guard |
| R-28 every sync-state save rewrote the whole Library record (Low, latent until desktop sync) | Fixed: while `syncOnce` runs, its sync state and outbox saves are held back from the Library journal. The engine journals them right after a push that the account applied (R-33), and again when the sync ends, so a pushing sync makes two Library commits and an idle one makes one. Writes outside a sync are still saved as they happen. A crash leaves the journal at its last commit, which pairs the Library with its own sync state; after a crash during the follow-up pull, the next sync neither re-pushes nor makes a conflict copy of this device's own change (R-33) | vitest: libraryJournal R-28 (one commit per idle sync despite several state saves across turns; fails without the hold); raw write outside a sync saved; crash mid-push (Local Storage kept or lost) restores a matching Library and shadow and the next sync pushes only the new prompt, with no deletes; R-33 H-kept/H-lost × edit/delete |
| R-29 Library journaling of sync state depended on the settings journal's Storage patch (Low) | Fixed: the engine calls `notifyWrite` for its state and outbox keys itself at the end of each sync, so Library journaling no longer depends on the settings journal. The settings journal still passes on sync-key writes made outside a sync (for example the native acceptance fixture) | vitest: libraryJournal R-29 (Library journal alone; fails without the engine notify) |
| R-30 the Clear-generation re-stamp could undo a Clear Library (Medium) | Fixed: Clear markers record when the Clear happened, and the pre-boot merge re-stamps only rows changed after it (see the failed-boot row) | vitest: C1, legacy marker bound, legacy marker with two saves after a failed boot (#294 Codex P2) |
| R-31 the failed-boot merge could put a prompt in both the Library and the trash, or undo a trash move (Low) | Fixed: placement is decided after merging both keys, by the newer move (see the failed-boot row) | vitest: T1, newer move wins either way |
| R-32 collections and folders deleted after a failed boot came back (Low) | Fixed: the journal tracks structure entries this device removes while unreconciled and the merge leaves them out; entries only the journal has still come back after a total loss | vitest: D2, total-loss case |
| R-33 a crash after a successful push re-pushed and made self-conflict copies (Low) | Fixed: the engine journals its state and outbox right after a push the account applied, as well as at the end of the sync | vitest: H-kept/H-lost × edit/delete (no re-push, no conflict; each fails without the fix) |
| R-34 the Clear cutoff compared timestamps from any device's clock (Low, desktop only) | Fixed: Clear markers list the ids of the prompts and trash they cleared, and the pre-boot merge decides by id when the list is there; a cleared row stays hidden whatever its clock, and a row saved after the loss joins whatever its clock. Every Clear newer than this device's generation is checked, not only the newest (#303 Codex P2). Markers without the list (older ones, or when the list did not fit) keep the time rule | vitest: marker lists cleared ids; C2 (cleared row with a clock ahead stays hidden); C3 (row saved after the loss with a clock behind is visible); rollback across two Clears keeps rows the first removed hidden (#303 Codex P2); each fails without the fix |
| R-35 R-32 tombstones lasted one session (Low, desktop only) | Fixed: structure removals made while unreconciled are kept in localStorage (`pl2-library-journal-removed`) and dropped only after a journal commit that accounts for them succeeds | vitest: D3 (removal whose commit failed, then a second blind session; fails without the persisted tombstones, and if they are never dropped) |
| R-36 legal pages kept script-src 'unsafe-inline' (Info) | Fixed: `public/privacy.html`, `public/terms.html` and `public/privacy/index.html` have no inline scripts or handlers, so script-src drops 'unsafe-inline' (`docs/privacy.html` mirror updated). Terms PR #286 (held for Dave) also edits `terms.html` but not its CSP line, so only main's copy was changed; #286 merges with this change without a conflict and keeps the new CSP line | node: inline-script-csp-hashes R-36 cases |
| R-37 GTM Custom HTML tags would be blocked by the CSP (Info) | Checked, no change: the site does not load a GTM container. `google-analytics.js` loads only the GA4 Google tag `gtag/js?id=G-NDPSYQES8R`, on production hosts and after consent; no `GTM-` id or `gtm.js` in the repo or on the live `/`, `/app/`, `/privacy.html` and `/terms.html`. The live tag holds only GA4 and enhanced-measurement functions, no Custom HTML (`__html`). If a GTM container is added later, its Custom HTML tags need CSP review | - |
| R-38 Clear-marker id lists were never pruned (Low, desktop) | Fixed: only the desktop shell (`libraryJournalSupported()`'s test) writes ids; the web app and the extension write the time alone. After a boot read reconciles, the journal drops the ids from all but the newest 3 markers (`CLEAR_MARKER_IDS_KEPT`) and commits the trimmed markers. Why 3: ids matter only when a Local Storage rollback crosses a Clear and the next boot read also fails; WebView2 loses only its last unflushed writes, so a rollback across more than a few Clears is not expected, and an older marker still falls back to its time rule. Marker bytes are bounded by 3 Library-sized id lists plus a short entry per older Clear, in Local Storage and in every journal commit. A failed boot prunes nothing | vitest: web/extension marker has no ids; newest 3 keep ids after a reconciled boot and the journal matches, none pruned after a failed boot; 10 Clears of 1,000 prompts stay within the bound; each fails without the fix |
| R-39 redirect responses sent HSTS without includeSubDomains (Info) | Fixed: Vercel applies no `headers` rules to `redirects` (live: all 12 sent `max-age=63072000` only). `vercel.json` now has no redirects. `/privacy` and `/privatepolicy` rewrite to `/privacy.html` (canonical `/privacy.html`); `/privacy/` rewrites to the `public/privacy/index.html` refresh stub, because the policy's relative URLs (fonts, logo, nav) would resolve inside `/privacy/` (#307 Codex P2). `/pricing`, `/login`, `/signin`, `/sign-in`, `/signup`, `/sign-up`, `/settings` and `/account` rewrite to no-script refresh pages in `public/go/` (`noindex,follow`, canonical to the target, `default-src 'none'`); `/settings` and `/account` go straight to the app's hash routes `/app/#/settings` and `/app/#/account`. Query strings are no longer carried to the app. Checked live after the merge | node: vercel-headers R-39 (every former redirect path is a rewrite with HSTS includeSubDomains and its target), landingRouting |
| R-06 on a real Supabase project; R-07 on a real Vercel deploy | Not run (R-06 needs a scratch Supabase project; no Vercel deploy allowed) | - |
