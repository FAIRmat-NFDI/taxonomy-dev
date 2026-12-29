/**
 * Build-time configuration — the only module that reads `import.meta.env`.
 * All values are public (they end up in the bundle). Never put secrets here.
 */
/**
 * When the backend serves the app (Helm / single domain) it injects the same VITE_* values at runtime as
 * `window.__FAIRTAXONOMY__`, so one build works for any repository and branch. Build-time values are the fallback.
 */
const runtime = ((globalThis as { __FAIRTAXONOMY__?: Record<string, string> }).__FAIRTAXONOMY__ ?? {}) as Partial<Record<keyof ImportMetaEnv, string>>;
const env = { ...import.meta.env, ...runtime };

const owner = env.VITE_GH_OWNER ?? '';
const repo = env.VITE_GH_REPO ?? '';
const stripSlash = (url: string) => url.replace(/\/+$/, '');

/** In-app route the backend redirects to after a provider login. */
export const AUTH_CALLBACK_PATH = '/auth/callback';

/** VITE_USE_DEFAULT_PRESET: the app's own presets unless it is "false" (then the ontology repository's presets/ first). */
export const appPresetsOnly = (value: string | undefined) => value !== 'false';

export const config = Object.freeze({
  /** Repository that holds the ontology. */
  source: {
    owner,
    repo,
    branch: env.VITE_GH_BRANCH || 'main',
    /** File at the repository root by default. */
    path: env.VITE_ONTOLOGY_PATH || 'main.ttl',
  },
  /**
   * Signed-out visitors can read unprotected branches of a public repository.
   * Protected branches need sign-in unless VITE_PROTECTED_BRANCHES_PUBLIC=true.
   */
  access: {
    protectedBranchesRequireLogin: env.VITE_PROTECTED_BRANCHES_PUBLIC !== 'true',
  },
  /** Presets: the app's own only, unless VITE_USE_DEFAULT_PRESET=false asks for the ontology repository's presets/ too. */
  presets: {
    useDefault: appPresetsOnly(env.VITE_USE_DEFAULT_PRESET),
  },
  /** Repository where comment issues are created (defaults to the source repo). */
  issues: {
    owner: env.VITE_GH_ISSUES_OWNER || owner,
    repo: env.VITE_GH_ISSUES_REPO || repo,
  },
  /**
   * Backend (auth + GitHub proxy). In the deployed image the app is served by core itself ("/");
   * in development the core URL, e.g. http://localhost:4000.
   */
  apiBaseUrl: stripSlash(env.VITE_API_BASE_URL || 'http://localhost:4000'),
  /** GitHub REST API for signed-out (anonymous) calls. */
  githubApiUrl: stripSlash(env.VITE_GITHUB_API_URL || 'https://api.github.com'),
  /** Raw file host, used for anonymous reads of public repositories. */
  githubRawUrl: stripSlash(env.VITE_GITHUB_RAW_URL || 'https://raw.githubusercontent.com'),
  /** Web UI, used for "view on GitHub" line links. */
  githubWebUrl: stripSlash(env.VITE_GITHUB_WEB_URL || 'https://github.com'),
});

/** Absolute URL of the login callback page (sent to the backend as `returnTo`). */
export function authCallbackUrl(next: string): string {
  const base = env.BASE_URL.replace(/\/$/, '');
  return `${window.location.origin}${base}${AUTH_CALLBACK_PATH}?next=${encodeURIComponent(next)}`;
}

export type AppConfig = typeof config;
