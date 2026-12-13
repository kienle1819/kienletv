# 6. Blue-green và canary với Argo Rollouts

📚 Chủ đề: [CI/CD và GitOps](../) · ▶️ Video: sắp ra

Bài 5 lên production là thay hết pod một lượt. Bài này cho bản mới đi từ từ:
**canary** (20% → 60% → 100%, dừng chờ người duyệt) và **blue-green** (bản mới chạy đủ pod sau một Service phụ, chuyển traffic một lần khi duyệt).
Dùng lại base linkngan của [bài 5](../05-kustomize); Rollout trỏ vào Deployment `api` có sẵn bằng `workloadRef`, không phải viết lại pod template.
Mọi lệnh và số đo đã chạy thật ngày 13/12/2026: k3s v1.37.3+k3s1 trong Docker (arm64), Argo Rollouts v1.11.0, kubectl v1.28.2.

```
06-argo-rollouts/
  canary/      kustomization.yaml (base bài 5 + Rollout, Deployment api = 0 pod) · rollout.yaml (5 pod, các bước 20/pause/60/pause 30s)
  bluegreen/   kustomization.yaml · rollout.yaml (3 pod, activeService api, previewService api-preview) · preview-service.yaml
```

## Bạn cần
- Cluster k3s ([Kubernetes bài 2](../../kubernetes/02-cai-k3s)).
- Plugin `kubectl argo rollouts` (file `kubectl-argo-rollouts-<os>-<arch>` trên trang Releases của argoproj/argo-rollouts, đặt vào `PATH`).
- Mỗi namespace một Secret mật khẩu Postgres (tạo tay):
  ```bash
  for n in linkngan-canary linkngan-bluegreen; do
    kubectl create namespace $n
    kubectl -n $n create secret generic linkngan-db --from-literal=password="$(openssl rand -hex 12)"
  done
  ```

## Các bước

### 1. Cài controller: phải `--server-side`
```bash
kubectl create namespace argo-rollouts
kubectl apply -n argo-rollouts --server-side -f https://github.com/argoproj/argo-rollouts/releases/download/v1.11.0/install.yaml
```
Không có `--server-side`, 4 CRD (trong đó có `rollouts.argoproj.io`) bị từ chối:
`metadata.annotations: Too long: may not be more than 262144 bytes`. Controller vẫn chạy, nhưng không có Rollout nào được tạo.

### 2. Canary
```bash
kubectl apply -k canary                       # 5 pod 1.0.2, Healthy sau 34 giây
# sửa newTag trong canary/kustomization.yaml thành "1.0.3"
kubectl apply -k canary
kubectl argo rollouts -n linkngan-canary get rollout api
```
Rollout dừng ở bước 1: 1 pod 1.0.3 (canary) + 4 pod 1.0.2 (stable). Không có Ingress hay service mesh, nên tỉ lệ traffic là tỉ lệ số pod
sau Service `api`. Gọi `/healthz` 100 lần, mỗi lần một kết nối mới: **22, 19, 22** lần trúng 1.0.3.
```bash
kubectl argo rollouts -n linkngan-canary promote api   # sang 60%: đo được 67/33, chờ 30 giây, rồi 100%
```
Từ lúc promote tới 100% 1.0.3: 38 giây.

### 3. Canary hỏng: abort
Đổi `newTag` thành `"1.0.1"` (image không có arm64) và `apply -k`: pod canary `ImagePullBackOff`, Rollout kẹt ở `Progressing`.
100/100 request vẫn vào 1.0.3, nhưng chỉ còn 4/5 pod stable (Rollouts đã tắt bớt 1 pod để nhường chỗ).
```bash
kubectl argo rollouts -n linkngan-canary abort api     # 5 giây sau: 5/5 pod 1.0.3, trạng thái Degraded
```
`Degraded` nghĩa là Git vẫn ghi bản hỏng. Trả `newTag` về `"1.0.3"` và `apply -k`: Healthy ngay, không tạo pod mới.

### 4. Blue-green
```bash
kubectl apply -k bluegreen                    # 3 pod 1.0.2
# sửa newTag thành "1.0.3", apply -k
```
Rollout dừng ở `BlueGreenPause`: 6 pod. Service `api` (người dùng) 100% 1.0.2, Service `api-preview` 100% 1.0.3.
Argo Rollouts thêm `rollouts-pod-template-hash` vào selector của hai Service để tách hai bản.
```bash
kubectl argo rollouts -n linkngan-bluegreen promote api
```
Service `api` chuyển sang 1.0.3 ngay trong giây đó. Bản cũ giữ thêm 30 giây (`scaleDownDelaySeconds`) để lùi nhanh, rồi mới tắt.

## Canary hay blue-green?
| | Canary | Blue-green |
|---|---|---|
| Người dùng thử bản mới | một phần, tăng dần | không ai, tới khi promote |
| Số pod lúc chuyển | gần như không đổi (5) | gấp đôi (6) |
| Lùi bản | abort | chưa promote: không làm gì; đã promote: trong 30 giây đầu chuyển lại rất nhanh |

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| `kind Rollout` không tồn tại; cài báo `metadata.annotations: Too long` | CRD quá lớn cho `kubectl apply` thường | `kubectl apply --server-side` |
| Sau `apply -k`, ngoài pod của Rollout có thêm 2 pod bản mới, tỉ lệ canary sai | base ghi `replicas: 2` cho Deployment `api`; mỗi lần apply, Deployment lại chạy 2 pod | overlay đặt `replicas: [{name: api, count: 0}]` |
| Đếm traffic ra 100/0 hoặc 50/50 thay vì ~80/20 | client giữ một kết nối (keep-alive), kube-proxy chia theo kết nối chứ không theo request | mỗi lần gọi một kết nối mới |
| Rollout `Degraded` sau abort | Git vẫn ghi bản hỏng | trả tag về bản đang chạy |
