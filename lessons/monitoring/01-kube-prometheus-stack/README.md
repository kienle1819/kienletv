# 1. kube-prometheus-stack trên k3s: Prometheus + Grafana

📚 Chủ đề: [Giám sát](../) · ▶️ Video: sắp ra

Một lệnh `helm install` là có Prometheus, Alertmanager, Grafana với 25 dashboard dựng sẵn, node-exporter và kube-state-metrics.
Nhưng chart viết cho cluster "chuẩn": trên k3s, cài mặc định sẽ treo, bắn cảnh báo critical giả và mất dữ liệu khi pod khởi động lại.
Lab có 4 lỗi thật và một phát hiện thật: ngay 15 phút đầu, Prometheus chỉ ra một app đã chết 24 giờ mà không ai biết.
Mọi lệnh và kết quả đã chạy thật ngày 20/12/2026: k3s v1.37.3 (chạy trong Docker), Helm v4.3.3, kube-prometheus-stack 96.9.1 (Grafana 13.4.0).

```
01-kube-prometheus-stack/
  values.yaml   cấu hình cho k3s: node-exporter, tắt control plane không đo được, PVC cho Prometheus
```

## Bạn cần
- Cluster k3s ([Kubernetes bài 2](../../kubernetes/02-cai-k3s)), Helm, kubectl.
- Cluster còn trống khoảng 1,5 GB RAM: lab đo được Prometheus ~520 MiB, Grafana ~510 MiB, phần còn lại ~110 MiB.
- Image khoảng vài trăm MB (quay.io, registry.k8s.io, docker.io).

## Các bước

### 1. Cài mặc định vào namespace restricted: treo 10 phút
Theo [DevSecOps bài 4](../../devsecops/04-rbac-networkpolicy), mọi namespace app đều bật Pod Security `restricted`. Làm y vậy với `monitoring`:
```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
kubectl create ns monitoring
kubectl label ns monitoring pod-security.kubernetes.io/enforce=restricted
helm install kps prometheus-community/kube-prometheus-stack --version 96.9.1 -n monitoring --wait --timeout 10m
#   Error: INSTALLATION FAILED: resource DaemonSet/monitoring/kps-prometheus-node-exporter not ready ... context deadline exceeded
```
5 pod khác chạy, nhưng DaemonSet node-exporter có 0 pod:
```
violates PodSecurity "restricted:latest": host namespaces (hostNetwork=true, hostPID=true),
hostPort (container "node-exporter" uses hostPort 9100), restricted volume types (volumes "proc", "sys", "root" use restricted volume type "hostPath")
```
node-exporter đo **máy chủ** (CPU, RAM, ổ đĩa của node), nên bắt buộc phải nhìn vào máy chủ. Namespace `monitoring` dùng `privileged`,
giữ `warn` và `audit` ở mức restricted để vẫn thấy cảnh báo:
```bash
kubectl label ns monitoring pod-security.kubernetes.io/enforce=privileged \
  pod-security.kubernetes.io/warn=restricted pod-security.kubernetes.io/audit=restricted --overwrite
```
> Chỉ nới namespace giám sát. Namespace app vẫn `restricted`.

### 2. Lỗi thật 2: node-exporter `CreateContainerError` (k3s chạy trong Docker)
```
failed to generate spec: path "/" is mounted on "/" but it is not a shared or slave mount
```
node-exporter mount `/` của máy chủ với mount propagation. Lab chạy k3s **bên trong một container Docker**, nơi `/` không phải shared mount.
Trên VPS hay máy thật sẽ không gặp lỗi này. Nếu gặp (k3d, kind, k3s trong Docker), tắt mount đó trong [values.yaml](values.yaml):
```yaml
prometheus-node-exporter:
  hostRootFsMount:
    enabled: false
```
Đổi lại, node-exporter không đọc được dung lượng các ổ đĩa của máy chủ qua `/host/root`.

```bash
helm upgrade kps prometheus-community/kube-prometheus-stack --version 96.9.1 -n monitoring -f values.yaml --wait
kubectl -n monitoring get pods      # 6/6 Running
```

### 3. Lỗi thật 3: 3 cảnh báo critical giả
Vào Prometheus (`kubectl -n monitoring port-forward svc/kps-kube-prometheus-stack-prometheus 9090`), mục Alerts:
```
firing KubeControllerManagerDown critical
firing KubeProxyDown             critical
firing KubeSchedulerDown         critical
```
Chart tạo Service để đo scheduler, controller-manager, kube-proxy, etcd bằng cách tìm pod của chúng trong `kube-system`.
k3s gộp tất cả vào **một tiến trình** `k3s server`, không có pod nào: Service không có endpoint, Prometheus không có target, và luật "target vắng mặt" bắn critical.
Cảnh báo giả làm người trực quen tắt chuông. Với k3s, tắt 4 phần này trong [values.yaml](values.yaml):
```yaml
kubeControllerManager: {enabled: false}
kubeScheduler: {enabled: false}
kubeProxy: {enabled: false}
kubeEtcd: {enabled: false}
```
Sau khi upgrade, 3 cảnh báo critical biến mất; mọi target còn lại `up`: apiserver, coredns, kubelet, node-exporter, kube-state-metrics, Grafana, Alertmanager, Prometheus, operator.

### 4. Phát hiện thật: app chết 24 giờ không ai biết
15 phút sau khi cài, Alertmanager bắn:
```
KubeDeploymentReplicasMismatch  old  linkngan-api     # 0/2 suốt 24 giờ
KubeDeploymentRolloutStuck      old  linkngan-worker
KubeStatefulSetReplicasMismatch old  linkngan-postgres
```
Namespace `old` là bản demo của DevSecOps bài 4 (Pod Security chặn chart cũ), quên dọn. `kubectl get pods` ở namespace khác thì không thấy gì bất thường.
Đó là lý do cần giám sát: lỗi im lặng vẫn là lỗi. Dọn: `kubectl delete ns old`.

### 5. Lỗi thật 4: xoá pod Prometheus là mất lịch sử
Mặc định Prometheus lưu dữ liệu trong `emptyDir`:
```
trước khi xoá pod: dữ liệu cũ nhất 18 phút trước
sau khi xoá pod:  dữ liệu cũ nhất 1 phút trước; lịch sử cảnh báo 30 phút: rỗng
```
Node khởi động lại, nâng cấp chart, pod bị dời đi: mất hết. Cho Prometheus một PVC (k3s có sẵn StorageClass `local-path`) và giới hạn thời gian, dung lượng lưu:
```yaml
prometheus:
  prometheusSpec:
    retention: 7d
    retentionSize: 4GB
    storageSpec:
      volumeClaimTemplate:
        spec:
          storageClassName: local-path
          accessModes: [ReadWriteOnce]
          resources: {requests: {storage: 5Gi}}
```
Sau khi upgrade (lần này StatefulSet tạo lại pod, dữ liệu `emptyDir` cũ mất một lần cuối), xoá pod lần nữa: dữ liệu cũ nhất vẫn là 5 phút trước. Không mất gì.
> `retentionSize` đặt thấp hơn dung lượng PVC: Prometheus cần chỗ trống để nén khối dữ liệu.

### 6. Grafana
```bash
kubectl -n monitoring port-forward svc/kps-grafana 3000:80
kubectl get secret -n monitoring -l app.kubernetes.io/component=admin-secret \
  -o jsonpath="{.items[0].data.admin-password}" | base64 --decode; echo
```
Đăng nhập `admin` với mật khẩu trên (chart sinh ngẫu nhiên 40 ký tự; `admin:admin` trả 401). Có sẵn 25 dashboard, nên mở trước:
`Kubernetes / Compute Resources / Cluster`, `Node Exporter / Nodes`, `Kubernetes / Compute Resources / Namespace (Pods)`.

## Kiểm tra
```bash
kubectl -n monitoring get pods                                   # 6 pod Running
kubectl -n monitoring get pvc                                    # PVC Prometheus Bound
curl -s localhost:9090/api/v1/alerts | grep -o '"alertname":"[A-Za-z]*"' | sort | uniq -c   # còn Watchdog (luôn bắn, để kiểm tra đường cảnh báo)
```
`Watchdog` luôn bắn, cố ý: nó dùng để kiểm tra đường đi của cảnh báo (bài 3). Trên lab k3s chạy trong Docker còn `NodeClockNotSynchronising`:
kernel của máy ảo Docker báo `node_timex_sync_status = 0`, `maxerror = 16 s`, dù giờ node và máy thật khớp nhau.
Trên VPS có NTP (`timedatectl` báo `System clock synchronized: yes`), cảnh báo này thường không có; nếu có thì là lỗi thật, đừng tắt (lab này chưa thử trên VPS).

## Dọn dẹp
```bash
helm -n monitoring uninstall kps
kubectl delete ns monitoring
kubectl get crd -o name | grep monitoring.coreos.com | xargs kubectl delete   # CRD không bị helm uninstall xoá
```

## Tiếp theo
[Bài 2](../02-app-metrics): đo chính app linkngan bằng endpoint `/metrics` và ServiceMonitor.
