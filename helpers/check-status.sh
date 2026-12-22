#!/bin/bash
# Quick diagnosis of a deployment: pods, ingress, startup log, health, vocabulary, login providers.
NAMESPACE="${NAMESPACE:-fairtaxonomy}"
get() { kubectl -n "$NAMESPACE" exec deploy/fairtaxonomy -- python -c "import sys,urllib.request;print(urllib.request.urlopen(sys.argv[1]).read().decode())" "http://127.0.0.1:4000$1"; }

kubectl -n "$NAMESPACE" get pods,svc,ingress
echo; kubectl -n "$NAMESPACE" logs deploy/fairtaxonomy --tail=30
for path in /health /ready /vocab/_status /auth/providers; do echo; echo "GET $path"; get "$path"; done
