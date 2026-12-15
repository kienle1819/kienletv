# 5. ConfigMap và Secret: cấu hình linkngan đúng cách

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Tách cấu hình của [linkngan](../../../apps/linkngan) ra ConfigMap, giữ mật khẩu Postgres trong Secret,
và xem Secret thật ra bảo vệ được gì. Mọi lệnh và output trong video đã chạy thật trên k3s v1.37.3+k3s1.

| File | Nội dung |
|---|---|
| [configmap.yaml](configmap.yaml) | ConfigMap `linkngan-config`: PGHOST, PGUSER, PGDATABASE, REDIS_URL, BASE_URL |
| [api.yaml](api.yaml) | api + worker dùng `envFrom` ConfigMap, mật khẩu từ Secret; api gắn thêm ConfigMap thành file ở `/etc/linkngan` |

Không có file Secret: Secret YAML chứa mật khẩu (chỉ base64), không bao giờ commit lên git.

## Bạn cần
- Cluster k3s và image `linkngan-api:1.0` đã nạp ([bài 3](../03-pod-deployment-service)).
- Đang có bản cũ của bài 3 thì xoá trước: `kubectl delete -f ../03-pod-deployment-service/api.yaml`.

## Các bước

### 1. ConfigMap + Secret + app
```bash
kubectl apply -f configmap.yaml
kubectl create secret generic linkngan-db --from-literal=password='<mật-khẩu-của-bạn>'
kubectl apply -f ../03-pod-deployment-service/data.yaml     # Postgres + Redis, đọc cùng Secret
kubectl apply -f api.yaml
kubectl get pods
kubectl exec deploy/api -- printenv PGHOST BASE_URL
```
Quên tạo Secret trước thì pod kẹt `CreateContainerConfigError` (`secret "linkngan-db" not found`);
tạo Secret xong là kubelet tự chạy lại, không cần apply lại.

### 2. Secret chỉ là base64
```bash
kubectl get secret linkngan-db -o jsonpath='{.data.password}' | base64 -d
kubectl auth can-i get secrets --as=system:serviceaccount:default:default   # no
```
Bảo vệ Secret = kiểm soát ai được đọc (RBAC) + mã hoá trên ổ đĩa.

### 3. Mã hoá Secret trên ổ đĩa (k3s)
Mặc định k3s lưu Secret nguyên văn trong database (`/var/lib/rancher/k3s/server/db/state.db`):
```bash
sudo k3s secrets-encrypt status     # Encryption Status: Disabled
```
Cluster mới: cài với cờ `--secrets-encryption`
(ví dụ `curl -sfL https://get.k3s.io | sh -s - --secrets-encryption`), status sẽ là `Enabled`, khoá AES-CBC.
Cluster đang chạy: xem hướng dẫn `k3s secrets-encrypt` trong [tài liệu k3s](https://docs.k3s.io/security/secrets-encryption) trước khi bật.

### 4. Sửa ConfigMap
```bash
kubectl patch configmap linkngan-config -p '{"data":{"BASE_URL":"https://<tên-miền>"}}'
# ~1 phút sau: file đổi, biến môi trường thì không
kubectl exec deploy/api -- cat /etc/linkngan/BASE_URL
kubectl exec deploy/api -- printenv BASE_URL
kubectl rollout restart deploy/api deploy/worker              # pod mới đọc giá trị mới
```

### 5. Cần Secret dạng YAML?
```bash
kubectl create secret generic linkngan-db --from-literal=password='…' --dry-run=client -o yaml > secret.yaml
```
Giữ `secret.yaml` ngoài repo. Đội nhiều người: Sealed Secrets, SOPS hoặc External Secrets.

## Dọn dẹp
```bash
kubectl delete -f api.yaml -f configmap.yaml -f ../03-pod-deployment-service/data.yaml
kubectl delete secret linkngan-db
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| `CreateContainerConfigError`, `secret "linkngan-db" not found` | chưa tạo Secret (hoặc khác namespace) | tạo Secret; kubelet tự thử lại |
| `CreateContainerConfigError`, `couldn't find key pass in Secret …` | `secretKeyRef.key` sai tên | `kubectl describe secret linkngan-db` xem tên key |
| Sửa ConfigMap/Secret mà app không đổi | biến môi trường chỉ đọc lúc container khởi động | `kubectl rollout restart deploy/<tên>` |
| App không đọc được biến `base-url` dù `printenv` có | k8s mới vẫn tạo biến cho key có `-`/`.`, nhưng shell và nhiều thư viện không đọc được tên đó | dùng chữ hoa + `_` |
| Mật khẩu bị cắt mất ký tự | shell hiểu `$`, `!`… | bọc trong nháy đơn `'…'` |
