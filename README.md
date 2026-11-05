# FAIRTaxonomy

An OWL/Turtle viewer (and, later, editor) for FAIRmat ontologies, inspired by pyLODE and WebProtégé.
The ontology, `main.ttl`, lives at the root of this repository; the app reads it straight from GitHub.

```
main.ttl                 the ontology (replace with yours; samples/example-main.ttl is the showcase it starts from)
app/                     React app (built into the image, served by core)
backend/core/            Express API: login, GitHub proxy (user tokens stay server-side), /vocab
backend/iam/             notes for the external NOMAD Keycloak (no own Keycloak)
Dockerfile               one image: built app + core                     → GitLab Container Registry
charts/fairtaxonomy/     Helm chart for that image, NOMAD-style (values, custom-values/, tests)
helpers/                 kind / minikube setup, diagnostics (as nomad-helm-charts)
.gitlab-ci.yml           CI on MPCDF GitLab: tests, chart lint, image, chart release (as nomad-FAIR)
ci/                      chart-testing and yamllint configuration
compose.yaml             the image locally (`docker compose up --build`)
samples/                 example ontology used by the tests
```

## How it fits together

| Login | Who does what | GitHub calls go to |
| --- | --- | --- |
| none (public, unprotected branch) | app reads `main.ttl` from raw.githubusercontent.com | — (read-only, no comments) |
| **GitHub** | core swaps the OAuth code for the user's GitHub token and keeps it sealed in the session token | `core/github/...`, with the user's own token (the browser never sees it) |
| **NOMAD** (external Keycloak) | core runs OIDC, issues a session token | `core/github/...`, by the GitHub App on behalf of the user |
| **University** (Helmholtz ID) | as NOMAD | as above |

The app sends the same GitHub request (path + JSON) for every user. In production, app and core are one image on one
domain (core serves the built app); in development the Vite dev server talks to core through `VITE_API_BASE_URL`.

## Configuration: one source of truth

| Where | Local development | Production |
| --- | --- | --- |
| app | `app/.env.local` (public `VITE_*` values only) | runtime: `fairtaxonomy.config.app` → injected as `window.__FAIRTAXONOMY__` |
| core | `backend/core/.env` | `fairtaxonomy.config` (ConfigMap) + `fairtaxonomy.secrets` (Secrets) of the Helm chart |

Locally, owner / repo default to the git remote `origin` (the repository holding `main.ttl`), for both the app and the
core proxy allow-list. Secrets never go into the repository or into `VITE_*` variables.

**Secure by default:** production core refuses to start without a ≥ 32-character `SESSION_SECRET` (the chart generates
and keeps one); GitHub user tokens never reach the browser; the image holds no configuration; the pod runs non-root with
a read-only root file system.

---

## Run locally

**Prerequisites:** Node.js 22+, a GitHub account. Ports: app `5173`, core `4000`. Docker only for the image test.

### 1. NOMAD Keycloak — email / institutional login (optional)

There is no local Keycloak. Ask the NOMAD Keycloak admins for a confidential client with redirect URI
`http://localhost:4000/auth/keycloak/callback` and put its ID and secret into `backend/core/.env`
(`OIDC_KEYCLOAK_*`; details in [backend/iam/README.md](backend/iam/README.md)). Until then this login stays off.

### 2. GitHub App — GitHub login + proxy

GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**:

| Setting | Value |
| --- | --- |
| Callback URL | `http://localhost:4000/auth/github/callback` (add `<public URL>/auth/github/callback` for each deployment) |
| Expire user authorization tokens | ✅ |
| Webhook → Active | ❌ |
| Repository permissions | Contents: Read · Issues: Read & write · Metadata: Read |

Then: copy the **Client ID**, generate a **client secret**, note the **App ID**, **generate a private key** (save as
`backend/core/github-app.private-key.pem`, git-ignored) and **install the app** on this repository.

### 3. Helmholtz ID — university login (optional)

Register an OIDC client at https://login.helmholtz.de/oauthhome (test instance: https://login-dev.helmholtz.de),
redirect URI `http://localhost:4000/auth/helmholtz/callback`, scopes `openid profile email`.

### 4. Core API

```bash
cd backend/core
cp .env.example .env      # fill SESSION_SECRET, GITHUB_*, OIDC_KEYCLOAK_* (NOMAD issuer is preset)
npm install
npm run dev               # http://localhost:4000
```

### 5. App

```bash
cd app
cp .env.example .env.local   # owner/repo come from git; set VITE_API_BASE_URL if not localhost:4000
npm install
npm run dev                  # http://localhost:5173
```

### Branch in the URL

The selected branch is kept in the URL as `?branch=<name>` (e.g. `/doc?branch=dev&node=…`), so a reload or a shared
link opens the same branch. Without it, the default branch (`VITE_GH_BRANCH`) is used.

### Same image as production (Docker or a local cluster)

```bash
docker compose up --build      # http://localhost:4000 — app, /vocab, /auth, /github on one origin
./helpers/kind-setup.sh        # the Helm chart on Kind: http://localhost/ (see charts/fairtaxonomy/custom-values/README.md)
```

### Tests

```bash
cd backend/core && npm test     # login flows, proxy, config safety (simulated GitHub / OIDC)
cd app && npm test              # RDF parsing, materialization, axioms, overview, access, Redux, API routing
```

---

## Production

Kubernetes at MPCDF, deployed with the Helm chart — the same layout and tooling as NOMAD's
[nomad-helm-charts](https://github.com/FAIRmat-NFDI/nomad-helm-charts). **Install, values, secrets, w3id redirects and
testing: [charts/fairtaxonomy/README.md](charts/fairtaxonomy/README.md).**

The repository lives on **MPCDF GitLab**; `.gitlab-ci.yml` (same conventions as nomad-FAIR's) runs:

| Stage | Job | When | Does |
| --- | --- | --- | --- |
| test | `app`, `core` | every push (any branch), merge requests, tags | lint, tests, build |
| test | `chart` | every push, merge requests, tags | `ct lint` (version bump required towards the default branch), render every custom-values file |
| build | `build image` | **only tags `v1.2.3`** | image → **Deploy → Container Registry** (tag `1.2.3`) |
| release | `release chart` | **only tags `v1.2.3`** | chart → **Deploy → Package Registry** (Helm channel `stable`) |

The ontology itself and the comment issues stay on GitHub (`FAIRmat-NFDI/fairmat-taxonomy-v2`, reached through the GitHub
App); `/vocab` publishes its `develop` branch.

Editing `main.ttl` needs no deploy: the playground reads it from GitHub on load, and `/vocab` picks it up within a minute
(conditional checks) or at once (webhook). The vocabulary's IRIs will get persistent w3id redirects to `/vocab`.
