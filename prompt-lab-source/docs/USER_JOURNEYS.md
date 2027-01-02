# Prompt Lab User Journeys

Last checked: 2026-12-26, on the code at `2d007bcc` (documentation changes only since).

This file is the source for who Prompt Lab is for and which journeys work today.
It replaces the pass or fail reading of any older flow map. Open work belongs in
[`QUEUE.md`](../../QUEUE.md), and this file only points to it.

## How to read the results

| Result | Meaning |
| --- | --- |
| 🟩 | Completes |
| 🟨 | Completes with a catch, or part of it is unproven |
| 🟥 | Breaks before the expected outcome |
| ⬛ | Not tested |

| Total | 🟩 | 🟨 | 🟥 | ⬛ |
| --- | --- | --- | --- | --- |
| 21 | 10 | 7 | 3 | 1 |

"Completes" means the steps work. Browser tests use simulated model replies, so
nothing here judges the quality of a model's writing.

## Who it is for

**These five people are invented.** Their views are reasoned from the product,
not collected from interviews. Replace them when real interviews exist.

| Invented person | Situation | Most useful to them | Expects to find |
| --- | --- | --- | --- |
| Maya, 34 | Freelance ecommerce marketer in Atlanta. Works in ChatGPT and Shopify all day | Variables: one product description prompt, filled per client | A template that opens in the app, a link to send a client, folders per client |
| Luis, 47 | Bilingual middle school science teacher in San Antonio. School Chromebook, shared network | Expanded, Refined and Rebuilt side by side | Lesson and rubric starters, plain wording, enough free runs for a planning period |
| Priya, 29 | Backend engineer in health software, Toronto | Version history with diff, secret redaction before send, test cases | Their own provider key, Compare across models, an API or repository sync |
| Denise, 58 | HR manager at a home health agency in Ohio. Windows laptop, regulated records | The sensitive data warning before anything is sent | A clear answer to "where does this go?", Word or PDF export, help inside the app |
| Theo, 23 | Freelance video editor in Manchester. Mostly on a phone, tight budget | Dictation and Scratch: say an idea, turn it into a prompt | An app to install, the same library on phone and laptop, a clear free limit |

## Journeys

Every row was last checked on 2026-12-26. Test paths are listed under
[Proof](#proof).

| # | Journey | What the user does | Expected outcome | Result | What happens now | Proof |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Improve a rough idea | Types in Write, presses Refine | A rewrite with its changes and assumptions | 🟩 | As expected | P1 |
| 2 | Save it and come back | Saves a new prompt, reloads | The prompt is still in Library | 🟩 | As expected | P2 |
| 3 | Reuse a prompt with new details | Copies from Library, fills the variables | Finished text, ready to paste | 🟩 | As expected | P3 |
| 4 | Undo a bad edit | Opens Version History, restores | The earlier wording returns | 🟩 | As expected | P4 |
| 5 | Catch private data before sending | Sends text holding a key or phone number | A warning and a redacted copy | 🟩 | As expected. Names and street addresses are not detected | P5 |
| 6 | Build one prompt from several | Adds pieces in Compose | One combined prompt, or a new draft | 🟩 | As expected | P6 |
| 7 | Talk the prompt through | Opens Chat beside Write | A reply, with the draft, the enhanced prompt or custom context included when the user chooses it | 🟩 | As expected. Prompt source starts at None, and a reload clears the chat | P7 |
| 8 | Back up or move a library | Exports, then imports JSON | The same prompts, fields and collections | 🟩 | As expected. The lost collections risk was fixed in Q-012 | P8 |
| 9 | Open a link someone shared | Opens the link | The prompt arrives in the app | 🟩 | As expected, and the current draft is kept | P9 |
| 10 | Share one prompt | Copies a link from the Library inspector | A link that opens the same prompt elsewhere | 🟩 | Works in the web app since Q-027. The extension and desktop app get it in the next release | P10 |
| 11 | Compare models | Runs two models | Two answers beside each other | 🟨 | Needs Pro. On the web only Anthropic is hosted, so other providers need the user's own key | P11 |
| 12 | Test a prompt against cases | Saves cases, runs them | Pass or fail per case | 🟨 | Cases save on Free. Batch runs need Pro | P12 |
| 13 | Try it free | Runs the product before paying | Several runs, with the limit known up front | 🟨 | Free accounts get 10 hosted runs a day, counted per account, and the pricing section says so before sign up (Q-033, updated Dec 27) | P13 |
| 14 | Use it on a phone | Opens the app on a phone | The same app, smaller | 🟨 | The app fits. Since Q-043 (Dec 29) the first screen shows Refine without scrolling at 390 by 844. The public mobile page is a prototype (Q-037) | P14 |
| 15 | Learn from the guide | Reads the guide, returns to the app | Steps that match the screen | 🟨 | The guide names old modes, models and buttons (Q-039), and Write has no Help link (Q-044) | P15 |
| 16 | Start from a template | Presses a template's button | The chosen template opens in the app | 🟨 | The template now survives sign-in (Q-026). The page still promises "no account required", but the app asks for one (Q-034) | P16 |
| 17 | Buy Pro while signed out | Chooses a plan, signs up, pays | Pro on the chosen plan | 🟨 | The plan now stays on screen through sign-up (Q-008). A real new account and a real payment were not tested | P17 |
| 18 | Learn where prompts are stored | Reads the landing or privacy page | One true answer | 🟥 | Account sync is on in production, but the landing page says library items remain in this browser and the privacy page says sync is off unless configured (wording drafted in Q-028, awaiting approval) | P18 |
| 19 | Install the browser extension | Follows the setup page | The extension appears in Chrome | 🟥 | Setup starts after installation. No public page gives a store link or a file (Q-029) | P19 |
| 20 | Use the desktop app | Downloads, opens, works | A working app | 🟥 | Screens do not scroll in the released 1.9.0. The fix (Q-025) is on `main` but not released, and the site says it does not claim a packaged installer (Q-038) | P20 |
| 21 | Sign in and sync a second device | Signs in on two devices, and checks out while signed in | The same library on both, and a completed checkout | ⬛ | The test environment cannot reach the sign-in service | None |

## Proof

App test paths are relative to `prompt-lab-web/tests/app/`, and unit test paths
to `prompt-lab-extension/src/tests/`.

| Ref | Evidence |
| --- | --- |
| P1 | `hosted-surfaces.spec.js`, `result-save-state.spec.js` |
| P2 | `core-loop-persistence.spec.js` |
| P3 | `command-palette-and-variables.spec.js`, `recovered-content.spec.js` |
| P4 | `versionHistoryRestore.test.jsx` |
| P5 | `sensitivePreflight.test.jsx`, `useExecutionFlow.test.jsx` |
| P6 | `quality-of-life.spec.js` |
| P7 | `prompt-chat.spec.js` |
| P8 | `library-contract.spec.js`, `workspaceImportRecovery.test.jsx` |
| P9 | `screenflow-recovery.spec.js` |
| P10 | `templates-and-share-link.spec.js` |
| P11 | `hosted-provider-picker.spec.js`, `EvaluateViewTabs.test.jsx`, and the live provider list at `https://promptlab.tools/api/proxy` |
| P12 | `free-pro-gates.spec.js`, `LibraryWorkspace.testCases.test.jsx` |
| P13 | `DEFAULT_DEMO_DAILY_LIMIT` in `api/proxy.js`, and the live landing page |
| P14 | `responsive-workspaces.spec.js`, `mobile-polish.spec.js`, and a measured run at 375 by 812 |
| P15 | The live guide, and the links rendered on the Write screen |
| P16 | `templates-and-share-link.spec.js`, and the live templates page |
| P17 | `pro-sign-in.spec.js` |
| P18 | The live landing page, privacy page and app security policy |
| P19 | The live landing and setup pages |
| P20 | `../desktop/desktop-scroll.spec.js` (14 of 14 pass on `main`), the 1.9.0 release files, and the live landing page |

Test runs behind this check:

| Run | Result |
| --- | --- |
| Hosted app browser tests | 169 passed, 1 skipped, 1 failed. The failure, a browser Back step in `hosted-surfaces.spec.js`, passed twice when run alone. Its cause was not investigated |
| Extension unit tests | 2,283 passed |
| Desktop browser tests | All 14 scroll tests passed. 4 older tests in `responsive-shell.spec.js`, which CI does not run, failed because they expect a saved count that the header now hides. Fixed on Jan 2, 2027 (Q-079): all 5 tests in that file now pass and Desktop Build runs them |

Not checked: signed-in production, sync between two devices, a real checkout,
real model quality, the installed extension and the installed desktop app.

## Keep it current

1. When a change fixes or breaks a journey, update its row in the same delivery.
2. Change a result only with evidence from that commit or the live site.
3. Update the date and commit at the top only when all 21 rows were rechecked.
   Otherwise put the new date in the row.
4. Never move a row to 🟩 because a queue task says done.
