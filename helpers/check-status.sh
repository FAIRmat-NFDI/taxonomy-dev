#!/bin/bash
# FAIRTaxonomy - Diagnostic Script
#
# Checks a deployment: pods, services, ingress, recent logs, health and vocabulary.
# Usage: ./helpers/check-status.sh

set -e

RELEASE_NAME="${RELEASE_NAME:-fairtaxonomy}"
NAMESPACE="${NAMESPACE:-fairtaxonomy}"
APP="deploy/$RELEASE_NAME-app"

echo "=== FAIRTaxonomy Diagnostic Check ==="
echo "Release: $RELEASE_NAME, Namespace: $NAMESPACE, Date: $(date)"

echo ""
echo "[1/5] Pods"
kubectl get pods -n "$NAMESPACE" -o wide
NOT_RUNNING=$(kubectl get pods -n "$NAMESPACE" --no-headers 2>/dev/null | grep -v "Running\|Completed" || true)
if [ -n "$NOT_RUNNING" ]; then echo "Some pods are not running!"; else echo "All pods are Running/Completed"; fi

echo ""
echo "[2/5] Services and ingress"
kubectl get svc,ingress -n "$NAMESPACE"

echo ""
echo "[3/5] Startup log (configuration summary)"
kubectl logs -n "$NAMESPACE" "$APP" --tail=200 | grep -E "FAIRTaxonomy backend|login providers|password login|registration|GitHub proxy|frontend origins|vocabulary|web app|\[vocab\]|\[config\]" || true

echo ""
echo "[4/5] Health, vocabulary, login providers (from inside the pod)"
for path in /health /vocab/_status /auth/providers; do
  echo "GET $path"
  kubectl exec -n "$NAMESPACE" "$APP" -- wget -qO- "http://127.0.0.1:4000$path" || echo "  failed"
  echo ""
done

echo ""
echo "[5/5] Recent events"
kubectl get events -n "$NAMESPACE" --sort-by=.lastTimestamp | tail -15
