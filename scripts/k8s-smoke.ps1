param(
    [switch]$Apply,
    [switch]$SkipIngress
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) {
    throw "kubectl is not available on PATH."
}

Write-Host "== kubectl context =="
kubectl config current-context
kubectl get nodes

Write-Host "== D1-S5 manifest dry-run =="
kubectl apply --dry-run=client -f k8s/

if ($Apply) {
    Write-Host "== applying manifests =="
    kubectl apply -f k8s/
}

Write-Host "== PakCut namespace resources =="
kubectl get namespace pakcut
kubectl get all,pvc,ingress -n pakcut

Write-Host "== Deployment rollout status =="
kubectl rollout status deployment/postgres -n pakcut --timeout=180s
kubectl rollout status deployment/backend -n pakcut --timeout=180s
kubectl rollout status deployment/frontend -n pakcut --timeout=180s

Write-Host "== Pod status =="
kubectl get pods -n pakcut -o wide

Write-Host "== Backend security and uploads =="
$backendPod = kubectl get pod -n pakcut -l app=backend -o jsonpath="{.items[0].metadata.name}"
if ($backendPod) {
    kubectl exec -n pakcut $backendPod -- id
    kubectl exec -n pakcut $backendPod -- test -w /data/uploads
}

if (-not $SkipIngress) {
    Write-Host "== Ingress and controller status =="
    kubectl get ingress -n pakcut
    kubectl get deployment ingress-nginx-controller -n ingress-nginx
}

Write-Host "D1-S5 smoke checks completed. Review pod, rollout, PVC, and ingress output above."
