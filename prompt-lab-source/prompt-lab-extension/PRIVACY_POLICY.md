# Privacy Policy — Prompt Lab

**Last updated:** November 30, 2026

Prompt Lab is run by David Robertson, an individual. Privacy requests:
<avbydave@gmail.com>. This document is the privacy disclosure for the Chrome
extension. The hosted web and desktop shells are described at
<https://promptlab.tools/privacy>.

## Data stored on the device

The extension stores prompts, saved runs, settings, and provider keys locally.
Provider settings use browser-managed extension storage. The extension does not
require an account.

## Enhance, Send, and other provider requests

The extension sends data to the AI provider you select when you Enhance, Send,
Compare, or otherwise run a prompt. Supported providers are Anthropic, OpenAI,
Google Gemini, OpenRouter, and Ollama (local). A sensitive-data check runs
before Enhance and Send. Highlight Enhance does not send the selection when
that check finds a secret or passphrase. Prompt and response content from those
requests is not sent to Prompt Lab endpoints.

## Page capture

The extension's Capture Page button reads the selected text, title, and URL of
the active tab only when you click it, using the `activeTab` and `scripting`
permissions. The captured values are inserted into your draft locally. They
leave the device only if you run a prompt that includes them, and then only to
the AI provider you selected. The extension does not read pages in the
background, keep browsing history, or send captured page content to Prompt Lab
endpoints.

## Telemetry

Usage analytics are on by default, except in the European Economic Area, the
United Kingdom, and Switzerland, where they stay off until you choose Allow
analytics. Where they are on by default, the extension shows a notice with a
Turn off button the first time it opens, and you can turn them off at any time
in Settings. The extension decides by the device time zone: European time
zones, UTC, and unknown time zones are treated as off by default. The server
also drops any event sent under the default setting when the host locates the
request in one of those countries, or cannot locate it. A choice you make,
allow or turn off, always replaces the default. When analytics are on, the
extension sends events to `https://promptlab.tools/api/telemetry`. An event
includes an event name, the app surface, the app version, plan state, a random
device id (`pldev-` plus a random UUID), and a session id. Context fields are
counts, lengths, and fixed labels. Prompt text, model responses, and provider
API keys are not included. If you enter a contact email in Settings, that
address is sent on a separate identify record.

The server records an event only when `PROMPTLAB_TELEMETRY_ENABLED` is set to
on, true, yes, or 1. In production that flag is off until it is set. Where
analytics are off by default, the extension still sends nothing until you allow
them. Accepted event names
are an allowlist: `app.opened`, `daily_active` (once per install per UTC day),
`follow_up_run`, `signup_started`, `upgrade_clicked`,
`billing.checkout_returned`, `billing.checkout_started`,
`billing.feature_blocked`, `billing.license_activated`,
`billing.license_deactivated`, `billing.license_validated`,
`billing.modal_opened`, `billing.owner_access_activated`,
`billing.portal_opened`, `composer.block_added`, `editor.enhance_requested`,
`evaluate.abtest_prompt_sent` (a Compare prompt sent for one side),
`evaluate.batch_runs_requested`, `evaluate.compare_opened`,
`evaluate.quick_start_requested`, `followups.loaded_into_editor`,
`identity.updated`, `landing.cta_clicked`, `landing.demo_completed`,
`landing.docs_result_selected`, `landing.pricing_period_selected`,
`landing.referral_opened`, `landing.surface_selected`,
`library.export_requested`, `library.prompt_loaded`, `library.prompt_saved`,
`navigation.section_changed`, and `workbench.activation_evaluate_opened`.

When Supabase is configured, Prompt Lab writes one row to the
`telemetry_events` table. The row holds the install id (the same random device
id), the event name, the shell (`extension`, `web`, `desktop`, or `server`),
the app version, the UTC calendar day, and the deployment partition. The
location on that row is a two-letter country code supplied by the host, or no
location when the host does not supply a two-letter code. The row does not
include prompt text, model responses, the session id, an email address, or an
IP address, and it does not include the event's context fields. Rows older
than 90 days are deleted.

When Redis is configured, Prompt Lab also keeps the device profile, the
optional contact record, and the event list described above. That copy can
include the session id and the allowlisted context fields. The contact email
stays on the identify record.

## Hosted web providers

The extension sends Enhance, Send, and Compare requests directly to the
provider you select. It does not use the hosted proxy. The hosted web app does.
Hosted access supplied by Prompt Lab uses a separate operator-managed provider
credential on the server. When the hosted web app uses that credential, the
proxy at `/api/proxy` sends the prompt to the hosted provider you selected:
Anthropic, OpenAI, Google Gemini, or OpenRouter. OpenAI, Google Gemini, and
OpenRouter process that text as a third-party processor under their own privacy
policies, as Anthropic does. Local Ollama does not use this proxy.

## Bug reports

The extension includes the same optional bug report as the other shells. It
asks for a summary (up to 160 characters) and steps (up to 4,000 characters).
An email address is optional (up to 160 characters) and is included only if
you type one. Every report also includes the app version, the shell
(extension, web, or desktop), the browser user-agent string (up to 300
characters), and the in-app route (up to 120 characters). A link that shares a
library or a pack is recorded as "(shared link)".

You can choose to attach the current prompt, the enhanced text, and the open
library item. That attachment is left out unless you tick the option. The
prompt, the enhanced text, the library original, and the library enhanced text
are each limited to 8,000 characters. The library title is limited to 200
characters.

Before the report leaves the app, those fields are redacted with the patterns
in `shared/pii-patterns.json`. The server applies the same catalog again before
it creates the issue. An email address typed into the summary or the steps is
removed. The optional contact email is kept.

The app posts the report to `/api/bug-report` on `https://promptlab.tools`.
That route creates a GitHub issue in DaveHomeAssist/prompt-lab. Prompt Lab does
not keep its own copy of the report. The issue body is limited to 20,000
characters. If the route is not configured, or the issue cannot be created,
the app opens a prefilled GitHub issue instead, and you choose whether to
submit it. That prefilled body is limited to 1,500 characters.

## Cookies and storage

The extension uses extension storage for prompts, settings, provider keys, the
analytics choice, and the random device id. It does not set its own tracking
cookies.

## Retention and deletion

Prompt Lab keeps its own usage records as needed to operate the service.
Supabase usage rows older than 90 days are deleted. When you turn analytics
off in Settings, or choose not to allow analytics after previously allowing
it, Prompt Lab asks its server to delete the device
profile, the contact record created from that device, and that device's entries
in the event list.
The same request deletes that device's rows in `telemetry_events` when
Supabase is configured. If the request does not reach the server, the
extension keeps it and tries again the next time it opens. Aggregate event
counts that contain no device identifier or email address are kept.

To ask for deletion another way, email <avbydave@gmail.com> with the subject
"Prompt Lab data deletion". The same address is how you ask to access or
correct personal information, and how you opt out of a sale of personal
information. Prompt Lab does not sell personal information. Please do not post
personal details in public GitHub issues.

## Chrome Web Store Limited Use

User data from the extension is used to provide and improve the extension's
prompt-authoring purpose. It is not sold, and it is not used for advertising or
for determining creditworthiness.

## Billing

The Chrome extension is free. It has no billing UI, offers no purchases, and
sends no billing requests to Prompt Lab or Stripe. Prompt Lab Pro is sold only
in the hosted web app at promptlab.tools, which is covered by the privacy
policy at <https://promptlab.tools/privacy>.

## Contact

David Robertson, an individual. Email <avbydave@gmail.com>.
