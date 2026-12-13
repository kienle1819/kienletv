# 4. GitOps: CI sửa tag trong repo cấu hình, Argo CD tự đồng bộ

📚 Chủ đề: [CI/CD và GitOps](../) · ▶️ Video: sắp ra

Push một tag `linkngan-vX.Y.Z`, không ai gõ `kubectl`: GitHub Actions build image (amd64 + arm64) lên GHCR,
sửa dòng `tag` trong [`deploy/values.yaml`](deploy/values.yaml), commit vào `main`; Argo CD thấy Git đổi và tự deploy.
CI chỉ cần quyền ghi Git, **không** cần kubeconfig hay quyền vào cluster.
Mọi lệnh và số đo đã chạy thật ngày 13/12/2026: k3s v1.37.3+k3s1 trong Docker (arm64), Argo CD v3.6.6, runner ubuntu-24.04.

| File | Vai trò |
|---|---|
| [`deploy/values.yaml`](deploy/values.yaml) | "Repo cấu hình": image và tag đang chạy. Chỉ CI sửa dòng tag |
| [`linkngan-gitops.yaml`](linkngan-gitops.yaml) | Application 2 source: chart [linkngan](../../kubernetes/07-helm-chart/linkngan) + `$config/…/deploy/values.yaml`; automated, self-heal, prune |
| [`../../../.github/workflows/linkngan-ci.yml`](../../../.github/workflows/linkngan-ci.yml) | Job `build` (QEMU, `platforms: linux/amd64,linux/arm64` khi có tag) và job `deploy` (sửa tag, commit, push) |

Ở đây "repo cấu hình" là một thư mục trong cùng repo cho gọn. Làm thật, nhiều team tách hẳn ra repo riêng;
khi đó job `deploy` cần token/deploy key có quyền ghi repo kia.

## Bạn cần
- Cluster k3s + Argo CD đã cài ([bài 3](../03-argocd)), `argocd login --core`.
- Secret mật khẩu Postgres (tạo tay, **không** nằm trong Git):
  ```bash
  kubectl create namespace linkngan
  kubectl -n linkngan create secret generic linkngan-db --from-literal=password='<mật-khẩu>'
  ```
- Fork repo này nếu muốn tự chạy CI: đổi `kienle1819` trong `deploy/values.yaml` và `linkngan-gitops.yaml` thành tài khoản của bạn.

## Các bước

### 1. Cho Argo CD đọc repo cấu hình
```bash
kubectl apply -f linkngan-gitops.yaml
argocd app get linkngan
```
`ref: config` đặt tên cho source thứ hai; `$config/lessons/cicd/04-gitops/deploy/values.yaml` là file values lấy từ source đó.

### 2. Job deploy trong CI (đã có trong workflow)
```yaml
  deploy:
    needs: build
    if: github.ref_type == 'tag'
    permissions:
      contents: write             # để commit vào main
    concurrency:
      group: linkngan-deploy
    steps:
      - uses: actions/checkout@v7
        with: { ref: main }
      - run: |
          V="${GITHUB_REF_NAME#linkngan-v}"
          V="$V" yq -i '.image.tag = strenv(V)' lessons/cicd/04-gitops/deploy/values.yaml
          git commit -am "deploy: linkngan $V"      # user github-actions[bot]
          git pull --rebase origin main && git push origin HEAD:main   # thử lại 3 lần
```
Commit do `GITHUB_TOKEN` push **không** kích hoạt workflow mới, nên không có vòng lặp CI → commit → CI.

### 3. Phát hành
```bash
git tag -a linkngan-v1.0.2 -m "linkngan 1.0.2" && git push origin linkngan-v1.0.2
```

## Số đo thật (tag linkngan-v1.0.2)
| Mốc | Giờ | |
|---|---|---|
| push tag | 17:21:50 | |
| CI xong, bot commit `c5678f6 deploy: linkngan 1.0.2` | 17:23:19 | 1 phút 29 giây (test 25s, build amd64+arm64 47s, deploy 5s) |
| Argo CD tự sync (log: `comparison expired … expiry: 2m0s`) | 17:26:32 | chờ 3 phút 13 giây |
| api 2/2 Running, `Synced/Healthy`, `/healthz` → `"version":"1.0.2"` | 17:26:47 | 15 giây |

Tổng **4 phút 57 giây**, phần lớn là chờ Argo CD xem lại Git: mặc định 2 phút (`timeout.reconciliation`) cộng độ trễ ngẫu nhiên.
Muốn nhanh hơn: webhook từ GitHub tới Argo CD (cần Argo CD có địa chỉ public), hoặc `argocd app get linkngan --refresh`.

Lịch sử deploy = lịch sử Git: `argocd app history linkngan` cho `0 ac9a9f6`, `1 c5678f6`. Lùi bản = `git revert` commit deploy
(chưa làm trong lab này; lưu ý 1.0.1 không có arm64, lùi về đó trên máy ARM sẽ lại `ErrImagePull`).

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Pod `ErrImagePull`: `no match for platform in manifest: not found` | image chỉ có `linux/amd64`, node là arm64 (`docker buildx imagetools inspect` để xem) | build thêm arm64: `docker/setup-qemu-action` + `platforms: linux/amd64,linux/arm64` |
| Push tag xong, Argo CD vài phút chưa đổi | Argo CD xem lại Git theo chu kỳ (2 phút + jitter) | chờ, `--refresh`, hoặc webhook |
| Job deploy push bị từ chối vì `main` đã có commit mới | có người push cùng lúc | `git pull --rebase` rồi push lại (vòng thử 3 lần trong job) |

## Gỡ
```bash
kubectl -n argocd delete application linkngan   # có finalizer: gỡ luôn tài nguyên của app
kubectl delete namespace linkngan               # PVC + Secret tạo tay
```
