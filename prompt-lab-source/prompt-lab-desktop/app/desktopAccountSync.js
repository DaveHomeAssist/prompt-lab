import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-shell';
import { publishAccountAuth } from '../../prompt-lab-extension/src/lib/sync/accountAuthBridge.js';
import { resumeDesktopSession, signInWithBrowser, signOutDesktop } from '../../prompt-lab-extension/src/lib/sync/desktopAuth.js';
import { readSyncConfig } from '../../prompt-lab-extension/src/lib/sync/syncConfig.js';

const GENERIC_SIGN_IN_ERROR = 'Could not sign in to sync. Try again from Prompt Lab.';

// Native commands reject with plain-language reasons that never contain
// credentials. Show those; anything unexpected keeps the generic message.
export function desktopSignInError(error) {
  const reason = typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : '';
  const clean = reason.trim();
  if (!clean || clean.length > 220 || /[\r\n]/.test(clean)) return GENERIC_SIGN_IN_ERROR;
  if (/^(sign-in error|sync sign-in error)$/.test(clean)) return GENERIC_SIGN_IN_ERROR;
  const sentence = clean.charAt(0).toUpperCase() + clean.slice(1);
  return `${sentence.replace(/[.!]?$/, '.')} ${GENERIC_SIGN_IN_ERROR}`;
}

export function startDesktopAccountSync(env = import.meta.env) {
  if (!readSyncConfig(env).enabled) return;
  const clientId = String(env.VITE_PL_DESKTOP_OAUTH_CLIENT_ID || '').trim();
  let busy = false;
  let active;

  async function signIn() {
    if (!clientId) {
      publishAccountAuth({ signInError: 'Desktop sync sign-in is unavailable in this build.' });
      return;
    }
    if (busy) return;
    busy = true;
    publishAccountAuth({ signInPending: true, signInError: '' });
    try {
      const { accessToken } = await signInWithBrowser({ invoke, openUrl: open, clientId });
      await connect(accessToken);
    } catch (error) {
      publishAccountAuth({ signInError: desktopSignInError(error) });
    } finally {
      busy = false;
      publishAccountAuth({ signInPending: false });
    }
  }

  async function connect(accessToken) {
    const session = await invoke('account_sync_session', { accessToken });
    const userId = session.user_id;
    if (!userId || !session.token) throw new Error('Desktop sync session was incomplete.');
    const current = { token: session.token, until: Date.now() + 20_000 };
    active = current;
    publishAccountAuth({
      userId,
      async getToken() {
        if (active !== current) return null;
        if (current.until > Date.now()) return current.token;
        try {
          const next = await invoke('account_sync_session', { accessToken: null });
          if (active !== current || next?.user_id !== userId || !next.token) return null;
          current.token = next.token;
          current.until = Date.now() + 20_000;
          return next.token;
        } catch {
          return null;
        }
      },
      async signOut() {
        busy = true;
        active = null;
        publishAccountAuth({ userId: '', getToken: null, signOut: null, signInPending: true, signInError: '' });
        try {
          await signOutDesktop({ invoke });
        } catch {
          publishAccountAuth({ signInError: 'Could not clear the saved sign-in. Sign in again to retry.' });
        } finally {
          busy = false;
          publishAccountAuth({ signInPending: false });
        }
      },
    });
  }

  publishAccountAuth({ surface: 'desktop', signIn, signInPending: false, signInError: '' });
  if (!clientId) return;
  busy = true;
  publishAccountAuth({ signInPending: true });
  void resumeDesktopSession({ invoke, clientId })
    .then((session) => session && connect(session.accessToken))
    .catch(() => {})
    .finally(() => {
      busy = false;
      publishAccountAuth({ signInPending: false });
    });
}
