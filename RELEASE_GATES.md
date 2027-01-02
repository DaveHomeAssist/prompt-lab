# Release Gates

Last verified: 2027-01-02 against `main` at `b6c83601`. Every version field reads
1.10.0, the latest published release (`v1.10.0`, 2026-12-29).

This supersedes and retires the 2026-08-05 release checklist. That checklist
was pinned to commit `07e2964` and to the five-stage monolith branch
(`work/prompt-lab-product-improvements-2026-08-05`), whose PR #27 was archived
as tag `archive/pr27-product-improvements-monolith-20260809` and re-landed on
`main` in smaller pieces. Its grep gates also targeted identifiers the shipped
code never used (`pipelineId`, `nextStage`, `carryOutput`, `REDIS_URL`), so
they passed green regardless of reality. Do not run it again.

## Automated gates

Run before tagging a release, and on any PR that touches versions, telemetry,
dependencies, or the prompt library schema:

```bash
node scripts/release-gates.mjs
```

Exit 0 means every gate passed (warnings allowed); exit 1 means at least one
gate failed. The script asserts verified facts, not guesses.

Output on 2027-01-02 (exit 0):

```text
G1 version uniformity
  PASS  all 8 version declarations agree at 1.10.0
G2 dependency hygiene
  PASS  no @upstash dependency in 5 package.json files
G3 telemetry consent defaults
  PASS  createDefaultTelemetryState() stores telemetryEnabled: false until consent resolves
  PASS  telemetryConsent.js region rule holds (8 cases)
  PASS  api/telemetry.js drops default-consent events from opt-in countries
G4 privacy policy disclosure
  PASS  PRIVACY_POLICY.md has a Telemetry section
G5 chain schema round trip
  PASS  normalizeLibrary preserves metadata.chain and isChainEntry accepts it
W1 pages custom domain
  PASS  docs/CNAME removed

All gates passed, 0 warning(s).
```

What each gate covers:

| Gate | Asserts | Why |
| --- | --- | --- |
| G1 | All 8 version declarations agree (root, extension package + both manifests, desktop package, `tauri.conf.json`, `Cargo.toml`, web) | A partial bump ships artifacts labeled with the wrong release |
| G2 | No `@upstash` dependency in any `package.json` | Redis is reached over REST via `UPSTASH_REDIS_REST_URL` / `KV_REST_API_*` env vars only |
| G3 | `createDefaultTelemetryState()` stores `telemetryEnabled: false`; `shared/telemetryConsent.js` keeps European, UTC and unknown time zones opt-in, lets a stored choice win, and defaults on elsewhere; `api/telemetry.js` drops default-consent events from opt-in countries | Dave set the region rule on 2026-12-16. Usage counts default on only where an opt-out is lawful, and the privacy policy describes exactly this rule |
| G4 | `PRIVACY_POLICY.md` keeps its Telemetry section | The policy must disclose telemetry for as long as the feature exists |
| G5 | `normalizeLibrary` round-trips `metadata.chain` and `isChainEntry` accepts the result | Chain Lab stores chains on library entries; a schema whitelist change could silently strip them |
| W1 | Warns if `docs/CNAME` reappears | The Pages mirror must not claim `promptlab.tools`, which Vercel serves (2026-08-05 decision, executed 2026-10-28) |

Maintenance rule: a gate greps or imports the real identifiers in the tree.
When a feature renames something a gate checks, update the gate in the same
PR. Never add a gate for an identifier you have not confirmed exists.

## Manual gates (cannot be scripted)

- Desktop artifacts at the tagged version are signed, or the release notes
  state they are unsigned. Version numbers alone do not prove signing. Checked
  2027-01-02: `release.yml` passes no signing certificate and `tauri.conf.json`
  sets no signing identity, so its installers are unsigned. The published
  `v1.10.0` notes say so for both Windows and macOS, so this gate is met by
  disclosure, not by signing.
- Installer smoke test runs in a separate Windows user account only; never
  the primary profile.
- `docs-links` and `markdown-lint` are green on the release PR. Local lint
  passing does not predict CI lint passing.

## Decisions

- **Desktop version track**: settled. Desktop shares the product version, as
  [release-versioning.md](prompt-lab-source/docs/release-versioning.md) defines.
  Signing stays a manual gate above.
- **Remote provider validation**: deferred permanently per the 2026-08-05
  decision; owner smoke-tests manually post-deploy. Do not add a gate for it.

## Out of scope for this file

Deployment approvals (Vercel, Pages, installers) are human decisions recorded
above, not gates the script can pass or fail on its own.
