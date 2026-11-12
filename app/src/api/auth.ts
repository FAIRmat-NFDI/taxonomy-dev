import { authCallbackUrl, config } from '@/config';
import { AppError } from './errors';
import { request } from './http';
import { clearSession, getSession, hasSignedInHint, setSession, toSessionInfo } from './session';
import type { LoginOptions, NewAccount, Session, SessionInfo } from './types';

/**
 * Sign-in. The backend does everything a browser can't (secrets, code→token exchange) and keeps
 * the session in an HttpOnly cookie: no token is ever visible to JavaScript. GitHub calls of a
 * signed-in user go through the backend's GitHub proxy, which uses the GitHub token on the server.
 */
const backend = { baseUrl: config.apiBaseUrl, credentials: 'include' as const };
const REMEMBER_KEY = 'tp.auth.remember';
/** Random secret of the tab that starts a login; the backend only hands the session to whoever proves it. */
const VERIFIER_KEY = 'tp.auth.verifier';
/** Treat a session as over a minute early, so a write doesn't fail half-way. */
const EXPIRY_SKEW_MS = 60_000;

const NO_BACKEND: LoginOptions = { available: false, providers: [], password: null, registration: null, proxy: { enabled: false } };

/** Which logins the backend offers. Never throws — a down backend just means "no sign-in". */
export async function getLoginOptions(): Promise<LoginOptions> {
  try {
    const data = await request<Omit<LoginOptions, 'available'>>(backend, 'GET', '/auth/providers');
    return { available: true, ...data };
  } catch {
    return NO_BACKEND;
  }
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Redirect login (GitHub, Helmholtz ID, any OIDC provider). Leaves the app. */
export async function beginLogin(providerId: string, next: string, remember: boolean): Promise<void> {
  // Bind the login to this tab (like PKCE): keep a random verifier, send only its SHA-256.
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const binding = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  try {
    sessionStorage.setItem(VERIFIER_KEY, verifier);
    sessionStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
  } catch (e) {
    throw new AppError('UNAUTHENTICATED', 'Signing in needs browser storage for this site (it may be blocked in private mode).', e);
  }
  const query = new URLSearchParams({ returnTo: authCallbackUrl(next), binding });
  window.location.assign(`${config.apiBaseUrl}/auth/${encodeURIComponent(providerId)}/login?${query}`);
}

/** On /auth/callback: trade the one-time hand-off from the URL fragment for the session. */
export async function completeLogin(fragment: string): Promise<SessionInfo> {
  const params = new URLSearchParams(fragment.replace(/^#/, ''));
  const error = params.get('error');
  if (error) throw new AppError('UNAUTHENTICATED', params.get('error_description') ?? `Login failed (${error}).`);
  const handoff = params.get('handoff');
  if (!handoff) throw new AppError('UNAUTHENTICATED', 'No login result found. Please try again.');

  let verifier: string | null = null;
  try {
    verifier = sessionStorage.getItem(VERIFIER_KEY);
    sessionStorage.removeItem(VERIFIER_KEY); // one attempt per login
  } catch {
    /* handled below */
  }
  if (!verifier) throw new AppError('UNAUTHENTICATED', 'This sign-in was started in another browser or tab. Please sign in again.');

  let remember = false;
  try {
    remember = sessionStorage.getItem(REMEMBER_KEY) === '1';
    sessionStorage.removeItem(REMEMBER_KEY);
  } catch {
    /* ignore */
  }
  // The backend answers with the session cookie (HttpOnly) and this description of it.
  const session = await request<Session>(backend, 'POST', '/auth/session', { body: { handoff, verifier, remember } });
  setSession(session);
  return toSessionInfo(session);
}

/** Email + password (handled by the backend's password provider, e.g. Keycloak). */
export async function passwordLogin(username: string, password: string, remember: boolean): Promise<SessionInfo> {
  const session = await request<Session>(backend, 'POST', '/auth/password', { body: { username, password, remember } });
  setSession(session);
  return toSessionInfo(session);
}

/** Creates an account (backend → Keycloak, no email verification) and signs the user in. */
export async function register(account: NewAccount, remember: boolean): Promise<SessionInfo> {
  const session = await request<Session>(backend, 'POST', '/auth/register', { body: { ...account, remember } });
  setSession(session);
  return toSessionInfo(session);
}

/** Before a write: fails early when the session has (nearly) expired. */
export async function ensureFreshSession(): Promise<void> {
  const session = getSession();
  if (session?.expiresAt !== undefined && session.expiresAt - EXPIRY_SKEW_MS < Date.now()) {
    clearSession();
    throw new AppError('UNAUTHENTICATED', 'Your sign-in has expired. Please sign in again.');
  }
}

/** After a reload: asks the backend whether the session cookie is still valid. */
export async function restoreSession(): Promise<SessionInfo | null> {
  if (!hasSignedInHint()) return null; // never signed in here: skip the call
  try {
    const session = await request<Session>(backend, 'GET', '/auth/me');
    setSession(session);
    return toSessionInfo(session);
  } catch {
    clearSession();
    return null;
  }
}

/** Signs out: the backend deletes the session cookie. */
export async function signOut(): Promise<void> {
  try {
    await request(backend, 'POST', '/auth/logout');
  } finally {
    clearSession();
  }
}
