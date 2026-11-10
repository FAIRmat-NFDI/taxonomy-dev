#!/bin/bash
# Local Kubernetes test: Kind cluster + Traefik + the chart with an image built from this working copy → http://localhost/
# Usage (repository root): ./helpers/kind-setup.sh      (REUSE_CLUSTER=1 keeps an existing cluster)
set -euo pipefail

CLUSTER=fairtaxonomy
NAMESPACE=fairtaxonomy
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# 1. Cluster with ports 80/443 of this machine
if [ -n "${REUSE_CLUSTER:-}" ] && kind get clusters | grep -qx "$CLUSTER"; then
  kubectl config use-context "kind-$CLUSTER"
else
  kind delete cluster --name "$CLUSTER" 2>/dev/null || true
  cat <<EOF_KIND | kind create cluster --name "$CLUSTER" --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  extraPortMappings:
  - {containerPort: 80, hostPort: 80}
  - {containerPort: 443, hostPort: 443}
EOF_KIND
fi

# 2. Traefik (ingress controller)
helm repo add traefik https://traefik.github.io/charts --force-update > /dev/null
helm upgrade --install traefik traefik/traefik -n traefik --create-namespace \
  --set ports.web.hostPort=80 --set ports.websecure.hostPort=443    # hostPorts serve localhost; its Service stays Pending in Kind (harmless)
kubectl -n traefik rollout status deploy/traefik --timeout=5m

# 3. Image from this working copy (kind load fails with Docker's containerd store → import directly)
docker build -t fairtaxonomy:dev "$ROOT"
kind load docker-image fairtaxonomy:dev --name "$CLUSTER" 2>/dev/null ||
  docker save fairtaxonomy:dev | docker exec -i "$CLUSTER-control-plane" ctr --namespace=k8s.io images import --snapshotter=overlayfs -

# 4. The chart (settings: charts/fairtaxonomy/custom-values/kind.yaml)
helm upgrade --install fairtaxonomy "$ROOT/charts/fairtaxonomy" -n "$NAMESPACE" --create-namespace \
  -f "$ROOT/charts/fairtaxonomy/custom-values/kind.yaml" \
  --set secrets.SESSION_SECRET="$(openssl rand -hex 32)"
kubectl -n "$NAMESPACE" rollout restart deploy/fairtaxonomy    # pick up a rebuilt :dev image
kubectl -n "$NAMESPACE" rollout status deploy/fairtaxonomy --timeout=5m
helm test fairtaxonomy -n "$NAMESPACE" --logs

echo "Open http://localhost/doc and http://localhost/vocab"
