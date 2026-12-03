# Library autosave

On December 3, Dave chose to autosave completed prompts and edits to the Library
with hosted Account Sync as the cross-device destination.

- A successful Enhance result completes a new prompt. The editor keeps text
  entered in a fresh draft in local draft recovery until completion or an
  explicit save. Failed, partial and canceled results do not complete a prompt.
- Edits to a saved prompt create an ordinary version after editing settles.
  Opening a saved prompt, restoring an editor session, and opening a resolved
  template do not by themselves create versions. Use the existing version
  check, acknowledged storage, and run and source links. Provide a retry on
  failure and preserve the working draft.
- The same Library writes feed the existing Account Sync outbox when that
  feature is enabled and the signed-in user has opted in. Library
  acknowledgement and cross-device sync are separate. This change introduces
  no storage schema, hosted credentials, or background migration.

Verify a successful result saves once, restored drafts don't become Library
entries, an existing prompt keeps one identity, and interrupted or failed
writes leave the draft recoverable. Hosted acceptance additionally requires a
verified Supabase project, rollout preflight, an isolated signed-in test and
readback from a second device or fresh signed-in profile.
