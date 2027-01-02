# Prompt Lab 2-Week Cross-Agent Work Queue

> **One task list:** `DB | Agent Work Queue` in Dave's Notion is the task list for every agent, and its page holds the full rules. This file is this repo's claim lock and working copy of those rows. Claim here first by push, then set the matching row (Queue Key `prompt-lab/Q-001`) to agree. Every new task gets a row too. Close both in the same session, with the date, the result and a commit or PR link. If the two disagree, check git and the PR, then correct both. If you cannot write to Notion, update this file and say so in your report.

## How to Claim

Git-backed lock flow for Grok Bots, Codex, and Claude:

1. `git fetch origin && git pull --rebase origin main`
2. Pick the highest-priority `open` task whose dependencies are `done` (or reclaim a `claimed` task only if `lease_until` expired >15m and its branch/PR has no commits in 30m)
3. Update `status: claimed`, `claimed_by: <agent>:<host-or-bot>` (e.g. `grokbot:preamp`, `codex:mickey`, `claude:duncan`), `claimed_at`, and `lease_until` (+2h), commit `queue: claim Q-XXX (<agent>)`, push to `main` (on push conflict, `git pull --rebase` and pick the next `open` task; never force-push)
4. Execute on a feature branch, verify tests/CI, merge when green (Dave's Dec 15 rule: merges/deploys do not wait for approval), then mark `[x]` / `status: done` with verification proof in `notes:`
5. Park tasks requiring spending, destructive deletions, or external sends as `status: blocked`. Notion writes are allowed

## Baseline (Dec 21, 2026, `main` @ `a9f4a674`)

`#393` (`fix/next-up-highs-1215`), `#400` (`fix/sync-backup-out-of-localstorage`), `#401` (`fix/sync-first-run-conflict-count`), `#402` (`chore/audit-lows-1220`), `#403` (`docs/audit-version-drift-1220`), and `#404` (`fix/apikey-no-separator`) already landed on `main` on Dec 21, 2026.

## 2-Week Queue (Dec 21, 2026 – Jan 4, 2027)

### Phase 1 — Open Branch Triage & Storage/Progress Hygiene

- [x] **Q-001** — Fix unstable responsive smoke checks and land Enhance split pane (`#388`)
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-21T23:50:00-05:00`
  - `lease_until:` `2026-12-22T01:50:00-05:00`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/388`
  - `done_when:` `fix/enhance-split-native` is updated with latest `main`, the 4 failing responsive smoke checks are fixed without weakening tests, all CI checks pass, and `#388` merges to `main`.
  - `notes:` Merged to main at b02d6880 (all 14 CI checks green on 4bcc04a2; responsive smoke 9/9, desktop builds & package acceptance green).

- [x] **Q-002** — Verify or add explicit `QuotaExceededError` messaging in Draft recovery, Library autosave, and Scratch banners
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-22T01:25:00-05:00`
  - `lease_until:` `2026-12-22T03:25:00-05:00`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/406`
  - `done_when:` Confirm whether `#400` already propagates `QuotaExceededError` through `saveJson` (`storage.js`) and `desktopSessionSet` (`platform.js`) into `App.jsx` and `ScratchSidePanel.jsx`; if still swallowed as `false`, surface a clear storage-full recovery banner with unit tests and merge green.
  - `notes:` `#400` already notes quota via `storageHealth.js` (`isQuotaError` L6–13; `saveJson` L70–77; `desktopSessionSet` L294–297) and Draft/Library banners (`App.jsx` L1441, L1553). Scratch in-panel status was still generic. PR #406 shows wrapping storage-full recovery copy on Scratch save failure and Library `saveError`, and adds Vitest coverage (`storageHealth.test.js`, `App.storageQuotaBanners.test.jsx`, Scratch/desktop-smoke). Local: extension Vitest 202 files / 2238 passed; node --test 237 passed; extension + web builds pass.

- [x] **Q-003** — Refresh `project-progress/status.json` and `project-progress/index.html` for `main` (`a9f4a674`+)
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-22T02:02:00-05:00`
  - `lease_until:` `2026-12-22T04:02:00-05:00`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/407`
  - `done_when:` `project-progress/` is regenerated per `project-progress/README.md` (AGENTS.md Section 9) reflecting `#393`, `#400`–`#404`, and `Q-001`, with clean diff and green CI.
  - `notes:` Refreshed for `main` `fece676e` after `#388` and `#406`. Live Notion query: 168 unique rows, display fields unchanged (124 Done / 19 In progress / 25 Not started). Notion writes skipped under the Dec 20 hold. Snapshot `2026-12-22T07:04:47.000Z`; renderer `--check` passed (168 issues). Evidence now records `#393`, `#400`–`#404`, `#388`, and `#406`.

- [x] **Q-004** — Clean up stale root audit/report artifacts and audit draft `#248` for unique changes
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-22T02:02:00-05:00`
  - `lease_until:` `2026-12-22T04:02:00-05:00`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/407`
  - `done_when:` Any remaining stale root HTML/report artifacts from earlier audits are archived/removed cleanly, and a short audit note confirms whether draft `#248` (`codex/library-storage-candidate`, Oct 30) has any unmerged work worth keeping before closing.
  - `notes:` Archived unreferenced root leftovers to `prompt-lab-source/_archive/stale-root-2026-12-22/`: `ARCHITECTURE_REVIEW.json`, `implementation_plan.txt`, `09-05-26_promptLab_implementation_plan.txt`, `promptkeeper.html`, `promptkeeper_brand_identity.html`, `promptlab-badge-set.html`, `promptlab-design-template.html`, `prompt-templates-website-promo.html`, `revised-plb-redesign-spec.html`. Kept linked or inventory docs: `CURRENT_PROJECT_REPORT.md`, `PROJECT_CONTEXT.md`, `PROMPT_LAB_AGENT.md`, `SESSION_INIT_PROMPT.md`, `SESSION_HANDOFF_PROMPT.md`, `IMPLEMENTATION_PLAN.md`, `V1.6.0_NOTES.md`. No Privacy/Terms/legal files touched. Draft `#248` (`ab8155e1`, open, last updated 2026-10-30) still has unique unmerged work: 129 commits vs `main`, 120 unique patches, 220 files / 47765 insertions, 139 added paths including the entire `prompt-lab-source/library-storage/` tree that is absent from `main`. `#400` moved the Account Sync backup to IndexedDB and does not absorb this folder-service candidate. Merge-tree against current `main` shows many changed-in-both paths. Verdict: keep `#248` open; do not close or delete `codex/library-storage-candidate`.

### Phase 2 — Parked / Blocked on Dave or External Holds

- [x] **Q-005** — Validate Skydive Custom Authoring Mode (zero-code first) across 3 acceptance cases
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T04:22:27-05:00`
  - `lease_until:` `2026-12-26T06:22:27-05:00`
  - `branch_or_pr:` no code change
  - `done_when:` Draft `Skydive` custom authoring mode passes all 3 acceptance cases across `Refined`/`Expanded`/`Rebuilt` and decision is recorded on built-in promotion.
  - `notes:` needs Dave: confirm creating/testing Skydive custom mode in hosted Prompt Lab. Dave decided Dec 26: test it on three cases, then he decides on making it built in. Tested in the project thread on Claude Opus 5.6, Dec 26: nine of nine results met the criteria. Dave decided Dec 26: keep Skydive as his own custom mode, not built in. Not run in hosted Prompt Lab, because that needs his sign in.

- [ ] **Q-006** — Verify Duncan installed-app sync status (`C:\Users\Public\PromptLabSmoke\prompt-lab-desktop.exe`)
  - `reconciliation_2026-12-28:` Read-only source and synthetic preparation may proceed within the saved access rule. Installed-app data and cutover remain outside it; recheck access before asking Dave. Dec 26 observations are historical.
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Confirmed whether working sync runs in Duncan's installed app vs. Sync Test app, and cutover completed if approved.
  - `notes:` needs Dave: saved allow rule excludes installed app data on Duncan; awaiting confirmation. Read-only check on Dec 26, approved by Dave: the installed app (1.9.0, build d42e4e3) has no sync built in. Only the Sync Test app does, and neither app's saved data shows a completed sync. Unchecked: whether sync works after sign in there, and whether the server holds any prompts. No cutover is approved.

- [x] **Q-007** — Reconcile Notion Canonical Hub (`31f255fc`) and Issue Backlog (`177c6bc5`)
  - `reconciliation_2026-12-28:` Proceed with non-destructive reconciliation and current issue evidence. Leave the B row in place; its disposal does not block other work. Health stays accurate; Q-046 is an independent condition for Green.
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Non-destructively reconcile the hub and backlog using current evidence; keep health accurate and report the B row disposal and Q-046 as separate outstanding decisions.
  - `notes:` Historical note; the dated reconciliation above supersedes any generic approval hold: Reopened Dec 24. Dave said there was no Dec 20 Notion write hold. Q-011 proved rows `3f0255fc8f4481ed9dacfe608a61e14e` and `40b255fc8f4481c3a4eaddbc51035604` fixed; close them here. Worked Dec 26: Hub Health set to Yellow, not Green, because Q-046 is a live privacy gap; the two fixed rows are Done; the rows for #393 and #400 to #402 were already Done; the #403 row stays open for Q-021. Left: Dave confirms trashing the empty "B" row, and Health goes Green after Q-046. Dec 29 by `claude:cloud-thread`: backlog rows for the smoke count bug and Q-051 closed with evidence; the Q-050, bug report, Terms, test case and mobile domain rows carry dated notes; hub lines for Skydive and Duncan closed. The hub release line was updated after 1.10.0. Closed Dec 29: the reconciliation is complete. Two separate decisions stay outstanding and do not belong to this task: trashing the empty B row, and Q-046, which keeps hub Health at Yellow.

### Phase 3 — Paid path

- [x] **Q-008** — Keep the chosen Pro plan on screen through signed-out sign-in and sign-up
  - `status:` `done`
  - `claimed_by:` `claude:mickey`
  - `claimed_at:` `2026-12-24T04:51:00-05:00`
  - `lease_until:` `2026-12-24T06:51:00-05:00`
  - `branch_or_pr:` `fix/pro-signin-plan-context` (`bd77e4c3`)
  - `done_when:` A signed-out visitor who opens either Pro price sees that plan and price on the sign-in and sign-up screens at desktop and 390 px, the choice survives to the upgrade dialog, tests cover monthly, annual, no upgrade parameter and an invalid period, and the change is read back live.
  - `notes:` Live on Dec 24: the Pro button shows the plan on sign-in, but Sign up leaves for `accounts.promptlab.tools/sign-up` with no plan and no return URL, and `?upgrade=pro&period=annual` without `source` shows the generic screen. Done Dec 24 in `bd77e4c3`, backlog row `440255fc8f44817dae42f0a418377965`. Sign-up now happens in the same card under the plan and price, new Google and GitHub accounts choose a username there, and `source` is optional. Live at 1280 and 390 px: `$9/month` and `$79/year` show, and the page with no plan or an invalid period is pixel-identical to before. Extension CI, Landing CI (14 new tests in `pro-sign-in.spec.js`) and Production Gate passed. Sign-in, email-link sign-up and a new Google account reached the upgrade window with the plan selected on the live code with a stand-in account service. Not done: a real new account, a real social login or a real purchase.

### Phase 4 — Backlog work checked against `main` (`8617265c`) on Dec 24

Take these by the priority in `notes:`, P1 first. IDs in `notes:` are rows in the Issue Backlog named in `AGENTS.md` section 9.

- [x] **Q-009** — Make production wait for passing checks before a `main` push goes live
  - `status:` `done`
  - `claimed_by:` `claude:cloud-p1`
  - `claimed_at:` `2026-12-24T05:39:09-05:00`
  - `lease_until:` `2026-12-24T07:39:09-05:00`
  - `branch_or_pr:` `claude/project-thread-gilffi` (`34fe874e`)
  - `done_when:` A commit on `main` with a failing required check does not reach promptlab.tools, and a passing commit still goes live with no manual step. Both cases are shown with deployment evidence. The old and new Vercel settings are recorded in the notes.
  - `notes:` Priority P1. Backlog row `43c255fc8f4481909ae8e5e28b259ce5`. Checked Dec 24: on `640ee3dd` Vercel reported at 00:19 UTC and `landing-gates` finished at 00:35 UTC, and `vercel.json` has no gate. Start with Vercel Deployment Checks (`https://vercel.com/docs/deployment-checks`), which keeps direct delivery and needs no PR rule. Confirm it is free on the current plan first; park as blocked if it costs money. Require only checks that run on every `main` push, because a path-filtered check that never starts could hold a deploy forever. Done Dec 24. Vercel Deployment Checks, old: no checks configured. New: `production-gate` (GitHub) required for Production. No price or upgrade prompt appeared. Failing case: gate run `51568437742` failed on `d980fcb0` and Vercel did not release it. Passing case: gate run `51569740473` passed on `c19dfe1a` and Vercel released it with no manual step. Local on `34fe874e`: `test:api` 344 passed, `test:tooling` 32 passed, `docs:check` and `version:check` passed. promptlab.tools was not reachable from the session, so the evidence is Vercel deployment status.

- [x] **Q-010** — Confirm the live Stripe webhook sends subscription created and updated events
  - `status:` `done`
  - `claimed_by:` `claude:cloud-p1`
  - `claimed_at:` `2026-12-24T05:44:20-05:00`
  - `lease_until:` `2026-12-24T07:44:20-05:00`
  - `branch_or_pr:` `none`
  - `done_when:` The live endpoint for `/api/billing/webhook` is read back with `customer.subscription.created` and `customer.subscription.updated` enabled, the old and new event lists are recorded, and the duplicate-subscription backlog row is updated. No real charge is made.
  - `notes:` Priority P1. Backlog row `424255fc8f44818ab1f2f17cb8eb2ff6`. The duplicate check is on `main` (`api/_lib/stripeBilling.js` L863) but only runs when Stripe sends these events, as `docs/billing-policy.md` L126-132 says. Needs Stripe dashboard access. Settings only: no price changes. Done Dec 24. Live endpoint read through the Stripe API: enabled, URL `/api/billing/webhook`. Old and new event lists are the same, because both events were already on: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`, `invoice.paid`. An older endpoint for the same URL is disabled. No setting changed, no charge made. Found: `charge.dispute.created` is not enabled, so the dispute cancellation in `docs/billing-policy.md` did not run. Dave approved adding it on Dec 24. New list: the six events above plus `charge.dispute.created`, read back from Stripe.

- [x] **Q-011** — Check the remaining High backlog rows against `main`
  - `status:` `done`
  - `claimed_by:` `claude:cloud-p1`
  - `claimed_at:` `2026-12-24T05:53:06-05:00`
  - `lease_until:` `2026-12-24T07:53:06-05:00`
  - `branch_or_pr:` `none`
  - `done_when:` Every open High row has a verdict of fixed, still true or needs Dave, each with a file line, test or live check as proof. Rows proven fixed are handed to Q-007 to close. No product code changes.
  - `notes:` Priority P1. Feeds Q-007. Known lead: row `3f0255fc8f4481ed9dacfe608a61e14e` says `api_key=` values with `!` or `#` can leak, but a fake-key run of `redactText` on `8617265c` redacted them. `AGENTS.md` section 3 repeats that old claim. Row `42e255fc8f44804c8f76cf27dc180862` (desktop scroll) needs a reproduction attempt on each surface. Done Dec 24, checked on `34fe874e`; proof is at the top of each Notion row. Fixed, handed to Q-007 to close: `3f0255fc8f4481ed9dacfe608a61e14e`, `40b255fc8f4481c3a4eaddbc51035604`. Closed by Q-009 and Q-010: `43c255fc8f4481909ae8e5e28b259ce5`, `424255fc8f44818ab1f2f17cb8eb2ff6`. Still true: `42e255fc8f44804c8f76cf27dc180862` (queued as Q-025), `d39b7b5b076041de8718e4c2f1134422`. Needs Dave: `3f0255fc8f44811d8794c092ba1bb88f` (choose TC-A, B or C), `402255fc8f448180ba6aebfcf47cabdb` (login security on his own accounts), `be7baaee46ea4f01a3b69a78cb164225` (Terms review, Stripe renewal emails), `428255fc8f44813daf1adfeea8cb8d69` (TestFlight upload).

- [x] **Q-012** — Stop the startup save from overwriting freshly imported collections
  - `status:` `done`
  - `claimed_by:` `claude:cloud-queue`
  - `claimed_at:` `2026-12-26T02:04:30-05:00`
  - `lease_until:` `2026-12-26T04:04:30-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx` (`2d007bcc`)
  - `done_when:` The delayed collections save writes the current list, a regression test fails on the old code and passes on the new, and the extension suite plus `library-contract.spec.js` pass.
  - `notes:` Priority P2. Backlog row `43f255fc8f448173a77dd62d69f2e572`. Checked Dec 24: the timer in `usePromptLibrary.js` still saves the captured `collections`, while the trash timer above it uses `trashRef.current`. Draft PR 248 edits the same file, so keep the change small. Done Dec 26 in `2d007bcc`. The delayed startup save now writes the current collections. The new test failed on the old code. 2,283 unit and 237 node tests passed, Extension CI and Landing CI passed on the commit, and Production Gate passed on `639c609`, which contains it. Not done: a signed-in production import.

- [x] **Q-013** — Add a content security policy to the hosted pages that have none
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:25:12-05:00`
  - `lease_until:` `2026-12-26T04:25:12-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx`
  - `done_when:` Every hosted HTML page either has a policy with `script-src` and `connect-src` or a written reason for an exception, a test fails when a new page lacks one, and `/mobile/`, `/tools`, `/templates/` and `/prototypes/` still work with no console violations.
  - `notes:` Priority P2. Backlog row `43c255fc8f448125824ecae3f5d7a5d1` is partly out of date: `/app/` and the landing page already carry a meta policy with both directives. 14 source pages do not, including `mobile/index.html`, `tools.html`, `templates/index.html`, `prompt-embed.html` and all of `prototypes/`. They share an origin with the app, where provider keys are stored. Read `scripts/inline-script-csp-hashes.mjs` before choosing a header or a meta tag. Done Dec 26. All 28 hosted pages carry a policy and there are no exceptions. `landingPageCsp.test.mjs` fails if a page lacks one. `page-csp.spec.js` opens the 14 pages with no violation and proves each blocks a request to an unknown host; the built pages were also opened with real React, Babel and Chart.js copies. Static pages keep `'unsafe-inline'` for scripts, like the existing ones, so the main gain is where a page can send data.

- [x] **Q-014** — Move highlight capture and paste off the desktop main thread
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:46:39-05:00`
  - `lease_until:` `2026-12-26T04:46:39-05:00`
  - `branch_or_pr:` `main` (PR 411, `b4769e3b`)
  - `done_when:` `highlight_accept` and the shortcut capture run their waits and keystrokes off the main thread, the busy flag still blocks a second run, `cargo test` passes, and the Desktop Build workflow is green on all three systems.
  - `notes:` Priority P2. Backlog row `424255fc8f4481a58905de3094ff3440`. Checked Dec 24: `highlight.rs` L471 is still a synchronous command and `on_shortcut` (L394) calls `capture_os` directly. `account_auth.rs` already uses `spawn_blocking`. Check whether macOS key events or clipboard calls must stay on the main thread. Needs a PR for the macOS and Windows builds; list the real-Mac paste check as unverified if it was not run. Done 2026-12-26: merged with every PR check green, including the macOS, Windows and Linux desktop builds.

- [x] **Q-015** — Draft privacy and landing wording that matches telemetry being on
  - `reconciliation_2026-12-28:` Draft completed only. Review current evidence and non-legal text without waiting. Privacy and Terms publication still requires Dave's explicit approval under AGENTS.md; see the separate Notion privacy-publication task.
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:09:53-05:00`
  - `lease_until:` `2026-12-26T04:09:53-05:00`
  - `branch_or_pr:` none
  - `done_when:` Exact before and after text for each affected line is on the backlog row for Dave to approve. Nothing is published and no draft legal text is committed.
  - `notes:` Priority P2. Backlog row `43c255fc8f4481e6a07bc04b3bb5098e`. Checked Dec 24: `privacy.html` L265 still says the production flag is off until it is set, and `index.html` L2135 and L2272 say "If you allow analytics", while usage events are on by default in some regions. Publishing needs Dave's own approval, so the publish step becomes its own task after that. Done Dec 26: draft wording for 3 passages, including the extension policy, is on the backlog row, waiting for Dave's approval. Nothing published. Dec 28: the approved analytics wording is on branch `cursor/public-docs-help-link-47fe` with the Q-028 publication. PR 419 merged as `6b67b2f9`. Live privacy and landing pages showed the approved analytics wording at 5:14 PM ET.

- [x] **Q-016** — Share one KV client and one env reader across the API
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T03:02:17-05:00`
  - `lease_until:` `2026-12-26T05:02:17-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` One KV helper with a timeout serves billing, proxy, telemetry and desktop-token, one `readStringEnv` replaces the six copies, each caller keeps its current failure behavior, and `test:api` and `test:sync` pass.
  - `notes:` Priority P3. Backlog rows `424255fc8f448151a9d7ccd4e58355f1` and `424255fc8f4481799440c6e995601e09`. Checked Dec 24: six `readStringEnv` copies with two signatures remain, and the KV calls in `desktop-token.js` have no timeout. This touches billing code, so wait until Q-008 is done. Dec 26: `api/_lib/env.js` and `api/_lib/kvStore.js` replace six readers and five Redis clients. Each caller keeps its failure rule; desktop sign-in rate limit calls now time out after 2 s and fail closed. Verified: test:api 352 passed, test:sync passed (four real Postgres tests run as a non-root user, one skipped because pg_dump 17 is missing).

- [x] **Q-017** — Move the billing origin rules into the shared origin helper
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T03:05:13-05:00`
  - `lease_until:` `2026-12-26T05:05:13-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` `isAllowedCorsOrigin` is gone from `stripeBilling.js`, billing uses `allowedOrigins.js` with explicit options, the same origins are accepted and refused as before, and `test:api` passes.
  - `notes:` Priority P3. Backlog row `424255fc8f4481a4a364d010f8627c90`. Checked Dec 24: both policies still exist. Do this after Q-016 because both edit `stripeBilling.js`. Dec 26: billing uses `allowedOrigins.js` with named rules (allowMissingOrigin, allowAnyExtension). A 15 case origin table passed on the old code and the new code. One harmless difference: an Origin written with a trailing slash, which browsers do not send, is now read without it, as on the other routes.

- [x] **Q-018** — Show the build date beside the version and revision
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T03:06:20-05:00`
  - `lease_until:` `2026-12-26T05:06:20-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` The header and Settings show version, build date and short revision, two builds from different commits show different labels, a release build shows no `-dev`, and screenshots cover desktop, 390 px and side-panel width.
  - `notes:` Priority P3. Backlog row `405255fc8f4481aeb2bce32e01f19771`. Approved by Dave in D-017 (D-INT-6), specified in `docs/OCTOBER_INTAKE_BRIEF.md` Slice 6. Checked Dec 24: Settings shows the revision, but `buildIdentity.js` has no date and the header has no version label. Dec 26: `1.9.0-dev · Dec 26 · 5572cf3` shows in Settings and in the header's More menu at every size, and inline in the header from 1600 px. Narrower headers have no spare width, and a Nov 23 change had removed the version to keep them on one row. A release build shows no `-dev`. Checked at 320, 390, 480 (side panel), 1280, 1440, 1600 and 1920 px.

- [x] **Q-019** — Retire Dual Pane and send its routes to Write
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T03:08:21-05:00`
  - `lease_until:` `2026-12-26T05:08:21-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Dual Pane is gone from navigation and the command palette, old Dual Pane routes and saved view state open Write with the draft intact, the Enhance split pane is unchanged, and extension and hosted app tests pass.
  - `notes:` Priority P3. Backlog row `405255fc8f4481e0998dcf99824e8bd2`. Approved by Dave in D-017 (D-INT-2) once Scratch beside Write shipped, and `ScratchSidePanel.jsx` is now mounted in `App.jsx`. `navigationRegistry.js` L26 and L192 still list Dual Pane. Done 2026-12-26: Dual Pane removed, /split links settle on Write, save safety tests moved to Write. Also fixed Write saving old text beside an edited plain prompt.

- [x] **Q-020** — Write the current menu manifest and a reorganization proposal
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` `docs/CURRENT_MENU_SYSTEM.md` lists every visible menu control on `main` with its location, purpose and route, and a separate proposal gives a keep, move, merge or remove call with a reason for each. No menu changes ship.
  - `notes:` Priority P3. Backlog row `405255fc8f44815689b6d0ade1bda5eb`. Approved by Dave in D-017 (Slice 7). Do this after Q-019 so the manifest does not list Dual Pane. The redesign waits for Dave's approval of the proposal. Done Dec 26: manifest rewritten from the running app, proposal in `docs/MENU_REORGANIZATION_PROPOSAL.md`. No menu changed. Dave chose A on Dec 26; the change shipped as Q-068.

- [x] **Q-021** — Bring the release gates and project report up to 1.9.0
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:54:44-05:00`
  - `lease_until:` `2026-12-26T04:54:44-05:00`
  - `branch_or_pr:` direct to `main`
  - `done_when:` `RELEASE_GATES.md` is re-verified against current `main` with `node scripts/release-gates.mjs` output recorded, `CURRENT_PROJECT_REPORT.md` is refreshed or archived with its links fixed, and `docs:check` passes.
  - `notes:` Priority P2. Backlog row `43c255fc8f4481b2b2f4f1f99cdff54d`. Checked Dec 24: the gates file was last verified Sep 4 on 1.7.1 and the report is from August. The Canonical Hub part of that row belongs to Q-007. Done Dec 26. `release-gates.mjs` passes every gate on `615b630f`; its output is in `RELEASE_GATES.md`. The project report was a March snapshot, so it is archived in `prompt-lab-source/_archive/project-report-2026-08-12/` and its links are fixed. `release-versioning.md` no longer names 1.8.0 as the next release. Found: the release workflow has no signing certificate, so desktop installers are unsigned.

- [x] **Q-022** — Prepare the next release for Dave's go
  - `reconciliation_2026-12-28:` Preparation completed only. Dec 26 release prep is historical, not a current release verdict. Refresh version, CI, installer acceptance, signing and privacy/deletion evidence independently; release go and store submission remain as specified by current project rules.
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:56:12-05:00`
  - `lease_until:` `2026-12-26T04:56:12-05:00`
  - `branch_or_pr:` direct to `main`
  - `done_when:` A change list since `v1.9.0`, a recommended version number, release-gate results and a list of open blockers are ready in one place. No version bump, tag, Release workflow run or store submission happens.
  - `notes:` Priority P2. Depends on Q-021. Backlog row `43c255fc8f4481a38d67ec1a9beaa19b`. Checked Dec 24: 644 commits since `v1.9.0` and every version field still says 1.9.0. Extension and desktop users only get those changes through a release. Prepared Dec 26 in `prompt-lab-source/docs/RELEASE_PREP_2026-12-26.md`: 673 commits, recommended 1.10.0, gates pass, blockers listed. Nothing was bumped, tagged, released or submitted. The release itself waits for Dave's go.

- [x] **Q-023** — Test ten favorite Active prompts and recommend which to approve
  - `reconciliation_2026-12-28:` Proceed with free in-session testing and recommendations without waiting. Paid provider use needs a permitted budget; final prompt approval remains the stated product decision. Keep prompt text in Notion.
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-29T06:35:24-05:00`
  - `lease_until:` `2026-12-29T08:35:24-05:00`
  - `branch_or_pr:` `no code change`
  - `done_when:` Each of ten favorite Active prompts from different areas has pass criteria written first and three recorded runs (normal, messy, should fail or refuse) with input, output, model, date and verdict on its own `DB | Prompts` row, plus a recommendation. Dave approves; agents do not.
  - `notes:` Priority P2. No code. Claude runs inside the session are fine. A paid provider needs Dave's yes on provider, run count and spend limit. Keep prompt text and results in Notion only, because this repository is public. Done Dec 29 by `claude:cloud-thread`: ten favorite Active prompts across the five areas that favorites cover, pass criteria written before the runs, 30 recorded runs on Claude Opus 5.6, 28 pass and 2 fail. Eight are recommended for approval. Two need edits first: one failed a text contrast check in two runs, and one passed but forces a rating its inputs may not support. No prompt text was changed and nothing was marked approved. All ten records were read back. Limits: one run per case, and the same Claude wrote the criteria, ran the prompts and judged them. Follow-up the same day: Dave approved the eight in the project chat. The other two were edited and retested, all six retest runs passed, and those two still wait for his approval.

- [ ] **Q-024** — Remove the retired `mobile.promptlab.tools` domain from Vercel if it is still attached
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` The Vercel project's domain list is read before and after, `mobile.promptlab.tools` is not on it, `https://promptlab.tools/mobile/` still loads, and the backlog row is closed.
  - `notes:` Priority P3. Backlog row `f1711de6c89d4a9faf68b9ce6c919a06`. The code side was retired in PR 299 and `ARCHITECTURE.md` L99 records it. Needs Vercel project access. Checked Dec 26 by `claude:cloud-thread`: `https://promptlab.tools/mobile/` returns 200. The connected Vercel tools have no domain list and this environment blocks `vercel.com` and `mobile.promptlab.tools`, so the attachment is unread. Left: in Vercel, project `prompt-lab`, Settings, Domains, remove `mobile.promptlab.tools` if it is listed. Checked Dec 29 by `claude:cloud-thread`: the Vercel connector still has no domain list or remove tool, and the reachable browser is not signed in to Vercel. Same step left.

- [x] **Q-025** — Make desktop app screens scroll again
  - `status:` `done`
  - `claimed_by:` `claude:cloud-scroll`
  - `claimed_at:` `2026-12-24T06:09:35-05:00`
  - `lease_until:` `2026-12-24T08:09:35-05:00`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/410`
  - `done_when:` Write, Library, Compose, Dual Pane and Evaluate reach their last control by wheel and keyboard in the desktop build at 1100x800 and 360x600, a test fails on the old shell and passes on the new one, the hosted app and extension layouts are unchanged, and Desktop Build is green.
  - `notes:` Priority P1. Backlog row `42e255fc8f44804c8f76cf27dc180862`. Reproduced Dec 24 on `34fe874e` in the built desktop bundle in Chromium: at 1100x720 with 50 long prompts the Library is 5,370 px taller than the window and nothing scrolls. `prompt-lab-desktop/index.html` sets `body { overflow: hidden }`, while `App.jsx` L221 keeps desktop on the `page` layout (`min-h-screen`), which needs the document to scroll. The hosted app uses `contained` and scrolls. Moving desktop to `contained` is the likely fix. Not yet checked in an installed app. Needs a PR for the macOS and Windows builds. Done Dec 24: merged at `3256b96e`. `tests/desktop/desktop-scroll.spec.js` fails 10 of 14 cases on the old code and passes 14 of 14 on the new; Desktop Build now runs it. macOS, Windows and Linux builds, package acceptance, Landing CI and Production Gate passed. Layout exception to `done_when`: Evaluate, the narrow Compose library and the short Dual Pane editor clipped their content on the hosted app too, and now scroll there. Landing CI needed one re-run for an unrelated save-timing test. Not checked: scrolling in an installed app or in the signed-in live app. Installed apps need a new release (Q-038).

### Phase 5 — User journey audit (Dec 24)

- [x] **Q-026** — Open each template in the app from the templates page
  - `status:` `done`
  - `claimed_by:` `claude:cloud-templates`
  - `claimed_at:` `2026-12-24T06:48:16-05:00`
  - `lease_until:` `2026-12-24T08:48:16-05:00`
  - `branch_or_pr:` `claude/project-thread-6xqe8i` (`d252edad`)
  - `done_when:` From `/templates/`, every template button opens the hosted app with that template's text loaded, signed out through sign-in as well as signed in. A test covers all 12 buttons and fails on the current links. The page wording is unchanged.
  - `notes:` Priority P1. Checked on `35d8bc7`: all 12 buttons in `prompt-lab-web/public/templates/index.html` link to plain `/app/`, so the template is dropped. The existing `#share=` payload already imports a prompt and `signInContext.js` keeps it through sign-in. Page claims are Q-034. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 24 in `d252edad`, backlog row `440255fc8f4481d4a1a3cafb9c7a0766`. Each button carries its own template in the `#share=` format. Read back live: 12 of 12 links hold the matching title and text, and the signed-out screen returns to the chosen template after sign-in or sign-up (live code, stand-in account service). `templates-and-share-link.spec.js` opens all 12. Not done: a real account sign-in.

- [x] **Q-027** — Put the Share link button where people can use it
  - `status:` `done`
  - `claimed_by:` `claude:cloud-templates`
  - `claimed_at:` `2026-12-24T06:48:16-05:00`
  - `lease_until:` `2026-12-24T08:48:16-05:00`
  - `branch_or_pr:` `claude/project-thread-6xqe8i` (`d252edad`)
  - `done_when:` A saved prompt in the Library inspector has a Share link action that copies a link, opening that link in a fresh browser imports the same prompt, and a browser test covers the round trip on desktop and phone widths.
  - `notes:` Priority P1. Checked on `35d8bc7`: the only button is at `LibraryPanel.jsx` L467, and `App.jsx` L721 to 724 does not render that panel in Library view. It appeared on none of the screens checked. Opening a received link works. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 24 in `d252edad`, backlog row `440255fc8f44816581d7c7b25a9f8691`. The Library inspector copies a link that imports the same prompt in a fresh browser, tested at 1280 and 390 px. Links made in the extension or desktop app point at `promptlab.tools`. The button is in the live bundle. Not done: a signed-in production run, or the installed extension and desktop app, which need the next release. Local checks for both: 2,282 unit, 237 node, 344 API, 75 landing, 32 tooling, 170 hosted app, 25 landing and 48 extension browser tests passed.

- [x] **Q-028** — Draft landing and privacy wording that matches account sync being on
  - `reconciliation_2026-12-28:` Draft completed only. Q-069 separately shipped the FAQ; Q-071 records sync-detail coverage. Check current sync scope including project profiles. Privacy and Terms publication still requires Dave's explicit approval under AGENTS.md.
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:09:53-05:00`
  - `lease_until:` `2026-12-26T04:09:53-05:00`
  - `branch_or_pr:` none
  - `done_when:` Exact before and after text for each affected line is on a backlog row for Dave to approve. Nothing is published and no draft legal text is committed.
  - `notes:` Priority P1. Needs Dave: approve the public and legal wording before it is published. Do with Q-015, which covers telemetry only. Checked Dec 24: the live web bundle has account sync on, while `prompt-lab-web/index.html` L2137 says library items remain in this browser and `privacy.html` L282 says sync is off unless a build is configured with it. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26: draft wording for 12 passages is on backlog row `442255fc8f4481d1a7bbe3003a70e86a`, waiting for Dave's approval. Nothing published. The live CSP allows the sync database, so production sync is on. Found while checking: Q-046. Dec 28: publication wording, including project profiles in the synced lists, is on branch `cursor/public-docs-help-link-47fe`. PR 419 merged as `6b67b2f9`. Live landing, privacy and terms pages showed the approved wording at 5:14 PM ET.

- [x] **Q-029** — Give the browser extension an install path or stop promoting it
  - `reconciliation_2026-12-28:` Q-040 is open for current non-legal setup documentation; the earlier generic wording hold is superseded. Keep the chosen extension policy and current product UI and legal rules.
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` Either a public page takes a new visitor from no extension to an installed one, or public pages no longer send visitors to extension setup. The path matches Dave's choice.
  - `notes:` Priority P1. Needs Dave: choose an install path or no longer promoting it. Store submission is his step. Checked Dec 24: `setup.html` starts at clicking the icon, and no public page has a store link, file or load steps. User journey audit, Dec 24, approved for the queue by Dave. Dave decided Dec 26: stop promoting the extension until it is published. Done Dec 26 on the landing, tools and templates pages. `setup.html` still opens with extension steps until Dave approves its rewritten draft.

- [x] **Q-030** — Create `USER_JOURNEYS.md` with users, journeys and proof
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:14:43-05:00`
  - `lease_until:` `2026-12-26T04:14:43-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx`
  - `done_when:` `prompt-lab-source/docs/USER_JOURNEYS.md` lists the five invented users, labelled as invented, and all 21 journeys with action, expected outcome, result, proof and date last checked. Results are rechecked on the commit that adds it, and `docs:check` passes.
  - `notes:` Priority P1. Documentation. No current repository document states who the users are or which journeys pass. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26. All 21 journeys rechecked: 10 complete, 7 complete with a catch, 3 break, 1 not tested. Found: 4 older tests in `tests/desktop/responsive-shell.spec.js` fail because they expect the saved count that the header hides at 1280 px and below; CI does not run that file.

- [x] **Q-031** — Make `USER_JOURNEYS.md` the source for journey status
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:14:44-05:00`
  - `lease_until:` `2026-12-26T04:14:44-05:00`
  - `branch_or_pr:` none
  - `done_when:` The project record points to `USER_JOURNEYS.md` for journey status, the older navigation map is marked as history with its content kept, and both changes are read back.
  - `notes:` Priority P1. Documentation. Depends on Q-030. The map lists 56 flows, was last updated Nov 17 and has no current pass or fail. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26. The Canonical Hub points to `USER_JOURNEYS.md` for journey status, and the older map is marked as history with its content kept.

- [x] **Q-032** — Correct account sync status in `AGENTS.md` and the sync design
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:12:21-05:00`
  - `lease_until:` `2026-12-26T04:12:21-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx`
  - `done_when:` `AGENTS.md` section 3 and `prompt-lab-source/docs/ACCOUNT_SYNC_DESIGN.md` separate the code default from production, state that production sync is on with the date and evidence, and `docs:check` passes.
  - `notes:` Priority P1. Documentation. `project-progress/status.json` records sync enabled Dec 16. `AGENTS.md` says off by default and the design says production was disabled at the Nov 27 checkpoint. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26: both files now separate the code default (off) from production (on since Dec 16), with the live CSP as evidence, and name the two endpoints that still answer 503. `docs:check` passed.

- [x] **Q-033** — State the daily free limit and decide how it is counted
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T04:15:13-05:00`
  - `lease_until:` `2026-12-26T06:15:13-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` The approved limit is stated on the public pricing text before sign up, hosted runs are counted as Dave chose, and API tests cover two accounts behind one address and one account on two addresses.
  - `notes:` Priority P2. Needs Dave: approve the published limit, counting per account and any Pro allowance. Checked on `35d8bc7`: `api/proxy.js` defaults to 3 runs a day per client address. Production values were not read. User journey audit, Dec 24, approved for the queue by Dave. Dave decided Dec 26: publish 3 a day, counted per account. No higher Pro allowance was set. Done Dec 26: the daily limit follows the verified account, with the address as the fallback for requests without a session. The Free plan states it, and the public catalogue reports the limit in force as `freeDailyRuns`. Changed Dec 27: Dave chose 10 a day, which the live setting already used, so the published number is now 10. Still counted per account.

- [x] **Q-034** — Correct the claims on the templates page
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` Template count, account requirement and model claims on `/templates/` match the product, in wording Dave approved, and `test:landing` passes.
  - `notes:` Priority P2. Needs Dave: approve the wording. The page says 40+ templates and shows 12, says no account is required while the app asks for sign in, and implies instant comparison across models. User journey audit, Dec 24, approved for the queue by Dave. Dave decided Dec 26: correct the text: 12 templates, sign in with a free account, comparing models needs Pro. Done Dec 26: the approved text is in, and the unproven "50+ models" and "0 backend" figures are gone.

- [x] **Q-035** — Replace the default shortcuts and hide personal starter libraries
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T04:20:39-05:00`
  - `lease_until:` `2026-12-26T06:20:39-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` A new user sees shortcuts for varied jobs, libraries written for Dave's own projects are not offered to everyone, and existing saved prompts are untouched.
  - `notes:` Priority P2. Needs Dave: approve the starter content. The first five shortcuts are all versions of Transcript Summary, and the starter list includes a 14 prompt personal suite. User journey audit, Dec 24, approved for the queue by Dave. Dave decided Dec 26: varied shortcuts, and hide the personal suite. He sees the proposed list before anything changes, and saved prompts stay untouched. Done Dec 26, 2026: Dave approved the list. New users see Email Drafter, Transcript Summary - Markdown, Code Review, Decision Matrix and Brainstorm Facilitator first. The personal suite is listed only for someone who already loaded it. All 14 starter prompts still ship with unchanged text, and saved Libraries are not touched. Stream Deck Buttons stays.

- [x] **Q-036** — Remove personal machine names from the Ollama address list
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:30:25-05:00`
  - `lease_until:` `2026-12-26T04:30:25-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx`
  - `done_when:` The Ollama endpoint list offers only generic addresses and a custom address, a saved custom address still works, and a test checks the shipped list.
  - `notes:` Priority P2. `lib/providerRegistry.js` L73 to 77. Do not repeat the names in commits, screenshots or notes. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26. The list offers This computer and Custom URL. A saved address from the old list now shows as a custom address and still loads models. The settings text now says that a packaged desktop build reaches Ollama only on the same computer, which its security policy already enforced.

- [x] **Q-037** — Label the mobile prototype or take it out of the sitemap
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` `/mobile/` is either clearly labelled as sample data or absent from the sitemap, matching Dave's choice, and the page still loads.
  - `notes:` Priority P2. Needs Dave: choose which. The page shows seeded prompts with invented usage counts from `mobile/mobileState.js`. User journey audit, Dec 24, approved for the queue by Dave. Dave decided Dec 26: remove it from the sitemap; the page still loads. Done Dec 26: all five `/mobile/` addresses are out of the sitemap and the pages still load.

- [x] **Q-038** — Link the desktop installers from the site
  - `reconciliation_2026-12-28:` No generic wording approval for accurate routine installer copy. Verify the actual published release and Q-025 first; do not claim installers exist or work before verification. Public UI and release rules remain in force.
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` The landing links working installers for each supported system from a verified release containing Q-025, using accurate wording and complying with current public UI and release rules.
  - `notes:` Historical note; the dated reconciliation above supersedes any generic approval hold: Priority P2. Needs Dave: approve the wording. Depends on Q-022 and Q-025. The landing page says no packaged installer is advertised, while release `v1.9.0` has them. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 29 by `claude:cloud-thread` after `v1.10.0` was published: the Desktop card and the installer FAQ link `releases/latest`, which always resolves to a published release, and say the installers are not signed.

- [x] **Q-039** — Rewrite the public guide to match the current app
  - `reconciliation_2026-12-28:` Remove the generic wording-approval wait for accurate non-legal guide maintenance. Recheck the draft against the current app and sources, verify tests and follow normal delivery. Preserve legal, release and public UI rules if affected.
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-28T15:30:00-05:00`
  - `lease_until:` `2026-12-28T17:30:00-05:00`
  - `branch_or_pr:` `cursor/public-docs-help-link-47fe`
  - `done_when:` A current guide matches the app, its steps and tests are checked, and the non-legal guide is delivered through the normal project workflow.
  - `notes:` Historical note; the dated reconciliation above supersedes any generic approval hold: Priority P2. Documentation. Needs Dave: approve the public wording before it is published. The guide names retired modes and models and shows v1.8.0. User journey audit, Dec 24, approved for the queue by Dave. Dec 26: draft of `guide.html` is written, checked against the app and code, and sent to Dave in the project thread for approval. The site's landing browser tests pass with it in place. Not published. Dec 28: `guide.html` now names v1.9.0, Expanded/Refined/Rebuilt, JSON/CSV/TSV/text/Markdown import, project profiles and hosted sync, and no longer lists Dual Pane. Landing Playwright 41/41. PR 419 merged as `6b67b2f9`. Live `https://promptlab.tools/guide.html` showed v1.9.0 and no Dual Pane at 5:14 PM ET.

- [x] **Q-040** — Add web setup, provider keys and limits to the setup page
  - `reconciliation_2026-12-28:` Remove the generic wording-approval wait for accurate non-legal setup documentation. Recheck current sign-in, provider and limit behavior, verify tests and follow normal delivery. Preserve legal, release and public UI rules if affected.
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-28T15:30:00-05:00`
  - `lease_until:` `2026-12-28T17:30:00-05:00`
  - `branch_or_pr:` `cursor/public-docs-help-link-47fe`
  - `done_when:` Current setup documentation covers web sign-in, provider keys and the actual free limits, is tested and is delivered through the normal project workflow.
  - `notes:` Historical note; the dated reconciliation above supersedes any generic approval hold: Priority P2. Documentation. Needs Dave: approve the public wording before it is published. Use the limit settled in Q-033 and the choice in Q-029. User journey audit, Dec 24, approved for the queue by Dave. Dec 26: draft of `setup.html` is written, checked against the app and code, and sent to Dave in the project thread for approval. The site's landing browser tests pass with it in place. Not published. Dec 28: `setup.html` opens with hosted web sign-in, provider keys, and 10 free hosted runs a day counted per account. Extension steps stay for people who already have it. Landing Playwright 41/41. PR 419 merged as `6b67b2f9`. Live `https://promptlab.tools/setup.html` showed the hosted web setup at 5:14 PM ET.

- [x] **Q-041** — Measure feature health again or archive its page
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:56:12-05:00`
  - `lease_until:` `2026-12-26T04:56:12-05:00`
  - `branch_or_pr:` direct to `main`
  - `done_when:` `prompt-lab-source/docs/feature-health-dashboard.md` either has every row measured on a named current commit, or is marked archived with inbound links updated. `docs:check` passes.
  - `notes:` Priority P2. Documentation. It was measured Aug 9 on `8d3b23c` and calls itself stale. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26 by archiving. `USER_JOURNEYS.md` is now the named source for what works; inbound links are updated.

- [ ] **Q-042** — Interview five real people about their journeys
  - `reconciliation_2026-12-28:` Prepare the interview guide and candidate criteria independently. Actual contact remains with Dave or an explicitly authorized sender; this reconciliation does not authorize invitations.
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Five interviews are recorded without personal details, and the invented users in `USER_JOURNEYS.md` are replaced or corrected from them.
  - `notes:` Priority P2. Documentation. Needs Dave: choose and contact the people. An agent can prepare the interview guide. Depends on Q-030. User journey audit, Dec 24, approved for the queue by Dave. Dec 29: the guide, who to look for and the recording form are in `prompt-lab-source/docs/INTERVIEW_GUIDE.md`. Left: Dave chooses and contacts the people.

- [x] **Q-043** — Reduce the first screen to one box and one button
  - `reconciliation_2026-12-28:` Proceed with an isolated design, prototype and tests before approval. AGENTS.md still requires Dave's go for a public UI redesign; do not ship or mark live acceptance complete without it.
  - `design_2026-12-29:` A clickable design for computer (1280 by 800) and phone (390 by 844) is ready and waiting on Dave's approval. No app code has changed. Check overlap with Q-074 before the build starts.
  - `approval_2026-12-29:` Dave approved the design in chat ("execute the last discussed actions now"). Built as designed for the hosted web in Split Pane. The desktop app keeps its Q-074 layout and the extension is unchanged. Phones keep the Source and Result buttons.
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`, `ae12f778`
  - `done_when:` The design is live after the project-required UI approval, provider, model and mode remain reachable, Refine is visible without scrolling at 390 px, and browser tests pass.
  - `notes:` Historical note; the dated reconciliation above supersedes any generic approval hold: Priority P3. Needs Dave: approve the design before the build starts. Do after Q-019. User journey audit, Dec 24, approved for the queue by Dave.
  - `outcome:` Live on promptlab.tools since 2026-12-29 about 14:30 UTC, commit `ae12f778`. Checks on the change: 169 browser tests, 2,457 unit tests, 41 landing, 15 desktop, 395 API. production-gate passed and the live bundle carries `ae12f778`. The signed-in live page was not opened from the cloud. The live site smoke specs were updated for the new layout but not run. `e2e/five-features.spec.js` (extension, not in CI) fails at 400 and 768 px looking for Capture Page, and fails the same way on `9782b595`, so it predates this change.

- [x] **Q-044** — Add an in-app Help link, then text and CSV import
  - `reconciliation_2026-12-28:` The Help link depends on an accurate published guide, not generic wording approval. Check Q-039 delivery before linking. Prepare and test without taking over another active claim.
  - `status:` `done`
  - `claimed_by:` `grokbot:preamp`
  - `claimed_at:` `2026-12-28T15:30:00-05:00`
  - `lease_until:` `2026-12-28T17:30:00-05:00`
  - `branch_or_pr:` `cursor/public-docs-help-link-47fe`
  - `done_when:` Help is reachable from the app and opens the guide, and text and CSV files import into Library with a preview before saving. Existing JSON import tests still pass.
  - `notes:` Priority P3. Import accepts `.json` only today. Do the Help link after Q-039 is published so it does not open an outdated guide. User journey audit, Dec 24, approved for the queue by Dave. Import half done Dec 26 by `claude:cloud-thread`: CSV, TSV, text and Markdown use the same preview as JSON. Left: the Help link, which waits for Q-039. Dec 28: More menu has Help / User Guide. Hosted web opens `/guide.html`; extension and desktop open `https://promptlab.tools/guide.html`. Unit tests cover both hrefs. PR 419 merged as `6b67b2f9`. The live hosted bundle contains Help / User Guide and `/guide.html`. Signed-in More menu was not clicked because `/app/` requires Clerk sign-in.

- [x] **Q-045** — Archive the old sprint plan and implementation plan
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T02:56:12-05:00`
  - `lease_until:` `2026-12-26T04:56:12-05:00`
  - `branch_or_pr:` direct to `main`
  - `done_when:` `prompt-lab-source/docs/next-3-sprints-plan.md` and `IMPLEMENTATION_PLAN.md` are marked archived, neither claims to be active, inbound links still work, and `docs:check` passes.
  - `notes:` Priority P3. Documentation. The sprint plan still says its status is active. User journey audit, Dec 24, approved for the queue by Dave. Done Dec 26. Both files carry an archived status in place, so links still work.

- [ ] **Q-046** — Erase synced data when a Prompt Lab account is deleted
  - `reconciliation_2026-12-28:` Prepare the webhook configuration, nonsecret verification and disposable-account test independently. The Dec 27 owner record says Dave scheduled credential setup for his next desk session; current setup remains unverified. Do not handle or expose secrets.
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` A Clerk webhook for `user.deleted` points at `/api/sync/clerk-webhook`, `CLERK_WEBHOOK_SIGNING_SECRET` is set in Vercel Production, the live endpoint no longer answers 503, and deleting a disposable test account removes its synced rows. Old and new settings are recorded without the secret.
  - `notes:` Priority P1. Backlog row `442255fc8f4481b69303ec41d679402a`. Checked Dec 26: account sync is live and the endpoint answers 503 "Account sync webhook is not configured." Settings only (rollout step R7 in `ACCOUNT_SYNC_DESIGN.md`). Needs the Clerk and Vercel dashboards in a signed-in browser. Users can erase their copy from the sync panel meanwhile. Needs Dave: create the Clerk endpoint and paste its signing secret into Vercel Production, because agents do not handle secrets. Tried Dec 26: the Clerk connector's dashboard session is refused on the Webhooks page (403) and Chrome was not connected. After it is saved, an agent redeploys, checks that the endpoint answers 401 to an unsigned call, and tests erasure with a disposable account.

## Daybreak follow-up (Dec 26, 2026)

- [x] **Q-047** — Require explicit Stripe customer ownership
  - `status:` `done`
  - `claimed_by:` `codex:cloud`
  - `claimed_at:` `2026-12-26T08:20:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` `23d12d2b`
  - `done_when:` Reused email alone cannot grant billing access. Test legitimate and mismatched accounts.
  - `notes:` Priority P1. Done 2026-12-27. [Merged 23d12d2b](https://github.com/DaveHomeAssist/prompt-lab/commit/23d12d2b2477bdd3f303b690c102eedb8a6f8a60). License, checkout and portal require matching Clerk ownership. All 386 API tests and five GitHub workflows passed. Full Daybreak rescan 009f57df did not report this issue. See Notion prompt-lab/Q-047 for Daybreak details.

- [x] **Q-048** — Check mobile prompts before provider requests
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T03:38:09-05:00`
  - `lease_until:` `2026-12-26T05:38:09-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Mobile checks the final payload and cancels unsafe sends before any network call.
  - `notes:` Priority P1. See Notion prompt-lab/Q-048 for Daybreak details. Done 2026-12-26: mobile Run checks the exact request with the shared scanner; redact, send anyway or cancel. Browser test proves cancel makes no request.

- [x] **Q-049** — Protect labeled secrets in sends and bug reports
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T03:59:34-05:00`
  - `lease_until:` `2026-12-26T05:59:34-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx`
  - `done_when:` Representative fake credentials stay out of provider payloads and public reports.
  - `notes:` Priority P1. See Notion prompt-lab/Q-049 for Daybreak details. Done Dec 26: the app and the bug report endpoint now run one engine (`shared/piiEngineCore.js`) over the shared spec, with three new detectors for labelled secrets, possible secrets and Basic credentials. The same types block saving in the authoring mode review. iOS reads the same spec.

- [x] **Q-050** — Restrict production smoke secrets to trusted runs
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/416`
  - `done_when:` Verify external environment restrictions and demonstrate non-main runs cannot access secrets.
  - `notes:` Priority P1. See Notion prompt-lab/Q-050 for Daybreak details. Check existing work before claiming. Done Dec 28: Notion row is Done. PR 416 merged as `e97d1b5b`. QUEUE.md was left open after that merge and is reconciled here.

- [x] **Q-051** — Pin release actions and narrow write permissions
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/416`
  - `done_when:` Release dependencies use reviewed immutable revisions and only publishing receives write access.
  - `notes:` Priority P1. See Notion prompt-lab/Q-051 for Daybreak details. Check existing work before claiming. Done Dec 28: Notion row is Done. PR 416 merged as `e97d1b5b`. QUEUE.md was left open after that merge and is reconciled here.

- [x] **Q-052** — Bound JSON imports before parsing
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:12:59-05:00`
  - `lease_until:` `2026-12-26T07:12:59-05:00`
  - `branch_or_pr:` [PR 413](https://github.com/DaveHomeAssist/prompt-lab/pull/413)
  - `done_when:` Oversized files are rejected before full reads on all affected surfaces and valid imports still work.
  - `notes:` Priority P2. See Notion prompt-lab/Q-052 for Daybreak details. Web pack and profile imports refuse oversized files before reading them. The iPhone and iPad part is written and goes through a pull request for its build checks. Web and iPhone parts merged Dec 26, 2026. iPhone and iPad builds and tests passed on 6e7defe7.

- [x] **Q-053** — Enforce shared telemetry limits without Redis
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:21-05:00`
  - `lease_until:` `2026-12-26T07:15:21-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Multiple instances share a bounded admission budget or reject writes safely.
  - `notes:` Priority P2. See Notion prompt-lab/Q-053 for Daybreak details. Done Dec 26: every instance reads one daily row count from the database, default 50,000, and writes nothing when it is reached or cannot be read.

- [x] **Q-054** — Detect OpenRouter keys in sensitive-data checks
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T04:12:55-05:00`
  - `lease_until:` `2026-12-26T06:12:55-05:00`
  - `branch_or_pr:` `claude/project-thread-a76xfx`
  - `done_when:` Synthetic supported keys trigger preflight while ordinary text passes.
  - `notes:` Priority P2. See Notion prompt-lab/Q-054 for Daybreak details. Done Dec 26 with Q-049: `sk-or-` keys are caught, and the prose cases still pass.

- [x] **Q-055** — Prevent unauthorized GitHub issue creation
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:04:22-05:00`
  - `lease_until:` `2026-12-26T07:04:22-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Anonymous submissions cannot create issues using service credentials. Test the authorized flow.
  - `notes:` Priority P2. See Notion prompt-lab/Q-055 for Daybreak details. Done Dec 26: only a verified web session may use the GitHub token, 10 reports per account and 50 in total a day in the shared store. Everyone else gets the prefilled GitHub form.

- [x] **Q-056** — Isolate first sync during account changes
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T04:59:17-05:00`
  - `lease_until:` `2026-12-26T06:59:17-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Switching accounts mid-sync never sends the previous library to the new account.
  - `notes:` Priority P2. See Notion prompt-lab/Q-056 for Daybreak details. Done Dec 26: a sync now stops when the account changes, reproduced and tested in `accountSwitchIsolation.test.jsx`.

- [x] **Q-057** — Bound preset preview duplicate checks
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/418`
  - `done_when:` Large packs remain responsive and duplicate decisions match expected results.
  - `notes:` Priority P2. See Notion prompt-lab/Q-057 for Daybreak details. Check existing work before claiming. Done Dec 28 in PR 418, merged as `b20c8184`. Shared import budgets apply before the preview, and exact body matches stay complete after the cap.

- [x] **Q-058** — Enforce account sync byte limits
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/418`
  - `done_when:` Request and identifier bytes count toward enforced limits with boundary tests.
  - `notes:` Priority P2. See Notion prompt-lab/Q-058 for Daybreak details. Check existing work before claiming. Done Dec 28 in PR 418, merged as `b20c8184`. The Notion row records the migration applied to production on Dec 29, with enforcement checked at function level.

- [x] **Q-059** — Prevent deleted sync data from returning
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `https://github.com/DaveHomeAssist/prompt-lab/pull/418`
  - `done_when:` Stale sessions and secondary devices cannot restore deleted data. Coordinate with Q-046.
  - `notes:` Priority P2. See Notion prompt-lab/Q-059 for Daybreak details. Check existing work before claiming. Done Dec 28 in PR 418, merged as `b20c8184`. The Notion row records the migration applied to production on Dec 29. Not run: a full erase with a signed-in test account, which belongs with Q-046.

- [x] **Q-060** — Protect secure fields in Windows and Linux Highlight
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:18:54-05:00`
  - `lease_until:` `2026-12-26T07:18:54-05:00`
  - `branch_or_pr:` [PR 414](https://github.com/DaveHomeAssist/prompt-lab/pull/414)
  - `done_when:` Secure or unverifiable fields cannot send sensitive selections to providers.
  - `notes:` Priority P2. See Notion prompt-lab/Q-060 for Daybreak details. Done Dec 26: Windows refuses password fields before copying. Linux, and Windows fields that cannot be checked, wait for Send to enhance. Not checked on a real Windows or Linux desktop.

- [x] **Q-061** — Move desktop provider keys out of WebView storage
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:23:36-05:00`
  - `lease_until:` `2026-12-26T07:23:36-05:00`
  - `branch_or_pr:` [PR 414](https://github.com/DaveHomeAssist/prompt-lab/pull/414)
  - `done_when:` Keys migrate to protected storage and plaintext copies are removed after successful migration.
  - `notes:` Priority P2. See Notion prompt-lab/Q-061 for Daybreak details. Done Dec 26: keys move to the system keychain and the old copy is removed once the keychain reads back the same values. Not checked on a real installed app. Ships with the next desktop release.

- [x] **Q-062** — Protect shared hosted-model capacity
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:56-05:00`
  - `lease_until:` `2026-12-26T07:15:56-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Distributed anonymous traffic cannot consume the entire shared allowance. Verify legitimate use.
  - `notes:` Priority P2. See Notion prompt-lab/Q-062 for Daybreak details. Done Dec 26: callers without an account share at most a quarter of each day, in runs and in dollars. HOSTED_ANONYMOUS_SHARE_PERCENT changes it.

- [x] **Q-063** — Bound Stripe Checkout session creation
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:56-05:00`
  - `lease_until:` `2026-12-26T07:15:56-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Repeated requests reuse or limit sessions while legitimate checkout remains available.
  - `notes:` Priority P2. See Notion prompt-lab/Q-063 for Daybreak details. Done Dec 26: 10 checkout attempts per account in 10 minutes, counted in the shared store before any Stripe call. Stripe already replays one session per plan in that window.

- [x] **Q-064** — Cap telemetry identity allocations
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:21-05:00`
  - `lease_until:` `2026-12-26T07:15:21-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` New anonymous identities cannot allocate unlimited Redis keys across instances.
  - `notes:` Priority P2. See Notion prompt-lab/Q-064 for Daybreak details. Done Dec 26: new device records share one daily cap, default 5,000. Known devices and withdrawals carry on past it.

- [x] **Q-065** — Remove historical contact links on telemetry withdrawal
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:21-05:00`
  - `lease_until:` `2026-12-26T07:15:21-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Withdrawal clears earlier mappings after contact changes and clearing.
  - `notes:` Priority P2. See Notion prompt-lab/Q-065 for Daybreak details. Done Dec 26: one contact record per device, replaced or removed on change. Withdrawal also clears that device in the older records named by email.

- [x] **Q-066** — Verify telemetry identity and preserve device withdrawal
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:21-05:00`
  - `lease_until:` `2026-12-26T07:15:21-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Unverified events cannot bind arbitrary contacts or block valid device withdrawal.
  - `notes:` Priority P2. See Notion prompt-lab/Q-066 for Daybreak details. Done Dec 26: a contact email is kept only under the device that sent it, and withdrawals have their own request allowance.

- [x] **Q-067** — Share desktop token verification limits
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-26T05:15:56-05:00`
  - `lease_until:` `2026-12-26T07:15:56-05:00`
  - `branch_or_pr:` `main`
  - `done_when:` Production limits hold across instances and fail safely when shared storage is unavailable.
  - `notes:` Priority P3. See Notion prompt-lab/Q-067 for Daybreak details. Done Dec 26: production refuses desktop sign-in for a moment when the shared store is missing or failing. It no longer counts per instance.

- [x] **Q-068** — One menu name per place, no duplicate entries
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` Every menu, button and palette entry uses the tab names Write, Library, Compose, Evaluate and Scratch, repeated entries are gone, and controls stay where they are.
  - `notes:` Priority P3. Dave chose option A of `docs/MENU_REORGANIZATION_PROPOSAL.md` on Dec 26. The palette still finds the old names. More on a 320 pixel phone was past the screen edge and is reachable now. Checks: 2,419 unit tests, 237 node tests, 171 hosted browser tests, extension browser suite. Four extension browser tests also fail on `main` without this change (five-features at 400 and 768, library-routes R25 and R31): they expect older screens and are not part of this task.

- [x] **Q-069** — Say in the landing FAQ what syncs to a signed-in account
  - `reconciliation_2026-12-28:` Q-071 records the in-app sync details update. Q-028's remaining Privacy/Terms text stays under the explicit legal approval rule; non-legal reconciliation can proceed.
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` The answer to "Where are my prompts stored?" separates browser storage from signed-in Library sync, matches what the sync code sends, and a test checks it.
  - `notes:` Asked for by Dave on Dec 28, FAQ only. The live web build has sync on. The code also syncs project profiles, which the in-app sync details do not list. The other passages of the Q-028 draft still wait for Dave's approval.

- [x] **Q-070** — Test the signed-in Library sync round trip and what never leaves the device
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` Mocked tests run the real engine and transport on two devices through an add, an update, a delete and an empty Library, and prove that drafts, Scratch, runs, evaluations, provider keys and settings never enter a request.
  - `notes:` Asked for by Dave on Dec 28. Add, edit and delete were already covered against the real SQL in `supabase/tests/sync-engine.e2e.test.mjs`. The empty Library and the local-only categories were not. No mismatch was found, so no product code changed. Seen while checking: the pull limit test in `security.test.mjs` can fail when its 12 calls cross a minute boundary. Q-058 and Q-059 are separate and were not touched.

- [x] **Q-071** — Name project profiles in the app's sync details
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` The sync panel lists every category the sync payload carries, and a test fails when the two differ.
  - `notes:` Asked for by Dave on Dec 28. One line in `AccountSync.jsx` changed, and sync behavior did not. The delete confirmation is Q-072.

- [x] **Q-072** — Name everything "Delete my synced data" removes
  - `status:` `done`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `main`
  - `done_when:` The confirmation names every category the delete removes, and a test compares it with the SQL function and the sync payload.
  - `notes:` The wording landed in `f5d5ceb7`. This adds the test that fails if the delete, the payload and the wording drift apart. No product code changed and no real delete was run.

- [x] **Q-073** — Release 1.10.0 for the extension and desktop app
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2026-12-29T06:36:00-05:00`
  - `lease_until:` `2026-12-29T10:36:00-05:00`
  - `branch_or_pr:` direct to `main`
  - `done_when:` `v1.10.0` is published with installers for macOS, Windows and Linux whose hashes were checked, and the Chrome Web Store package is ready for Dave to upload.
  - `notes:` Dave chose "Release 1.10.0" on Dec 29, knowing the installers are unsigned. Steps are in `prompt-lab-source/docs/RELEASE_PREP_2026-12-26.md`. Dave uploads the store package.
  - `result:` Published Dec 29 from `42f9e569` by release run 52520008551, not a prerelease. The dmg, exe, msi, deb and AppImage were downloaded and their SHA-256 values match the ones GitHub lists. They were not opened on real Mac or Windows machines. The store package from the same commit is ready for Dave to upload.

- [x] **Q-074** — Land the Chat context choices and the desktop Enhance layout for small windows
  - `status:` `done`
  - `claimed_by:` `claude:mickey`
  - `claimed_at:` `2026-12-29T06:52:41-05:00`
  - `lease_until:` `none`
  - `branch_or_pr:` `claude/project-thread-yzb4ht`, direct to `main`
  - `done_when:` Both features pass the section 7 checks on current `main` with Node 22, land after `v1.10.0` is published, and are confirmed on the live app.
  - `notes:` Uncommitted December work on `fix/enhance-split-native`, not on `main` before this. v1.10.0 is published, so the hold is over. Combined with Run Cases (`c4926c9c`) and its test fix (`4c92ce1c`), and retested on Node 22 before landing.
  - `result:` On `main` Dec 29 as `9782b595`. Landing CI, Extension CI and Production Gate passed there, and it deployed to production at 8:43 AM ET. Its own Desktop Build was cancelled by the next push, but Desktop Build passed on the same product code at `f0b77a40` and on `ae12f778`. Checked live: the scripts promptlab.tools serves contain the new Chat controls and no longer contain the old checkbox. Not checked: using Chat while signed in on the live site, because the app needs an account. The Enhance layout is desktop only and is not in the v1.10.0 installers, so it ships with the next desktop release. On this Mac 15 browser tests fail with and without this change; GitHub's runs pass.

- [x] **Q-075** — Make Run Cases say what it does, then run the saved prompt
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` First, the Run Cases controls say that they check the rewrite of the case input. Then a run sends the saved prompt with the case input and checks the model's answer, with failing tests first, the same sensitive data check before sending, and earlier run records still readable.
  - `notes:` Priority P2. Backlog row `3f0255fc8f44811d8794c092ba1bb88f`, option TC-C. Start after Q-073. Today `runTestCaseJob` in `useExecutionFlow.js` sends the case input through `buildEnhancePayloadFor`, so the saved prompt is never used.
  - `result:` The control had already been relabelled Test Enhancer, so the first step was met. It is Run Cases again and now sends the saved prompt (improved text, or the original) with the case input, then checks the plain answer. A prompt with one variable takes the input in that variable; otherwise the prompt goes as instructions. The sensitive data check covers both. Cut off, empty and missing prompt cases never count as a pass. No record format change, so earlier runs stay readable. Checked with unit tests and stubbed browser tests, not with a paid model run. The first release attempt, `eebfba45`, was stopped by the gate: a browser test seeded three cases in the same instant and assumed their order. The test now gives them fixed times.

- [x] **Q-076** — Fix Production Smoke activation save after the first-screen change
  - `status:` `done`
  - `claimed_by:` `grok:cloud-agent`
  - `claimed_at:` `2026-12-30T13:10:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` [PR 424](https://github.com/DaveHomeAssist/prompt-lab/pull/424)
  - `done_when:` Production Smoke's activation tests save the reused draft through the header More menu at 375px and 1440px, a local first-screen test covers that path, and the change is merged with green CI.
  - `notes:` Four scheduled Production Smoke runs failed from Dec 29 1:00 PM ET through Dec 30 7:00 AM ET. Last pass was Dec 29 7:00 AM ET on `73facaf7`. After Q-043 (`ae12f778`) the hosted first screen no longer shows a page-level Save as new prompt button. `production-activation.spec.js` still clicked that button after New Prompt. The Google Analytics banner is not on `/app/` and did not intercept the click.
  - `result:` Merged as `e09cb47f`. The scheduled Production Smoke runs have passed since Dec 30. Notion tracks this task as Q-077; its Q-076 is a different, finished row. Closed Jan 2, 2027 from that evidence, not by the agent that claimed it.

- [x] **Q-078** — Reconcile Chrome Web Store support-report disclosure
  - `status:` `done`
  - `claimed_by:` `codex:dot`
  - `claimed_at:` `2026-12-31T14:53:17.846Z`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` Listing and reviewer justification match the v1.10.0 extension's explicitly submitted bug-report request and optional attachment, without editing public privacy policy, product behavior, or store submission. Docs checks and no-send fixtures pass.
  - `notes:` Priority P2. Q-073 desktop release is complete; actual CWS upload and submission remain Dave's. Record package evidence independently.
  - `result:` Dec 31: corrected the two store documents in `669260a90dd446c8d6e092626d37540ef6cbfecb`, verified Node 22.24 docs checks (30 files, 0 lint issues; 4/4 contracts) and 5/5 mocked reporter tests. Candidate Docs CI 52985660832; exact main Docs CI 52985744229, API Safety 52985744180, Version 52985744295, Extension CI 52985744136 and Production Gate 52985744150 all succeeded. Vercel commit status confirms deployment completed. Separate exact-tag v1.10.0 candidate rebuilt and saved privately (Q-073 release receipt): manifest/ZIP/personal-data scanner and 9 compiled no-send assertions passed; unpacked browser and screenshots unverified because Chromium unavailable. No privacy policy, product, store upload or report submission changed.

### Phase 6 — Sprint from the Issue Backlog (Jan 2, 2027)

Every task above was done or waiting on Dave, so these came from open backlog rows that need nothing from him.

- [x] **Q-079** — Fix the six browser tests no workflow runs, then run them in CI
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2027-01-02T04:15:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` For each of the six failures the cause is recorded as app or test, the right side is fixed without weakening a check, both spec files pass in full, and a workflow that runs on matching changes includes them.
  - `notes:` Priority P2. Backlog row `442255fc8f448139a7ace1da51d67709`. `responsive-shell.spec.js` (4 tests) and `library-routes.spec.mjs` (R25, R31).
  - `result:` On `main` Jan 2 in `f6a5f32a` and `4ce11c5c`. All six were out of date tests; the app was right. The header hides the saved count at 1280px and below since `7d356dd6`, so the shell tests read the Library heading there and a new 1440px case keeps the header check. R25 and R31 follow the tab order and editing banner that changed in `9d3842fe`, `d7240ede` and `1499f00f`. Desktop Build now runs both files.

- [x] **Q-080** — Capture feature requests and feedback without sending them
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2027-01-02T04:15:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` Help menu, command palette and a shortcut open one dialog for a bug or a feature request; it appends a dated entry with version, revision, shell and view to a Scratch feedback note or copies Markdown; nothing leaves the device on those paths; the existing bug report send still works.
  - `notes:` Priority P2. Backlog row `402255fc8f448100b411f4a4a101b4a9`. Approved by Dave in D-017 (D-INT-3 option A), specified in `docs/OCTOBER_INTAKE_BRIEF.md` Slice 4. The bug report send shipped in PR 368; this is the part left open.
  - `result:` On `main` Jan 2 in `7692ecd5`, `901c31e9` and `cfe9534c`. One dialog for a bug or a feature request opens from More, the command palette, desktop Help and Ctrl or Cmd + `/`. It adds a dated entry to a Scratch feedback note or copies Markdown, and sends nothing on those paths. Sending a bug report is a separate button and still works. The last commit fixes text typed as the dialog opened being cleared. The menu item's name is Q-084. Not checked: signed in on the live site, because that needs an account.

- [x] **Q-081** — Check that General enhance mode makes no coding or agent assumptions
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2027-01-02T04:15:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` The instructions sent for General mode, General task and General target are read and covered by tests that fail if coding or agent wording appears; any gap is fixed in the smallest way.
  - `notes:` Priority P2. Backlog row `402255fc8f4481778c27fbf01684fe2e`. Approved by Dave in D-017 (D-INT-4 option A): verify first, build only what is missing.
  - `result:` On `main` Jan 2 in `de050572`. General mode was already neutral, so no app code changed. Nine tests now fail if coding or agent wording appears. Three invented prompts run by a Claude agent came back with no such framing; no paid provider run was made.

- [x] **Q-082** — Bring the docs agent workflow and the release records back in line
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2027-01-02T04:15:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` `notion-docs-agent.yml` uses the same action versions as the other workflows, `RELEASE_GATES.md` is re-verified at 1.10.0, `AGENTS.md` no longer contradicts itself on deploys, stale backlog rows are closed with evidence, and `project-progress/` is refreshed.
  - `notes:` Priority P3. Backlog rows `424255fc8f4481d48c84eb20b42a4f8b` and `43c255fc8f44817b8c33defb1bef2820`. No release, tag or store submission.
  - `result:` On `main` Jan 2 in `09b33b3a`. The docs agent workflow uses the same action versions as the rest and a test compares them. `RELEASE_GATES.md` is re-verified at 1.10.0 and `AGENTS.md` no longer contradicts itself on deploys. The separate channel rules file is not in this repository, so it was not changed.

- [x] **Q-083** — Stop Provider Settings undoing a choice made before stored settings load
  - `status:` `done`
  - `claimed_by:` `claude:cloud-thread`
  - `claimed_at:` `2027-01-02T05:10:00Z`
  - `lease_until:` `none`
  - `branch_or_pr:` direct to `main`
  - `done_when:` The form takes no input until stored settings are in it, a unit test fails without the fix, and the hosted model browser test passes on repeats.
  - `notes:` Priority P2. Found by the full checks for Q-080. The hosted model test failed 3 of 20 runs on `b6c83601`, before this work.
  - `result:` On `main` Jan 2 in `0e5f31bb`. A late load could replace the chosen model, and an early Save could write defaults over stored keys. The form is disabled until the load settles. The browser test passed 40 of 40. The same push met four new advisories against `ws`, fixed by moving the pin to 8.23.4 in `80b870b8`.

- [ ] **Q-084** — Decide the name of the menu item that opens the feedback dialog
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Dave's pick is recorded and built.
  - `notes:` Priority P3. Waiting on Dave. A (recommended): rename Report a problem to Feedback. B: keep it. C: two menu items.

- [ ] **Q-085** — Decide whether to build the macOS Services menu entry for Enhance
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Dave's pick is recorded and carried out.
  - `notes:` Priority P3. Waiting on Dave. Backlog row `43c255fc8f448122be08ea13575fa107`. A (recommended): drop it and remove the code note. B: build it. C: keep it as a later idea.

- [ ] **Q-086** — Decide what happens to held budget when a hosted run fails to connect
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Dave's pick is recorded, built if A, and documented in the proxy code.
  - `notes:` Priority P3. Waiting on Dave. Backlog row `424255fc8f4481f88acdd904f9a47379`. A (recommended): return it on connection errors, keep it on timeouts. B: keep every reservation.

## Scope and deferred items

Scope is a 2-week estimate (capacity not fixed). Deferred out of this window: Tauri Mobile per ADR D-011, Prompt Lab Server, Dave-gated live DaveLLM run, CWS/TestFlight submissions, buyer metrics page pending data.
