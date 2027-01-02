# Prompt Lab Changelog (Plain English)

## Keep bugs and feature requests in a note (unreleased)

- Report a problem now takes feature requests too. Open it from More, the
  command palette, or with Ctrl+/ (⌘/ on a Mac).
- Add to feedback note saves the entry in a Scratch note on your device. Copy
  as Markdown puts the same text on your clipboard. Neither sends anything.
- Each entry has the time, version, build and current view. A bug also gets the
  error on screen, with keys and personal details removed. Your prompt is
  not added.
- Send report works as before, for bugs only. Pressing Enter in Summary no
  longer sends the report.

## Version 1.10.0 (2026-12-29)

Brings two months of web app changes to the extension and desktop app.

- Highlight text in another page or app, enhance it, and paste the result
  back. Password fields are refused.
- Chat beside Write, Scratch beside the editor, and autosave for finished
  prompts and Library edits.
- Project profiles, variables, versions, writing modes and a command palette.
- Import CSV, TSV, text and Markdown files into the Library with a preview.
- One menu name per place. Dual Pane is retired and its work moved into Write.
- The desktop app keeps provider keys in the system keychain.
- Desktop screens scroll to their last control, and imported collections no
  longer disappear at startup.
- More API key, secret and passphrase formats are hidden before sending.
- The sections below marked unreleased or pending are part of this version.

## Send-time checks catch current keys and pasted env files (unreleased)

- A prompt is checked before it is sent. Current Anthropic keys (`sk-ant-…`),
  OpenAI project, service-account and admin keys, GitHub, Stripe, Slack, AWS
  and Google keys, JSON web tokens, and PEM private key blocks are now redacted.
- A pasted `.env` line whose name has a secret word (such as KEY, SECRET,
  TOKEN, PASSWORD, or DSN) redacts the whole value, whether or not it is
  quoted. `postgres://user:pass@…` redacts the user and password.
- An unquoted multi-word password is redacted through the end of the line.
  Ordinary sentences are left as written.
- Highlight Enhance uses the same check and still sends nothing when it finds
  a secret. A long hyphenated paste no longer makes the check stall.
- A short password followed by another assignment on the same line, such as
  `token: …`, still redacts that later value. `api key:` with a space is
  redacted again too.

## Workspace backups restore without extra questions (unreleased)

- Restoring a workspace backup no longer stops to ask about two different
  prompts in the same file that happen to have the same title. Both are kept,
  and you can still choose Skip or Replace for either one before you apply.
- Prompts in the backup that match a title or ID already in your Library still
  ask what to do, and prompts with the same text are still skipped by default.

## Pending delivery: Prompt artwork

- Change a prompt's artwork directly from its Library card in List, Tiles,
  Compact or Gallery. The picker offers 22 built-in icons, one emoji, or a
  local PNG, JPEG or WebP image up to 64 KB.
- Gallery cards without artwork show an Add image action. Apply saves artwork
  only; Cancel or Escape discards the pending choice. Failed saves keep the
  choice ready to retry, and unsaved inspector fields remain available.
- Emoji artwork travels with workspace exports and imports. Older PromptLab
  builds may drop emoji artwork when they re-save a prompt. Keep a workspace
  backup before editing the same library with an older build.

## Version 1.9.0

Date: 2026-10-27. Covers pull requests #238 to #242.

- **Billing (#239):** Checkout refuses a second Pro subscription when you
  already have one, and Go Pro is hidden for Pro users. Stripe Checkout and the
  billing portal open on click, with a visible link if the browser blocks the
  tab. Returning from Stripe confirms the result, even if you had to sign in
  again. Signed-out visitors who chose a plan on the landing page see why they
  are signing in and come back to it afterwards.
- **One price source (#239):** the landing page, upgrade dialog and feature
  gates read prices and the Pro feature list from one place. The Diff viewer
  is free, and the pricing card no longer sells it as Pro.
- **Site safety and speed (#239):** every page sends security headers that stop
  other sites from framing it. Built assets are cached for a year. /pricing
  and /privacy go to the right place.
- **Annual first (#240):** the pricing toggle and upgrade dialog start on the
  $79/year plan. $9/month is still one click away.
- **Naming and badges (#241):** the variant-comparison feature is called
  Compare everywhere. Locked tabs and buttons show a Pro badge, and the landing
  illustration uses the real mode names.
- **Desktop (#241):** the desktop app shows a link to your plan on
  promptlab.tools instead of billing screens it cannot complete. The link opens
  in your browser.
- **Phones and small windows (#242):** on narrow screens the account menu,
  Report and Settings stay reachable, with Sign out and Manage account also in
  a More menu, Settings and the command palette. The Library side panel is a
  real drawer below the header. Small phones get more room, tap targets are at
  least 24 px, and the active workspace is announced to screen readers.
- **Links and addresses (#242):** links such as /app/compare or /app/settings
  open that view, and /login, /settings and /account go into the app. Unknown
  addresses show a Prompt Lab "Page not found" page. Shared prompt links keep
  working from any app path.
- **Library (#242):** version counts include the current version, and moving
  a library over from the old demo address works again.
- **Tests (#238):** the restart test now waits out a browser storage race, so
  it no longer fails intermittently.

## Selected legacy recoveries (unreleased)

- An optional Image Generation pack contains 34 prompts. Download it from the
  guide, then review and import it through Library. It is never installed automatically.
- The 12 existing prompt engineering starter prompts now offer required input
  fields instead of literal paste instructions. Multiline fields preserve line
  breaks. Existing saved prompts are left unchanged.
- Added response completion and content integrity regression coverage, plus a
  sanitized historical incident note and a reconciled acceptance checklist.

Date: 2026-10-26

## Your saved prompts sit beside Write too (unreleased)

- The editing bar above the prompt now has a Prompts button next to Scratch.
  It opens your saved prompts beside Write, with All, Recent and Favorites,
  listed the same way and in the same order as in the Library. The panel's
  Scratch and Prompts tabs switch between the two, and it remembers which
  list you chose.
- Select a prompt to open it in Write; it then moves to the top of Recent.
  The insert button puts its text where your cursor is in the prompt, and the
  star adds it to or removes it from Favorites.
- In the Library, drag the edge of the folder list, or use the arrow keys on
  it, to make it wider or narrower; double-click the edge to reset it.
- The prompt inspector in the Library can now be dragged much wider: up to
  960 pixels or 70 percent of the Library, while the prompt list keeps enough
  room to read. Its resize handle lights up when you point at it or move to
  it with the keyboard.

## Scratch notes sit beside Write (unreleased)

- Write now has a Scratch button in the editing bar above the prompt, and
  Cmd or Ctrl plus backslash does the same. It opens your Scratch notes next
  to the prompt, so you can read and edit a note while you write. Notes save
  as you type, in the same place as the Scratch view.
- Insert note into prompt puts the note, or just the text you selected, where
  your cursor is in the prompt. At the end of the prompt it starts a new
  paragraph. Open in Scratch takes the note to the full Scratch view in Focus.
- Drag the edge of the panel, or use the arrow keys on it, to change its
  width; double-click the edge to reset it. On narrower screens and phones the
  panel floats over the prompt instead, above the phone navigation bar, and
  Escape closes it. On very short phone screens, where the panel has no room,
  the Scratch button is hidden; use Scratch in the bottom bar or the shortcut.
- If a note cannot be saved when the panel closes, for example because
  storage is full, its text is kept and comes back when you reopen the panel.
- Scratch note lists now show one line per note: its color, title and how
  long ago it changed. Choose Detailed above the list for the previous rows
  with a preview. The note list in Scratch can also be resized.

## New prompts keep their own titles (unreleased)

- A new, unsaved prompt could be given a title taken from a different prompt
  you had just improved. Its comparison text could come from that other
  prompt too. Titles and comparisons now come only from the prompt you are
  working on.

## Library template values arrive exactly as typed or copied (unreleased)

- Loading a Library prompt with `{{variables}}` filled them in a way that read
  some dollar signs as special codes, the same problem chains had. `$$` became
  `$`, `$&` turned back into the placeholder, and `` $` `` or `$'` pasted in
  prompt text around it. This hit `{{clipboard}}` hardest, because copied code
  and shell commands often contain these. Values now arrive exactly as typed or
  copied, in the editor and in A/B variants.
- A value that contains another variable's name in braces, such as
  `see {{date}}`, is no longer filled in a second time.

## Chains pass text between steps exactly as written (unreleased)

- When a chain filled `{{input}}`, `{{prev}}` or a mapped variable, some dollar
  signs in that text were read as special codes. `$$` became `$`, `$&` became
  the placeholder itself, and `` $` `` or `$'` pasted in the prompt text around
  it. Prices, shell commands, regular expressions and code could reach the next
  step changed. That text now arrives exactly as typed or returned.
- Text a step inserts is no longer scanned for placeholders again. If a model's
  answer contains `{{input}}`, or one mapped value contains another variable's
  name in braces, the next prompt keeps it as written instead of filling it in.

Date: 2026-10-15

## Library cards and inspector no longer draw over each other (unreleased)

- In tile view, a card with several tags or a long description drew its
  version count, use count and date underneath the Editor, Copy and Favorite
  buttons. Those buttons now sit on their own row at the bottom of the card,
  and the card grows to fit. The details read as one line under the tags, and
  short cards no longer push their title to the right.
- In a window between about 700 and 1100 pixels wide, the prompt inspector
  opened over the list with an almost transparent background, so its fields
  mixed with the prompt cards behind it. It now has a solid background in both
  light and dark mode.

Date: 2026-10-14

## Billing keeps one Stripe customer per account (unreleased)

- A new account could get two Stripe customers when the first billing check
  and a Go Pro click (or a second tab) ran at the same moment. A subscription
  could then land on one customer while Prompt Lab read the other, so a paid
  account could show as Free. Creating the customer now uses one Stripe
  idempotency key per account, so those requests share a single customer.
- If purchases are paused on the server because the webhook secret or billing
  storage is missing, Go Pro now pauses only new purchases. Manage Purchases,
  Sync Purchase and Refresh Status stay available, and the pause clears on the
  next refresh once the server is ready. Before, it switched off all billing
  controls until the page was reloaded.

Date: 2026-10-07

## Desktop Library saves survive closing the app (unreleased)

- On Windows, closing the desktop app soon after a Library change could lose
  that change, and sometimes everything saved since the app opened. The page
  storage Windows uses saves in batches and could drop the last batch when
  the window closed, even though Prompt Lab had already shown the save.
- The desktop app now also keeps a copy of the Library (prompts, trash,
  collections, packs and deletions) in browser storage that is written to
  disk before the journal commit completes. When the app starts, it uses
  whichever copy is newer. “Saved” now appears only after the durable copy
  commits. While saving, keep the window open; an interrupted pending save
  has not yet been acknowledged.
- Failed commits leave a visible error and keep the editor and save panel
  available. Retrying the same save reuses its entry and version rather than
  creating duplicates. Follow-up, Scratch and Composer saves use this path too.
- The browser extension and the web app work as before.

Date: 2026-10-05

## OpenRouter default model (unreleased)

- The default OpenRouter model is now `anthropic/claude-sonnet-4.6`. The old
  default, a dated Sonnet 4 name, is not in OpenRouter's model list, so a first
  run with the Model field left alone could fail.
- If your saved OpenRouter model is exactly that old default, Prompt Lab now
  uses the new default instead. A model you typed yourself is never changed,
  and nothing is rewritten in storage until you next press Save.

Date: 2026-09-23

## Hosted quota you can see (unreleased)

- The hosted web app now shows how many free hosted requests you have left
  today and when they reset, just under the Refine button and in Provider
  Settings. On your last request, or once they are used up, it offers a link
  to add your own key.
- A request the hosted service rejects before sending it on, such as a prompt
  that is too long, no longer uses up one of your daily requests.
- Rate limits are no longer retried automatically. An instant retry almost
  always hit the same limit and, on the hosted app, used up another daily
  request. Try Again is still there when you want it.

Date: 2026-09-22

## Clearer hosted limit messages (unreleased)

- When the hosted web app hits one of Prompt Lab's own usage limits, the error
  now says it is a Prompt Lab limit instead of reporting an Anthropic rate
  limit.
- The daily demo cap and the shared daily budget say when they reset and offer
  Provider Settings so you can add your own Anthropic key. They no longer show
  Try Again or retry automatically, because a retry cannot succeed before the
  reset.
- The per-minute limit says how long to wait and keeps Try Again.
- Rate limits that really come from Anthropic keep the existing message.

Date: 2026-09-05

## Local write recovery (unreleased)

- Cancel now reaches the provider fetch in the packaged extension. Interrupted
  or errored streams are recorded as failed attempts, with an incomplete preview
  instead of a successful partial result. Partial output is not silently retried.
- Permanent Library deletion and Clear Library now leave content-free markers
  so a stale tab or delayed local write cannot restore the removed prompts.
  Reload older Prompt Lab tabs before editing after a clear.
- Workspace imports keep run and test-case associations attached to the prompt
  that survives deduplication. A partial import offers **Retry import** in
  Settings, retaining the same record IDs. Missing sources are reported instead
  of being silently linked to the wrong prompt.
- Scratch keeps readable notes on screen when a storage upgrade cannot be saved,
  and offers a retry after browser storage becomes available.
- Failed run, experiment, and test-case writes now show a retry notice. Keep the
  tab open to recover unsaved records; retrying saves the same records without
  making another provider request.
- A successful Arena response stays visible if its history write fails. Repeated
  save attempts retain their record IDs to prevent duplicate local history.

Date: 2026-08-20

## Full workspace redesign (current source 1.7.1; target release 1.8.0)

1. Enhancement results now stay on screen as a verdict-first workspace with
   editable candidates, exact changes, assumptions, reasoning, run metadata,
   original/side-by-side views, and explicit commit choices.
2. Prompt Lab no longer opens the legacy save drawer automatically after an
   enhancement. Nothing is presented as saved until you choose **Save new
   version** or **Save as new prompt**, and dismissing a result leaves the
   original draft intact.
3. Library is now a full three-part workspace with smart views, collections,
   tags, bulk actions, list/tile layouts, a persistent inspector, Pack Studio,
   Prompt CI status, and a 30-day Recently Deleted recovery path.
4. Scratch now includes markdown write/preview, outline navigation, pinning,
   statuses, tags, linked prompts, and selection-aware promotion into Write.
5. Dual Pane adds a resizable Library/Editor workflow with insert, replace,
   append, open, and pane-swap controls.
6. Create, Library, Evaluate, and Scratch now have a responsive bottom
   navigation on compact screens, including safe-area spacing that keeps final
   actions reachable.
7. Provider responses now retain available provider, model, latency, and token
   usage data so saved runs and result summaries can show what actually ran.

## Stability check (2026-08-20)

- Extension tests: pass (619 Vitest + 211 Node compatibility tests)
- Extension browser workflows: pass (6/6, including 400px and 768px paths)
- Extension, hosted web, and desktop frontend production builds: pass

---

Date: 2026-08-19

## Release status

- The shared package/source version is `1.7.1`, but it is not tagged or published as a GitHub Release.
- The next feature release is `1.8.0`; release promotion waits on the tooling and validation contract in `../docs/release-versioning.md`.
- The latest source tag is `v1.7.0`.
- The latest GitHub Release is the `v1.5.0-desktop-preview` prerelease.
- The native iPhone/iPad app is version `0.1.0` build `1` and has not been distributed through TestFlight or the App Store.

## What changed after the August behavioral audit (target release 1.8.0)

An independent behavioral audit on August 11 tested 169 user paths across every
surface and found 19 confirmed defects, six of them release blockers. The release
was put on hold. All six blockers are now fixed:

1. Creating or renaming a Notebook pad no longer crashes the app in the desktop
   and side-panel shells — naming happens in a proper in-app dialog instead of a
   browser popup those shells don't support.
2. Pressing Cancel during a generation now actually stops the request on the
   server side (hosted web and extension), instead of only hiding it in the UI
   while the provider kept working and billing.
3. Saving a prompt to the Library now checks that the save really landed. If the
   browser rejects the write (storage full), you see a clear failure and your
   draft stays in the editor — no more false "Saved!".
4. The Notebook autosave indicator now tells the truth: a failed save shows
   "Save failed" and keeps retrying, instead of showing "Saved" over data that
   was never written.
5. Editing notes in two tabs no longer silently destroys one tab's work. Tabs now
   sync live, merge edits to different pads, and warn when the same pad was
   changed in both places.
6. When billing is switched off on the server, the upgrade screen now says so
   plainly instead of showing purchase buttons that lead to a dead end.

Why: these were the audit's "hold release until fixed" items — every one of them
could lose user data, waste money, or mislead the user about what actually
happened.

## Stability check (2026-08-12)

- Extension tests: pass (566 Vitest + 207 Node tests, including 12 new audit
  regression tests)
- API safety tests: pass (66/66)
- Next milestone: rerun the behavioral audit against the fixed build before
  lifting the release hold. The remaining 10 P2 and 3 P3 audit findings are
  tracked for follow-up.

---

Date: 2026-03-17

## What changed in v1.7.0

1. Prompt Lab now has a hosted web app and a matching Tauri desktop shell in addition to the MV3 extension.
2. The web app and desktop app reuse the same React frontend as the extension, so product behavior stays aligned across all three targets.
3. Desktop users now have an in-app provider settings modal instead of the extension-only options page flow.
4. Provider-specific request logic was pulled into a shared provider layer, which makes adding or changing providers less brittle.
5. The PII scanner and the settings redaction rules now share one canonical engine instead of duplicating regex logic in two places.
6. Hook-level tests were added for test cases and eval run loading, which closes coverage gaps around editor state refresh behavior.
7. There is now a browser-level smoke test for the extension enhance flow in addition to the unit and integration suite.
8. CI now gates extension builds and tests, and desktop builds are prepared for macOS, Linux, and Windows runners.
9. Desktop packaging was cleaned up with a valid macOS bundle identifier and a 1024x1024 source icon for bundling.

## Stability check

- Extension tests: pass (`npm test`, 49 tests)
- Extension build: pass (`npm run build`)
- Desktop frontend build: pass (`cd ../prompt-lab-desktop && npm run build`)
- macOS Tauri bundles: pass locally for `.app` and `.dmg`

## In short

This release turns Prompt Lab from an extension-only tool into a shared extension-plus-web-plus-desktop codebase with better test coverage, cleaner provider plumbing, and cleaner release infrastructure.
