import { useEffect, useRef, useState } from 'react';
import {
  CUSTOM_AUTHORING_EVENT,
  CUSTOM_AUTHORING_STORAGE_KEY,
  createCustomAuthoringMode,
  deleteCustomAuthoringMode,
  duplicateCustomAuthoringMode,
  readCustomAuthoringModes,
  updateCustomAuthoringMode,
  writeCustomAuthoringModes,
} from '../lib/authoringModes.js';

function publish(result) {
  window.dispatchEvent(new CustomEvent(CUSTOM_AUTHORING_EVENT, { detail: result }));
  return result;
}

/** Saved custom authoring modes. Mount never overwrites storage. */
export default function useCustomAuthoringModes() {
  const [modes, setModes] = useState(readCustomAuthoringModes);
  const [error, setError] = useState('');
  const current = useRef(modes);
  current.current = modes;

  useEffect(() => {
    const adopt = (event) => {
      if (event.type === 'storage' && event.key !== CUSTOM_AUTHORING_STORAGE_KEY && event.key !== null) return;
      const next = event.type === CUSTOM_AUTHORING_EVENT
        ? (event.detail?.modes || [])
        : readCustomAuthoringModes();
      current.current = next;
      setModes(next);
      setError(event.type === CUSTOM_AUTHORING_EVENT ? event.detail?.error || '' : '');
    };
    window.addEventListener('storage', adopt);
    window.addEventListener(CUSTOM_AUTHORING_EVENT, adopt);
    return () => {
      window.removeEventListener('storage', adopt);
      window.removeEventListener(CUSTOM_AUTHORING_EVENT, adopt);
    };
  }, []);

  const commit = (result) => {
    current.current = result.modes;
    setModes(result.modes);
    setError(result.error || '');
    publish(result);
    return result;
  };

  const persist = (next) => commit(writeCustomAuthoringModes(next));

  return {
    modes,
    error,
    createMode: (input) => {
      const result = createCustomAuthoringMode(current.current, input);
      if (!result.ok) {
        setError(result.error);
        return result;
      }
      const saved = persist(result.modes);
      return { ...saved, mode: result.mode };
    },
    updateMode: (id, patch) => {
      const result = updateCustomAuthoringMode(current.current, id, patch);
      if (!result.ok) {
        setError(result.error);
        return result;
      }
      const saved = persist(result.modes);
      return { ...saved, mode: result.mode };
    },
    duplicateMode: (id) => {
      const result = duplicateCustomAuthoringMode(current.current, id);
      if (!result.ok) {
        setError(result.error);
        return result;
      }
      const saved = persist(result.modes);
      return { ...saved, mode: result.mode };
    },
    deleteMode: (id) => {
      const result = deleteCustomAuthoringMode(current.current, id);
      if (!result.ok) {
        setError(result.error);
        return result;
      }
      return persist(result.modes);
    },
  };
}
