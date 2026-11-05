#!/bin/bash
# Install the published FAIRTaxonomy chart + image from MPCDF GitLab into the local Kind cluster.
# Needs the cluster from ./helpers/kind-setup.sh. Usage: ./helpers/kind-from-gitlab.sh
# Never commit this file with real tokens or secrets filled in.
set -euo pipefail

# GitLab login (personal access token with read_registry + read_api)
GL_USER="your-gitlab-username"
GL_TOKEN="glpat-xxxxxxxxxxxxxxxxxxxx"
VERSION="0.2.1"

# GitHub App (GitHub → Settings → Developer settings → GitHub Apps → your app).
# Callback URL there: http://localhost/auth/github/callback. Leave GH_CLIENT_ID empty to skip GitHub login.
GH_CLIENT_ID=""
GH_APP_ID=""
GH_CLIENT_SECRET=""
GH_PEM="backend/core/github-app.private-key.pem"

# NOMAD Keycloak client (optional; redirect URI http://localhost/auth/keycloak/callback)
KC_CLIENT_ID=""
KC_CLIENT_SECRET=""
KC_REALM="fairdi_nomad_test"

# Helmholtz ID client (optional; redirect URI http://localhost/auth/helmholtz/callback)
HH_CLIENT_ID=""
HH_CLIENT_SECRET=""

# chart
helm repo add fairtaxonomy https://gitlab.mpcdf.mpg.de/api/v4/projects/15779/packages/helm/stable \
  --username "$GL_USER" --password "$GL_TOKEN" --force-update
helm repo update fairtaxonomy
helm search repo fairtaxonomy

# image pull secret for the cluster
kubectl config use-context kind-fairtaxonomy
kubectl create namespace fairtaxonomy --dry-run=client -o yaml | kubectl apply -f -
kubectl -n fairtaxonomy create secret docker-registry gitlab-registry \
  --docker-server=gitlab-registry.mpcdf.mpg.de \
  --docker-username="$GL_USER" --docker-password="$GL_TOKEN" \
  --dry-run=client -o yaml | kubectl apply -f -

# login secrets (only those filled in above)
LOGIN_ARGS=()
PROVIDERS=()
if [ -n "$GH_CLIENT_ID" ]; then
  kubectl -n fairtaxonomy create secret generic fairtaxonomy-github \
    --from-literal=client-secret="$GH_CLIENT_SECRET" --from-file=private-key.pem="$GH_PEM" \
    --dry-run=client -o yaml | kubectl apply -f -
  LOGIN_ARGS+=(
    --set fairtaxonomy.config.github.client_id="$GH_CLIENT_ID"
    --set fairtaxonomy.config.github.app_id="$GH_APP_ID"
    --set fairtaxonomy.secrets.githubClientSecret.existingSecret=fairtaxonomy-github
    --set fairtaxonomy.secrets.githubClientSecret.key=client-secret
    --set fairtaxonomy.secrets.githubAppPrivateKey.existingSecret=fairtaxonomy-github
    --set fairtaxonomy.secrets.githubAppPrivateKey.key=private-key.pem
  )
fi
if [ -n "$KC_CLIENT_ID" ]; then
  kubectl -n fairtaxonomy create secret generic fairtaxonomy-keycloak \
    --from-literal=password="$KC_CLIENT_SECRET" --dry-run=client -o yaml | kubectl apply -f -
  PROVIDERS+=(keycloak)
  LOGIN_ARGS+=(
    --set fairtaxonomy.config.auth.keycloak.client_id="$KC_CLIENT_ID"
    --set fairtaxonomy.config.auth.keycloak.realm_name="$KC_REALM"
    --set fairtaxonomy.secrets.keycloakClientSecret.existingSecret=fairtaxonomy-keycloak
  )
fi
if [ -n "$HH_CLIENT_ID" ]; then
  kubectl -n fairtaxonomy create secret generic fairtaxonomy-helmholtz \
    --from-literal=password="$HH_CLIENT_SECRET" --dry-run=client -o yaml | kubectl apply -f -
  PROVIDERS+=(helmholtz)
  LOGIN_ARGS+=(
    --set fairtaxonomy.config.auth.helmholtz.client_id="$HH_CLIENT_ID"
    --set fairtaxonomy.secrets.helmholtzClientSecret.existingSecret=fairtaxonomy-helmholtz
  )
fi
if [ ${#PROVIDERS[@]} -gt 0 ]; then
  LOGIN_ARGS+=(--set "fairtaxonomy.config.auth.providers={$(IFS=,; echo "${PROVIDERS[*]}")}")
fi

# install the published version
helm uninstall fairtaxonomy -n fairtaxonomy 2>/dev/null || true
helm install fairtaxonomy fairtaxonomy/fairtaxonomy --version "$VERSION" -n fairtaxonomy \
  --set fairtaxonomy.replicaCount=1 \
  --set fairtaxonomy.config.services.api_host=localhost \
  --set fairtaxonomy.ingress.enabled=true \
  --set 'fairtaxonomy.imagePullSecrets[0].name=gitlab-registry' \
  --set fairtaxonomy.tests.enabled=true \
  "${LOGIN_ARGS[@]}"
kubectl -n fairtaxonomy rollout status deploy/fairtaxonomy-app
helm test fairtaxonomy -n fairtaxonomy --logs

echo ""
echo "Login providers: $(curl -s http://localhost/auth/providers)"
echo "Open http://localhost/doc and http://localhost/vocab"
