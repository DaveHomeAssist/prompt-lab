import { useEffect, useRef } from 'react';
import { deliverFinishedRun } from '../lib/runNotices.js';

// Watches boolean run flags. A notice fires only when a run that already
// started goes idle after the saved threshold.
export default function useLongRunNotice(runs, { notify, toastMode = 'always' } = {}) {
  const startsRef = useRef(new Map());
  const runsRef = useRef(runs);
  const notifyRef = useRef(notify);
  runsRef.current = runs;
  notifyRef.current = notify;
  const key = (runs || []).map((run) => `${run?.id}:${run?.active ? 1 : 0}`).join('|');

  useEffect(() => {
    const current = runsRef.current || [];
    const seen = new Set();
    for (const run of current) {
      if (!run?.id) continue;
      seen.add(run.id);
      if (run.active) {
        if (!startsRef.current.has(run.id)) startsRef.current.set(run.id, Date.now());
        continue;
      }
      const startedAt = startsRef.current.get(run.id);
      if (!startedAt) continue;
      startsRef.current.delete(run.id);
      deliverFinishedRun({
        label: run.label || 'Run',
        elapsedMs: Date.now() - startedAt,
        notify: notifyRef.current,
        toastMode: run.toastMode || toastMode,
      });
    }
    for (const id of [...startsRef.current.keys()]) {
      if (!seen.has(id)) startsRef.current.delete(id);
    }
  }, [key, toastMode]);

  useEffect(() => () => {
    startsRef.current.clear();
  }, []);
}
