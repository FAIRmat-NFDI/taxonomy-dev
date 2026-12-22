# FAIRTaxonomy

An OWL/Turtle viewer (and, later, editor) for FAIRmat ontologies, inspired by pyLODE and WebProtégé, plus the
published vocabulary (`/vocab`: every term as a page for people and as Turtle / JSON-LD / N-Triples / RDF/XML).
The ontology lives on GitHub (`FAIRmat-NFDI/fairmat-taxonomy-v2`); the app reads it from there.

```
app/                     React app (built into the image)
backend/core/            FastAPI backend: GitHub login, GitHub proxy, /vocab, serves the built app
backend/iam/             notes for NOMAD Keycloak login — not available yet
Dockerfile               one image: built app + backend
charts/fairtaxonomy/     Helm chart (values.yaml; custom-values/kind.yaml, production.yaml)
helpers/                 local Kubernetes test scripts (Kind)
.gitlab-ci.yml           CI on MPCDF GitLab: tests on every push; image + chart only for tags v*
compose.yaml             the image locally (docker compose)
samples/                 example ontology used by the tests
```

## How it works

| Visitor | What happens |
| --- | --- |
| not signed in | the app reads `main.ttl` from GitHub (public, read-only) |
| **signed in with GitHub** | the session is an HttpOnly cookie (JavaScript can't read it); the backend keeps the user's GitHub token and calls GitHub for comments / issues |
| NOMAD Keycloak, Helmholtz ID | **not available yet** (settings commented out in `backend/core/.env.example`) |

In production app and backend are one image on one domain. Secrets never go into the repository, the image or `VITE_*`
values; the backend refuses to start in production without a ≥ 32-character `SESSION_SECRET`.

---

## Run locally (development)

**Prerequisites:** Node.js 22+, [uv](https://docs.astral.sh/uv/) (installs Python 3.12 itself), a GitHub account.

### 1. GitHub App (GitHub login + proxy)

GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**:

| Setting | Value |
| --- | --- |
| Callback URL | `http://localhost:4000/auth/github/callback` (add one per deployment: `<PUBLIC_URL>/auth/github/callback`) |
| Expire user authorization tokens | ✅ |
| Webhook → Active | ❌ |
| Repository permissions | Contents: Read · Issues: Read & write · Metadata: Read |

Copy the **Client ID**, generate a **client secret**, note the **App ID**, generate a **private key** (save as
`backend/core/github-app.private-key.pem`, git-ignored) and **install the app** on the ontology repository.

### 2. Backend

```bash
cd backend/core
uv sync                       # dependencies from uv.lock into .venv
cp .env.example .env          # first time: fill SESSION_SECRET, GITHUB_*
uv run uvicorn app.main:create_app --factory --reload --port 4000    # http://localhost:4000
```

### 3. App

```bash
cd app
cp .env.example .env.local    # first time
npm install
npm run dev                   # http://localhost:5173
```

The selected branch stays in the URL (`/doc?branch=dev`), so a reload keeps it.

**Local env files** (`backend/core/.env`, `app/.env.local`) are git-ignored and must never be committed. If they were
committed before: `git rm --cached backend/core/.env app/.env.local`, commit, and generate a new `SESSION_SECRET`
(plus any client secret that was in them).

### Tests

```bash
cd backend/core && uv run pytest   # login, proxy, vocabulary (simulated GitHub)
cd app && npm test             # RDF parsing, axioms, views, API routing
```

### The image (Docker)

```bash
docker compose up --build      # http://localhost:4000 (settings from backend/core/.env)
```

---

## Helm: local testing (Kind)

Needs Docker, `kind`, `kubectl`, `helm`; ports 80/443 free. Both scripts serve **http://localhost/**.

| Script | What it does |
| --- | --- |
| `./helpers/kind-setup.sh` | creates a Kind cluster with Traefik, builds the image from your working copy, installs the chart, runs `helm test` |
| `./helpers/kind-from-gitlab.sh` | installs the chart from this checkout with the **published image** from MPCDF GitLab into that cluster (fill in the constants at the top first; never commit them) |
| `./helpers/check-status.sh` | pods, ingress, log, `/health`, `/vocab/_status`, login providers |

```bash
./helpers/kind-setup.sh                   # first run
REUSE_CLUSTER=1 ./helpers/kind-setup.sh   # after code changes (keeps the cluster)
./helpers/kind-from-gitlab.sh             # the published image
kind delete cluster --name fairtaxonomy   # clean up
```

---

## Production (MPCDF Kubernetes)

MPCDF runs the cluster; we deliver the image and the chart from GitLab.

| We (developers) | MPCDF |
| --- | --- |
| code, releases (tags), values file, GitHub App | cluster, namespace, ingress-nginx, DNS, TLS certificate |
| hand over the secret values securely | create the Kubernetes Secrets, run `helm upgrade` |

### Release (GitLab CI)

| Job | When | Does |
| --- | --- | --- |
| `app`, `backend`, `chart` | every push, merge requests, tags | tests, `helm lint` |
| `build image` | tags `v1.2.3` only | image → Deploy → Container Registry (`1.2.3`) |

The chart is not published: it is installed straight from the repository at the release tag, and by default uses
the image with the same version (`appVersion`).

```bash
# charts/fairtaxonomy/Chart.yaml: version and appVersion = 0.4.0 → commit, push, then:
git tag v0.4.0 && git push origin v0.4.0
```

### Install (MPCDF, once)

```bash
kubectl create namespace fairtaxonomy

# pull access to the GitLab registry (deploy token: read_registry; read_repository too if the clone below needs it)
kubectl -n fairtaxonomy create secret docker-registry gitlab-registry \
  --docker-server=gitlab-registry.mpcdf.mpg.de --docker-username=<token name> --docker-password=<token>

# app secrets: one Secret, keys = env var names.
# read -rs prompts without echoing and keeps the values out of the shell history.
read -rs GH_CLIENT_SECRET   # GitHub App client secret
read -rs GH_KEY_B64         # GitHub App private key, the whole .pem file base64-encoded (base64 -w0 key.pem)
kubectl -n fairtaxonomy create secret generic fairtaxonomy-secrets \
  --from-literal=SESSION_SECRET=$(openssl rand -hex 32) \
  --from-literal=GITHUB_CLIENT_SECRET="$GH_CLIENT_SECRET" \
  --from-literal=GITHUB_APP_PRIVATE_KEY="$(printf %s "$GH_KEY_B64" | base64 -d)" \
  --from-literal=VOCAB_WEBHOOK_SECRET=$(openssl rand -hex 32)
unset GH_CLIENT_SECRET GH_KEY_B64
# (with the key as a file instead: --from-file=GITHUB_APP_PRIVATE_KEY=<github-app.private-key.pem>)

# the chart from the repository, at the release tag
git clone --branch v0.4.0 https://gitlab.mpcdf.mpg.de/nomad-lab/FAIRmat-Taxonomy.git && cd FAIRmat-Taxonomy
helm upgrade --install fairtaxonomy ./charts/fairtaxonomy \
  --namespace fairtaxonomy --create-namespace \
  -f ./charts/fairtaxonomy/custom-values/production.yaml     # filled in for the assigned host
helm test fairtaxonomy -n fairtaxonomy --logs
```

`production.yaml` holds no secrets: the public URL / host, the GitHub App Client ID and App ID, the Secret names and the
TLS certificate name. Settings are plain env vars (`env:`), the same names as `backend/core/.env.example`.

### Upgrade, check, roll back

```bash
git fetch --tags && git checkout v<new>        # chart + image of that version
helm upgrade fairtaxonomy ./charts/fairtaxonomy -n fairtaxonomy -f ./charts/fairtaxonomy/custom-values/production.yaml
curl -s https://<host>/health                  # {"ok":true,"vocab":true}
helm rollback fairtaxonomy -n fairtaxonomy     # previous version
```

After the host is known, add `https://<host>/auth/github/callback` to the GitHub App.

### Content updates need no deployment

The playground reads `main.ttl` from GitHub on every load; `/vocab` publishes the `develop` branch and picks up changes
within a minute (or at once with the GitHub webhook `https://<host>/vocab/_reload`). The vocabulary's IRIs will get
persistent w3id redirects to `/vocab`.
