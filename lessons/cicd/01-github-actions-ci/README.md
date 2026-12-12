# 1. GitHub Actions CI: test, cache, build linkngan

📚 Chủ đề: [CI/CD và GitOps](../) · ▶️ Video: sắp ra

Mỗi lần push code của [linkngan](../../../apps/linkngan), GitHub Actions tự chạy test với **Postgres và Redis thật**,
test xanh mới build image Docker. Test đỏ thì build không chạy.
Mọi output trong video là lần chạy thật trên GitHub Actions (ubuntu-24.04) của chính repo này, ngày 12/12/2026.

| File | Vai trò |
|---|---|
| [`linkngan-ci.yml`](linkngan-ci.yml) | bản sao của workflow đang chạy ở [`.github/workflows/linkngan-ci.yml`](../../../.github/workflows/linkngan-ci.yml) |
| [`apps/linkngan/api/test/api.test.js`](../../../apps/linkngan/api/test/api.test.js) | 6 test tích hợp: chạy `server.js` thật, gọi HTTP vào |
| [`apps/linkngan/api/.dockerignore`](../../../apps/linkngan/api/.dockerignore) | không đưa `node_modules`, `test` vào build context |

## Workflow làm gì

```
push (chỉ khi đổi apps/linkngan/**)
 └─ job test   : service postgres + redis (có healthcheck) → setup-node (cache npm) → npm ci → npm test
     └─ job build (needs: test) : buildx → build image, cache layer type=gha, chưa push
```

- **`services` + `--health-cmd`**: runner chờ Postgres và Redis báo `healthy` rồi mới chạy step đầu tiên.
- **`needs: test`**: build chỉ chạy khi test xanh. Test đỏ thì build bị `skipped`.
- **`paths`**: sửa bài khác trong repo không làm chạy CI của linkngan.
- **`concurrency` + `cancel-in-progress`**: push liên tục thì lần cũ bị huỷ, không tốn phút chạy.
- **`push: false`**: bài này chỉ kiểm tra image build được. Đẩy lên GHCR kèm phiên bản là bài 2.

## Chạy thử trên repo của bạn

1. Copy `apps/linkngan` (hoặc app của bạn) và `linkngan-ci.yml` vào `.github/workflows/` của repo.
2. Chạy test ở máy trước:
   ```bash
   docker run -d --name ci-pg -e POSTGRES_USER=linkngan -e POSTGRES_PASSWORD=test -e POSTGRES_DB=linkngan -p 127.0.0.1:15432:5432 postgres:17-alpine
   docker run -d --name ci-redis -p 127.0.0.1:16379:6379 redis:7-alpine
   cd apps/linkngan/api && npm ci
   PGHOST=127.0.0.1 PGPORT=15432 PGPASSWORD=test REDIS_URL=redis://127.0.0.1:16379 npm test
   ```
   **Kiểm tra:** `# pass 6`, `# fail 0`. Dọn: `docker rm -f ci-pg ci-redis`.
3. Push lên GitHub, mở tab **Actions** (hoặc `gh run watch`).
   **Kiểm tra:** `test` và `build` đều xanh.
4. Thử làm hỏng: đổi regex kiểm tra url trong `server.js` thành `/^\w+:\/\/\S+$/`, push lên một nhánh.
   **Kiểm tra:** `test` đỏ với `expected: 400, actual: 201`, `build` là `skipped`. Xoá nhánh sau khi thử.

## Kết quả thật (3 lần chạy)

| Lần | Thay đổi | test | build | Ghi chú |
|---|---|---|---|---|
| 1 | thêm test + workflow | 18 s ✓ | 43 s ✓ | `npm cache is not found`; gửi cache Docker lên mất 14,3 s |
| 2 | thêm test `/metrics`, `.dockerignore` | 21 s ✓ | 18 s ✓ | cache npm hit; mọi layer `CACHED`, gửi cache còn 1,2 s |
| 3 | nhánh có bug regex | 22 s ✗ | skipped | `not ok 3 … expected: 400 actual: 201` |

Hai điều thật mình không ngờ:
- **Cache npm không làm nhanh hơn**: app chỉ có 24 package; lần có cache `npm ci` mất 2 s, lần không có cache 0,8 s.
  Cache npm đáng giá khi dự án có hàng trăm package. Cache layer Docker thì giảm rõ (43 s → 18 s).
- **`WARNING: No output specified with docker-container driver`**: build xong mà không `push` hay `load` thì image chỉ nằm trong build cache.
  Với CI chỉ cần biết "build được" thì không sao; muốn dùng image thì phải đẩy lên registry (bài 2).

## Lỗi hay gặp

| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| Test báo `ECONNREFUSED 127.0.0.1:5432` | service chưa sẵn sàng hoặc thiếu `ports` | thêm `--health-cmd`, `ports: ['5432:5432']` |
| `Dependencies lock file is not found` ở setup-node | `package-lock.json` không nằm ở gốc repo | đặt `cache-dependency-path` đúng đường dẫn |
| `npm ci` báo lock file lệch `package.json` | sửa `package.json` mà quên `npm install` | chạy `npm install`, commit cả `package-lock.json` |
| Workflow không chạy khi push | file đổi nằm ngoài `paths` | thêm đường dẫn vào `paths`, hoặc bấm **Run workflow** nếu có `workflow_dispatch` |
