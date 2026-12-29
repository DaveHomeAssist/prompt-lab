# Prompt Lab Version Report

- Date: 2026-12-29
- Shared package/source version: `1.10.0` (all distributed manifests, including the native app)
- Latest source tag and GitHub Release: `v1.10.0` (2026-12-29, unsigned desktop installers)
- Native app: `1.10.0`, not yet uploaded to TestFlight or the App Store
- Scope: shared React surfaces, React mobile prototype, native SwiftUI app, CI, and packaging

## Release state

`v1.10.0` is tagged and released. The hosted web app deploys from `main` and
runs newer source; the extension and desktop get those changes in the next
tagged release, which needs the owner's release go. The version-bump command,
cross-surface consistency check and release tag guard in
`../docs/release-versioning.md` exist. The rest of this report is the
September 2026 technical snapshot.

## Technical state

- Shared frontend source lives in `prompt-lab-extension/src/`.
- The Chrome extension packages that source into an MV3 side panel build.
- The hosted web deployment serves a landing page at `promptlab.tools/` and the shared app at `https://promptlab.tools/app/`.
- `prompt-lab-web/mobile/` builds a separate React mobile prototype at `https://promptlab.tools/mobile/`.
- The Tauri desktop app loads the same `main.jsx` entry through `prompt-lab-desktop/index.html`.
- `prompt-lab-ios/` is a focused native SwiftUI app that shares `contracts/promptlab-enhance-contract-v1.json`, not React UI code.
- Extension and desktop support Anthropic, OpenAI, Gemini, OpenRouter, and Ollama.
- Hosted web currently defaults to Anthropic and can use a shared hosted key or a user-supplied Anthropic key.

## Current source-line highlights

- Added hook-level coverage for `useTestCases` and `useEvalRuns`.
- Consolidated PII detection and redaction logic into `src/lib/piiEngine.js`.
- Introduced provider abstraction modules for background-side provider dispatch.
- Added a Playwright smoke test for the extension enhance flow.
- Added extension CI and desktop cross-platform CI workflows.
- Added a desktop in-app settings modal with localStorage-backed provider settings.
- Cleaned up desktop packaging inputs for macOS bundle generation.

## Verification entry points

- `npm test` in `prompt-lab-extension/`: shared React and extension verification under Node 22
- `npm run build` in `prompt-lab-extension/`: extension build target
- `npm run build` in `prompt-lab-web/`: landing, hosted app, and React mobile build target
- `npm run build` in `prompt-lab-desktop/`: desktop frontend validation target
- `xcodebuild test` with the `PromptLab` scheme: native unit/UI verification

## CI snapshot

- Extension CI: `.github/workflows/extension-ci.yml`
- Desktop build matrix: `.github/workflows/desktop-build.yml`
- Hosted web gates: `.github/workflows/landing-ci.yml`
- Native iPhone/iPad matrix: `.github/workflows/ipad-prototype.yml`

## Companion docs

- `README.md`
- `VERSION_HISTORY.md`
- `CHANGELOG_PLAIN_ENGLISH.md`
- `CWS_SUBMISSION_CHECKLIST.md`
