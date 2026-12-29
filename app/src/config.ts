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

/** How an institute brands the app (all optional; invalid values fall back to the defaults). */
export interface Branding {
  /** App name: header, browser tab, /vocab title. */
  title: string;
  /** Header logo: a file served by the app ("/branding/logo.svg") or an https URL; null = the bundled FAIRmat logo. */
  logoUrl: string | null;
  /** Target of the "About" button (https); null = no button. */
  aboutUrl: string | null;
  /** MUI palette primary.main / secondary.main (#rgb or #rrggbb); null = FAIRmat red / Area D. */
  primaryColor: string | null;
  secondaryColor: string | null;
  /** MUI typography.fontFamily (a bundled or system font); null = Titillium Web. */
  fontFamily: string | null;
}

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const HTTPS = /^https:\/\/[^\s"'<>]+$/i;
/** A path on this site ("/branding/logo.svg"), not "//host" (another site). */
const LOCAL = /^\/(?!\/)[^\s"'<>]*$/;

/** Branding from VITE_* values (build-time .env or runtime config). */
export function readBranding(values: Partial<Record<keyof ImportMetaEnv, string>>): Branding {
  const pick = (value: string | undefined, ok: (v: string) => boolean) => {
    const v = value?.trim();
    return v && ok(v) ? v : null;
  };
  return {
    title: values.VITE_APP_TITLE?.trim() || 'Ontology',
    logoUrl: pick(values.VITE_LOGO_URL, (v) => HTTPS.test(v) || LOCAL.test(v)),
    aboutUrl: pick(values.VITE_ABOUT_URL, (v) => HTTPS.test(v)),
    primaryColor: pick(values.VITE_PRIMARY_COLOR, (v) => COLOR.test(v)),
    secondaryColor: pick(values.VITE_SECONDARY_COLOR, (v) => COLOR.test(v)),
    fontFamily: pick(values.VITE_FONT_FAMILY, (v) => /^[\w\s"',-]+$/.test(v)),
  };
}

const owner = env.VITE_GH_OWNER ?? '';
const repo = env.VITE_GH_REPO ?? '';
const stripSlash = (url: string) => url.replace(/\/+$/, '');

/** In-app route the backend redirects to after a provider login. */
export const AUTH_CALLBACK_PATH = '/auth/callback';

/** VITE_USE_DEFAULT_PRESET: the app's own presets unless it is "false" (then the ontology repository's presets/ first). */
export const appPresetsOnly = (value: string | undefined) => value !== 'false';

export const config = Object.freeze({
  /** Title, logo, About link, colours and font of this deployment. */
  branding: readBranding(env),
  /** Repository that holds the ontology. */
  source: {
    owner,
    repo,
    branch: env.VITE_GH_BRANCH || 'develop',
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
