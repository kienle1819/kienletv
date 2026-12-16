# 6. Lưu dữ liệu: PVC, Postgres bằng StatefulSet

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Ở bài 3, Postgres của [linkngan](../../../apps/linkngan) chạy bằng Deployment, không có ổ lưu: xoá pod là mất hết link.
Bài này chuyển Postgres sang StatefulSet với PersistentVolumeClaim, thử xoá pod, xoá cả StatefulSet, và backup bằng `pg_dump`.
Mọi lệnh và output trong video đã chạy thật trên k3s v1.37.3+k3s1, StorageClass `local-path` có sẵn của k3s.

| File | Nội dung |
|---|---|
| [postgres.yaml](postgres.yaml) | Service headless `postgres` + StatefulSet `postgres`: `volumeClaimTemplates` 1Gi, `PGDATA` thư mục con, readinessProbe `pg_isready` |
| [redis.yaml](redis.yaml) | Redis (cache + hàng đợi click), vẫn là Deployment: mất cũng không sao |

## Bạn cần
- Cluster k3s, image `linkngan-api:1.0` ([bài 3](../03-pod-deployment-service)), ConfigMap + Secret `linkngan-db` ([bài 5](../05-configmap-secret)).
- Đang chạy Postgres bằng Deployment của bài 3 thì xoá trước (mất dữ liệu cũ, đúng như video):
  `kubectl delete deployment postgres && kubectl delete service postgres`.

## Các bước

### 1. Xem StorageClass
```bash
kubectl get storageclass
# local-path (default)   rancher.io/local-path   Delete   WaitForFirstConsumer
```
`WaitForFirstConsumer`: PVC nằm `Pending` cho tới khi có pod dùng nó, rồi mới tạo ổ trên đúng node của pod.

### 2. Postgres bằng StatefulSet
```bash
kubectl apply -f postgres.yaml -f redis.yaml
kubectl get pvc          # data-postgres-0: Pending, vài giây sau Bound
kubectl get pods -l app=postgres
kubectl get pv
```
Chạy api + worker từ bài 5 (Postgres phải sẵn sàng trước, app tạo bảng lúc khởi động):
```bash
kubectl apply -f ../05-configmap-secret/api.yaml
kubectl rollout restart deploy/api deploy/worker   # nếu api đã chạy từ trước
```

### 3. Thử xoá
```bash
kubectl delete pod postgres-0                 # pod mới cùng tên, gắn lại đúng PVC data-postgres-0
kubectl delete statefulset postgres           # PVC vẫn còn
kubectl get pvc
kubectl apply -f postgres.yaml                # dữ liệu vẫn nguyên
```
Dữ liệu nằm trên node, ở `/var/lib/rancher/k3s/storage/<pv>_default_data-postgres-0`:
```bash
kubectl get pv -o jsonpath='{.items[0].spec.hostPath.path}'
```
`local-path` gắn PV vào một node (`nodeAffinity`): node đó chết là mất dữ liệu. Vì vậy cần backup.

### 4. Backup và khôi phục
```bash
kubectl exec postgres-0 -- pg_dump -U linkngan linkngan | gzip > linkngan-$(date +%F).sql.gz
gunzip -c linkngan-YYYY-MM-DD.sql.gz | kubectl exec -i postgres-0 -- psql -U linkngan -q linkngan
```
Đưa file backup ra khỏi server (S3, máy khác), giống [restic ở series Docker](../../docker).

## Dọn dẹp
```bash
kubectl delete -f postgres.yaml -f redis.yaml
kubectl delete pvc data-postgres-0      # reclaimPolicy Delete: PV và dữ liệu bị xoá theo
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| PVC `Pending`, event `storageclass.storage.k8s.io "fast-ssd" not found`; pod `Pending`: `pod has unbound immediate PersistentVolumeClaims` | `storageClassName` không có trong cluster | `kubectl get storageclass`, dùng đúng tên (k3s: `local-path`) |
| PVC `Pending`, không có event lỗi | `WaitForFirstConsumer`: chưa có pod dùng PVC | bình thường; tạo pod là PVC `Bound` |
| `spec.volumeClaimTemplates: … field is immutable` | sửa dung lượng/StorageClass trong StatefulSet đang chạy | sửa thẳng PVC (nếu StorageClass `allowVolumeExpansion`), hoặc backup → xoá StatefulSet → tạo lại |
| Postgres báo `directory "/var/lib/postgresql/data" exists but is not empty` | ổ mới có sẵn `lost+found` | đặt `PGDATA` vào thư mục con (đã có trong `postgres.yaml`) |
| Scale `replicas: 2` mà `postgres-1` không có dữ liệu (`relation "links" does not exist`) | mỗi pod có PVC riêng, StatefulSet không tự sao chép dữ liệu | giữ `replicas: 1`; cần nhân bản thì dùng operator như CloudNativePG |
| api restart vài lần khi Postgres khởi động lại (`ENOTFOUND postgres`, `ECONNREFUSED`) | Service headless chỉ có DNS khi pod Ready; app thoát khi mất kết nối | Kubernetes tự khởi động lại; app tốt hơn thì tự thử kết nối lại |
| Scale về 1 mà PVC `data-postgres-1` vẫn còn | StatefulSet không xoá PVC khi scale xuống | xoá tay `kubectl delete pvc data-postgres-1` |
