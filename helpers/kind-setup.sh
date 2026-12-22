#!/bin/bash
# Local Kubernetes test in one command: Kind cluster + Traefik + this working copy → http://localhost/
#
#   ./helpers/kind-setup.sh           first run creates the cluster; later runs reuse it and redeploy your code
#   ./helpers/kind-setup.sh --fresh   delete and recreate the cluster
#   kind delete cluster --name fairtaxonomy    remove everything
#
# Settings come from backend/core/.env (copy it from .env.example once). GitHub login is on when GITHUB_CLIENT_ID and
# GITHUB_CLIENT_SECRET are filled in; the GitHub App needs the callback http://localhost/auth/github/callback.
set -euo pipefail

CLUSTER=fairtaxonomy
NAMESPACE=fairtaxonomy
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/backend/core/.env"

# 0. Tools
for tool in docker kind kubectl helm openssl curl; do
  command -v "$tool" > /dev/null || { echo "Missing: $tool (install it first)"; exit 1; }
done

# 1. Cluster with ports 80/443 of this machine (reused when it exists)
if [ "${1:-}" = "--fresh" ]; then kind delete cluster --name "$CLUSTER" 2> /dev/null || true; fi
if kind get clusters 2> /dev/null | grep -qx "$CLUSTER"; then
  echo "Using the existing cluster \"$CLUSTER\""
  kubectl config use-context "kind-$CLUSTER" > /dev/null
else
  cat << EOF_KIND | kind create cluster --name "$CLUSTER" --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  extraPortMappings:
  - {containerPort: 80, hostPort: 80}
  - {containerPort: 443, hostPort: 443}
EOF_KIND
fi

# 2. Traefik (ingress controller); hostPorts serve localhost, its Service stays Pending in Kind (harmless)
if ! helm status traefik -n traefik > /dev/null 2>&1; then
  helm repo add traefik https://traefik.github.io/charts --force-update > /dev/null
  helm upgrade --install traefik traefik/traefik -n traefik --create-namespace \
    --set ports.web.hostPort=80 --set ports.websecure.hostPort=443
fi
kubectl -n traefik rollout status deploy/traefik --timeout=5m

# 3. Image from this working copy (kind load fails with Docker's containerd store → import directly)
docker build -t fairtaxonomy:dev "$ROOT"
kind load docker-image fairtaxonomy:dev --name "$CLUSTER" 2> /dev/null ||
  docker save fairtaxonomy:dev | docker exec -i "$CLUSTER-control-plane" ctr --namespace=k8s.io images import --snapshotter=overlayfs -

# 4. GitHub login from backend/core/.env (quotes and Windows line endings are ignored)
env_value() { [ -f "$ENV_FILE" ] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d "\"'\r" || true; }
[ -f "$ENV_FILE" ] || echo "No backend/core/.env: copy backend/core/.env.example and fill it in for GitHub login."
GH_ARGS=()
if [ -n "$(env_value GITHUB_CLIENT_ID)" ] && [ -n "$(env_value GITHUB_CLIENT_SECRET)" ]; then
  GH_ARGS+=(--set-string env.GITHUB_CLIENT_ID="$(env_value GITHUB_CLIENT_ID)"
            --set-string env.GITHUB_APP_ID="$(env_value GITHUB_APP_ID)"
            --set-string secrets.GITHUB_CLIENT_SECRET="$(env_value GITHUB_CLIENT_SECRET)")
  PEM="$(env_value GITHUB_APP_PRIVATE_KEY_FILE)"
  if [ -n "$PEM" ] && [ -f "$ROOT/backend/core/$PEM" ]; then
    GH_ARGS+=(--set-file secrets.GITHUB_APP_PRIVATE_KEY="$ROOT/backend/core/$PEM")
  fi
fi

# 5. The chart (settings: charts/fairtaxonomy/custom-values/kind.yaml + the GitHub values above)
helm upgrade --install fairtaxonomy "$ROOT/charts/fairtaxonomy" -n "$NAMESPACE" --create-namespace \
  -f "$ROOT/charts/fairtaxonomy/custom-values/kind.yaml" \
  --set secrets.SESSION_SECRET="$(openssl rand -hex 32)" "${GH_ARGS[@]}"
kubectl -n "$NAMESPACE" rollout restart deploy/fairtaxonomy    # pick up the rebuilt :dev image
kubectl -n "$NAMESPACE" rollout status deploy/fairtaxonomy --timeout=5m
helm test fairtaxonomy -n "$NAMESPACE" --logs

# 6. Summary
echo
echo "FAIRTaxonomy is running: http://localhost/doc   http://localhost/vocab"
if curl -s http://localhost/auth/providers | grep -q '"id":"github"'; then
  echo "GitHub login: on"
else
  echo "GitHub login: off — fill GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET (+ GITHUB_APP_ID, key file) in backend/core/.env and run again"
fi