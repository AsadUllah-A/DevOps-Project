# PakCut Kubernetes Cluster Runbook

## 1. Purpose

This runbook verifies the Phase-2 local Minikube deployment. Runtime commands must be executed on a machine with Docker Desktop, kubectl, Minikube, and enough disk/RAM resources. The laptop used to edit this repository may not perform cluster operations if Docker or Kubernetes resources are unavailable.

## 2. Prerequisites

- Docker Desktop running with Linux containers
- kubectl
- Minikube v1.39 or compatible
- Helm (required for the later monitoring stack)
- Docker images already built or available to the Minikube environment

Verify tools:

```powershell
docker --version
kubectl version --client
minikube version
helm version --short
```

## 3. Start the Cluster

Use Docker Desktop as the Minikube driver:

```powershell
minikube start --driver=docker --cpus=4 --memory=6g
minikube addons enable ingress
minikube addons enable metrics-server
kubectl get nodes
kubectl get sc
```

The node should report `Ready`. The default `standard` StorageClass should exist.

## 4. Prepare Images

Build the images and load them into Minikube:

```powershell
docker build -t pakcut-backend:latest -f docker/backend.Dockerfile .
docker build -t pakcut-frontend:latest -f docker/frontend.Dockerfile .
minikube image load pakcut-backend:latest
minikube image load pakcut-frontend:latest
```

Verify the image names inside the cluster:

```powershell
minikube image ls | Select-String "pakcut-(backend|frontend)"
```

## 5. Create Runtime Secret

Do not apply `k8s/secret.example.yaml` with placeholder values. Create or update the real Kubernetes Secret using values supplied securely:

```powershell
kubectl create secret generic pakcut-secret `
  --namespace pakcut `
  --from-literal=POSTGRES_USER=pakcut `
  --from-literal=POSTGRES_PASSWORD='<strong-random-db-password>' `
  --from-literal=JWT_SECRET='<strong-random-jwt-secret>' `
  --dry-run=client -o yaml | kubectl apply -f -
```

The repository must not contain the real passwords or secret values.

## 6. Apply Manifests

Validate the manifests first:

```powershell
kubectl apply --dry-run=client -f k8s/
```

Apply the complete stack:

```powershell
kubectl apply -f k8s/
```

Watch resource status:

```powershell
kubectl get namespaces
kubectl get all -n pakcut
kubectl get pvc -n pakcut
kubectl get ingress -n pakcut
```

Wait for deployments:

```powershell
kubectl rollout status deployment/postgres -n pakcut --timeout=180s
kubectl rollout status deployment/backend -n pakcut --timeout=180s
kubectl rollout status deployment/frontend -n pakcut --timeout=180s
kubectl get pods -n pakcut
```

## 7. Smoke Test

Start an Ingress tunnel:

```powershell
minikube tunnel
```

Use a second terminal for checks:

```powershell
curl.exe http://pakcut.local/health
curl.exe http://pakcut.local/api/health
curl.exe http://pakcut.local/
```

If `pakcut.local` DNS is not resolved, use the Ingress IP or port-forward fallback:

```powershell
kubectl port-forward -n pakcut service/frontend 8080:8080
curl.exe http://localhost:8080/healthz
curl.exe http://localhost:8080/api/health
```

Backend direct port-forward fallback:

```powershell
kubectl port-forward -n pakcut service/backend 8000:8000
curl.exe http://localhost:8000/health
```

## 8. Verify ConfigMap and Secret Wiring

Confirm configuration and environment variable names only:

```powershell
kubectl get configmap pakcut-config -n pakcut -o yaml
kubectl describe secret pakcut-secret -n pakcut
kubectl get pod -n pakcut -l app=backend -o jsonpath='{.items[0].spec.containers[0].envFrom[*].configMapRef.name}{"\n"}'
```

Do not print Secret values into shell output or screenshot evidence.

## 9. Verify Storage and Non-Root Execution

```powershell
kubectl get pvc -n pakcut
kubectl exec -n pakcut deployment/backend -- id
kubectl exec -n pakcut deployment/backend -- test -w /data/uploads
kubectl exec -n pakcut deployment/postgres -- sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

The backend `id` output must show UID `10001` and GID `10001`.

## 10. Verify Rolling Update

After a verified image update:

```powershell
kubectl rollout restart deployment/backend -n pakcut
kubectl rollout status deployment/backend -n pakcut --timeout=180s
kubectl get replicasets -n pakcut
```

## 11. Troubleshooting

### Pod is Pending

```powershell
kubectl describe pod -n pakcut
kubectl get events -n pakcut --sort-by=.lastTimestamp
kubectl get pvc -n pakcut
```

### Pod cannot pull the local image

Rebuild/load both images, then verify `imagePullPolicy: IfNotPresent`:

```powershell
minikube image load pakcut-backend:latest
minikube image load pakcut-frontend:latest
kubectl rollout restart deployment/backend -n pakcut
kubectl rollout restart deployment/frontend -n pakcut
```

### Ingress is unreachable

```powershell
kubectl get pods -n ingress-nginx
kubectl get ingress -n pakcut
minikube addons enable ingress
minikube tunnel
```

## 12. D1-S5 Evidence Checklist

- [ ] `kubectl get nodes` shows `minikube Ready`
- [ ] ingress-nginx and metrics-server deployments are available
- [ ] default StorageClass is present
- [ ] all resources apply without errors
- [ ] backend, frontend, and PostgreSQL pods are Ready
- [ ] backend and uploads PVCs are Bound
- [ ] frontend and backend probes pass
- [ ] backend runs as UID/GID 10001
- [ ] frontend runs non-root
- [ ] `/health` and `/api/health` work
- [ ] frontend `/healthz` works
- [ ] public/port-forward Ingress test works
- [ ] no real credentials appear in git, logs, or screenshots
