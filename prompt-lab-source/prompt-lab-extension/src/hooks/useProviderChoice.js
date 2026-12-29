import { useEffect, useState } from 'react';
import { PROVIDER_SETTINGS_CHANGED } from '../lib/providerSettingsEvents.js';
import { PROVIDER_SETTINGS_KEY, readProviderChoice, writeProviderChoice } from '../lib/activeProviderChoice.js';

/** The provider and model the next run uses, kept in step across every open control. */
export default function useProviderChoice() {
  const [choice, setChoice] = useState(() => readProviderChoice());
  useEffect(() => {
    const refresh = (event) => {
      if (event?.type === 'storage' && event.key != null && event.key !== PROVIDER_SETTINGS_KEY) return;
      setChoice(readProviderChoice());
    };
    window.addEventListener('storage', refresh);
    window.addEventListener(PROVIDER_SETTINGS_CHANGED, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener(PROVIDER_SETTINGS_CHANGED, refresh);
    };
  }, []);
  return [choice, next => setChoice(writeProviderChoice(next))];
}
