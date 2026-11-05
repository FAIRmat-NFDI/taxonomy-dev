# FAIRTaxonomy core API

A minimal Express 5 app (`express`, plus `n3` and `jsonld` for `/vocab`). It uses no SDKs: OAuth, OIDC and GitHub are called with plain `fetch`. It can also serve the built web app (`STATIC_DIR`), which is how the Helm chart runs it.

```
src/
├── server.js / app.js       start + wiring
├── config.js                env → config (the only reader of process.env)
├── routes/                  URL → controller
├── controllers/             HTTP in/out (auth.controller, github.controller)
├── services/                logic + external APIs ("model")
│   ├── githubOAuth.js       GitHub login wrapper (code → token, refresh)
│   ├── oidc.js              generic OIDC: Helmholtz ID, Keycloak, …
│   ├── keycloakRegistration.js  sign-up via Keycloak Admin API (service account)
│   ├── githubApp.js         GitHub App JWT → installation tokens
│   ├── githubProxy.js       GitHub proxy (allowlist; user token or App + attribution)
│   ├── vocab.js             published vocabulary: load (conditional checks), index, axioms per term
│   └── tokens.js            session JWTs + sealed (encrypted) hand-offs
├── middleware/              cors, requireSession, errors
└── lib/                     cookies, pkce, HttpError
```

## API

| Method & path | Purpose |
| --- | --- |
| `GET /health` | Liveness |
| `GET /auth/providers` | Logins on offer: `{ providers[], password, proxy }` |
| `GET /auth/:provider/login?returnTo=…` | Start login (redirect to the provider) |
| `GET /auth/:provider/callback` | Provider redirect, then redirect to `returnTo#handoff=…` |
| `POST /auth/session` `{ handoff }` | Hand-off → session JSON |
| `POST /auth/password` `{ username, password }` | Email + password → session JSON |
| `POST /auth/register` `{ email, password, firstName, lastName }` | Create a Keycloak account (no email verification), then sign in → session JSON. Rate-limited per IP |
| `POST /auth/github/refresh` `{ refreshToken }` | Refresh a GitHub user token |
| `GET /auth/me` (Bearer) | Current proxy session |
| `* /github/<GitHub REST path>` (Bearer) | Same path as `api.github.com`: with the user's own GitHub token (GitHub login), else by the GitHub App on behalf of the user |
| `GET /vocab`, `/vocab/<term>` | Published vocabulary, content-negotiated (HTML / `text/turtle` / `application/ld+json` / `application/n-triples` / `application/rdf+xml`; or `.ttl` / `.jsonld` / `.nt` / `.owl` / `?format=`). A term returns its axioms as the OWL API defines them (incl. disjoint/equivalent written on the other side, n-ary axioms, axiom annotations), with anonymous structures nested |
| `GET /vocab/_status` | What is published (source, ETag, term count) |
| `POST /vocab/_reload` | GitHub push webhook (HMAC `X-Hub-Signature-256`) → reload |
| `GET /*` (with `STATIC_DIR`) | The web app, with runtime config `window.__FAIRTAXONOMY__` |

Session JSON: `{ mode, provider, providerLabel, user, accessToken, refreshToken?, expiresAt? }`

Every login returns `mode: "proxy"`: `accessToken` is this server's session token, and the frontend calls `/github/...`.
For GitHub logins the user's GitHub token is sealed (AES-256-GCM) inside that session token and refreshed by the server;
a renewed session token comes back in the `X-Session-Token` response header. The browser never holds a GitHub token.

The proxy allows only the routes listed in `services/githubProxy.js` and only the repositories in `GITHUB_PROXY_REPOS`.
It keeps only the known body fields and adds an attribution line to every issue and comment it creates.

## Add an identity provider

This needs configuration only, no code:

```env
OIDC_PROVIDERS=helmholtz,keycloak,myidp
OIDC_MYIDP_LABEL=My IdP
OIDC_MYIDP_ISSUER=https://<host>/realms/<realm>
OIDC_MYIDP_CLIENT_ID=…
OIDC_MYIDP_CLIENT_SECRET=…
```

The redirect URI to register with the provider is `<PUBLIC_URL>/auth/myidp/callback`. The `keycloak` id is the NOMAD
Keycloak ([../iam/README.md](../iam/README.md)).

## Deploy

One image (root `Dockerfile`: the built web app served by this server), deployed on Kubernetes with the Helm chart
`charts/fairtaxonomy` — the same layout as NOMAD's `nomad-helm-charts`. See [the chart README](../../charts/fairtaxonomy/README.md).

With `NODE_ENV=production` the server refuses to start without a ≥ 32-character `SESSION_SECRET`. Login state is
stateless (signed / sealed tokens), so several instances work.

## Tests

```bash
npm test
```

The tests run the real app against simulated GitHub and OIDC providers: all login flows, the proxy, and the security checks.
