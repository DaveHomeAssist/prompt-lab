import { useEffect, useRef, useState } from 'react';

export const LIBRARY_AUTOSAVE_DELAY_MS = 1500;

function ownerKey(context, promptId, versionId) {
  return JSON.stringify([context, promptId || null, versionId || null]);
}

/** Save completed runs and subsequent edits through the caller's acknowledged Library write. */
export default function useLibraryAutosave({
  ready, paused, context, promptId, versionId, signature, completedRunId, save,
}) {
  const owner = ownerKey(context, promptId, versionId);
  const baseline = useRef(null);
  const savedRun = useRef(null);
  const inFlight = useRef(false);
  const latest = useRef(null);
  latest.current = { owner, signature, completedRunId, save };
  const [result, setResult] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const failedHere = result?.owner === owner && result?.signature === signature
    && result?.runId === completedRunId && result?.retryCount === retryCount && result?.status !== 'saved';

  useEffect(() => {
    if (!ready) return undefined;
    if (baseline.current?.owner !== owner) baseline.current = { owner, signature };
    if (paused || inFlight.current || failedHere) return undefined;

    const completed = Boolean(completedRunId && completedRunId !== savedRun.current);
    const edited = Boolean(promptId && versionId && versionId !== 'unverified'
      && signature !== baseline.current.signature);
    if (!completed && !edited) return undefined;

    const timer = setTimeout(async () => {
      const current = latest.current;
      if (current.owner !== owner || current.signature !== signature || current.completedRunId !== completedRunId) return;
      inFlight.current = true;
      let status = 'failed';
      try {
        const saved = await current.save();
        if (saved?.id) {
          if (completed) savedRun.current = completedRunId;
          baseline.current = { owner: ownerKey(context, saved.id, saved.versionId), signature };
          status = 'saved';
        } else if (saved?.requiresReview) {
          status = 'requires-review';
        }
      } catch {
        // Keep the editor's checkpoint available for manual save or retry.
      } finally {
        inFlight.current = false;
        setResult({ owner, signature, runId: completedRunId, retryCount, status });
      }
    }, LIBRARY_AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready, paused, context, owner, promptId, versionId, signature, completedRunId, failedHere, retryCount, result]);

  // True while the editor holds edits for this prompt that the Library does
  // not have yet: during the autosave delay, a paused run, or a failed save.
  const dirty = Boolean(ready && promptId && baseline.current
    && baseline.current.owner === owner && baseline.current.signature !== signature);

  return {
    status: failedHere ? result.status : 'idle',
    dirty,
    retry: () => setRetryCount(current => current + 1),
  };
}
