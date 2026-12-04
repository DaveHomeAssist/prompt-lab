# Prompt Lab Pro billing policy

Status: **Final draft, publishes with the Terms of Service.** This is the
customer policy for Prompt Lab Pro billing (refunds, cancellation, disputes and
the six-hour entitlement cache). Sections marked "Operator notes" are internal.
The customer-facing text is `prompt-lab-web/public/terms.html` (served at
`/terms`, linked from the landing footer and the checkout dialog). Keep the two
in step; `tests/landingTerms.test.mjs` checks the shared wording.

## Customer policy

### Plans and renewal

Prompt Lab Pro is sold as a subscription through Stripe Checkout: USD 9 per
month or USD 79 per year. A subscription renews automatically at the end of
each period, at the price disclosed at checkout, until you cancel. Subscriptions
bought in the 2026 Black Friday promotion renew at USD 79 per year. Annual
subscriptions bought at the earlier price of USD 99 per year keep renewing at
that price. Stripe processes payments. Card numbers are collected by Stripe.
Prompt Lab receives billing metadata, not the full card number.

### Cancelling

You can cancel at any time from Settings → Manage Billing → Manage Purchases,
which opens the Stripe customer portal, or by emailing
[avbydave@gmail.com](mailto:avbydave@gmail.com) to request cancellation.
Cancellation takes effect at the end of the period you have already paid for.
Pro stays available until then and you are not charged again. Cancelling does
not by itself refund the current period.

### Refunds

- **The law that applies.** Refunds follow the law that applies to the purchase,
  including a consumer's right to withdraw from or cancel an online purchase
  where that right exists. Email
  [avbydave@gmail.com](mailto:avbydave@gmail.com) from the address on your account.
- **A full refund ends Pro.** When a payment is refunded in full, the
  subscription is canceled at the same time and Pro ends on your devices at
  their next billing check (see "Pro status on your devices").
- **Monthly renewals** are not refundable, except where the law requires a
  refund or a billing error is corrected.
- **Billing errors**, such as a duplicate charge, a charge after a cancellation
  took effect, or a charge at the wrong price, are corrected.
- **A partial refund or credit**, if one is issued, does not change your access.

Nothing in this policy limits a refund, withdrawal, or cancellation right you
have under the law where you live.

### Failed payments

If a renewal payment fails, Stripe retries it. Pro stays available while the
subscription is past due. If the payment is not recovered and Stripe marks the
subscription unpaid or canceled, Pro ends. Updating your card in Manage
Purchases restores a past-due subscription.

### Disputes and chargebacks

If you dispute a Prompt Lab charge with your bank, we cancel your subscription
immediately so you are not charged again, and Pro ends. Contact us before
opening a dispute. A dispute outcome does not restore the canceled subscription;
you can subscribe again.

### Pro status on your devices

Prompt Lab checks your subscription with our billing server and remembers a
successful result on each device.

Revalidation window: `6 hours`

Offline grace: `7 days`

- A device becomes eligible for an automatic subscription re-check after
  6 hours since its last check. An open tab checks periodically, subject to
  browser scheduling and network availability. **Refresh Status** requests a
  check without waiting for that window.
- A cancellation that takes effect, a full refund or a dispute appears after a
  successful check returns the updated billing status. The 6-hour window is not
  a guaranteed maximum delay; browser scheduling, network availability and
  server updates can delay the result.
- After a new purchase, choose **Sync Purchase** or **Refresh Status** to request
  the latest billing status. Pro appears when a successful check confirms the
  purchase.
- If the billing server cannot be reached, Pro stays available on that device
  for up to 7 days after the last successful check. After that Pro pauses on
  that device until a check succeeds; nothing is canceled or charged.
- If we temporarily turn billing off, access that a device already has is kept.

## Operator notes

### Issuing refunds

Customers cannot refund themselves in the portal; every refund is issued by the
operator in the Stripe Dashboard.

- **Refund required by law, or a billing-error refund:** open the subscription
  and cancel it **immediately** with a refund of the last payment, so the refund
  and the end of access happen together. A refund issued from the payment page
  alone leaves the subscription active, and Pro continues until the period
  ends: the license lookup reads subscription status only and the webhook does
  not cancel on refunds.
- **Partial refund:** refund from the payment page; leave the subscription
  alone. Access does not change.

### Disputes are automated

`POST /api/billing/webhook` cancels the disputed Prompt Lab subscription when
it receives `charge.dispute.created`. The disputed charge must have paid an
invoice for that subscription or for a configured Prompt Lab price (found on the
charge, or through `/v1/invoice_payments` on newer Stripe API versions);
disputes of other charges on the same customer change nothing. It only touches
subscriptions on the configured Prompt Lab prices that are active, trialing,
past due, unpaid or incomplete and that existed when the dispute was opened.
If cancellation fails, the webhook answers 5xx so that Stripe redelivers the
event.

The production webhook endpoint must be subscribed to `charge.dispute.created`
for this to run. Adding that event is a Stripe configuration change and needs
explicit owner approval.

### Duplicate subscriptions are canceled

Checkout sends a Stripe idempotency key built from the customer, the price and
a 10-minute window, so two tabs that open checkout together get the same
Checkout Session. If a second live Prompt Lab subscription still appears (for
example, checkouts on either side of a window boundary), the webhook cancels
the newer one immediately on `customer.subscription.created` or
`customer.subscription.updated` and keeps the oldest. The duplicate's first
payment is a billing error: refund it from the Stripe Dashboard. The webhook
does not refund by itself.

The production webhook endpoint must be subscribed to
`customer.subscription.created` and `customer.subscription.updated` for this
to run. Adding those events is a Stripe configuration change and needs
explicit owner approval.

### Where the behavior lives

| Policy point | Implementation |
| --- | --- |
| Pro while active, trialing or past due; Free when unpaid, canceled or incomplete | `api/_lib/stripeBilling.js` `ACTIVE_SUBSCRIPTION_STATUSES`, `normalizeBillingRecord()` |
| Live entitlement lookup per license check (customer search plus subscription list) | `api/_lib/stripeBilling.js` `lookupBillingForClerk()`, `api/billing/license.js` |
| Dispute cancels subscriptions | `api/_lib/stripeBilling.js` `applyWebhookAccessPolicy()`, `api/billing/webhook.js` |
| Duplicate subscriptions canceled, checkout idempotency | `api/_lib/stripeBilling.js` `cancelDuplicateSubscription()`, `checkoutIdempotencyKey()` |
| Revalidation window, offline grace and tab re-check interval | `prompt-lab-extension/src/lib/billingPolicy.js` |
| Cache, re-check and offline grace behavior | `prompt-lab-extension/src/hooks/useBillingState.js` `applyFailedValidation()` |
| In-app renewal and refund disclosure | `prompt-lab-extension/src/modals/BillingModal.jsx` |
| Tests | `tests/billing-policy.test.mjs`, `prompt-lab-extension/src/__tests__/useBillingState.test.jsx`, `prompt-lab-extension/src/__tests__/BillingModal.test.jsx` |

`scripts/docs-consistency.mjs` checks the revalidation window and offline grace
values above against `billingPolicy.js`.

### Limits that remain

- The entitlement cache is a client convenience, not a security boundary. A user
  who edits local storage can show Pro locally. Any future server-provided Pro
  feature must check the entitlement on the server.
- Desktop has no sign-in, so it never re-checks the cached entitlement
  (`pl2-billing`) with the server: a cached Pro is trusted there with no time
  limit, and an owner-status cache is never revalidated on any surface. Desktop
  also journals the plan and entitlement fields of the cache in IndexedDB
  (`settingsJournal.js`, `BILLING_ENTITLEMENT_FIELDS` in `billing.js`: plan,
  status, billing period, product name, `lastValidatedAt`, `lastVerifiedAt` and
  the two disabled flags) so they survive WebView2 Local Storage loss. The cache
  has no separate expiry field; the two timestamps anchor revalidation and the
  offline grace. The journal restores only values this device already had, so
  it grants nothing new. The account email, name, Stripe customer, subscription
  and price ids, the portal link and error text are never journaled.
- In-app Pro feature gates apply only to the hosted web app (built with
  `VITE_PROMPTLAB_PRO_GATES=on`; `areFeatureGatesActive()` in
  `prompt-lab-extension/src/lib/billing.js`). There, Free accounts cannot use
  Compare, batch runs or collections. The diff viewer, library export,
  import, preset packs and enhancement stay free on every plan.
  Free accounts keep every feature while the server reports `billingDisabled`
  or `checkoutDisabled`. The extension and desktop builds have no sign-in or
  checkout and never gate.
- Stripe retry and final-failure behavior (Smart Retries, then unpaid or
  canceled), portal cancellation mode and renewal reminder emails are Stripe
  Dashboard settings, not code. They must match this policy.
- The webhook arrival log is still not deduplicated or ordered. For dispute
  events its customer key holds the dispute ID, because a dispute object has no
  customer field.

## Pricing rollout receipt — 2026-10-19

[PR #183](https://github.com/DaveHomeAssist/prompt-lab/pull/183) merged as
`f9e6f60`, with the new USD 79 annual price configured in production and the
previous USD 99 annual price retained as a legacy entitlement. USD 9 monthly
is unchanged. No subscriptions were migrated. The billing modal distinguishes
new subscriptions from existing annual renewal prices.

[Production acceptance](https://github.com/DaveHomeAssist/prompt-lab/actions/runs/39235873168)
verified the annual modal, actual Free JSON downloads and their contents at
375px and 1440px, and the existing Compare and collection restrictions.
Focused tests retain all four Pro gates, including batch runs and the diff viewer.
[Unpaid checkout acceptance](https://github.com/DaveHomeAssist/prompt-lab/actions/runs/39235912086)
opened real hosted Stripe Checkout and verified USD 79.00/year and USD 9.00/month.
Independent Stripe readback confirmed price IDs, amounts and intervals. Both
owned checkout sessions were expired unpaid with no subscription; no purchase
was completed. The extension link is merged and built; this receipt does not
establish Chrome Web Store publication or resolve the draft legal review.
