# 7. Đóng gói linkngan bằng Helm chart

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Sau 6 bài, [linkngan](../../../apps/linkngan) có 5 file YAML, mỗi lần đổi giá trị phải nhớ đúng chỗ.
Bài này gói tất cả vào một Helm chart: cài cả app bằng một lệnh, đổi cấu hình bằng `--set`, xem lịch sử và rollback.
Mọi lệnh và output trong video đã chạy thật trên k3s v1.37.3+k3s1 với Helm v4.3.3.

| File | Nội dung |
|---|---|
| [linkngan/Chart.yaml](linkngan/Chart.yaml) | tên chart, `version` (của chart), `appVersion` (tag image) |
| [linkngan/values.yaml](linkngan/values.yaml) | giá trị mặc định: số replica, `config.baseUrl`, `db.existingSecret`, dung lượng ổ… |
| [linkngan/templates/](linkngan/templates) | ConfigMap, api, worker, Postgres (StatefulSet), Redis, Ingress (tắt mặc định), `_helpers.tpl`, `NOTES.txt` |

Điểm đáng chú ý trong chart:
- **`checksum/config`** trong annotation của pod api/worker: sửa ConfigMap qua `helm upgrade` thì pod tự được tạo lại, không cần `rollout restart` (khác [bài 5](../05-configmap-secret)).
- **initContainer `wait-db`**: chờ Postgres và Redis nhận kết nối rồi mới chạy app, vì app tạo bảng lúc khởi động.
- **`required`**: thiếu `db.existingSecret` thì Helm dừng ngay với thông báo rõ ràng.
- Mật khẩu không nằm trong chart: Secret `linkngan-db` tạo riêng như bài 5.

## Bạn cần
- Cluster k3s, image `linkngan-api:1.0` ([bài 3](../03-pod-deployment-service)).
- Helm 3 hoặc 4: `brew install helm` hoặc xem [helm.sh/docs/intro/install](https://helm.sh/docs/intro/install/).
- Gỡ bản cài tay của bài 5–6 trước (tên tài nguyên khác nhau nên không đụng nhau, nhưng tránh chạy 2 bản app).

## Các bước

### 1. Kiểm tra và cài
```bash
kubectl create secret generic linkngan-db --from-literal=password='<mật-khẩu>'
helm lint linkngan
helm template linkngan ./linkngan | less        # xem YAML Helm sẽ gửi lên cluster
helm install linkngan ./linkngan
helm list
kubectl get pods
```

### 2. Đổi cấu hình
```bash
helm upgrade linkngan ./linkngan --set api.replicas=3
helm upgrade linkngan ./linkngan --reuse-values --set config.baseUrl=https://<tên-miền>
helm get values linkngan                         # giá trị bạn đã đặt
helm history linkngan
```
⚠️ `helm upgrade` **không** nhớ các `--set` lần trước: thiếu `--reuse-values` (hoặc `-f values-cua-ban.yaml`) là giá trị quay về mặc định.
Cách gọn nhất: ghi giá trị vào một file (`values-prod.yaml`) và luôn chạy `helm upgrade -f values-prod.yaml`.

### 3. Rollback
```bash
helm rollback linkngan 2                         # tạo revision mới, giống hệt revision 2
```
Rollback chỉ đổi tài nguyên Kubernetes; dữ liệu trong Postgres giữ nguyên.

### 4. Gỡ và đóng gói
```bash
helm uninstall linkngan                          # PVC data-linkngan-postgres-0 vẫn còn
kubectl get pvc
helm package linkngan                            # linkngan-0.1.0.tgz
```
Cài lại với cùng tên release thì Postgres gắn lại đúng PVC cũ, dữ liệu còn nguyên.
Muốn xoá hẳn dữ liệu: `kubectl delete pvc data-linkngan-postgres-0`.

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| `cannot reuse a name that is still in use` | release cùng tên đã cài | `helm upgrade` thay vì `install`, hoặc `helm upgrade --install` |
| `execution error at (linkngan/templates/api.yaml…): db.existingSecret là bắt buộc` | thiếu giá trị `required` | `--set db.existingSecret=linkngan-db` |
| `YAML parse error … did not find expected key` | thụt lề sai trong template | `helm lint`, `helm template --debug` xem YAML sinh ra |
| Upgrade xong số replica/giá trị tự quay về mặc định | upgrade không nhớ `--set` cũ | `--reuse-values` hoặc luôn dùng `-f values-prod.yaml` |
| Gỡ release xong cài lại thấy dữ liệu cũ | `helm uninstall` không xoá PVC của StatefulSet | đúng thiết kế; xoá PVC bằng tay nếu muốn sạch |
| Pod kẹt `Init:0/1` | initContainer `wait-db` chưa kết nối được Postgres/Redis | `kubectl logs <pod> -c wait-db`, kiểm tra pod Postgres/Redis |
