# Custom Values Files

Ready-to-use Helm values files for deploying FAIRTaxonomy on different environments (same idea as NOMAD's
`nomad-helm-charts/charts/default/custom-values`).

| File | Environment | Ingress | TLS | Login |
| --- | --- | --- | --- | --- |
| [kind.yaml](kind.yaml) | Local (Kind) | Traefik, `http://localhost` | — | none until configured |
| [minikube.yaml](minikube.yaml) | Local (Minikube) | Traefik, `http://fairtaxonomy.local` | — | none until configured |
| [tls.yaml](tls.yaml) | Overlay for any self-hosted cluster | any (`nginx` class) | cert-manager | — |
| [keycloak-test.yaml](keycloak-test.yaml) | Overlay: NOMAD test realm `fairdi_nomad_test` | — | — | NOMAD (test) |
| [production.yaml](production.yaml) | MPCDF Kubernetes (example) | `nginx` class | with `tls.yaml` | NOMAD, GitHub |
| [tls-issuer/](tls-issuer/) | cert-manager `ClusterIssuer`s (Let's Encrypt, self-signed) | | | |

Combine files with several `-f`; later files win:

```bash
helm upgrade --install fairtaxonomy ./charts/fairtaxonomy -n fairtaxonomy --create-namespace \
  -f charts/fairtaxonomy/custom-values/production.yaml \
  -f charts/fairtaxonomy/custom-values/tls.yaml
```

## Local (Kind / Minikube)

```bash
./helpers/kind-setup.sh        # http://localhost/ — chart + image built from your working copy
./helpers/kind-from-gitlab.sh  # http://localhost/ — the published chart + image from MPCDF GitLab
./helpers/minikube-setup.sh    # http://fairtaxonomy.local/ (via minikube tunnel)
./helpers/check-status.sh      # pods, config summary, health, vocabulary, providers
```

The scripts build the image, install Traefik and the chart, and run `helm test`. Logins stay off until configured;
pass your own values (never commit secrets) with `VALUES="-f my-local-secrets.yaml" ./helpers/kind-setup.sh`.

## Ingress controller

The chart renders a standard `Ingress` with `ingressClassName: nginx` (one path, `/`: app, `/vocab`, `/auth`,
`/github`). As for NOMAD, two controllers serve it:

- **Traefik ≥ 3.6.2 (recommended)** with its Kubernetes Ingress NGINX provider
  (`providers.kubernetesIngressNGINX.enabled=true`), which claims the `nginx` class. The `nginx` IngressClass must exist;
  `helpers/_ingress.sh` creates it.
- **ingress-nginx**: retired upstream; existing installations keep working.

On MPCDF's cluster, use whatever class the cluster provides (`fairtaxonomy.ingress.className`).

## TLS (cert-manager)

1. Install cert-manager once per cluster (https://cert-manager.io/docs/installation/helm/).
2. Create an issuer: `kubectl apply -f custom-values/tls-issuer/letsencrypt.yaml` (set the e-mail first), or
   `selfsigned.yaml` for test clusters.
3. Add `-f custom-values/tls.yaml` (sets `config.services.https: true`, enables the cert-manager annotation and the
   TLS entry for `config.services.api_host`).

A certificate managed outside cert-manager: set `fairtaxonomy.ingress.tls` instead and leave `certManager.enabled: false`.
