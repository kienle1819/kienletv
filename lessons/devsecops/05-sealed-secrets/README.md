# 5. Sealed Secrets: giữ Secret an toàn ngay trong Git

📚 Chủ đề: [DevSecOps](../) · ▶️ Video: sắp ra

Từ bài Kubernetes 5 tới giờ, mật khẩu Postgres vẫn được tạo tay bằng `kubectl create secret`: không nằm trong Git,
nên GitOps (bài CI/CD 4) không quản được, dựng lại cluster là phải nhớ mà tạo lại. Commit thẳng Secret thì lộ,
vì `data` chỉ là base64. **Sealed Secrets** mã hoá Secret bằng khoá công khai của một controller trong cluster:
file `SealedSecret` commit lên Git an toàn, chỉ controller giải được. Lab có 4 lỗi thật.
Mọi lệnh và kết quả đã chạy thật ngày 19/12/2026: k3s v1.37.3, Sealed Secrets v0.41.2 (controller + kubeseal), gitleaks 8.30.1.

```
05-sealed-secrets/
  sealed/linkngan-db.yaml   SealedSecret mẫu (namespace demo5, mật khẩu demo); cluster của bạn phải seal lại
../../../.gitleaks.toml     bỏ qua bản mã SealedSecret, giữ mọi luật mặc định
```
Chart dùng lại chart [bài 4](../04-rbac-networkpolicy) (đọc Secret `linkngan-db`).

## Bạn cần
- Cluster k3s ([Kubernetes bài 2](../../kubernetes/02-cai-k3s)), Helm, kubectl.
- kubeseal: `brew install kubeseal` (macOS) hoặc bản phát hành trên [GitHub](https://github.com/bitnami/sealed-secrets/releases).

## Các bước

### 1. Vì sao không commit Secret thường
```bash
kubectl -n demo5 create secret generic linkngan-db --from-literal=password=MatKhauDemo123 --dry-run=client -o yaml
#   password: TWF0S2hhdURlbW8xMjM=     # gitleaks:allow (mật khẩu demo)
echo TWF0S2hhdURlbW8xMjM= | base64 -d      # MatKhauDemo123 · gitleaks:allow
```
base64 là mã hoá để chở dữ liệu, không phải để giấu. gitleaks bắt được ngay (`kubernetes-secret-yaml`).

### 2. Cài controller
Repo Helm cũ `bitnami-labs.github.io/sealed-secrets` giờ trả 404 (dự án đã chuyển về `github.com/bitnami/sealed-secrets`). Dùng manifest của bản phát hành:
```bash
kubectl apply -f https://github.com/bitnami/sealed-secrets/releases/download/v0.41.2/controller.yaml
kubectl -n kube-system rollout status deploy/sealed-secrets-controller     # 38 giây
```
Lần đầu chạy, controller tự sinh cặp khoá: `New key written ... name=sealed-secrets-key8wrgk`.

### 3. Seal và commit
```bash
kubeseal --fetch-cert > pub-cert.pem          # khoá công khai: ai cũng có thể seal, không cần quyền vào cluster
kubectl -n demo5 create secret generic linkngan-db --from-literal=password=... --dry-run=client -o yaml \
  | kubeseal --format yaml --cert pub-cert.pem > sealed/linkngan-db.yaml
kubectl apply -f sealed/linkngan-db.yaml
helm install linkngan ../04-rbac-networkpolicy/linkngan -n demo5 --set hpa.enabled=false --wait
```
Controller tạo Secret `linkngan-db` với `ownerReferences: SealedSecret`. App lên 5/5 sau 14 giây.

### 4. Lỗi thật 1: đổi namespace
Copy file sang namespace `staging` (chỉ sửa `namespace:`):
```
Synced=False no key could decrypt secret (password)
```
Mặc định (scope `strict`), tên và namespace được trộn vào lúc mã hoá. Mỗi namespace phải seal riêng.

### 5. Lỗi thật 2: Secret tạo tay có sẵn
Seal đúng namespace nhưng Secret cùng tên đã được tạo bằng `kubectl create secret` từ trước:
```
Synced=False failed update: Resource "linkngan-db" already exists and is not managed by SealedSecret
```
Controller không ghi đè Secret không phải của nó: Secret cũ còn nguyên. Muốn chuyển sang Sealed Secrets:
```bash
kubectl -n staging annotate secret linkngan-db sealedsecrets.bitnami.com/managed=true
kubectl -n staging delete sealedsecret linkngan-db && kubectl apply -f staging-sealed.yaml
#   Synced=True, ownerReferences: SealedSecret
```
> Gắn annotation rồi chờ là không đủ: log controller ghi `Error updating, giving up` rồi `update suppressed, no changes in spec`.
> Phải tạo lại SealedSecret để controller thử lại. Với namespace `app` của bài 4, mật khẩu trong volume Postgres là mật khẩu cũ:
> seal đúng mật khẩu cũ trước khi chuyển, đừng tạo mật khẩu mới.

### 6. Lỗi thật 3: mất khoá của controller
Giả lập dựng lại cluster: xoá khoá rồi khởi động lại controller. Controller sinh khoá mới (`sealed-secrets-keyxm6gr`), file trong Git không giải được nữa:
```
Synced=False no key could decrypt secret (password)
linkngan-api-…   0/1   CreateContainerConfigError      # pod khởi động lại: secret "linkngan-db" not found
```
Pod đang chạy thì vẫn chạy (đã đọc mật khẩu lúc khởi động), nên lỗi này không lộ ngay. Cách tránh: **sao lưu khoá** ngay sau khi cài, cất ở nơi an toàn ngoài cluster (không phải Git):
```bash
kubectl -n kube-system get secret -l sealedsecrets.bitnami.com/sealed-secrets-key -o yaml > sealed-secrets-key.backup.yaml
# khôi phục:
kubectl apply -f sealed-secrets-key.backup.yaml && kubectl -n kube-system rollout restart deploy/sealed-secrets-controller
```
Sau khi khôi phục: `Synced=True`, 2 pod api lại `Running`. File backup chứa **khoá riêng**: lộ file này là lộ mọi Secret.

### 7. Lỗi thật 4: gitleaks báo nhầm
```
RuleID: generic-api-key   Entropy: 5.93   Line: 9     # password: Ag… trong sealed/linkngan-db.yaml
```
Bản mã trông giống một API key. Job `secrets` của CI sẽ đỏ. [.gitleaks.toml](../../../.gitleaks.toml) giữ mọi luật mặc định,
chỉ bỏ qua `generic-api-key` khi **đồng thời** file nằm trong thư mục `sealed/` và giá trị là bản mã Sealed Secrets (bắt đầu bằng `Ag`, dài hơn 200 ký tự).
Kiểm tra: thư mục `sealed/` sạch, còn một Secret thường đặt vào `sealed/` vẫn bị bắt 3 lỗi.

## Dọn dẹp
```bash
helm -n demo5 uninstall linkngan && kubectl delete ns demo5 staging
kubectl delete -f https://github.com/bitnami/sealed-secrets/releases/download/v0.41.2/controller.yaml
```

## Tiếp theo
Hết chủ đề DevSecOps. Chủ đề kế tiếp: [giám sát trên Kubernetes](../../monitoring), bắt đầu với [kube-prometheus-stack trên k3s](../../monitoring/01-kube-prometheus-stack).
