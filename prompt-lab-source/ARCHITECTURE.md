# Prompt Lab Architecture

## Overview

Prompt Lab has five user-facing runtime surfaces plus a public landing page:

- Chrome / Vivaldi extension: MV3 side panel build using the shared React workbench
- Desktop app: Tauri 2 wrapper using the shared React workbench
- Hosted web app: the shared React workbench at `https://promptlab.tools/app/`
- React mobile prototype: a separate touch-first React UI at `https://promptlab.tools/mobile/`
- Native iPhone/iPad app: a focused SwiftUI app for iOS/iPadOS 17+
- Public landing page: marketing and onboarding at `https://promptlab.tools/`

The extension, desktop, and hosted `/app/` shells share the React application in `prompt-lab-extension/src/`. The React mobile prototype has its own UI but imports selected shared provider utilities. The native app shares versioned JSON contracts, not React UI code. Production `promptlab.tools` routes are served by Vercel; GitHub Pages builds the generated `docs/` mirror but is not the production-domain host.

## Repo layout

- `prompt-lab-extension/`
  - Primary frontend package
  - Vite build for the extension panel
  - Vitest + RTL tests
  - Playwright extension smoke test
- `prompt-lab-extension/src/`
  - Shared React UI, hooks, utilities, provider logic, storage helpers
- `prompt-lab-extension/extension/`
  - MV3 assets such as `manifest.json`, `background.js`, icons, and options page files
- `prompt-lab-desktop/`
  - Tauri shell that loads `../prompt-lab-extension/src/main.jsx`
  - Desktop packaging config and native bundle settings
- `prompt-lab-web/`
  - Public web deploy package
  - `index.html` is the landing page served at `/`
  - `app/index.html` is the shared React app shell served at `/app/`
  - `mobile/` is the separate React mobile prototype served at `/mobile/`
  - `public/` holds static assets copied into the deployed site root
  - Vite config sets `VITE_WEB_MODE=true` to activate proxy fetch injection in the app shell
- `api/`
  - Vercel Edge Function CORS proxy at `api/proxy.js`
- `vercel.json`
  - Root Vercel build config for the hosted web deployment
- `.github/workflows/`
  - Web, extension, desktop, native, docs, dependency, API, and release workflows
- `../prompt-lab-ios/`
  - Native SwiftUI iPhone/iPad app, SwiftData models, Keychain storage, and XCTest suites
- `../contracts/promptlab-enhance-contract-v1.json`
  - Versioned React/native enhance contract fixture

## Runtime model

### Shared frontend

The main React workbench is written once and reused by the extension, desktop, and hosted `/app/` targets.

- `src/App.jsx` is the primary surface
- `src/hooks/` manages editor, library, eval run, and test case state
- `src/lib/` contains utilities, provider modules, platform adapters, and the PII engine

### Extension path

The extension uses MV3 primitives:

- `chrome.storage.local` for provider settings and extension state
- `background.js` as the network boundary for provider API calls
  - `MODEL_REQUEST` messages carry a `requestId`; the worker keeps an
    `AbortController` per in-flight request and a `MODEL_ABORT` message aborts
    the underlying provider fetch, so a UI cancel terminates the real request
- `options.html` / `options.js` for provider configuration
- `panel.html` as the side panel entry point

### Desktop path

The desktop app uses Tauri plus local browser storage:

- `prompt-lab-desktop/index.html` imports `../prompt-lab-extension/src/main.jsx`
- `src/lib/desktopApi.js` stores provider settings in localStorage under `pl2-provider-settings`;
  in the desktop app the API keys go to the system keychain instead (`src/lib/providerKeyStore.js`)
- `src/lib/platform.js` switches behavior between extension and desktop flows
- Desktop settings are exposed through an in-app modal instead of the extension options page

### Web path

The hosted web deployment is split into a landing route and an app route:

- `prompt-lab-web/index.html` is the public landing page for `https://promptlab.tools/`
- `prompt-lab-web/app/index.html` loads `prompt-lab-web/app/main-web.jsx`, which mounts the shared `App` and `ErrorBoundary` and imports the shared styles; the route is currently served publicly at `https://promptlab.tools/app/`
- `prompt-lab-web/public/` provides shared static assets such as fonts and social images
- `src/lib/desktopApi.js` detects web mode via `VITE_WEB_MODE` and injects a proxy-aware fetch wrapper
- `src/lib/proxyFetch.js` reroutes provider API requests through `/api/proxy` to bypass CORS, forwarding the caller's `AbortSignal` so cancellation reaches the proxy transport
- `api/proxy.js` is a Vercel Edge Function that validates the target domain against an allowlist, injects the hosted Anthropic key only when needed, and forwards the request
- `vercel.json` rewrites `/app` and `/app/(.*)` to `/app/index.html`
- Hosted web currently defaults to Anthropic and can use either the shared server key or a user-supplied Anthropic key
- Extension and desktop continue to expose the full provider list, including direct Ollama access

### React mobile prototype path

- `prompt-lab-web/mobile/MobileApp.jsx` is a separate touch-first UI, not the shared workbench
- `mobileProvider.js` imports shared Anthropic/provider helpers from the extension source
- Vite builds `mobile/index.html` as a third web entry and Vercel rewrites `/mobile` to it
- The prototype is a public evaluation surface, not an App Store or installed mobile release
- The phone web app is served at `https://promptlab.tools/mobile/`. `mobile.promptlab.tools` is retired: it has no DNS record or `vercel.json` rewrite, and it is not a trusted API origin or Clerk authorized party

### Native iPhone/iPad path

- `prompt-lab-ios/` is a universal SwiftUI app for iOS/iPadOS 17+
- It uses SwiftData for prompts, pads, and run history and Keychain for the Anthropic key
- It supports Anthropic only. Before a prompt is sent, the same sensitive-data spec as the extension (`prompt-lab-source/shared/pii-patterns.json`) redacts API keys, tokens, private keys, emails, phone numbers, card numbers, and the other built-in detectors, after the user confirms. It deliberately excludes A/B compare, composer chains, billing, telemetry, and other providers.
- `contracts/promptlab-enhance-contract-v1.json` is the compatibility boundary enforced by Vitest and XCTest
- M0 through M3 are implemented; TestFlight/App Store distribution remains blocked on owner-supplied release inputs

## Platform runtime model

| Platform | API path | Public backend? |
|----------|----------|-----------------|
| Extension | Service worker → provider | No |
| Desktop | Native fetch → provider | No |
| Hosted web app | Vercel Edge proxy → Anthropic | Yes (`api/proxy.js`) |
| React mobile prototype | Vercel Edge proxy → Anthropic | Yes (`api/proxy.js`) |
| Native iPhone/iPad | URLSession → Anthropic | No |
| Prompt Lab Server (proposed) | Server process → provider | No (self-hosted) |

The extension and desktop shells call provider APIs directly from the client with no intermediary. The hosted web app and React mobile prototype route Anthropic traffic through a Vercel Edge Function proxy to bypass browser CORS restrictions. The native app calls Anthropic directly with a Keychain-backed BYO key. Prompt Lab Server remains a proposal, not a shipped runtime.

## Providers

The extension and desktop call provider APIs directly. The web app relays
supported requests through `api/proxy.js` and accepts a personal API key.

| Provider | Default text model | Surfaces |
| --- | --- | --- |
| Anthropic | Claude Fable 5.2 | Extension, desktop, web, mobile prototype, native iPhone/iPad |
| OpenAI | GPT-6.2 Astra | Extension, desktop, web |
| Google Gemini | Gemini 4 Carbon | Extension, desktop, web |
| OpenRouter | Claude Fable 5.2 | Extension, desktop, web |
| Ollama | Select a model installed on the configured server | Extension, desktop |

Saved model choices take precedence. The hosted catalogue
(`prompt-lab-extension/src/lib/hostedModels.js`) lists models with budget pricing
and honors the provider-specific allowlists. The Anthropic route accepts
`api.anthropic.com` at `/v1/messages`. Its default allowlist includes
`claude-fable-5-2`, `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`,
`claude-haiku-4-5`, `claude-sonnet-4-6`, and `claude-opus-4-6`.
A provider without a shared key
requires a personal key. The catalogue request has no upstream inference call.
The relay rejects unsupported endpoints and models before inference. Existing
cycle, day, IP, count, token and input limits apply to shared-key requests.

A hosted client may send the `__plb_hosted_shared_key__` placeholder instead of
a real key; the proxy strips it and substitutes the server-side
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, or
`OPENROUTER_API_KEY`, so hosted usage does not require the visitor to hold a
provider key. User-supplied keys are never persisted server-side. The response
never includes those values.

The proxy enforces three of its own limits before any request reaches a
provider: a per-IP burst window (`HOSTED_BURST_LIMIT` per minute, all
requests), a daily shared-key cap per signed-in account
(`HOSTED_DEMO_DAILY_LIMIT`, or per address without a verified session), and a
service-wide daily shared-key budget (`HOSTED_GLOBAL_DAILY_LIMIT`). Callers
without a verified session also share one slice of that count and of the day's
dollars (`HOSTED_ANONYMOUS_SHARE_PERCENT`, 25 by default), so they cannot use up
what signed-in accounts rely on. Each 429
body carries a machine-readable `code` (`hosted_burst_limit`,
`hosted_demo_limit`, `hosted_global_limit`) with `limit` and an ISO `reset_at`.
`src/lib/providers.js` keeps those fields on the thrown error, and
`src/lib/errorTaxonomy.js` maps them to Prompt Lab-attributed recovery copy
that is never auto-retried: the daily caps offer Provider Settings to add a
key, and the burst window keeps Try Again. A 429 without a hosted `code` is a
provider rate limit; it keeps a manual Try Again but is not auto-retried either,
because an immediate retry lands in the same window and, on hosted Prompt Lab,
spends more of the caller's hosted quota.

Only the burst window counts every attempt. The daily demo cap and the global
budget move only after the request has passed body validation and the server
key is available, so a rejected request never spends a daily request. Every
response the proxy serves upstream carries `X-Hosted-Access` and, for
shared-key calls, `X-Demo-Limit`/`-Remaining`/`-Reset` and
`X-Global-Limit`/`-Remaining`/`-Reset`; the demo and global 429s carry the
window that tripped. `src/lib/proxyFetch.js` records these headers in
`src/lib/hostedQuota.js` (`pl2-hosted-quota` in localStorage; saving provider
settings clears it, since a personal key changes which windows apply), and
`HostedQuotaBadge.jsx` shows the remaining daily requests under the Create
actions and in Provider Settings. The badge is hidden for personal keys and
outside hosted web mode.

Shared-key spend is also metered in dollars, because the shared key draws on a
monthly API credit grant (`api/_lib/hostedBudget.js`). `HOSTED_CYCLE_BUDGET_USD`
caps shared-key spend per billing cycle, and `HOSTED_BUDGET_CYCLE_DAY` (UTC, 1
to 28) sets the day the cycle starts, matching the plan's billing date. Today's
pace is the cycle budget left before today divided by the days remaining, so
unspent days roll forward. `HOSTED_IP_DAILY_BUDGET_USD` optionally caps one
visitor IP's spend per UTC day. Each shared-key request reserves its worst case
(every body byte as an input token plus the full `max_tokens`) and settles to
the cost Anthropic reports in the stream's `message_start`/`message_delta` usage
or the JSON `usage`. A refused upstream request is released; a cancelled stream,
or one that ends without its closing `message_delta` usage, keeps its
reservation, so the meter only errs high. One Redis script checks all limits
and updates all counters and expiries atomically; a refused reservation writes
nothing. Settlement also adjusts all counters in one script. A lost store
response is not retried, because the transaction may already have applied.
Prices live in
`BUDGET_PRICING`; an allowed model without a price is refused. Shared-key bodies
are rebuilt from the fields the client sends with text content only, so cache
writes, server tools and media cannot ride on the shared key. A cycle or pace
refusal returns `hosted_budget_limit` with `scope` (`cycle` or `day`) and
`reset_at`; a pace refusal also sets `X-Global-Remaining: 0`. A per-caller spend
refusal returns `hosted_demo_limit` with `X-Demo-Remaining: 0`. In production
the shared key is refused when no cycle budget is configured or the store is
unavailable.

Verified owner accounts skip the proxy's per-IP burst and daily demo limits.
`api/_lib/hostedOwner.js` verifies the Clerk `__session` cookie (or outer Bearer
header) against the configured Clerk issuer's signing keys and then checks the
existing server-side owner user-ID allowlist. Email, client settings, and Pro
billing state cannot grant this exemption. It works while billing is disabled.
The service-wide shared-key daily budget, the cycle dollar ceiling (owner spend
is metered but skips the daily pace and per-caller spend cap), persistent usage
store, input/output ceilings, provider limits, and feature flags still apply to
owners. The shared-key output ceiling defaults to 8,192 tokens when
`HOSTED_MAX_TOKENS` is unset, stays inside the model ceiling, and yields to an
explicit `HOSTED_MAX_TOKENS`. A caller's own key may use the model's full output
budget. Missing, expired, forged, or unverifiable sessions retain the ordinary limits.

Provider-specific request behavior is routed through shared provider abstraction modules rather than being inlined in the app surface.

Transport verification contracts:

- The assembled extension still copies the standalone adapters in
  `prompt-lab-extension/extension/lib/`; they predate the descriptor-based shared
  adapters and differ in response metadata/error normalization. Cancellation is
  patched at that dispatch boundary to preserve its existing nonstreaming
  behavior. `packagedProviderCancellation.test.js` imports a fresh assembled
  artifact and runs the same five-provider abort contract against both adapters.
  Consolidating their other behavior requires explicit parity work.
- Shared streaming adapters require Anthropic `message_stop` or OpenAI-compatible
  `[DONE]` completion. Error events, malformed complete frames, and EOF without
  completion fail the attempt. Partial text remains available as an incomplete
  preview and failed history output; it is never committed as a successful
  enhancement or silently retried. User cancellation remains nonretryable.
- Protocol references: [Anthropic streaming](https://platform.claude.com/docs/en/build-with-claude/streaming),
  [OpenAI Chat Completions](https://platform.openai.com/docs/api-reference/chat/create),
  [OpenRouter streaming](https://openrouter.ai/docs/api_reference/streaming).

## Persistence

- Prompt library and app state use local browser persistence in the shared app
- Experiment and eval data use the experiment store layer
- Extension provider settings use `chrome.storage.local`
- Desktop provider settings use localStorage, except the API keys: those live in
  the system keychain (`src-tauri/src/provider_keys.rs`). Keys an older version
  left in localStorage are moved at start, and that copy is removed only after
  the keychain reads back the same values
- The desktop shell journals Library and Scratch state to IndexedDB (`prompt_lab_durable`,
  see below); localStorage stays the copy every reader uses
- The React mobile prototype stores its local workspace in browser storage
- The native app uses SwiftData and stores its provider key in Keychain

Persistence contracts (post 2026-08 behavioral-audit remediation):

- Desktop Library durability (`src/lib/libraryJournal.js`, Tauri only).
  WebView2 batches localStorage commits and can drop the pending batch at a
  clean window close. After every Library write (`saveJson`/`removeKey` and
  the deletion markers, coalesced per turn) the desktop shell snapshots
  `pl2-library`, `pl2-library-trash`, `pl2-collections`, `pl2-packs`,
  `pl2-loaded-packs` and every deletion/clear marker into one IndexedDB record
  committed with `durability: "strict"`, and bumps
  `pl2-library-journal-revision` after the data it covers. Before the first
  render a higher journal revision restores localStorage (deletion markers
  are only ever added). Equal revisions with different contents also restore
  the committed journal, because WebView2 can retain a revision while losing
  mirror data. Only a higher local revision rewrites the journal. A journal that
  fails or does not answer within 3 s never blocks startup. A write still in
  flight when the process ends can be lost and is not acknowledged. Desktop
  Library save callers wait for the strict transaction before showing Saved
  or a save receipt. A rejected or timed-out commit leaves a persistent error
  and the draft available; an identical retry keeps its staged ID and version.
  Completion from an older editing context cannot relink a newer draft.

- Desktop Scratch durability (`src/lib/scratchJournal.js`, Tauri only) uses
  the same strict transaction engine, with an independent `scratch` record and
  `pl2-scratch-journal-revision`. The whole note payload, schema marker and
  legacy note keys are recovered before the first render. Both Scratch views
  show Saving until the strict commit completes, retain edits on failure and
  offer retry. Failed startup recovery blocks editing until loading succeeds.
  Legacy keys are removed only after the replacement has a durable commit.
  A write interrupted before acknowledgement may roll back to the last
  committed snapshot. Library recovery never replaces Scratch state.

- Permanent Library deletion uses append-only `pl2-library-deleted:<id>` keys
  with value `1`; the marker contains no title or body. Clear Library appends a
  `pl2-library-clear:<counter>:<uuid>` key. A logical counter and deterministic
  UUID tie-break order concurrent clears without trusting wall-clock time.
  The marker's value is `{"at": <ISO time>, "ids": [...]}`: when the Clear
  happened and the ids (no titles or bodies) of the prompts and trash it
  removed; if that does not fit, the time alone. Only the desktop shell
  writes ids; the web app and the extension write `{"at"}`. After a
  reconciled desktop boot, markers past the newest 3 drop their ids (R-38). Older markers hold the ISO
  time or `1`. Only the desktop journal's failed-boot merge reads it, to tell
  rows saved after the Clear from rows a Local Storage rollback brought back:
  by id when the list is there (no device clock compare, R-34), otherwise by
  time.
  Live/trash records carry `metadata.libraryGeneration`; missing values mean
  the original generation. Readers, storage-event adoption, and delayed writes
  exclude deleted IDs and records from earlier clear generations.
- Deletion metadata is not compacted. Older clients can still write legacy
  arrays, but updated clients reject stale generations and scrub those arrays.
  Reload older tabs before editing after a clear; mixed-version clients cannot
  be made to honor a contract absent from their code. Explicit new imports are
  a separate operation from replaying an old replica. Workspace exports do not
  transfer one installation's permanent-deletion log to another installation.
- Workspace import prepares stable IDs before writes. Prompt deduplication maps
  runs and test cases to the surviving prompt; version references resolve only
  to a matching stored snapshot. Scratch links and imported result/golden run
  references follow the same ID maps. Missing source references are reported in
  import feedback and retained as unresolved notes/metadata rather than linked
  to an unrelated record. Conflicting IDs allocate new identities.
- An explicit backup import joins the current clear generation and allocates a
  fresh ID for a permanently deleted prompt. Multi-store import is not atomic:
  failures retain the prepared file/IDs for **Retry import** in Settings, and
  completion is reported only after every write is acknowledged. Recovery is
  session-local; keep the tab open until it completes.
- Experiment-store writes reject on fallback storage failure. A session-local
  recovery queue retains the normalized record and its ID; retrying only repeats
  persistence, never provider execution. Same-record writes are serialized and
  newer edits supersede failed older writes. A visible retry notice and unload
  warning remain while records are unsaved; this queue does not survive tab close.
- Scratch migration keeps readable notes in memory when saving the upgrade fails.
  Unreadable storage is preserved and blocks editing until loading succeeds.
- Writes are acknowledged: Library saves and Notebook autosaves attempt the
  storage write first and only report success when it lands. Rejected writes
  (e.g. `QuotaExceededError`) surface a visible failure and keep the unsaved
  buffer recoverable.
- Notebook pads (`pl2-pads`) carry a revision counter. Writes re-read the stored
  payload and merge per pad (newest timestamp wins, except the pad being
  mutated), and a `storage`-event listener adopts other tabs' writes live, so
  concurrent tabs merge instead of last-writer-wins. Same-pad conflicts warn.

## Account sync

- Signed-in Library sync across web and desktop uses Supabase (Free tier) with
  Clerk as the third-party auth provider. It is on in production builds only when
  `VITE_PL_ACCOUNT_SYNC=on` and the Supabase URL and publishable key are set
  (`src/lib/sync/syncConfig.js`).
- Engine: `src/lib/sync/syncEngine.js` (pull, first-run merge, outbox push,
  conflict copies), run by `src/hooks/useAccountSync.js`. Server side:
  `supabase/migrations/` (row-level security, `sync_push`, conflict table) and
  `api/sync/` (Clerk webhook, desktop token bridge).
- Device state: shadow and cursor in `pl2-sync-state:<user>`, outbox in
  `pl2-sync-queue:<user>` (both localStorage, journaled with the Library on
  desktop). The first-sync safety snapshot is `pl2-sync-snapshot:<user>`
  (`src/lib/sync/syncBackup.js`); PR #400 moves it from localStorage to
  IndexedDB so it does not use the localStorage quota.
- The web app bundle must not ship the Supabase client unless sync is enabled
  (`tests/app-bundle-no-supabase.test.mjs`).
- Design and rollout: `docs/ACCOUNT_SYNC_DESIGN.md`; recovery:
  `docs/ACCOUNT_SYNC_BACKUP_RUNBOOK.md`.

## Safety layers

- Provider traffic is routed through controlled adapters
- PII detection and redaction use the shared `src/lib/piiEngine.js`
- The extension manifest keeps permissions narrow and host access explicit
- `api/_lib/allowedOrigins.js` is the single request-origin allow-list shared by
  `/api/proxy` and `/api/telemetry`. It admits the production web origin, the
  mobile web origin, `PROMPTLAB_WEB_ORIGIN` / `VITE_PROMPTLAB_WEB_ORIGIN`, the
  comma-separated `PROMPTLAB_PROXY_ALLOWED_ORIGINS` list (including exact
  `chrome-extension://<32 a-p>` ids), and localhost outside production. A
  request with a missing or unlisted origin is rejected with 403 and never
  receives an `Access-Control-Allow-Origin` header — the allowed origin is
  echoed explicitly and a wildcard is never emitted

## Testing

Current automated coverage includes:

- Vitest + React Testing Library for hooks, providers, schemas, storage, and utilities
- Playwright smoke coverage for the extension enhance flow
- CI workflows for extension verification and desktop build packaging
- Hosted web/mobile build and browser coverage
- Native XCTest unit/UI coverage on iPhone and iPad simulator families
- Cross-surface enhance-contract parity tests

## Sensitive preflight and request ownership

Shared Enhance (including mode-specific and supplied payloads) and Arena use
`useSensitivePreflight` with the existing `piiScanner` policy. Each warning owns
an immutable payload, its editor/variant context, and a private one-use dispatch
continuation. Run All queues warnings per variant. Send Anyway and Redact & Send
consume only the displayed ticket; cancellation, source edits, provider selection
changes, provider settings changes, and unmount revoke stale approval. Provider
credentials never enter tickets or run metadata. Test cases retain their existing
block-without-override policy. Native policy scope is unchanged.

Arena uses object lifetime tokens and an AbortController per attempt. Editing,
reloading, removing, or resetting a variant invalidates its attempt; recreating a
label cannot revive an older token. History uses the captured source and actual
sent input, including redaction. Enhance invalidates active work when its source
input, prompt identity, or mode changes and releases its synchronous dispatch guard.

The native `WorkbenchStore` captures input, prompt ID/title, and mode before task
suspension. Each attempt accumulates its own partial stream. Navigation and edits
cancel and invalidate ownership; late cancellation/error history retains the old
source, while only the current owner can update the editor or clear its task handle.

## Workspace import preview and acknowledged stages

Raw Library import normalizes its source once and prepares a read-only preview.
Exact full-body duplicates default to Skip; title/ID conflicts require an explicit
Keep both, Replace existing, or Skip incoming choice. Matching uses the canonical
Library normalization. Replace retains the target ID, creation date, restore
counter, and previous versions; incoming history is mapped to matching snapshots.
Skip on a different-body conflict excludes that source's incoming test cases and
runs. Exact-body Skip instead maps associated history to the surviving prompt.

Apply rereads the Library, deletion markers/generation, related records, and
workspace extras. A changed revision rebuilds the preview and requires renewed
confirmation. Cancel before writes has no import side effects. Successful storage
stages and individual history writes are acknowledged separately; retries retain
prepared IDs and skip completed stages. Closing a partially applied import retains
its pending operation in the tab and does not imply rollback. Scratch and pack
registry replacement are disclosed explicitly before Apply. Preview rows paginate
so large files do not mount an unbounded list of conflict controls.

### Follow-up source and independent prompt contract

- Follow-up generation captures an immutable source descriptor and attempt ID. The source selector distinguishes actual successful saved run output from enhanced instructions; missing source or generation model values remain Unknown. Source changes, cancellation, and unmount invalidate the attempt. The shared sensitive-data preflight reviews the exact outgoing payload.
- `metadata.followUpOrigin` stores optional source prompt/version/run/candidate references, source kind, generation time/provider/model, and redaction state. It excludes provider credentials and duplicate copies of source output. The provenance panel resolves the referenced output on demand and reports missing local sources explicitly.
- Use in editor clears the inherited update target and opens an independent draft with undo recovery. Save to Library uses acknowledged persistence and a per-suggestion receipt, so rejected writes can retry and successful double activation cannot duplicate the child. Neither operation changes the parent.
- Session drafts, Library saves, and workspace exports preserve optional provenance. Import remaps included source identities and retains absent/external references as unresolved metadata; coincidentally equal local IDs are not proof of external identity. Older entries without provenance remain valid.
- Add to Composer creates the existing editable block with its source metadata. It does not execute the separate Prompt Chains pipeline. Provenance is visible in Create, expanded Library records, and Composer blocks.
- Regression paths: `src/tests/followUpSuggestions.test.jsx`, `src/tests/followUpProvenance.test.js`, `src/tests/usePersistenceFlow.test.jsx`, and `e2e/follow-up-provenance.spec.js` in the extension project. Browser fixtures exercise actual saved output, storage rejection/retry, parent preservation, independent draft handoff, and reload at 400px and 1180px without paid-provider calls.

### Library compatibility and synchronization

Planned, not implemented: the [reconciled storage proposal](docs/account-library-sync.md) starts with a user-chosen iCloud Drive folder, then optional hosted storage. Both use one library identity, complete history/backups and the same command service for app and API. Browser storage remains current shipped behavior; no backend, migration or sync activation is introduced by the planning update.

[Library compatibility contract](docs/LIBRARY_COMPATIBILITY_CONTRACT.md) defines canonical navigation, shared search/sort behavior, local persistence, explicit export/import synchronization, field preservation across shells, and the separate runtime acceptance gates.
