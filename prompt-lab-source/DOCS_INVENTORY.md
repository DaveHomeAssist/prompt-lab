# Prompt Lab Documentation Inventory

Updated: 2026-09-05

## Canonical Source Rules

- `../README.md` is the contributor entry point for the repo.
- `ARCHITECTURE.md` is the canonical system architecture reference.
- `ROADMAP.md` is the canonical forward-looking product/runtime roadmap.
- `docs/release-versioning.md` is the canonical release version, bump, validation, tag, and development-build identity contract.
- `prompt-lab-extension/VERSION_HISTORY.md` is the canonical multi-surface changelog.
- `../prompt-lab-ios/README.md` is the canonical native-app scope and verification reference.
- `../contracts/promptlab-enhance-contract-v1.json` is the React/native enhance-contract source of truth.
- `prompt-lab-web/index.html` is the authoring source for the public landing page.
- `prompt-lab-web/public/` is the preferred authoring source for auxiliary public HTML docs where a source copy exists.
- `../docs/` is the generated GitHub Pages mirror, not the production Vercel source or preferred authoring location.
- Root operational docs like `../PROJECT_CONTEXT.md` and `../SESSION_HANDOFF_PROMPT.md` are working context artifacts, not canonical product docs.

## Canonical Repo Docs

| Path | Scope | Status | Notes |
|---|---|---|---|
| `../README.md` | Repo entry point | Active | High-level product summary, live surfaces, project structure, and local development commands. |
| `../AGENTS.md` | Project operating notes | Active | Current repo rules, issue tracker, and session log. |
| `ARCHITECTURE.md` | Canonical system architecture | Active | Runtime layout across landing, hosted web app, extension, desktop, proxy, and shared frontend. |
| `ROADMAP.md` | Product and release priorities | Active | Current shipped state and near-term priorities. |
| `DOCS_INVENTORY.md` | Docs map and source-of-truth rules | Active | Inventory of major docs, public-doc authoring rules, and maintenance notes. |
| `docs/NOVEMBER_INTAKE_BRIEF.md` | November feature intake | Active | Backlog links, first code-copy slice, acceptance and later product decisions. |
| `docs/LIBRARY_COMPATIBILITY_CONTRACT.md` | Library shell and transfer contract | Active | Canonical search/sort, local storage, explicit export/import synchronization, field compatibility, and runtime proof boundaries. |
| [`docs/library-organization.md`](docs/library-organization.md) | Library organization workflow | Active | Backup, profile-scoped filing, Favorites, reload verification, and review after a large import. |
| `docs/project-profiles.md` | Project profile import format | Active | Schema and example for the local project-profile file, plus how a profile is sent and stored. |
| `docs/account-library-sync.md` | Account library sync proposal | Draft | Reconciled plan: chosen iCloud Drive folder first, hosted second; complete history/backups and shared app/API library. Runtime and hosted provider pending. |
| `docs/account-library-sync-slices.md` | Account library sync build plan | Draft | Revised gated stages A1 to A4 for folder storage, then B1 to B3 for hosted storage. Supersedes web-first execution prompts; no implementation authorized. |
| `docs/DESKTOP_ACCEPTANCE_CHECKLIST.md` | Desktop operator acceptance | Active | Candidate/artifact provenance, local fixture, native lifecycle checks, rollback, and explicit unresolved platform gates. |
| `docs/release-versioning.md` | Release versioning contract | Canonical | Defines the next release, version source of truth, required bump/check tooling, release tag guard, and development build identity. |
| `NOTION_DOCS_AGENT.md` | Notion automation setup | Active | Documents the manual-only, dry-run-first workflow and the credentials required for an explicit live sync. |
| `IPAD_NATIVE_APP_PLAN.md` | Native implementation and release plan | Active | Tracks implemented M0-M3 scope and the blocked M4 distribution inputs. |

## Recovered engineering references

- `docs/LEGACY_RECOVERY_BRIEF.md`: approved recovery scope, exclusions and acceptance.
- `docs/VERCEL_RESPONSE_INCIDENT_2026_04_29.md`: sanitized historical response-completion postmortem.
- `docs/RECOVERED_QA_ACCEPTANCE.md`: current test mappings and explicitly open runtime checks.
- `prompt-lab-web/public/packs/image-generation.json`: optional image prompt pack, downloaded and imported through the existing Library workflow.

## Surface Docs

| Path | Scope | Status | Notes |
|---|---|---|---|
| `prompt-lab-extension/README.md` | Extension developer quickstart | Active | Source install, testing, and role of the MV3 side-panel shell alongside the web app and desktop shell. |
| `prompt-lab-desktop/README.md` | Desktop developer quickstart | Active | Documents Tauri build, packaging, and the shared frontend relationship to web and extension shells. |
| `prompt-lab-web/README.md` | Hosted web deployment quickstart | Active | Documents the public `promptlab.tools` landing page, hosted app URL, local dev, and Vercel deploy flow. |
| `../prompt-lab-ios/README.md` | Native iPhone/iPad quickstart | Active | Documents the focused SwiftUI v1, build/test commands, secure storage, scope, and verification evidence. |
| `../contracts/promptlab-enhance-contract-v1.json` | React/native contract | Active | Versioned enhance response and status boundary enforced by Vitest and XCTest. |
| `prompt-lab-extension/PERMISSIONS_JUSTIFICATION.md` | CWS review support | Active | Mirrors current MV3 permissions and host permissions. |
| `prompt-lab-extension/PRIVACY_POLICY.md` | Store/privacy disclosure | Active | Extension-scoped privacy disclosure describing local storage and provider-only transmission. |
| `prompt-lab-extension/CWS_SUBMISSION_CHECKLIST.md` | Release checklist | Active | Tracks remaining Chrome Web Store submission work. |
| `prompt-lab-extension/CWS_STORE_LISTING.md` | Store listing draft | Active | Extension-specific listing copy that now references the hosted web companion where appropriate. |
| `prompt-lab-extension/VERSION_HISTORY.md` | Release history | Active | Canonical changelog across extension, web, and desktop milestones. |
| `prompt-lab-extension/VERSION_REPORT.md` | Current release-state snapshot | Active | Separates package version, latest source tag, latest GitHub Release, and native app version. |
| `prompt-lab-extension/CHANGELOG_PLAIN_ENGLISH.md` | Non-technical release notes | Active | Product-facing summary of the current unreleased package line and historical releases. |
| `prompt-lab-extension/PROVIDER_FIXTURE.md` | Test-provider reference | Active | Deterministic zero-cost `callModel` fixture: scenarios, contract parity, and how to install it in a test shell (DHA-12). |
| `prompt-lab-extension/PROMPT_QUALITY_CORPUS.md` | Prompt corpus reference | Active | Versioned prompt-quality corpus, its selection criteria, and how recorded expectations are re-measured (DHA-11). |
| `prompt-lab-extension/GOLDEN_RESPONSE_THRESHOLD.md` | Golden regression reference | Active | What the regression verdict means and the measurements justifying `DEFAULT_GOLDEN_THRESHOLD` (DHA-13). |
| `vercel.json` | Vercel config | Active | Root build config for the hosted web deployment, including `/app` rewrites and `/api` passthrough. |
| `api/proxy.js` | CORS proxy edge function | Active | Domain-allowlisted pass-through proxy for provider APIs. |
| `.vercelignore` | Vercel upload filter | Active | Excludes local dependencies, build artifacts, and Tauri output from deployments. |
| `prompt-lab-web/mobile/` | React mobile prototype | Active | Separate touch-first React UI built at `/mobile/`; not the shared workbench or an installed mobile release. |
| `MOBILE_DEPLOYMENT_ROADMAP.md` | Tauri Mobile alternative | Deferred | Retained fallback/reference; ADR D-011 selected the implemented native SwiftUI route. |

## Documentation governance / reference

| Path | Scope | Status | Notes |
|---|---|---|---|
| `docs/docs-style-guide.md` | Documentation authoring rules | Active | Naming, tone, source-of-truth, markdown conventions, and docs update checklist. |
| `docs/docs-map.md` | Audience and task-based docs map | Active | Routes contributors to the right canonical, supporting, and working docs. |
| `docs/glossary.md` | Shared terminology reference | Active | Standardizes product-surface, UI, and documentation terms. |
| `.markdownlint-cli2.jsonc` | Markdown lint config | Active | Root docs-lint scope and rule overrides for repo markdown. |
| `../.lychee.toml` | Internal docs link-check config | Active | Offline link validation config for markdown and HTML docs. |
| `../.github/workflows/docs-ci.yml` | Docs CI workflow | Active | Runs markdown lint and internal link validation for docs-facing changes. |
| `../.github/workflows/notion-docs-agent.yml` | Notion docs workflow | Active | Manual dispatch only; defaults to a credential-free dry run and requires `main` plus both Notion secrets for a live write. |

## Internal Technical Docs

| Path | Scope | Status | Notes |
|---|---|---|---|
| `docs/CURRENT_MENU_SYSTEM.md` | Every visible menu control | Active | Location, purpose and route of each control, checked in the running app on 2026-12-26. |
| `docs/MENU_REORGANIZATION_PROPOSAL.md` | Menu changes proposed to Dave | Active | Keep, move, merge or remove call for each control, with reasons. Waiting for a decision; nothing has shipped. |
| `docs/RELEASE_PREP_2026-12-26.md` | Next release preparation | Active | Changes since `v1.9.0`, recommended version, gate results and blockers for `v1.10.0`. Dave gave the go on 2026-12-29. |
| `docs/USER_JOURNEYS.md` | Users and journey status | Active | Source for who the product serves and which of the 21 journeys work, with proof and last checked date. |
| `docs/INTERVIEW_GUIDE.md` | Interview guide for Q-042 | Active | Who to interview, what to ask and how to record it without personal details. |
| `docs/feature-health-dashboard.md` | Feature health scores from 2026-08-09 | Archived | Never re-measured. `docs/USER_JOURNEYS.md` replaces it for current status. |
| `docs/enhancement-council-spec.md` | Enhancement Council specification | Active | Product and technical contract for independent multi-model or multi-lens enhancement, blind judgment, quality gates, persistence, cost controls, and rollout. |
| `docs/create-evaluate-restructure-plan.md` | Create/Evaluate implementation brief | Active | Phase 0 implementation brief for Create compression and Evaluate unification, including acceptance criteria and initial refactor boundaries. |
| `docs/next-3-sprints-plan.md` | Sprint plan from April 2026 | Archived | Replaced by `../QUEUE.md` and `ROADMAP.md`. |
| `docs/uxui-bold-restructure-spec.md` | UX/UI redesign spec | Active | Bold cross-surface UX/UI restructuring spec covering landing conversion, app-shell coherence, and phased execution. |
| `docs/uxui-bold-restructure-plan.md` | UX/UI slice 1 plan | Active | Task-by-task implementation plan for the first cross-surface redesign slice. |
| `docs/VIEWPORT_SHELL_OVERHAUL_PLAN.md` | Viewport shell overhaul plan | Active | Phased plan to remove whole-page vertical scrolling from the app shell and rebuild navigation, with measured diagnosis and production-monitoring guardrails. |
| `docs/PROMPT_NAMING_BRIEF.md` | Local prompt naming | Active | Custom title preservation and deterministic task-based suggestions; no AI naming calls. |
| `docs/OCTOBER_INTAKE_BRIEF.md` | October intake triage and slices | Active | Ratings for 23 Scratch-list requests, slices 0 to 7 (draft title fix, Scratch beside Write, sidebar views, artwork, feedback, notifications, build identity, menu manifest) and decisions D-INT-1 to D-INT-6 (D-017). Accepted 2026-10-26 with every recommended option. |
| `docs/LIBRARY_WORKSPACE_CONTROLS_BRIEF.md` | Library workspace controls | Active | L1 to L8: drawer, inspector sizing, unified navigation, palettes, artwork, portable stable folder IDs, four views and version tooling; verification and delivery tracked separately. |
| `docs/ENHANCE_WORKSPACE_REDESIGN_BRIEF.md` | Enhance workspace redesign brief | Active | Feature brief for the two-pane Create/Enhance workspace: findings verified against code, first layout-only slice, mockup corrections, acceptance, and decisions D-ENH-1 to D-ENH-6. D-ENH-1 to D-ENH-4 resolved 2026-10-15 (D-012); slice 1 merged behind a flag (PR #153). DEC-01 (D-013, 2026-10-17) makes the refinement workspace mockup the slice 2 reference; D-ENH-5 and D-ENH-6 open (D-014). Create annotations C1 to C7 and M1 planned 2026-10-17 into slices 2, 2A and 3; D-ENH-5 to D-ENH-8 resolved 2026-10-18 (D-014, D-015); slice 2A (prompt shortcuts, editing context bar) built for hosted web. |
| `docs/guardrails-guide.md` | Guardrails operating guide | Active | How the production smoke, layout invariant, and shell height contract work; how to run them, and exactly what to do when each one fails. |
| `docs/billing-policy.md` | Pro billing policy (draft) | Draft | Proposed refund, cancellation, failed-payment, dispute and entitlement-cache policy for Prompt Lab Pro, with operator notes; pending owner approval and legal review. |
| `docs/tokens-and-secrets.md` | Token and secret reference | Active | Every token PromptLab reads, where each lives (GitHub secrets, Vercel env, end-user device), what breaks without it, and rotation order. Names only, never values. |
| `docs/CODEBASE_AUDIT_2026-03-30.md` | Codebase audit and execution plan | Active | Audit of architecture, infrastructure, stale artifacts, UX gaps, and the executed top-five remediation batch. |
| `docs/SCRATCHPAD_SHORTCUTS.md` | Scratchpad shortcut policy | Active | Defines the supported scratchpad shortcuts and explicitly documents browser-reserved combos that are intentionally unsupported. |
| `docs/RUN_OBJECT_SCHEMA_RESEARCH.md` | Run-object schema analysis | Active | Research/reference material for run data modeling. |
| `docs/UX_AUDIT_2026-03-17.md` | Product UX audit | Active | Time-bounded audit; verify against current code before treating any finding as live truth. |
| `docs/ISSUE_TRIAGE_UPDATE_2026-03-24.md` | Import/library/search triage snapshot | Historical | Dated triage decisions for the import, library, and search issue set. Point-in-time record from 2026-03-24; verify each row against current code before acting on it. |
| `docs/DOCUMENTATION_SYSTEM_AUDIT_2026-03-20.md` | Documentation-system audit | Active | Current audit of documentation structure, duplication, drift, and maintenance recommendations. |

## Public Docs Authoring and Published Copies

| Path | Scope | Status | Notes |
|---|---|---|---|
| `prompt-lab-web/index.html` | Landing page authoring source | Active | Canonical authoring source for the public landing page. |
| `../docs/index.html` | Generated landing/docs copy | Active | Generated GitHub Pages mirror; currently matches the canonical web authoring source. |
| `prompt-lab-web/public/guide.html` | Guide authoring source | Active | Preferred source for the user guide. |
| `../docs/guide.html` | Published guide copy | Active | Published copy of the guide. |
| `prompt-lab-web/public/setup.html` | Setup doc authoring source | Active | Preferred source for setup instructions. |
| `../docs/setup.html` | Published setup copy | Active | Published copy of setup instructions. |
| `prompt-lab-web/public/prompt-embed.html` | Embed doc authoring source | Active | Preferred source for prompt embedding docs. |
| `../docs/prompt-embed.html` | Published embed doc copy | Active | Published copy of prompt embed docs. |
| `prompt-lab-web/public/privacy.html` | Privacy doc authoring source | Active | Preferred source for the public privacy page. |
| `../docs/privacy.html` | Published privacy doc copy | Active | Published copy of the privacy page. |
| `../docs/UI_ISSUES_TABLE.html` | UI issue tracker snapshot | Active | Static HTML issue table; confirm whether this should remain public-facing. |
| `../docs/QA-SMOKE-TEST-v1.md` | QA checklist | Active | QA reference/checklist stored in the published-docs tree. |

## Operational / Working Docs

| Path | Scope | Status | Notes |
|---|---|---|---|
| `_archive/project-report-2026-08-12/CURRENT_PROJECT_REPORT.md` | March 2026 project report | Archived | Historical snapshot, archived 2026-12-26. |
| `../PROJECT_CONTEXT.md` | Durable repo-local context map | Working | Consolidated onboarding and handoff context spanning repo layout, runtime surfaces, backend seams, and known doc drift. |
| `../PROMPT_LAB_AGENT.md` | Stable repo-local agent prompt | Working | Prompt Lab-specific operating rules for AI assistants. |
| `../SESSION_INIT_PROMPT.md` | New-session bootstrap prompt | Working | Paste-ready repo-specific session initializer. |
| `../SESSION_HANDOFF_PROMPT.md` | Current session handoff prompt | Working | Current repo handoff prompt for fresh AI sessions. |

## Historical but retained

| Path | Scope | Status | Notes |
|---|---|---|---|
| `prompt-lab-extension/EXECUTION_PRD_V1.4.md` | Implementation planning | Historical | Keep for design context; not the source of truth for current behavior. |
| `prompt-lab-extension/BUG_PATCH_REPORT.md` | One-off remediation report | Historical | Useful for audit trail, but superseded by version history. |
| `../IMPLEMENTATION_PLAN.md` | v1.6.0 execution tracker | Archived | Useful release context, but not the canonical description of current system behavior. |
| `../V1.6.0_NOTES.md` | Version notes | Historical | Snapshot release notes; keep for context, not as a live product spec. |
| `NOTION_PAGE_REPLACEMENT.md` | Earlier Notion replacement draft | Historical | Explicitly superseded by the canonical architecture, roadmap, docs inventory, and version report. |
| `_archive/DEPRECATED.md` | Archive marker | Historical | Indicates archived material under `_archive/`. |
| `_archive/PROPOSAL_V1.3.1.md` | Older proposal | Historical | Snapshot only; do not use for current architecture decisions. |
| `_archive/QA_LANDING_PAGE.md` | Earlier landing-page QA pack | Historical | Checklist from the older standalone marketing-site phase. |

## Legacy / duplicate docs

| Path | Scope | Status | Notes |
|---|---|---|---|
| `../prompt-lab-extension/README.md` | Older unpacked extension bundle | Legacy | Outside the canonical `prompt-lab-source/` tree. Leave untouched unless that duplicate tree is intentionally revived. |

## Maintenance notes

- Prefer updating authoring sources under `prompt-lab-source/` first, then sync the published copy under `../docs/` when relevant.
- When shared React behavior changes, update extension, hosted web, and desktop docs together.
- When the enhance contract changes, update the versioned contract, native docs/code, and both Vitest/XCTest contract checks together.
- When public URLs, repo slug, or deploy shape change, update:
  - `../README.md`
  - `ARCHITECTURE.md`
  - `prompt-lab-web/README.md`
  - affected public HTML docs
- Treat stale `prompt-lab-provider-options` references and older GitHub Pages wording as drift bugs, not acceptable historical leftovers in active docs.
- Keep release docs explicit about package version, source tag, GitHub Release, marketplace distribution, and deployed code as separate facts.
- Keep release implementation and CI aligned with `docs/release-versioning.md`; do not document planned controls as implemented until their checks pass.
