import { useEffect } from 'react';
import { APPEARANCE_EVENT, applyAppearance, readAppearance } from '../lib/appearance.js';

export default function useAppearance() {
  useEffect(() => {
    const apply = () => applyAppearance(readAppearance());
    apply();
    window.addEventListener(APPEARANCE_EVENT, apply);
    window.addEventListener('storage', apply);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT, apply);
      window.removeEventListener('storage', apply);
    };
  }, []);
}
