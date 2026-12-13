# 5. Staging và production bằng Kustomize

📚 Chủ đề: [CI/CD và GitOps](../) · ▶️ Video: sắp ra

Một bộ manifest linkngan (`base/`), hai môi trường (`overlays/staging`, `overlays/production`), mỗi môi trường chỉ ghi phần khác:
namespace, số replicas, `BASE_URL`, giới hạn CPU/RAM, tag image. Push tag `linkngan-vX.Y.Z` thì CI tự nâng **staging**;
**production** chỉ lên bản mới khi có người commit sửa tag trong overlay production (bước duyệt).
Mọi lệnh và số đo đã chạy thật ngày 13/12/2026: k3s v1.37.3+k3s1 trong Docker (arm64), Argo CD v3.6.6, kustomize v5.0.4 (trong kubectl).

```
05-kustomize/
  base/                      # phần chung: api, worker, Service, Postgres, Redis, ConfigMap
    kustomization.yaml
    api.yaml  postgres.yaml  redis.yaml
  overlays/
    staging/kustomization.yaml       # 1 api, BASE_URL staging, tag do CI sửa
    production/kustomization.yaml    # 3 api, BASE_URL thật, tag do người sửa
    production/api-resources.yaml    # patch: requests/limits cho api
  linkngan-envs.yaml         # 2 Application Argo CD, mỗi cái trỏ một overlay
```

## Bạn cần
- Cluster k3s + Argo CD ([bài 3](../03-argocd)), `argocd login --core`.
- Mỗi môi trường một namespace và một Secret mật khẩu Postgres (tạo tay, **không** nằm trong Git):
  ```bash
  for e in staging production; do
    kubectl create namespace linkngan-$e
    kubectl -n linkngan-$e create secret generic linkngan-db --from-literal=password="$(openssl rand -hex 12)"
  done
  ```

## Các bước

### 1. Xem trước hai môi trường khác nhau chỗ nào
```bash
kubectl kustomize overlays/staging > staging.yaml
kubectl kustomize overlays/production > production.yaml
diff staging.yaml production.yaml
```
Khác đúng các chỗ overlay ghi: namespace, `replicas: 1` / `3`, `BASE_URL`, khối `resources` của api, và tên ConfigMap
(`linkngan-config-5c26g2649d` / `linkngan-config-9t5db999m6`: Kustomize thêm hash của nội dung vào tên).

### 2. Chạy thử không cần Argo CD
```bash
kubectl apply -k overlays/staging
kubectl apply -k overlays/production
```
Cả hai môi trường lên trong 39 giây. Tạo link ở mỗi bên: staging trả `https://staging.linkngan.example/G8w_Sq`,
production trả `https://linkngan.example/JRWyjL`.

Đổi `BASE_URL` của staging rồi `apply -k` lại: ConfigMap mới có tên mới (`linkngan-config-dm476b6t44`), Deployment trỏ sang tên mới
nên api và worker **tự rollout** (2 giây). Production không bị động tới. ConfigMap cũ vẫn nằm lại, vì `kubectl apply` không xoá;
Argo CD với `prune: true` thì xoá.

### 3. Giao cho Argo CD
```bash
kubectl apply -f linkngan-envs.yaml
argocd app list
```
Argo CD thấy `kustomization.yaml` trong thư mục là tự chạy kustomize build. Hai Application `Synced/Healthy` sau 28 giây.

### 4. CI nâng staging, người nâng production
Job `deploy` trong [workflow](../../../.github/workflows/linkngan-ci.yml) thêm một dòng:
```bash
V="$V" yq -i '(.images[] | select(.name == "linkngan-api")).newTag = strenv(V)' "$STAGING"
```
Lên production = sửa `newTag` trong `overlays/production/kustomization.yaml` và commit. Lịch sử duyệt nằm trong `git log`.

## Số đo thật (tag linkngan-v1.0.3)
| Mốc | Giờ | |
|---|---|---|
| push tag | 19:04:24 | |
| CI xong, bot commit `0cbc626 deploy: linkngan 1.0.3` | 19:05:51 | 1 phút 27 giây (test 24s, build 49s, release 8s, deploy 7s) |
| Argo CD sync staging tới `0cbc626` | 19:07:59 | `Synced/Healthy`… nhưng image **vẫn 1.0.2** (lỗi bên dưới) |
| sửa base, push `9f407b9` | 19:13:49 | |
| staging chạy 1.0.3, `Healthy` | 19:15:33 | Argo CD thấy commit sau 1 phút 37, rollout 7 giây |
| commit duyệt `7525baa promote: linkngan 1.0.3 lên production` | 19:15:39 | |
| production 3 pod 1.0.3, `Healthy` | 19:19:38 | Argo CD thấy commit sau 3 phút 45, rollout 14 giây |

`argocd app history`: staging `1c6d585` → `9f407b9`, production `1c6d585` → `7525baa`. Mỗi lần deploy đúng một commit.

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Overlay đã `newTag: "1.0.3"`, Argo CD `Synced`, nhưng pod vẫn chạy 1.0.2; `kubectl kustomize` không báo lỗi gì | base cũng có `images:` và đã đổi `linkngan-api` thành `ghcr.io/…:1.0.2`; overlay tìm `name: linkngan-api` thì không còn ảnh nào khớp, nên bỏ qua | chỉ ghi `images:` ở overlay (hoặc overlay dùng `name: ghcr.io/kienle1819/linkngan-api`). Kiểm tra bằng `kubectl kustomize overlays/staging \| grep image:` |
| Sửa ConfigMap mà pod không nhận | ConfigMap viết tay, tên không đổi nên Deployment không đổi | dùng `configMapGenerator`: nội dung đổi → tên đổi → rollout |
| ConfigMap `linkngan-config-xxxx` cũ chất đống | `kubectl apply` không xoá thứ đã bỏ khỏi file | Argo CD `prune: true`, hoặc `kubectl apply --prune` |
| Push xong vài phút chưa thấy đổi | Argo CD xem lại Git theo chu kỳ (2 phút + ngẫu nhiên) | chờ, `argocd app get <app> --refresh`, hoặc webhook |
