import type { Session, SessionInfo } from './types';

/**
 * The current session — what the app may know about the signed-in user. It holds no token:
 * the session itself is an HttpOnly cookie that JavaScript can neither read nor send elsewhere.
 * Only a non-secret "signed in" hint is stored, so a reload knows whether to ask the backend.
 */
const HINT_KEY = 'tp.signedIn';

let current: Session | null = null;

function setHint(on: boolean): void {
  try {
    if (on) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch {
    /* storage unavailable (private mode): every reload just asks the backend */
  }
}

export function hasSignedInHint(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return true;
  }
}

export const getSession = (): Session | null => current;

export function setSession(session: Session): void {
  current = session;
  setHint(true);
}

export function clearSession(): void {
  current = null;
  setHint(false);
}

export const toSessionInfo = ({ mode, provider, providerLabel, user }: Session): SessionInfo => ({
  mode,
  provider,
  providerLabel,
  user,
});
