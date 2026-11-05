#!/bin/bash
# FAIRTaxonomy - Reproducible Kind Setup
#
# A clean local cluster for testing the Helm chart: builds the image, loads it into Kind,
# installs Traefik and the chart, runs `helm test`. Serves http://localhost/.
# Run from the repository root.
#
# Usage: ./helpers/kind-setup.sh
#   REUSE_CLUSTER=1            keep the existing cluster, e.g. to retry after a failure
#   VALUES="-f my-local.yaml"  extra values (logins etc.; never commit secrets)

set -euo pipefail

for cmd in docker kind helm kubectl; do
  if ! command -v "$cmd" &> /dev/null; then
    echo "Error: '$cmd' is not installed. Please install it first."
    echo "  docker:  https://docs.docker.com/get-docker/"
    echo "  kind:    https://kind.sigs.k8s.io/docs/user/quick-start/#installation"
    echo "  helm:    https://helm.sh/docs/intro/install/"
    echo "  kubectl: https://kubernetes.io/docs/tasks/tools/"
    exit 1
  fi
done

CLUSTER_NAME="${CLUSTER_NAME:-fairtaxonomy}"
RELEASE_NAME="${RELEASE_NAME:-fairtaxonomy}"
NAMESPACE="${NAMESPACE:-fairtaxonomy}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Extra values files, e.g. VALUES="-f my-secrets.yaml"
VALUES="${VALUES:-}"
# shellcheck source=_ingress.sh
source "$REPO_ROOT/helpers/_ingress.sh"

echo "=== FAIRTaxonomy Kind Setup ==="
echo "Cluster: $CLUSTER_NAME, Namespace: $NAMESPACE"

if [ -n "${REUSE_CLUSTER:-}" ] && kind get clusters 2>/dev/null | grep -qx "$CLUSTER_NAME"; then
echo ""
echo "Steps 1-2: Reusing Kind cluster $CLUSTER_NAME"
kubectl config use-context "kind-$CLUSTER_NAME"
else
echo ""
echo "Step 1: Cleaning up existing Kind cluster..."
kind delete cluster --name "$CLUSTER_NAME" 2>/dev/null || true

echo ""
echo "Step 2: Creating Kind cluster (ports 80/443 on this machine)..."
cat <<EOF_KIND | kind create cluster --name "$CLUSTER_NAME" --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  kubeadmConfigPatches:
  - |
    kind: InitConfiguration
    nodeRegistration:
      kubeletExtraArgs:
        node-labels: "ingress-ready=true"
  extraPortMappings:
  - containerPort: 80
    hostPort: 80
    protocol: TCP
  - containerPort: 443
    hostPort: 443
    protocol: TCP
EOF_KIND
fi

echo ""
echo "Step 3: Installing Traefik ingress controller..."
install_traefik \
  --set ports.web.hostPort=80 \
  --set ports.websecure.hostPort=443 \
  --set service.type=ClusterIP

echo ""
echo "Step 4: Building the image and loading it into Kind..."
docker build -t fairtaxonomy:dev "$REPO_ROOT"
kind_load_image fairtaxonomy:dev "$CLUSTER_NAME"

echo ""
echo "Step 5: Installing the FAIRTaxonomy chart..."
# shellcheck disable=SC2086
helm_install "$RELEASE_NAME" "$NAMESPACE" "$RELEASE_NAME-app" "$REPO_ROOT/charts/fairtaxonomy" \
  -f "$REPO_ROOT/charts/fairtaxonomy/custom-values/kind.yaml" $VALUES

echo ""
echo "Step 6: Smoke test (helm test)..."
helm test "$RELEASE_NAME" -n "$NAMESPACE" --logs || echo "Warning: helm test failed — see ./helpers/check-status.sh"

echo ""
echo "=== Installation Complete ==="
kubectl get pods -n "$NAMESPACE"
echo ""
echo "  Open in browser:  http://localhost/   (vocabulary: http://localhost/vocab)"
echo "  Status:           ./helpers/check-status.sh"
echo "  Uninstall:        helm uninstall $RELEASE_NAME -n $NAMESPACE"
echo "  Delete cluster:   kind delete cluster --name $CLUSTER_NAME"
