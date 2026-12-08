# linkngan: app rút gọn link dùng chung cho mọi chủ đề

| Thành phần | Thư mục | Vai trò |
|---|---|---|
| `web` | [web/](web) | `index.html` + `Caddyfile`: trang tạo link, chuyển `/api/...` và `/<mã>` sang api |
| `api` | [api/server.js](api/server.js) | Node 22: `POST /api/links`, `GET /<mã>` (302), `GET /api/links/<mã>/stats`, `/healthz`, `/metrics` |
| `worker` | [api/worker.js](api/worker.js) | cùng image với api; lấy click từ hàng đợi Redis `clicks`, cộng vào Postgres |
| `postgres` | image `postgres:17-alpine` | bảng `links` (api tự tạo khi khởi động) |
| `redis` | image `redis:7-alpine` | cache link (1 giờ) + hàng đợi click |

Biến môi trường của api/worker: `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `REDIS_URL`, `BASE_URL`, `PORT`.

Chạy thử: xem [lessons/docker/11-compose-multi-service](../../lessons/docker/11-compose-multi-service).
