# Prompt Lab Desktop

Prompt Lab Desktop is a Tauri 2 shell around the shared Prompt Lab React frontend. It reuses `../prompt-lab-extension/src/` so the desktop app stays aligned with:

- the hosted web app at `https://promptlab.tools/app/`
- the MV3 browser extension in `prompt-lab-extension/`

## Prerequisites

- Node.js 22+
- Rust toolchain with `cargo`
- Tauri platform dependencies for your OS
  - macOS: Xcode command line tools
  - Linux: WebKitGTK/AppIndicator/RSVG packages
  - Windows: WebView2 + MSVC build tools

## Development

```bash
cd prompt-lab-source/prompt-lab-desktop
npm install
cargo tauri dev
```

## Build

```bash
cd prompt-lab-source/prompt-lab-desktop
npm install
cargo tauri build
```

## Desktop Controls

- Zoom with `Command +` / `Command -` on macOS or `Ctrl +` / `Ctrl -` on Windows and Linux. Reset with `Command 0` or `Ctrl 0`.
- Provider Settings can target Ollama on This Mac, Duncan, Walter, or a custom URL. Selecting a known server refreshes its installed model list.
- Packaged network access is allowlisted to the known Ollama hosts. A custom server must also be added to the desktop content security policy before it can be used in a packaged build.

## More Docs

- `../ARCHITECTURE.md` — shared platform and runtime layout
- `../ROADMAP.md` — current product and release priorities
- `../docs/release-versioning.md` — shared version bump, CI, release tag, and development build identity contract
- `../prompt-lab-web/README.md` — hosted web deployment notes

## Account sync build

After the account sync rollout checks pass, build with `npm run tauri:build:sync`.
Set `VITE_PL_ACCOUNT_SYNC=on`, `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_PL_DESKTOP_OAUTH_CLIENT_ID` in the
build environment. Register `http://127.0.0.1:45839/callback` on the public Clerk
OAuth client. The same client ID must be configured on the hosted desktop token
endpoint. See the [account sync rollout](../docs/ACCOUNT_SYNC_DESIGN.md#14-rollout).

To test an isolated Clerk development instance, set
`PL_DESKTOP_DEV_CLERK_ORIGIN` to its `*.clerk.accounts.dev` origin and
`PL_DESKTOP_DEV_TICKET_ORIGIN` to a Vercel preview that uses only development
Clerk credentials and the matching OAuth client ID. Use a test Supabase project.
Generate the overlay with `node scripts/write-sync-tauri-config.mjs`, then run
`npm run tauri:dev -- --config src-tauri/tauri.sync.conf.json`. The development
origins are rejected by release binaries, and their credential storage is
separate from the production Clerk instance.

For a local live test without the Vercel preview login gate, run
`node scripts/desktop-sync-local-api.mjs 45840` with `PL_ACCOUNT_SYNC_DESKTOP=on`,
the development `CLERK_SECRET_KEY` and `PL_DESKTOP_OAUTH_CLIENT_ID` in that
process, and build the debug test app with
`PL_DESKTOP_DEV_TICKET_ORIGIN=http://127.0.0.1:45840`. Loopback ticket origins
are accepted only by debug builds.
