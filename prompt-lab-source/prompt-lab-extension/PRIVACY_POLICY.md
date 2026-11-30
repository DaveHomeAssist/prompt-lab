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

## Usage analytics

Usage analytics are off until you choose Allow analytics. If you allow them,
the extension sends events to `https://promptlab.tools/api/telemetry`. An event
includes an event name, the app surface, the app version, plan state, a random
device id (`pldev-` plus a random UUID), and a session id. Context fields are
counts, lengths, and fixed labels. Prompt text, model responses, and provider
API keys are not included. If you enter a contact email in Settings, that
address is sent on a separate identify record.

## Cookies and storage

The extension uses extension storage for prompts, settings, provider keys, the
analytics choice, and the random device id. It does not set its own tracking
cookies.

## Retention and deletion

Prompt Lab keeps its own usage records as needed to operate the service. When
you turn analytics off in Settings, or choose not to allow analytics after
previously allowing it, Prompt Lab asks its server to delete the device
profile, the contact record created from that device, and that device's entries
in the event list. If the request does not reach the server, the extension
keeps it and tries again the next time it opens. Aggregate event counts that
contain no device identifier or email address are kept.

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
