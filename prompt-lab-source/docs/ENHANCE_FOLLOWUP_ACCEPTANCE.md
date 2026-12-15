# Enhance input to follow-up acceptance

Acceptance for the path from the prompt input through Enhance to a follow-up
action. The behavior under test shipped in #324, #325, #326, and #332. The
checks run in the hosted web app and the extension side panel, at 375×812 and
1440×900, against a fixture provider. No check calls a live model.

| ID | Criterion | Web 375 | Web 1440 | Extension 375 | Extension 1440 |
| --- | --- | --- | --- | --- | --- |
| keyboard | Keyboard only from the input, through Enhance, to Use in editor | Pass | Pass | Pass | Pass |
| focus-result | Focus moves into the result when Enhance finishes | Pass | Pass | Pass | Pass |
| focus-follow-up | Focus stays in the follow-up panel after suggestions arrive | Pass | Pass | Pass | Pass |
| focus-use | Use in editor leaves focus on the prompt input | Pass | Pass | Pass | Pass |
| labels | Follow-up actions are visible and named | Pass | Pass | Pass | Pass |
| live-region | Result arrival uses the existing status text | Pass | Pass | Pass | Pass |
| layout | Follow-up controls do not overlap or sit off-screen | Pass | Pass | Pass | Pass |

Specs:

- `prompt-lab-web/tests/app/enhance-followup-acceptance.spec.js`
- `prompt-lab-extension/e2e/enhance-followup-acceptance.spec.js`
- Shared checks: `tests/enhance-followup-matrix.mjs`

The fixture answers Enhance with one expanded candidate and follow-up with one
suggestion, `Name the owners`. Web installs `__PROMPTLAB_PROVIDER_FIXTURE__`
and aborts `POST /api/*`. The extension answers `MODEL_REQUEST` in the page
and aborts every non-extension URL.

## Fixes this matrix required

1. When Enhance finishes with a result, focus moves to the result heading
   (`#result-verdict-title`). Before this, focus stayed in the prompt input.
2. Use in editor focuses the prompt input. Before this, removing the
   suggestion button left focus on the document body.
3. Suggest follow-ups stays focusable while suggestions load (`aria-busy`
   instead of `disabled`). Disabling it dropped focus to the page in the
   extension.

## Recorded, not changed

Follow-up suggestions do not have their own live region. The result status
("Enhancement complete…") covers Enhance only. The suggestion list is visible
and each action has an accessible name, including the icon button
`Copy follow-up: Name the owners`. A second announcement was not added.

The narrow result toolbar still scrolls sideways below 560px. That rule lives
in `index.css`, which another open pull request is editing, and the follow-up
controls this matrix measures already fit at 375px.
