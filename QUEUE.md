# Prompt Lab 2-Week Cross-Agent Work Queue

## How to Claim

Git-backed lock flow for Grok Bots, Codex, and Claude:

1. `git fetch origin && git pull --rebase origin main`
2. Pick the highest-priority `open` task whose dependencies are `done` (or reclaim a `claimed` task only if `lease_until` expired >15m and its branch/PR has no commits in 30m)
3. Update `status: claimed`, `claimed_by: <agent>:<host-or-bot>` (e.g. `grokbot:preamp`, `codex:mickey`, `claude:duncan`), `claimed_at`, and `lease_until` (+2h), commit `queue: claim Q-XXX (<agent>)`, push to `main` (on push conflict, `git pull --rebase` and pick the next `open` task; never force-push)
4. Execute on a feature branch, verify tests/CI, merge when green (Dave's Dec 15 rule: merges/deploys do not wait for approval), then mark `[x]` / `status: done` with verification proof in `notes:`
5. Park tasks requiring spending, destructive deletions, external sends, or Notion writes (Dec 20 Notion hold) as `status: blocked`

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
  - `notes:` `#400` already notes quota via `storageHealth.js` (`isQuotaError` L6–13; `saveJson` L70–77; `desktopSessionSet` L294–297) and Draft/Library banners (`App.jsx` L1441, L1553). Scratch in-panel status was still generic (`ScratchSidePanel.jsx` L276). PR #406 shows storage-full recovery copy on Scratch save failure and Library `saveError`, and adds Vitest coverage (`storageHealth.test.js`, `App.storageQuotaBanners.test.jsx`, Scratch/desktop-smoke). Local: extension Vitest 202 files / 2238 passed; node --test 237 passed; extension + web builds pass.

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

- [ ] **Q-005** — Validate Skydive Custom Authoring Mode (zero-code first) across 3 acceptance cases
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Draft `Skydive` custom authoring mode passes all 3 acceptance cases across `Refined`/`Expanded`/`Rebuilt` and decision is recorded on built-in promotion.
  - `notes:` needs Dave: confirm creating/testing Skydive custom mode in hosted Prompt Lab.

- [ ] **Q-006** — Verify Duncan installed-app sync status (`C:\Users\Public\PromptLabSmoke\prompt-lab-desktop.exe`)
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Confirmed whether working sync runs in Duncan's installed app vs. Sync Test app, and cutover completed if approved.
  - `notes:` needs Dave: saved allow rule excludes installed app data on Duncan; awaiting confirmation.

- [ ] **Q-007** — Reconcile Notion Canonical Hub (`31f255fc`) and Issue Backlog (`177c6bc5`)
  - `status:` `blocked`
  - `claimed_by:` `none`
  - `claimed_at:` `none`
  - `lease_until:` `none`
  - `branch_or_pr:` `none`
  - `done_when:` Canonical Hub updated from `Health: Red` to `Green`; `#393`, `#400`–`#404`, and already-fixed backlog rows marked `Done`; empty `"B"` row archived.
  - `notes:` blocked by Dec 20 Notion write hold; resume once Dave lifts Notion write pause.

### Phase 3 — Paid path

- [ ] **Q-008** — Keep the chosen Pro plan on screen through signed-out sign-in and sign-up
  - `status:` `claimed`
  - `claimed_by:` `claude:mickey`
  - `claimed_at:` `2026-12-24T04:51:00-05:00`
  - `lease_until:` `2026-12-24T06:51:00-05:00`
  - `branch_or_pr:` `fix/pro-signin-plan-context`
  - `done_when:` A signed-out visitor who opens either Pro price sees that plan and price on the sign-in and sign-up screens at desktop and 390 px, the choice survives to the upgrade dialog, tests cover monthly, annual, no upgrade parameter and an invalid period, and the change is read back live.
  - `notes:` Live on Dec 24: the Pro button shows the plan on sign-in, but Sign up leaves for `accounts.promptlab.tools/sign-up` with no plan and no return URL, and `?upgrade=pro&period=annual` without `source` shows the generic screen.

## Scope and deferred items

Scope is a 2-week estimate (capacity not fixed). Deferred out of this window: Tauri Mobile per ADR D-011, Prompt Lab Server, Dave-gated live DaveLLM run, CWS/TestFlight submissions, buyer metrics page pending data.
