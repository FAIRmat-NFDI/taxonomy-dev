#!/bin/bash
# Install the chart from this checkout with the PUBLISHED image from MPCDF GitLab into the local Kind cluster
# (run kind-setup.sh once first; check out the matching tag, e.g. git checkout v0.4.0).
# Fill in the constants; never commit this file with real values.
set -euo pipefail

GL_USER="your-gitlab-username"
GL_TOKEN="glpat-xxxxxxxxxxxxxxxxxxxx"          # GitLab personal access token: read_registry
VERSION="0.4.0"                               # image tag (GitLab: Deploy → Container Registry)

GH_CLIENT_ID=""                               # GitHub App (optional); callback http://localhost/auth/github/callback
GH_APP_ID=""
GH_CLIENT_SECRET=""
GH_PEM="backend/core/github-app.private-key.pem"

NAMESPACE=fairtaxonomy
kubectl config use-context kind-fairtaxonomy
kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -

# Pull access for the image
kubectl -n "$NAMESPACE" create secret docker-registry gitlab-registry \
  --docker-server=gitlab-registry.mpcdf.mpg.de --docker-username="$GL_USER" --docker-password="$GL_TOKEN" \
  --dry-run=client -o yaml | kubectl apply -f -

# App secrets (one Secret, keys = env var names)
SECRET_ARGS=(--from-literal=SESSION_SECRET="$(openssl rand -hex 32)")
if [ -n "$GH_CLIENT_ID" ]; then
  SECRET_ARGS+=(--from-literal=GITHUB_CLIENT_SECRET="$GH_CLIENT_SECRET" --from-file=GITHUB_APP_PRIVATE_KEY="$GH_PEM")
fi
kubectl -n "$NAMESPACE" create secret generic fairtaxonomy-secrets "${SECRET_ARGS[@]}" --dry-run=client -o yaml | kubectl apply -f -

# The chart from this checkout, the image from the GitLab registry
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
helm uninstall fairtaxonomy -n "$NAMESPACE" 2>/dev/null || true
helm install fairtaxonomy "$ROOT/charts/fairtaxonomy" -n "$NAMESPACE" \
  --set image.tag="$VERSION" \
  --set existingSecret=fairtaxonomy-secrets \
  --set 'imagePullSecrets[0].name=gitlab-registry' \
  --set env.PUBLIC_URL=http://localhost \
  --set env.GITHUB_CLIENT_ID="$GH_CLIENT_ID" \
  --set env.GITHUB_APP_ID="$GH_APP_ID" \
  --set ingress.enabled=true --set ingress.host=localhost \
  --set tests.enabled=true
kubectl -n "$NAMESPACE" rollout status deploy/fairtaxonomy --timeout=5m
helm test fairtaxonomy -n "$NAMESPACE" --logs

echo "Open http://localhost/doc and http://localhost/vocab"
