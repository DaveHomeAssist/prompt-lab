# Current Menu System

Every menu control a person can see in Prompt Lab today, with where it is, what
it does and where it leads. Checked on 2026-12-26 by opening each screen of the
web app at 1440 and 390 pixels wide, then reading the code for the desktop app
and browser extension.

Names and duplicate entries were cleaned up later the same day. What was decided,
and what was left in place, is in [MENU_REORGANIZATION_PROPOSAL.md](MENU_REORGANIZATION_PROPOSAL.md).

Controls that belong to one saved prompt, note or run are listed once by type,
not once per item.

## Where the menu is defined

| Part | File in `prompt-lab-extension/src` |
|---|---|
| Views, routes, command palette actions | `lib/navigationRegistry.js` |
| Keyboard shortcuts | `lib/shortcutMap.js` |
| Header and More menu | `AppHeader.jsx` |
| Phone navigation bar | `MobileNavigation.jsx` |
| Settings | `modals/SettingsModal.jsx`, `preferences/WorkspacePreferences.jsx` |
| Library toolbar and drawer | `LibraryWorkspace.jsx` |

## Routes

On the web app these sit under `/app`, for example `/app/library`.

| Route | Opens |
|---|---|
| `/` | Write |
| `/library` | Library |
| `/composer` | Compose |
| `/evaluate` | Evaluate, History tab |
| `/compare` | Evaluate, Compare tab (Pro) |
| `/scratch` | Scratch |
| `/settings` | Settings, over the current screen |
| `/account` | Account, over the current screen |

Older links still work: `/pad` opens Scratch, `/diff` opens Write on the Diff
result tab, and `/split`, `/split/library` and `/split/write` open Write.

## Header

Visible on every screen. Below 720 pixels the workspace tabs move to a bar with
the same five names (Write, Library, Compose, Evaluate, Scratch).

| Control | Purpose | Route or result |
|---|---|---|
| Skip to workspace | Lets keyboard users jump past the header | Same screen |
| Upgrade (extension) | Opens the Pro plans. Hidden for Pro users. Reads "All Features Open" when billing is off | Billing window |
| Plan link (desktop only) | Replaces Upgrade in the desktop app | Web app |
| Write | Write and refine a prompt | `/` |
| Library | Find and manage saved prompts | `/library` |
| Compose | Build a prompt from blocks | `/composer` |
| Evaluate | Run history and Compare | `/evaluate` |
| Scratch | Notes | `/scratch` |
| Project profile | On the hosted web it shows only while a profile is active. Choose, search, create, preview or manage profiles | Popover, then Project profiles window |
| New Prompt | Starts a separate prompt. Undo restores the old one | `/` |
| Command palette (extension, desktop) | Search actions, prompts and settings | Palette window |
| Settings (extension, desktop) | Opens Settings | `/settings` |
| More actions | Opens the More menu | Menu |
| Account button (signed in, web) | Clerk account menu | Account menu |

### More menu

| Control | Purpose |
|---|---|
| Dark mode or Light mode | Switches the theme |
| Settings, Command palette, Project profile (web) | The same tools the extension and desktop app keep in the header |
| Plan, upgrade (web) | Shows the plan and opens the Pro plans |
| Preview and dictate, Scratch, Prompts and Chat beside Write, Run Cases, Save as new prompt, Reset Draft (web, first screen only) | The Write tools that left the first screen. Preview and dictate also shows Copy as… |
| Color palette | Chooses the accent colors |
| Keyboard shortcuts | Opens the shortcut list |
| Report a problem | Opens the report form for a bug or a feature request: Add to feedback note, Copy as Markdown, and for bugs Open diagnostic report and Send report |
| Manage account, Sign out (signed in, phones) | Opens the account window, signs out. Wide screens use the account button instead |

## Write

Route `/`.

### First screen (hosted web, Split Pane)

A new prompt starts with one box and one Refine prompt button. The settings button
in the box shows the model and mode. It opens Provider, Model, Mode and Rewrite
style, with everything else under More settings. Five starters sit under the box and
fill it as a new draft. The remaining tools are in the header More menu.

The full workspace below appears once there is a result or an error, or when a saved
prompt is opened. Its Source pane uses the same box. New Prompt returns to the first
screen. The stacked layout, the extension and the desktop app do not use it.

### Full workspace

| Area | Controls | Purpose |
|---|---|---|
| Editing context | Draft or prompt name (expands), View in Library, Library details | Shows what is being edited. The two buttons appear for a saved prompt |
| Editing context | Scratch, Prompts, Chat | Open the panel beside Write on that tab |
| Prompt shortcuts | Show or hide, then Copy and Load for each of five prompts | Quick access to the most used prompts |
| Source prompt | Write, Preview, Dictate prompt | Edit, read or speak the prompt |
| Provider | Anthropic, OpenAI, Gemini, OpenRouter, API model | Choose where the prompt runs |
| Generation settings | Authoring mode, New custom mode | Choose how the prompt is rewritten |
| Authoring actions | Structure system prompt, Extract template | One step rewrites |
| Task type | General, Image, Code | Tells the rewriter what the prompt is for |
| Preferred primary candidate (Rewrite style on the hosted web) | Expanded, Refined, Rebuilt | Which version comes first |
| Generation settings | Intended destination, Generation options, output budget, Generate alternatives | Finer control of a run |
| Optional transformations | Shorten source | Trims the prompt |
| Source prompt | Refine Prompt, Save as new prompt | The two main actions |
| Source prompt, More | Run Cases (Pro), Reset Draft, Copy as… | Less used actions |

After a run, the result adds:

| Area | Controls | Purpose |
|---|---|---|
| Result | Prompt title, Copy, Save new version | Keep the result |
| More result actions | Save as new prompt, Pin golden, Library details (phones only) | Other ways to keep it |
| Candidates | One option for each version, with Preview, Diff and Pin | Choose a version |
| Result views | Changes, Prompt, Side by side | How to read the result |
| Review | Original prompt, Prompt history, Close result | Compare with what you wrote |
| Follow up | Suggest Follow-ups, Follow-up source, Run history | Next steps |
| Save receipt | View in Library, Dismiss | Confirms a save |

On a phone, Source and Result buttons switch between the two halves.

In the desktop app, one Generation settings button opens the generation controls in
a window over Write. Quality and What changed are collapsed until opened, and Refine
again appears beside Source and Result while the result is showing.

### Panel beside Write

| Tab | Controls |
|---|---|
| All tabs | Scratch, Prompts, Chat, Close side panel, drag to resize |
| Scratch | New note, Open in Scratch, note list, Dictate, Insert note into prompt |
| Prompts | All, Recent, Favorites, search. For each prompt: Open in Write, Insert, Favorite |
| Chat | New chat, Prompt source (None, Draft, Enhanced, Both), Add custom context, Review context, Provider and model with Provider Settings, message box, Send |

## Library

Route `/library`.

| Area | Controls | Purpose |
|---|---|---|
| Toolbar | Hide or show drawer, Search, Auto-sort | Find and organize prompts |
| Toolbar | Filter by status, Filter by project profile, Sort | Narrow the list. On a phone these are under Filters |
| Toolbar | List, Tile, Compact, Gallery | Change the layout. On a phone these are under Filters |
| Toolbar | Export, Open pack studio, Import | Move prompts in and out. Import takes JSON, CSV, TSV, text and Markdown files. On a phone these are under Library actions |
| Drawer, smart views | All prompts, Recent, Frequently used, Favorites, Templates, Incomplete | Ready made views |
| Drawer, collections | Collections (opens the Pro plans on Free) | Folders |
| Drawer | Tags, Custom labels (name, color, add), Recently Deleted | Other ways to group |
| Index | Starter Libraries, Load, Select all | Add starter prompts, select many |
| Each prompt | Select, Change artwork, Inspect, Write, Copy, Favorite | Actions on one prompt |
| Selection bar | Collections, Add tag, Edit selected, Favorite, Unfavorite, Duplicate, Copy, Export selected, Move to trash, Clear selection | Actions on many prompts |
| Inspector tabs | Content, Details, Variables, Variants, Notes, Tests, Version History | Everything about one prompt |
| Inspector actions | Rename, Open in Write, Compose, Compare (Pro), Copy, Share link, Favorite, Duplicate, Move to Recently Deleted, Close | Send the prompt elsewhere |

## Compose

Route `/composer`.

| Controls | Purpose |
|---|---|
| Filter composer library | Find a prompt to use as a block |
| Add Starter, Add Block | Begin or extend a composition |
| Library, Canvas, Preview (phone) | Switch between the three parts |

## Evaluate

Routes `/evaluate` and `/compare`.

| Controls | Purpose | Route |
|---|---|---|
| History | Saved runs | `/evaluate` |
| Compare (Pro) | Run prompts side by side. Opens the Pro plans on Free | `/compare` |
| Open Write | Goes to Write. Shown when there are no runs | `/` |

## Scratch

Route `/scratch`.

| Area | Controls |
|---|---|
| Note list | New, Search, Compact, Detailed, one button for each note, drag to resize |
| Note header | Focus, Dictate, Rename, Duplicate, Pin, Promote |
| Formatting | Bold, Italic, Strikethrough, Underline, Inline code, Link, Heading 1, Heading, Bullet, Numbered, Task and Toggle lists, seven text colors, Blockquote, Code block, Insert date |
| View | Write, Split, Preview |
| Note details | Status, Color, Tag, Linked library prompt |
| Send note to | Send scope, Write, Compose, Compare (Pro) |
| Note actions | Copy, Download, Clear, Delete |

## Settings

Route `/settings`.

| Area | Controls |
|---|---|
| Workspace | Show enhancement notes, Two-pane Write |
| Density | Compact, Comfortable, Spacious |
| Text and alerts | App font, Scratch font, Text size, Long run notice threshold, Browser notification |
| Account and plan | Upgrade to Pro, Billing or contact email, Save |
| Privacy | Enable usage insights |
| Provider | Provider Settings |
| Data | Export Library, Import Library, Clear All Prompts |

Provider Settings holds the provider, model and key fields. The desktop app adds
the Ollama server fields and Highlight to enhance with its shortcut. In the
extension, Provider Settings opens the extension options page.

## Command palette

Opens with ⌘K or Ctrl+K. It also finds saved prompts by name. The old names,
such as Create, Composer and Enhance, still find the renamed actions.

| Action | Result |
|---|---|
| Refine Prompt | Runs the current prompt |
| Save as new prompt (or the current save name) | Saves |
| New Prompt | Starts a separate prompt |
| Reset Draft | Clears the draft |
| Go to Write | `/` |
| Go to Library | `/library` |
| Go to Evaluate | `/evaluate` |
| Go to Compare | `/compare` |
| Go to Compose | `/composer` |
| Go to Scratch | `/scratch` |
| Toggle Light / Dark | Switches the theme |
| Export Library | Downloads the Library |
| Open Settings | `/settings` |
| Open project profiles | Profile popover |
| Show Keyboard Shortcuts | Shortcut list |
| Report a problem | The same report form. Also found by feedback, bug and feature request |
| Manage Account, Sign Out (signed in) | Account window, signs out |

Four settings also appear by name: Show enhancement notes, Density, Fonts and
text size, Provider and model.

## Keyboard shortcuts

Mod means ⌘ on a Mac and Ctrl elsewhere.

| Keys | Action |
|---|---|
| Mod+Enter | Refine prompt |
| Mod+S | Save prompt |
| Mod+K | Command palette |
| Mod+\ | Toggle the panel beside Write |
| Mod+/ | Report a problem or request a feature |
| Alt+P | Open project profiles |
| ? | Show keyboard shortcuts |
| Escape | Close dialog or panel |
| Alt+1, 2, 3, 5, 6 | Open Write, Library, Compose, Evaluate, Scratch |
| Mod+E | Export the note (Scratch) |
| Mod+Shift+D, C, X | Insert date, copy all, clear note (Scratch) |
| Mod+B, Mod+I, Mod+K, Tab | Bold, italic, link, indent (Scratch editor) |
| Mod+Alt+E | Enhance selected text in any app (desktop) |

Alt+4 opened Dual Pane, which was retired, and does nothing now.

## Outside the main window

| Surface | Control | Purpose |
|---|---|---|
| Desktop, Help menu | Report a problem…, Export diagnostics and open folder | Support |
| Extension toolbar button | Prompt Lab | Opens the side panel |
| Extension right click menu, on selected text | Enhance with Prompt Lab, Send to Prompt Lab | Use text from any page |
| Extension options page | Provider keys and models, Save Settings, Test Connection | Set up providers |

## Not shown to customers

Local development builds show **Enable Owner Pro** in the billing window. It is
compiled out of normal web and extension builds.
