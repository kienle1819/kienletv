# 2. Phát hành phiên bản: semver, GitHub Release, đẩy image lên GHCR

📚 Chủ đề: [CI/CD và GitOps](../) · ▶️ Video: sắp ra

Push một git tag `linkngan-vX.Y.Z` là GitHub Actions test, build, **đẩy image lên GHCR** với tag phiên bản và **tạo GitHub Release**.
Mọi output dưới đây là lần chạy thật trên GitHub Actions (ubuntu-24.04) của chính repo này, ngày 12/12/2026,
và lệnh `docker pull`/`curl` thật trên Mac Apple Silicon.

| File | Vai trò |
|---|---|
| [`linkngan-ci.yml`](linkngan-ci.yml) | bản sao của workflow đang chạy ở [`.github/workflows/linkngan-ci.yml`](../../../.github/workflows/linkngan-ci.yml) |
| [`apps/linkngan/api/Dockerfile`](../../../apps/linkngan/api/Dockerfile) | `ARG APP_VERSION` → `ENV APP_VERSION`, đặt sau `npm ci` để không phá cache |
| [`apps/linkngan/api/server.js`](../../../apps/linkngan/api/server.js) | `/healthz` trả `{"ok":true,"version":"…"}` |

## Semver trong 3 dòng

`MAJOR.MINOR.PATCH`, ví dụ `1.4.2`:
- **PATCH** (`1.4.3`): sửa lỗi, không đổi cách dùng.
- **MINOR** (`1.5.0`): thêm tính năng, code cũ vẫn chạy.
- **MAJOR** (`2.0.0`): phá tương thích, người nâng cấp phải sửa theo.

## Workflow thêm gì so với bài 1

```
push nhánh  → test → build (không đẩy)
push tag linkngan-v1.0.1
            → test → build + đẩy ghcr.io/<user>/linkngan-api:{1.0.1, 1.0, sha-xxxxxxx, latest}
                   → release: gh release create --generate-notes
```

- **`tags: ['linkngan-v*.*.*']`** trong `on.push`. Repo có nhiều app nên tag có tiền tố. `paths` **không áp dụng cho tag**: push tag là chạy.
- **`docker/metadata-action`**: hai dòng `type=match` lấy `1.0.1` và `1.0` từ tên tag, `type=sha` thêm tag theo commit.
  `latest` được thêm tự động (`flavor: latest=auto`) khi có `type=match`.
- **Đăng nhập GHCR bằng `GITHUB_TOKEN`**, không cần tạo token: chỉ cần `permissions: packages: write` ở job build.
  Bước login và `push` chỉ bật khi `github.ref_type == 'tag'`.
- **`build-args: APP_VERSION=${{ steps.meta.outputs.version }}`**: image mang số phiên bản của nó.
- **Job `release`** (`contents: write`): `gh release create` có sẵn trên runner; `--generate-notes` tự liệt kê thay đổi từ bản trước.

## Làm theo

1. Sửa `IMAGE`/`images:` nếu repo của bạn khác tên; tên image trên GHCR phải **viết thường**.
2. Push code lên nhánh chính. **Kiểm tra:** `test` và `build` xanh, `release` bị bỏ qua, log build chỉ có tag `sha-…`.
3. Phát hành:
   ```bash
   git tag -a linkngan-v1.0.0 -m "linkngan 1.0.0"
   git push origin linkngan-v1.0.0
   gh run watch
   ```
   **Kiểm tra:** 3 job xanh; tab **Releases** có `linkngan 1.0.0`; tab **Packages** có `linkngan-api`.
4. Kéo về và kiểm tra:
   ```bash
   docker pull ghcr.io/<user>/linkngan-api:1.0.0
   docker image inspect ghcr.io/<user>/linkngan-api:1.0.0 --format '{{.Config.Env}}'   # có APP_VERSION=1.0.0
   ```
5. Sửa một lỗi, push, rồi tag `linkngan-v1.0.1`. So digest:
   ```bash
   for t in 1.0.0 1.0.1 1.0 latest; do
     echo "$t $(docker buildx imagetools inspect ghcr.io/<user>/linkngan-api:$t --format '{{json .Manifest.Digest}}')"
   done
   ```
   **Kiểm tra:** `1.0.0` giữ digest cũ; `1.0.1`, `1.0`, `latest` cùng digest mới.

## Kết quả thật

| Lần | Thay đổi | test | build | release | Tag image |
|---|---|---|---|---|---|
| 1 | push `dd72fb7` lên main | 21 s ✓ | 35 s ✓ | bỏ qua | `sha-dd72fb7` (không đẩy) |
| 2 | tag `linkngan-v1.0.0` | 17 s ✓ | 30 s ✓ | 3 s ✓ | `1.0.0`, `1.0`, `sha-dd72fb7`, `latest` → `sha256:087ea14…` |
| 3 | bản vá `96817c9` + tag `linkngan-v1.0.1` | 18 s ✓ (7/7) | 32 s ✓ | 3 s ✓ | `1.0.1`, `1.0`, `sha-96817c9`, `latest` → `sha256:8bf6822…` |

Chạy hai bản cạnh nhau, cùng một yêu cầu có dấu cách thừa:

```
$ curl localhost:8100/healthz
{"ok":true,"version":"1.0.0"}
$ curl -X POST localhost:8100/api/links -d '{"url":"  https://kubernetes.io  "}'
{"error":"url phải bắt đầu bằng http:// hoặc https://"}  → HTTP 400
$ curl localhost:8110/healthz
{"ok":true,"version":"1.0.1"}
$ curl -X POST localhost:8110/api/links -d '{"url":"  https://kubernetes.io  "}'
{"code":"rk8_01","short":"http://localhost:8080/rk8_01","url":"https://kubernetes.io"}  → HTTP 201
```

Những điều thật mình không đoán trước:
- **Package công khai ngay**: mình tưởng `docker pull` khi chưa đăng nhập sẽ bị từ chối, nhưng repo lab công khai nên package cũng công khai.
  Repo riêng tư thì phải `docker login ghcr.io` (token có quyền `read:packages`) hoặc đổi visibility của package.
- **`has no linux/arm64 image; using linux/amd64 through Rosetta`**: workflow chỉ build amd64. Mac M-series và VPS ARM chạy qua giả lập.
  Cần bản ARM thì thêm `docker/setup-qemu-action` và `platforms: linux/amd64,linux/arm64` cho build-push-action (build lâu hơn).
- **Build ở tag gần như không build gì**: mọi layer `CACHED`, vì cùng commit vừa build trên main (cache `type=gha`).

## Dùng tag nào?

| Tag | Dùng cho | Vì sao |
|---|---|---|
| `1.0.1` hoặc `@sha256:…` | production | không bao giờ đổi; rollback = đổi một con số |
| `1.0` | staging | tự nhận bản vá, không nhảy tính năng |
| `latest` | chạy thử trên máy | trượt theo bản mới nhất; đừng để trong file deploy |

## Lỗi hay gặp

| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| `denied: permission_denied: write_package` | job thiếu quyền ghi package | `permissions: packages: write` ở job build |
| `repository name must be lowercase` | tên user/org có chữ hoa trong tên image | viết thường tên image |
| `gh release create` báo `HTTP 403: Resource not accessible by integration` | job release chỉ có quyền đọc | `permissions: contents: write` |
| Push tag mà workflow không chạy | `on.push` chỉ có `branches` | thêm `tags: ['linkngan-v*.*.*']` |
| `docker pull` báo `unauthorized` / `denied` | package riêng tư | `docker login ghcr.io` hoặc đổi visibility của package |
