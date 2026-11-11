import { config } from '@/config';
import { request, type ApiTarget, type Query } from '../http';
import { getSession } from '../session';
import type { Session } from '../types';

/**
 * Where GitHub REST calls go for the current user. Paths and JSON payloads are identical:
 *
 *   signed out  → https://api.github.com   (no credentials)
 *   signed in   → <API_BASE_URL>/github    (session cookie; the backend calls GitHub on the user's behalf)
 */
export function githubTarget(session: Session | null = getSession()): ApiTarget {
  const headers = { Accept: 'application/vnd.github+json' };
  if (session) return { baseUrl: `${config.apiBaseUrl}/github`, credentials: 'include', headers };
  return { baseUrl: config.githubApiUrl, headers };
}

/** GitHub REST, routed by session mode. Repository/issue functions only ever use this. */
export const gh = {
  get: <T>(path: string, query?: Query) => request<T>(githubTarget(), 'GET', path, { query }),
  post: <T>(path: string, body: unknown) => request<T>(githubTarget(), 'POST', path, { body }),
  patch: <T>(path: string, body: unknown) => request<T>(githubTarget(), 'PATCH', path, { body }),
};

/** "owner/repo" path prefix with each part URL-encoded. */
export const repoPath = (owner: string, repo: string) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

/** Encodes a file path segment by segment (keeps the slashes). */
export const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
