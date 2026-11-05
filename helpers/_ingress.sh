# Shared by the setup scripts (as NOMAD's nomad-helm-charts): Traefik claims the "nginx" IngressClass the chart uses.

# Installs (or upgrades) a Helm release and waits for its deployment.
# A run that was interrupted leaves the release "pending" ("another operation is in progress"): it is removed first.
helm_install() {
  local release="$1" namespace="$2" deployment="$3"; shift 3
  if helm status "$release" -n "$namespace" 2> /dev/null | grep -q "STATUS: pending"; then
    helm uninstall "$release" -n "$namespace"
  fi
  helm upgrade --install "$release" "$@" -n "$namespace" --create-namespace
  kubectl -n "$namespace" rollout status "deploy/$deployment" --timeout=5m
}

install_traefik() {
  kubectl apply -f - <<'EOF_IC'
apiVersion: networking.k8s.io/v1
kind: IngressClass
metadata:
  name: nginx
spec:
  controller: k8s.io/ingress-nginx
EOF_IC
  helm repo add traefik https://traefik.github.io/charts --force-update > /dev/null
  helm repo update traefik > /dev/null
  helm_install traefik traefik traefik traefik/traefik --set providers.kubernetesIngressNGINX.enabled=true "$@"
}

# Loads a local image into Kind. With Docker's containerd image store `kind load` fails;
# then the image is imported straight into the node.
kind_load_image() {
  local image="$1" cluster="$2" node
  kind load docker-image "$image" --name "$cluster" 2> /dev/null && return 0
  for node in $(kind get nodes --name "$cluster"); do
    docker save "$image" | docker exec -i "$node" ctr --namespace=k8s.io images import --snapshotter=overlayfs -
  done
}

# Kind cluster with ports 80/443 of this machine mapped to the ingress controller.
create_kind_cluster() {
  local name="$1"
  cat <<EOF_KIND | kind create cluster --name "$name" --config=-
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
}
