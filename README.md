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

### Same image as production (Docker)

```bash
docker compose up --build      # http://localhost:4000 — app, /vocab, /auth, /github on one origin
```

Helm on a local cluster: see [Helm: local testing](#helm-local-testing) below.

### Tests

```bash
cd backend/core && npm test     # login flows, proxy, config safety (simulated GitHub / OIDC)
cd app && npm test              # RDF parsing, materialization, axioms, overview, access, Redux, API routing
```

---

## Helm: local testing

Two scripts in `helpers/`, both on a local [Kind](https://kind.sigs.k8s.io) cluster at **http://localhost/**.
Prerequisites: Docker, `kind`, `kubectl`, `helm` (≥ 3); ports 80 and 443 free.

| Script | Installs | Use it to |
| --- | --- | --- |
| `./helpers/kind-setup.sh` | the chart from this folder + an image **built from your working copy** (`fairtaxonomy:dev`) | test your own changes before pushing |
| `./helpers/kind-from-gitlab.sh` | the **published** chart and image from MPCDF GitLab (project 15779) | test exactly what MPCDF will run |
| `./helpers/check-status.sh` | — | pods, configuration summary, health, `/vocab`, login providers |

**1. Cluster + your working copy** (first run creates the cluster and Traefik; later runs keep the cluster):

```bash
./helpers/kind-setup.sh                      # creates cluster, Traefik, builds the image, installs, runs helm test
REUSE_CLUSTER=1 ./helpers/kind-setup.sh      # after code changes: rebuild + reinstall, cluster kept
```

**2. The published release** (needs the cluster from step 1). Fill in the constants at the top of
`helpers/kind-from-gitlab.sh` — **never commit them filled in**:

| Constant | Value |
| --- | --- |
| `GL_USER`, `GL_TOKEN` | GitLab username + personal access token (scopes `read_registry`, `read_api`; your SSH key does not work for registries) |
| `VERSION` | chart version, e.g. `0.2.1` (see Deploy → Package Registry) |
| `GH_CLIENT_ID`, `GH_APP_ID`, `GH_CLIENT_SECRET`, `GH_PEM` | GitHub App, optional (callback `http://localhost/auth/github/callback`) |
| `KC_CLIENT_ID`, `KC_CLIENT_SECRET`, `KC_REALM` | NOMAD Keycloak client, optional (default realm `fairdi_nomad_test`) |
| `HH_CLIENT_ID`, `HH_CLIENT_SECRET` | Helmholtz ID client, optional |

```bash
./helpers/kind-from-gitlab.sh                # installs the release, runs helm test, prints the login providers
```

Empty client IDs leave that login off; the playground and `/vocab` work without any login.

**Without a cluster** — check the chart only:

```bash
helm lint charts/fairtaxonomy --strict
helm template t charts/fairtaxonomy -f charts/fairtaxonomy/custom-values/kind.yaml | less
```

**Clean up:** `kind delete cluster --name fairtaxonomy`.

---

## Production (MPCDF Kubernetes)

The repository lives on **MPCDF GitLab**; MPCDF runs the service on their Kubernetes cluster (OpenStack) with the Helm
chart — the same layout and tooling as NOMAD's [nomad-helm-charts](https://github.com/FAIRmat-NFDI/nomad-helm-charts).
All chart settings: [charts/fairtaxonomy/README.md](charts/fairtaxonomy/README.md).

### Who does what

| Developer (us) | MPCDF (operators) |
| --- | --- |
| code, tests, releases (tags), values file content | cluster, namespace, ingress, DNS, TLS |
| GitHub App, NOMAD Keycloak and Helmholtz clients, callback URLs | Kubernetes Secrets (we hand the values over securely) |
| says which version to deploy | runs `helm upgrade`, monitoring, rollback |

### 1. Release (GitLab CI)

`.gitlab-ci.yml` (same conventions as nomad-FAIR's):

| Stage | Job | When | Does |
| --- | --- | --- | --- |
| test | `app`, `core` | every push (any branch), merge requests, tags | lint, tests, build |
| test | `chart` | every push, merge requests, tags | `ct lint` (version bump required towards the default branch), render every custom-values file |
| build | `build image` | **only tags `v1.2.3`** | image → **Deploy → Container Registry** (tag `1.2.3`) |
| release | `release chart` | **only tags `v1.2.3`** | chart → **Deploy → Package Registry** (Helm channel `stable`) |

```bash
# charts/fairtaxonomy/Chart.yaml: version: 0.2.1, appVersion: "0.2.1" → commit, push, then:
git tag v0.2.1 && git push origin v0.2.1
```

CI needs no secrets (GitLab provides the registry login and job token).

### 2. One-time setup on the cluster (MPCDF)

```bash
kubectl create namespace fairtaxonomy

# pull the image and chart from the GitLab project (deploy token: read_registry + read_package_registry)
kubectl -n fairtaxonomy create secret docker-registry gitlab-registry \
  --docker-server=gitlab-registry.mpcdf.mpg.de --docker-username=<token name> --docker-password=<token>

# login secrets (values from us; the session secret is generated by the chart)
kubectl -n fairtaxonomy create secret generic fairtaxonomy-github \
  --from-literal=client-secret=<GitHub App client secret> --from-file=private-key.pem=<github-app.pem>
kubectl -n fairtaxonomy create secret generic fairtaxonomy-keycloak --from-literal=password=<NOMAD Keycloak client secret>
kubectl -n fairtaxonomy create secret generic fairtaxonomy-vocab-webhook --from-literal=password=$(openssl rand -hex 32)

# TLS: cert-manager + an issuer (charts/fairtaxonomy/custom-values/tls-issuer/)
```

### 3. Values file

Start from [`custom-values/production.yaml`](charts/fairtaxonomy/custom-values/production.yaml) and fill in (no
secrets in it, only Secret names):

| Value | Example |
| --- | --- |
| `config.services.api_host` | the host name MPCDF assigns, e.g. `taxonomy.nomad-lab.eu` |
| `config.github.client_id`, `app_id` | GitHub App Client ID and App ID |
| `config.auth.keycloak.client_id`, `realm_name` | confidential client from the NOMAD admins, `fairdi_nomad_prod` |
| `config.vocab.ref` | `develop` (the published branch) |
| `ingress.className` | the cluster's ingress class |
| `imagePullSecrets` | `[{name: gitlab-registry}]` |

### 4. Install / upgrade (MPCDF)

```bash
helm repo add fairtaxonomy https://gitlab.mpcdf.mpg.de/api/v4/projects/15779/packages/helm/stable \
  --username <token name> --password <token>
helm repo update

helm upgrade --install fairtaxonomy fairtaxonomy/fairtaxonomy --version 0.2.1 -n fairtaxonomy \
  -f production.yaml -f charts/fairtaxonomy/custom-values/tls.yaml --atomic --wait
helm test fairtaxonomy -n fairtaxonomy --logs
```

`--atomic` rolls back a failed upgrade by itself. A new release = the same command with the new `--version`.

### 5. Check, roll back

```bash
curl -s https://<api_host>/health                     # {"ok":true,"vocab":true}
curl -s https://<api_host>/auth/providers             # configured logins
helm history fairtaxonomy -n fairtaxonomy
helm rollback fairtaxonomy <revision> -n fairtaxonomy
```

Register the callback URLs once the host is known: `https://<api_host>/auth/github/callback`,
`/auth/keycloak/callback`, `/auth/helmholtz/callback`.

### Later: automatic deployment

Recommended once MPCDF provides a **GitLab Agent for Kubernetes** for this project: deploy jobs in `.gitlab-ci.yml`
after `release chart` — staging automatically on every tag, production by a manual, protected **Deploy** button
(GitLab environments; `helm upgrade --atomic` + `helm test`; secrets stay in the cluster). GitOps (Argo CD / Flux) is
the alternative if MPCDF already runs it.

### Content updates need no deployment

The ontology and the comment issues stay on GitHub (`FAIRmat-NFDI/fairmat-taxonomy-v2`, reached through the GitHub
App). The playground reads `main.ttl` on load; `/vocab` publishes the `develop` branch and picks up changes within a
minute (or at once with the webhook). The vocabulary's IRIs will get persistent w3id redirects to `/vocab`.
