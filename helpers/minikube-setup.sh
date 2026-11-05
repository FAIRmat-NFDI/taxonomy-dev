#!/bin/bash
# FAIRTaxonomy - Reproducible Minikube Setup
#
# Builds the image inside Minikube, installs Traefik and the chart, runs `helm test`.
# Serves http://fairtaxonomy.local/ through `minikube tunnel` (the script prints the /etc/hosts line).
# Run from the repository root.
#
# Usage: ./helpers/minikube-setup.sh

set -euo pipefail

for cmd in minikube helm kubectl; do
  if ! command -v "$cmd" &> /dev/null; then
    echo "Error: '$cmd' is not installed. Please install it first."
    echo "  minikube: https://minikube.sigs.k8s.io/docs/start/"
    echo "  helm:     https://helm.sh/docs/intro/install/"
    echo "  kubectl:  https://kubernetes.io/docs/tasks/tools/"
    exit 1
  fi
done

PROFILE="${PROFILE:-fairtaxonomy}"
RELEASE_NAME="${RELEASE_NAME:-fairtaxonomy}"
NAMESPACE="${NAMESPACE:-fairtaxonomy}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VALUES="${VALUES:-}"
# shellcheck source=_ingress.sh
source "$REPO_ROOT/helpers/_ingress.sh"

echo "=== FAIRTaxonomy Minikube Setup ==="

echo ""
echo "Step 1: Starting Minikube (profile $PROFILE)..."
minikube start -p "$PROFILE" --cpus 2 --memory 4096
kubectl config use-context "$PROFILE"

echo ""
echo "Step 2: Installing Traefik ingress controller..."
install_traefik --set service.type=LoadBalancer

echo ""
echo "Step 3: Building the image inside Minikube..."
minikube -p "$PROFILE" image build -t fairtaxonomy:dev "$REPO_ROOT"

echo ""
echo "Step 4: Installing the FAIRTaxonomy chart..."
# shellcheck disable=SC2086
helm_install "$RELEASE_NAME" "$NAMESPACE" "$RELEASE_NAME-app" "$REPO_ROOT/charts/fairtaxonomy" \
  -f "$REPO_ROOT/charts/fairtaxonomy/custom-values/minikube.yaml" $VALUES

echo ""
echo "Step 5: Smoke test (helm test)..."
helm test "$RELEASE_NAME" -n "$NAMESPACE" --logs || echo "Warning: helm test failed — see ./helpers/check-status.sh"

echo ""
echo "=== Installation Complete ==="
kubectl get pods -n "$NAMESPACE"
echo ""
echo "  1. In another terminal:  minikube -p $PROFILE tunnel"
echo "  2. Traefik's address:    kubectl get svc -n traefik traefik   (EXTERNAL-IP)"
echo "  3. Add to /etc/hosts:    <EXTERNAL-IP> fairtaxonomy.local"
echo "  4. Open in browser:      http://fairtaxonomy.local/"
echo "  Status:             ./helpers/check-status.sh"
echo "  Delete:             minikube delete -p $PROFILE"
