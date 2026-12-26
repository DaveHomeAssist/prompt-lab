# Menu Reorganization Proposal

**Status:** decided. On 2026-12-26 Dave chose option A: one name per place and no
duplicate entries. Steps 1 and 2 are done, except where a merge would move a
control.

Left in place on purpose: the Color palette in More, Auto-sort, Export, pack
studio and Import in the Library toolbar, the generation options, the three one
step rewrites, and the seven text colors. Manage account and Sign out also stay
in More on phones, where the account button can sit past the screen edge.

The controls named here are listed in full in
[CURRENT_MENU_SYSTEM.md](CURRENT_MENU_SYSTEM.md), in their current form. The tables
below describe the menus before the change.

## What is wrong today

1. The same place has several names. Write is also called Create, Editor and
   Workbench.
2. The same action appears twice on one screen, such as Compare in Evaluate.
3. A few labels describe the wrong thing, such as "Extension Options" in the web
   app.

The five main tabs are clear and don't need to move.

## Recommended order

| Step | What | Size |
|---|---|---|
| 1 | Use one name for each place and action | Small, text only |
| 2 | Merge or remove the duplicates | Small |
| 3 | Move the controls that sit in the wrong place | Medium, needs a design for Write |

Step 1 is the best first change: it fixes the most confusion and is easy to undo.

## Header and More menu

| Control | Call | Reason |
|---|---|---|
| Write, Library, Compose, Evaluate, Scratch | Keep | Five clear places, the same on phone and desktop |
| Upgrade, desktop plan link | Keep | One clear way to the plans |
| Project profile | Keep | It changes what every run sends, so it should stay in view |
| New Prompt | Keep | Main starting action |
| Command palette in the header | Keep | Fast way to everything |
| Command palette in More | Remove | The header button is already beside it. Check phone width first |
| Settings | Keep | Expected place |
| Dark or light mode | Keep | Often used, one click away |
| Color palette | Move to Settings | Chosen once, and Settings already holds fonts and density |
| Keyboard shortcuts | Keep | Easy to find |
| Report a problem | Keep | Use this name everywhere. The palette says "Report a bug" |
| Manage account, Sign out | Merge into the account button | The account button already offers both on the web |

## Write

| Control | Call | Reason |
|---|---|---|
| Refine Prompt, Save | Keep | Main actions. Use one verb: the button says Refine, the palette and shortcuts say Enhance |
| Scratch, Prompts, Chat | Keep | Opens the panel without leaving the prompt |
| Prompt shortcuts | Keep | Its contents are a separate decision (Q-035) |
| Provider and API model | Keep | People need to see where a prompt goes |
| Authoring mode, New custom mode | Keep | Main choice for a rewrite |
| Task type, preferred candidate, destination, output budget, alternatives | Merge into Generation options | Five separate choices before the main button. Most runs use the defaults |
| Structure system prompt, Extract template, Shorten source | Merge into one Transform menu | Three one step rewrites in two different places |
| Test Enhancer, Reset Draft, Copy as… | Keep in More | Rarely used, and already out of the way |
| View in Library, Library Details | Keep | Shown only for a saved prompt |
| Library details in More result actions | Remove | Repeats Library Details above the editor. Keep it for unsaved drafts if that is the only way in |
| View in Library in the save receipt | Keep | Useful right after a save, then it goes away |
| Result views, candidates, history | Keep | Each answers a different question about the result |

## Library

| Control | Call | Reason |
|---|---|---|
| Search, filters, sort, layouts | Keep | Core tools |
| Auto-sort | Move into Library actions | It looks like a sort order, but it reorganizes prompts |
| Export, pack studio, Import | Merge into Library actions on every screen size | The phone already does this, and it frees the toolbar |
| Smart views, tags, labels, Recently Deleted | Keep | Clear groups |
| Unlock collections | Remove | The Collections heading beside it opens the same Pro plans |
| Starter Libraries | Keep | Main way to add examples |
| Prompt actions, selection bar | Keep | Appear only when useful |
| Inspector tabs | Keep | Seven is a lot, but each holds different data |
| "Editor" and "Open in Editor" | Keep, rename to "Open in Write" | The tab is called Write |

## Compose, Evaluate and Scratch

| Control | Call | Reason |
|---|---|---|
| All Compose controls | Keep | Small and clear |
| History, Compare tabs | Keep | The two halves of Evaluate |
| Compare View button | Remove | The Compare tab is on the same screen |
| Quick Start, Open Create, Open Workbench | Merge into "Open Write" | Three names for one destination |
| Scratch list, formatting and views | Keep | Standard note tools |
| Text colors | Merge into one color button | Seven swatches take a third of the toolbar |
| Send to Editor, Composer, Compare | Keep, rename to Write, Compose, Compare | Match the tab names |
| Copy, Download, Clear, Delete note | Keep | Clear and Delete should stay apart from Copy |

## Settings, palette and shortcuts

| Control | Call | Reason |
|---|---|---|
| Notes, density, fonts, alerts, usage insights, email | Keep | Belong here |
| Two-pane Create workspace | Keep, rename to "Two-pane Write" | Match the tab name |
| Provider Settings | Keep | One place for keys and models |
| Export Library, Import Library | Keep | People look for backups in Settings |
| Clear All Prompts | Keep | Stays apart from Export and Import |
| Go to Create | Keep, rename to "Go to Write" | Match the tab name |
| Open Compose Mode, Open Compare View | Keep, rename to "Go to Compose" and "Go to Compare" | Match the other palette names |
| Extension Options (API Key) | Merge with "Setting: Provider and model" | Same result, and the name is wrong outside the extension |
| Setting: Keyboard shortcuts, Setting: Light and dark theme | Remove | Each repeats another palette action |
| Alt+1, 2, 3, 5, 6 | Keep | Leave Alt+4 empty, so nobody's habits break |
| All other shortcuts | Keep | No conflicts found |
| Desktop Help menu, extension button, right click menu and options page | Keep | Standard places |

## Decision for Dave

| Option | What happens |
|---|---|
| **A. Do steps 1 and 2 (recommended)** | One name for each place, and duplicates go. No screen is redesigned |
| B. Do all three steps | Also moves the Write and Library controls. I would show a design first |
| C. Leave the menus as they are | No work, and the mixed names stay |

Dave chose A on 2026-12-26.
