# Release preparation, 2026-12-26

Prepared for Dave's decision. Nothing here has been released: no version bump,
tag, Release workflow run or store submission. Measured on `main` at `615b630f`.

| Item | Result |
| --- | --- |
| Last release | `v1.9.0`, 2026-10-28 |
| Commits since | 673 |
| Recommended version | `1.10.0` |
| Release gates | All pass, 0 warnings ([RELEASE_GATES.md](../../RELEASE_GATES.md)) |
| Version check | All fields agree at 1.9.0 |
| Store build | `npm run build:cws` completes; this was a trial build, not one to upload |

`1.10.0` fits because the release adds features and keeps saved data and export
formats readable. A major version would signal a break that is not there. A patch
version would hide new features.

The hosted web app already runs these changes. A release brings them to the
extension and desktop app.

## What users get

### New

- Highlight text in another page or app, enhance it, and paste the result back. The extension uses a right-click menu and the desktop app a shortcut.
- Chat beside Write, and Scratch beside the editor.
- Autosave for finished prompts and Library edits.
- Project profiles, command palette search, variables, versions, lint, cost and Copy as.
- Agent, Notion, system and custom writing modes.
- Dictation and type settings.
- Prompt artwork and colors, automatic sorting, labels and bulk edit in the Library.
- Tag and title suggestions when saving, and inline title editing.
- Share a prompt from the Library, and open templates in the app.
- Starter libraries for Stream Deck buttons and agent briefs.

### Fixed

- Imported collections no longer disappear at startup.
- Every desktop workspace scrolls to its last control.
- Batch runs keep partial results and their link to the original prompt.
- A full browser storage now shows how to recover.
- Stale tabs can no longer overwrite newer Library changes.
- Undo, draft restore and Dual Pane saves act on the right prompt.

### Privacy and safety

- More API key, secret and passphrase formats are hidden before sending.
- Highlight Enhance refuses password fields, and refuses to paste control characters or line breaks.
- Turning analytics off deletes the stored analytics records.
- Usage counts are on by default only outside regions that require opt in.

### Changed behavior to mention

- The default models are now each provider's flagship.
- The desktop window opens at 1100 px wide instead of 480 px.
- The Ollama list offers this computer or a custom address. The packaged desktop app can reach Ollama only on the same computer.
- The extension asks for one new permission, `contextMenus`, for the right-click items.

## Open blockers

| Item | Needs | Why it matters |
| --- | --- | --- |
| Release go and version number | Dave | Every later step depends on it |
| Privacy wording, Q-015 and Q-028 | Dave's approval | Store reviewers compare the policy with the app |
| Account deletion and synced data, Q-046 | Dave's two dashboard steps | The policy should be true when more people arrive |
| Highlight work off the main thread, Q-014 | [PR 411](https://github.com/DaveHomeAssist/prompt-lab/pull/411) merged | Without it the desktop app freezes briefly during a highlight |
| Highlight check on a real Mac and a real Windows PC | A person at each machine | CI compiles it but cannot prove a paste into another app |
| Store listing | New copy and screenshots | [CWS_STORE_LISTING.md](../prompt-lab-extension/CWS_STORE_LISTING.md) does not mention highlight or `contextMenus` |
| Whether 1.9.0 went to the Chrome Web Store | Dave to check the store dashboard | A submitted number cannot be reused; `1.10.0` avoids the clash |

## Known limits, not blockers

- Desktop installers are unsigned. Windows and macOS will warn. The Release workflow says so for Windows and should say it as plainly for macOS.
- Release builds leave account sync off in the extension and desktop app, so sync stays on the web until those builds are configured.
- The iPhone and iPad app ships separately through [TestFlight](../../prompt-lab-ios/TESTFLIGHT.md).

## Steps after a go

1. Run `npm run version:bump -- 1.10.0`, then the checks in `AGENTS.md` section 7.
2. Push, wait for the gate and Desktop Build, then finish [DESKTOP_ACCEPTANCE_CHECKLIST.md](DESKTOP_ACCEPTANCE_CHECKLIST.md).
3. Run the Release workflow with `v1.10.0`.
4. Build the store package with `PROMPTLAB_RELEASE_TAG=v1.10.0 npm run build:cws`, retake the screenshots, and record the zip's SHA-256.
5. Dave uploads and submits the store package.
