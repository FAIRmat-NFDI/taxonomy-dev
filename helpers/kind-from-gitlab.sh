#!/bin/bash
# Install the published FAIRTaxonomy chart + image from MPCDF GitLab into the local Kind cluster.
# Needs the cluster from ./helpers/kind-setup.sh. Usage: ./helpers/kind-from-gitlab.sh
set -euo pipefail

# Your GitLab login (personal access token with read_registry + read_api). Never commit a real token.
GL_USER="your-gitlab-username"
GL_TOKEN="glpat-xxxxxxxxxxxxxxxxxxxx"
VERSION="0.2.0"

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

# install the published version
helm uninstall fairtaxonomy -n fairtaxonomy 2>/dev/null || true
helm install fairtaxonomy fairtaxonomy/fairtaxonomy --version "$VERSION" -n fairtaxonomy \
  --set fairtaxonomy.replicaCount=1 \
  --set fairtaxonomy.config.services.api_host=localhost \
  --set fairtaxonomy.ingress.enabled=true \
  --set 'fairtaxonomy.imagePullSecrets[0].name=gitlab-registry' \
  --set fairtaxonomy.tests.enabled=true
kubectl -n fairtaxonomy rollout status deploy/fairtaxonomy-app
helm test fairtaxonomy -n fairtaxonomy --logs

echo "Open http://localhost/doc and http://localhost/vocab"
