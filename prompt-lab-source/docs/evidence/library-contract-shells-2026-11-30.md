# Library contract shells — 2026-11-30

Fixture: `contracts/promptlab-library-v2.json`. Spec: [`LIBRARY_COMPATIBILITY_CONTRACT.md`](../LIBRARY_COMPATIBILITY_CONTRACT.md). Base checked out from `origin/main` at `d1d10ab`. CI run IDs are not filled in yet; add them after the pull request workflows finish.

Checked behavior: import, contract-field fidelity, reload, and export of those fields. Envelope `version` is the running application version (`1.9.0`), not the fixture's historical `1.7.1`. `exportedAt` follows the clock. `metadata.libraryGeneration` is the destination's local generation stamp and is not part of the compared contract fields. Trash `updatedAt` is filled from `updated_at` so the two agree. macOS installed proof is out of scope.

## Results

| Shell | What ran | Result |
| --- | --- | --- |
| Extension UI | `e2e/library-compatibility.spec.js` on the assembled extension, Playwright Chromium 149.0.7827.55, Node 22.23.4 | 3 passed (400px, 480px, 1180px). This spec seeds its own prompts. It does not read the contract file. It checks search, sort, collection removal, follow-up inspection, and reload. |
| Extension fixture | `e2e/library-artifact.spec.js` with the default `PL_LIBRARY_CONTRACT_FILE` (the root fixture) plus the legacy schema-1 fixture | 4 passed. Schema 2 at 400px and 1180px imported the contract file, kept the checked fields, reloaded, restarted the browser process, and completed an export download. |
| Hosted web | New `prompt-lab-web/tests/app/library-contract.spec.js` against local `/app/` (Vite on 127.0.0.1:4175, Chrome channel) | 1 passed. Empty library, import of the root fixture, field check, reload, and Export Library download. Library contract fields, manual order, trash identity, collections, packs, scratch, the run's source fields, and test case `name` "Incident" matched. |
| Interchange verifier | `node scripts/verify-library-interchange.mjs ../contracts/promptlab-library-v2.json` from `prompt-lab-source` | Passed. `{"prompts":2,"trash":1,"runs":1,"testCases":1}`. |
| Shared unit tests | Extension Vitest: `evalSchema.test.js`, `libraryInterchange.test.js`, `usePromptLibrary.workspaceContracts.test.jsx` | 3 files, 30 tests passed. |
| Desktop native | `prompt-lab-desktop/tests/native-acceptance.mjs` | Not run. The script requires `GITHUB_ACTIONS=true`, an absolute installed `PL_NATIVE_APP`, and `tauri-driver`. This machine has Xvfb and no WebKitGTK, no `tauri-driver`, and no built Prompt Lab package. Linux installed acceptance stays with Desktop CI. |
| macOS installed | Installed-app proof | Out of scope. Not run. |

## Fix

The first contract mismatch was the workspace test case name. `normalizeTestCaseRecord` kept `title` only, so the fixture case `name: "Incident"` became title "Untitled case" and the name was dropped before any shell stored it. The normalizer now keeps `name` and uses it as `title` when `title` is absent. Title-only editor records still have no `name`.

Files left to other open pull requests were not edited. That includes `#335`, `#344`, `#359`, and the library-storage candidate. `project-progress/` was not refreshed because that snapshot is already changed on an open pull request.
