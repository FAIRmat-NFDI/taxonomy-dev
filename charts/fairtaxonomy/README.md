# FAIRTaxonomy Helm chart

Deploys FAIRTaxonomy on Kubernetes: one image (the web app served by the core API) on one domain. Layout and
conventions follow NOMAD's [nomad-helm-charts](https://github.com/FAIRmat-NFDI/nomad-helm-charts): grouped
`fairtaxonomy.config`, one `{ existingSecret, key, value }` entry per secret, `custom-values/` per environment,
`helpers/` scripts, `helm test`, chart-testing; built and published by GitLab CI (as nomad-FAIR).

```
https://<api_host>/              web app: /doc, /graph   (?branch=<name> keeps the branch on reload)
https://<api_host>/vocab         published vocabulary: HTML for browsers; .ttl .jsonld .nt .owl or Accept header
https://<api_host>/vocab/<term>  one term: its axioms (incl. disjoint/equivalent written on the other side, n-ary, annotations)
https://<api_host>/auth/…        login: NOMAD Keycloak, GitHub, Helmholtz ID
https://<api_host>/github/…      GitHub API, called by the server (the user's token or the GitHub App)
https://<api_host>/health        probes
```

No database and no own Keycloak: sessions are signed tokens, so the deployment is stateless and scales freely.

## Prerequisites

- Kubernetes cluster with an ingress controller (`nginx` class; Traefik ≥ 3.6.2 or ingress-nginx) and, for TLS,
  cert-manager — see [custom-values/README.md](custom-values/README.md).
- Helm ≥ 3.
- The image `gitlab-registry.mpcdf.mpg.de/<group>/<project>:<appVersion>` (built by `.gitlab-ci.yml`; GitLab: Deploy → Container
  Registry). For a private project, a deploy token (`read_registry`) stored as an image-pull Secret (see below).
- A GitHub App (Contents: read, Issues: read & write, Metadata: read), installed on the ontology repository.
- A confidential client in the NOMAD Keycloak ([backend/iam/README.md](../../backend/iam/README.md)).

## Installation

### From the GitLab Helm registry

The `release chart` CI job publishes every chart version to the project's Helm package registry
(GitLab: Deploy → Package Registry; the project ID is shown on the project page):

```bash
helm repo add fairtaxonomy https://gitlab.mpcdf.mpg.de/api/v4/projects/<project-id>/packages/helm/stable \
  --username <deploy-token-name> --password <deploy-token>        # private project: token with read_package_registry
helm repo update
helm install fairtaxonomy fairtaxonomy/fairtaxonomy --version 0.2.0 -n fairtaxonomy --create-namespace -f my-values.yaml
```

Private registry: let the cluster pull the image with the same kind of token (`read_registry`):

```bash
kubectl -n fairtaxonomy create secret docker-registry gitlab-registry \
  --docker-server=gitlab-registry.mpcdf.mpg.de --docker-username=<token name> --docker-password=<token>
# values: fairtaxonomy.imagePullSecrets: [{name: gitlab-registry}]   (preset in custom-values/production.yaml)
```

### From source

```bash
helm upgrade --install fairtaxonomy ./charts/fairtaxonomy -n fairtaxonomy --create-namespace \
  -f charts/fairtaxonomy/custom-values/production.yaml \
  -f charts/fairtaxonomy/custom-values/tls.yaml
```

Minimal `my-values.yaml`:

```yaml
fairtaxonomy:
  config:
    services:
      api_host: taxonomy.example.org
      https: true
  ingress:
    enabled: true
```

### Quick start (local)

```bash
./helpers/kind-setup.sh         # Kind: http://localhost/
./helpers/minikube-setup.sh     # Minikube: http://fairtaxonomy.local/
./helpers/check-status.sh       # diagnostics
```

## Secrets

Each secret is one entry of `fairtaxonomy.secrets`, as in NOMAD's chart:

```yaml
<name>:
  existingSecret: ""   # use a Secret you manage (kubectl, sealed-secrets, external-secrets) …
  key: "password"      # … and this key in it
  value: ""            # or let the chart create the Secret from this value
```

| Entry | Env var | Notes |
| --- | --- | --- |
| `session` | `SESSION_SECRET` | ≥ 32 characters. `autoGenerate: true` (default) creates it on install and keeps it on upgrade (`lookup`, `helm.sh/resource-policy: keep`), so nobody is signed out. |
| `githubClientSecret` | `GITHUB_CLIENT_SECRET` | GitHub App client secret ("Sign in with GitHub") |
| `githubAppPrivateKey` | `GITHUB_APP_PRIVATE_KEY` | Whole `.pem` (`key: private-key.pem`; `--set-file …value=app.pem`) |
| `keycloakClientSecret` | `OIDC_KEYCLOAK_CLIENT_SECRET` | NOMAD Keycloak client |
| `helmholtzClientSecret` | `OIDC_HELMHOLTZ_CLIENT_SECRET` | Helmholtz ID client (optional) |
| `vocabWebhook` | `VOCAB_WEBHOOK_SECRET` | GitHub webhook for instant `/vocab` reloads (optional) |

An entry without `existingSecret` or `value` is simply not set.

```bash
kubectl -n fairtaxonomy create secret generic fairtaxonomy-github \
  --from-literal=client-secret=… --from-file=private-key.pem=github-app.private-key.pem
kubectl -n fairtaxonomy create secret generic fairtaxonomy-keycloak --from-literal=password=…
```

## Configuration

`fairtaxonomy.config` is rendered into a ConfigMap of env vars (names as in `backend/core/.env.example`). Changing
values or secrets rolls the pods (checksum annotations).

| Value | Default | Meaning |
| --- | --- | --- |
| `config.services.api_host` | `localhost` | Public host; the public URL is `http(s)://<api_host>` |
| `config.services.https` | `false` | `true` behind TLS (OAuth callbacks, secure cookies) |
| `config.services.frontend_origins` | `[]` | Extra origins allowed to call the API |
| `config.services.session_ttl_seconds` | `28800` | Session length |
| `config.github.client_id` / `app_id` | empty | GitHub App: login / proxy for NOMAD and Helmholtz users |
| `config.github.proxy_repos` | `[FAIRmat-NFDI/fairmat-taxonomy-v2]` | Repositories the server may access |
| `config.github.api_url` / `web_url` | github.com | GitHub Enterprise |
| `config.auth.providers` | `[keycloak]` | OIDC logins; each stays off while its issuer or client ID is empty |
| `config.auth.keycloak.server_url` | `https://nomad-lab.eu/fairdi/keycloak/auth/` | NOMAD Keycloak (as NOMAD's chart) |
| `config.auth.keycloak.realm_name` | `fairdi_nomad_prod` | `fairdi_nomad_test` for test/dev (`custom-values/keycloak-test.yaml`) |
| `config.auth.keycloak.client_id` / `label` / `button` | empty / `NOMAD` / `true` | Confidential client, button label, "Sign in with NOMAD" button |
| `config.auth.helmholtz.*` | issuer `login.helmholtz.de` | Optional university login (add `helmholtz` to `providers`) |
| `config.auth.password_provider` / `registration_provider` | `off` | Email + password form / sign-up (stay with NOMAD) |
| `config.app.owner` / `repo` / `branch` / `path` | `FAIRmat-NFDI` / `fairmat-taxonomy-v2` / `main` / `main.ttl` | Ontology the playground opens (public) |
| `config.app.protected_branches_public` | `false` | Signed-out visitors may read protected branches |
| `config.app.issues_owner` / `issues_repo` | the ontology repository | Where comment issues are opened |
| `config.vocab.repo` / `ref` / `path` | app repository, `develop`, `main.ttl` | What `/vocab` publishes (branch or tag) |
| `config.vocab.base_iri` | auto | Namespace whose terms get `/vocab/<name>` — set to the w3id namespace once registered |
| `config.vocab.refresh_seconds` | `60` | Conditional check (unchanged file costs nothing; keeps every replica in step) |
| `extraEnv` | `{}` | Any other env var |

Chart settings: `replicaCount` (2), `image.*`, `imagePullSecrets`, `service.*`, `ingress.*` (`className`,
`annotations`, `tls`, `certManager.{enabled,issuerName,issuerKind}`), `autoscaling.*` (HPA on CPU), `resources`,
probes, `podSecurityContext` / `securityContext` (non-root, read-only root file system, no capabilities),
`nodeSelector`, `tolerations`, `affinity`, `tests.*`. Fixed: `NODE_ENV=production`, `PORT=4000`, `STATIC_DIR=/app/public`.

## Callback URLs

| Where | URL |
| --- | --- |
| GitHub App → Callback URL | `<public URL>/auth/github/callback` |
| NOMAD Keycloak client → Valid redirect URIs | `<public URL>/auth/keycloak/callback` |
| Helmholtz ID client | `<public URL>/auth/helmholtz/callback` |
| Ontology repository → Webhooks (optional) | `<public URL>/vocab/_reload`, JSON, secret = `vocabWebhook`, event *push* |

## Persistent IRIs (w3id)

The vocabulary's IRIs will be registered at [w3id.org](https://w3id.org) and redirect to this deployment. `/vocab`
does the content negotiation, so the w3id rule only forwards the path (pull request to
[perma-id/w3id.org](https://github.com/perma-id/w3id.org) with an `.htaccess`):

```apache
# w3id.org/fairmat/taxonomy/.htaccess (example namespace https://w3id.org/fairmat/taxonomy/)
RewriteEngine on
RewriteRule ^$      https://<api_host>/vocab [R=302,L]
RewriteRule ^(.+)$  https://<api_host>/vocab/$1 [R=302,L]
```

- 302 (or 303), not 301: a 301 is cached for good, so the target could never move.
- The path suffix is kept (`/BoilingTemperature`, `/BoilingTemperature.ttl`), and so is the query string.
- Then set `config.vocab.base_iri` to the namespace and use it in the ontology (slash IRIs, `owl:versionIRI`).

Check: `curl -sIL -H 'Accept: text/turtle' https://w3id.org/fairmat/taxonomy/<Term>` ends in `200`, `text/turtle`.

## Testing

```bash
helm lint charts/fairtaxonomy
helm template t charts/fairtaxonomy -f charts/fairtaxonomy/custom-values/kind.yaml | less
helm test fairtaxonomy -n fairtaxonomy --logs     # with tests.enabled: true (and tests.term)
./helpers/check-status.sh
```

`helm test` runs a curl pod against the service: health, vocabulary loaded, the whole vocabulary in Turtle and
RDF/XML, one term (`tests.term`) in Turtle, JSON-LD and HTML, and the login providers.

## Releases (MPCDF GitLab CI, `.gitlab-ci.yml`)

- **Image:** the `image` job (kaniko, as nomad-FAIR) pushes to the project's Container Registry: `:<branch>` and
  `:sha-<short sha>` on the default branch, `:1.2.3` for a tag `v1.2.3`. Merge requests build without pushing.
- **Chart:** bump `version` and `appVersion` (= image tag) in `Chart.yaml`. Merge requests run `ct lint` (version bump
  required towards the default branch) and render every custom-values file (`chart` job). A tag `v1.2.3` builds image
  `1.2.3` and publishes chart `1.2.3` (`release chart` job; it checks that `appVersion` matches the tag). It can also be
  run by hand on the default branch.

```bash
# Chart.yaml: version: 0.3.0, appVersion: "0.3.0" → merge, then:
git tag v0.3.0 && git push origin v0.3.0
```

## Uninstall

```bash
helm uninstall fairtaxonomy -n fairtaxonomy
```

The generated session Secret is kept (`helm.sh/resource-policy: keep`), so a reinstall keeps sessions valid; delete it
with `kubectl -n fairtaxonomy delete secret fairtaxonomy-session-secret`.
