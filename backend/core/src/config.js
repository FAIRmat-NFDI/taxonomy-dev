import { existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { repositoryFromGit } from './lib/gitRepo.js';

/**
 * All configuration comes from environment variables (the Helm chart's ConfigMap and Secrets in production,
 * `.env` locally).
 * Nothing else in the app reads process.env.
 */
const list = (value) =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const stripSlash = (url) => url.replace(/\/+$/, '');
/** Provider id, or null for empty / "off" / "none" (lets CI switch a feature off explicitly). */
const providerId = (value) => {
  const id = (value ?? '').trim().toLowerCase();
  return id && id !== 'off' && id !== 'none' ? id : null;
};

function readPrivateKey(env) {
  if (env.GITHUB_APP_PRIVATE_KEY) return env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n');
  if (env.GITHUB_APP_PRIVATE_KEY_FILE && existsSync(env.GITHUB_APP_PRIVATE_KEY_FILE)) {
    return readFileSync(env.GITHUB_APP_PRIVATE_KEY_FILE, 'utf8');
  }
  return '';
}

/** One OIDC provider per id in OIDC_PROVIDERS, configured by OIDC_<ID>_* variables. */
function readOidcProvider(id, env) {
  const key = (name) => env[`OIDC_${id.toUpperCase()}_${name}`];
  return {
    id,
    type: 'oidc',
    label: key('LABEL') || id,
    issuer: stripSlash(key('ISSUER') ?? ''),
    clientId: key('CLIENT_ID') ?? '',
    clientSecret: key('CLIENT_SECRET') ?? '',
    scopes: key('SCOPES') || 'openid profile email',
    /** Show a "Sign in with …" button for this provider in the frontend. */
    showButton: key('BUTTON') !== 'false',
  };
}

/**
 * Public settings the web app reads at runtime when this server serves it (STATIC_DIR):
 * same names as the build-time VITE_* variables. Never put secrets in VITE_* variables.
 */
const APP_RUNTIME_KEYS = [
  'VITE_GH_OWNER',
  'VITE_GH_REPO',
  'VITE_GH_BRANCH',
  'VITE_ONTOLOGY_PATH',
  'VITE_PROTECTED_BRANCHES_PUBLIC',
  'VITE_GH_ISSUES_OWNER',
  'VITE_GH_ISSUES_REPO',
  'VITE_API_BASE_URL',
];

export function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 4000);
  const production = env.NODE_ENV === 'production';
  let sessionSecret = env.SESSION_SECRET ?? '';
  // Secure by default: production never runs with generated or development secrets.
  if (production && sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET (≥ 32 characters) is required when NODE_ENV=production.');
  }
  if (!sessionSecret) {
    sessionSecret = randomBytes(32).toString('hex');
    console.warn('[config] SESSION_SECRET not set — using a random one (all sessions end on restart).');
  }

  const publicUrl = stripSlash(env.PUBLIC_URL || `http://localhost:${port}`);
  /** Built web app to serve from this server (the image); empty = API only (development with Vite). */
  const staticDir = env.STATIC_DIR ?? '';
  // Development default: the Vite dev server. Serving the app itself (the image) needs no other origin.
  const frontendOrigins = list(env.FRONTEND_ORIGINS || (staticDir ? '' : 'http://localhost:5173')).map((o) => stripSlash(o).toLowerCase());
  // Serving the app itself makes this server's own origin a frontend origin too.
  if (staticDir) frontendOrigins.push(new URL(publicUrl).origin.toLowerCase());
  const proxyRepos = list(env.GITHUB_PROXY_REPOS || repositoryFromGit()).map((r) => r.toLowerCase());

  return Object.freeze({
    port,
    /** This server's public URL; OAuth redirect URIs and /vocab links are built from it. */
    publicUrl,
    /** Frontend origins allowed for CORS and as post-login redirect targets. */
    frontendOrigins: [...new Set(frontendOrigins)],
    staticDir,
    /** Runtime configuration injected into the served web app (public values only). */
    appRuntime: Object.fromEntries(
      APP_RUNTIME_KEYS.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]).concat(staticDir && env.VITE_API_BASE_URL === undefined ? [['VITE_API_BASE_URL', '/']] : []),
    ),
    sessionSecret,
    sessionTtlSeconds: Number(env.SESSION_TTL_SECONDS ?? 8 * 3600),

    github: {
      apiUrl: stripSlash(env.GITHUB_API_URL || 'https://api.github.com'),
      webUrl: stripSlash(env.GITHUB_WEB_URL || 'https://github.com'),
      /** GitHub App OAuth credentials — "Sign in with GitHub" (direct mode). */
      clientId: env.GITHUB_CLIENT_ID ?? '',
      clientSecret: env.GITHUB_CLIENT_SECRET ?? '',
      /** GitHub App identity — installation tokens for the on-behalf-of proxy. */
      appId: env.GITHUB_APP_ID ?? '',
      privateKey: readPrivateKey(env),
      /**
       * Repositories the proxy may touch, "owner/repo" (case-insensitive).
       * Defaults to this repository (git remote "origin"), which also holds main.ttl.
       */
      proxyRepos,
    },

    /** The published vocabulary (/vocab). */
    vocab: {
      /** Local file (takes precedence), e.g. a file mounted from a ConfigMap. */
      file: env.VOCAB_FILE ?? '',
      /** "owner/repo" holding the ontology (default: the first proxy repository). */
      repo: env.VOCAB_REPO || (env.VITE_GH_OWNER && env.VITE_GH_REPO ? `${env.VITE_GH_OWNER}/${env.VITE_GH_REPO}` : (proxyRepos[0] ?? '')),
      /** Branch or tag published (deployments publish develop). */
      ref: env.VOCAB_REF || env.VITE_GH_BRANCH || 'main',
      path: env.VOCAB_PATH || env.VITE_ONTOLOGY_PATH || 'main.ttl',
      /** Namespace whose terms get /vocab/<local name> (default: the most common namespace in the file). */
      baseIri: env.VOCAB_BASE_IRI ?? '',
      /** Check interval (conditional request; an unchanged file costs nothing); 0 = only on start and webhook. */
      refreshSeconds: Number(env.VOCAB_REFRESH_SECONDS ?? 60),
      /** Shared secret of the GitHub webhook that triggers a reload (POST /vocab/_reload). */
      webhookSecret: env.VOCAB_WEBHOOK_SECRET ?? '',
      /** Without STATIC_DIR: where browsers are sent for the HTML page (development: the Vite dev server). */
      htmlBaseUrl: stripSlash(env.VOCAB_HTML_URL ?? ''),
      githubApiUrl: stripSlash(env.GITHUB_API_URL || 'https://api.github.com'),
    },

    // "off" / "none" (set by CI when nothing is configured) means no OIDC providers.
    oidc: list(env.OIDC_PROVIDERS)
      .map(providerId)
      .filter((id) => id !== null)
      .map((id) => readOidcProvider(id, env)),
    /** Which OIDC provider handles the email + password form (Resource Owner Password grant). */
    passwordProvider: providerId(env.PASSWORD_PROVIDER),
    /** Keycloak provider that accepts sign-ups from the web app (Admin API). Empty = registration off. */
    registrationProvider: providerId(env.REGISTRATION_PROVIDER),
    /** Max sign-ups per IP per hour. */
    registrationRateLimit: Number(env.REGISTRATION_RATE_LIMIT ?? 10),
  });
}

/** Loads backend/core/.env for local development (Node ≥ 22, no dotenv needed). */
export function loadDotEnv(path = '.env') {
  if (existsSync(path)) process.loadEnvFile(path);
}
