# 11. Chạy app nhiều tầng bằng Docker Compose: linkngan

▶️ Video: https://youtu.be/483ddXpp7Ko · 📚 Chủ đề: [Docker](../) · 🧩 App: [apps/linkngan](../../../apps/linkngan)

## Mục tiêu
- Chạy 5 service trong một file compose: `web` (Caddy), `api` (Node), `worker`, `postgres`, `redis`.
- Khởi động đúng thứ tự bằng `healthcheck` + `depends_on: condition: service_healthy`.
- Tách mạng: database và Redis không ra Internet, `web` không thấy database.
- Giữ dữ liệu bằng volume, mật khẩu trong `.env`, giới hạn RAM và log cho mọi service (bài 10).

## Bạn cần
- Docker và Docker Compose v2 (đã thử trên Docker 29).
- Cổng `8080` còn trống trên máy.

## Kiến trúc
```
trình duyệt → web (Caddy :8080) ──/──────────→ index.html
                     └──/api/..., /<mã>──→ api ──→ postgres (bảng links)
                                              └──→ redis (cache link + hàng đợi "clicks")
                                     worker ←── redis: lấy click, cộng vào postgres
mạng frontend: web, api       mạng backend (internal): api, worker, postgres, redis
```

## Các bước

### 1. Tạo `.env` và chạy
```bash
cp .env.example .env          # đổi POSTGRES_PASSWORD
docker compose up -d --build --wait
docker compose ps
```
**Kiểm tra:** `api`, `postgres`, `redis` ở trạng thái `healthy`; `web` và `worker` là `Up`.
`--wait` chỉ trả về khi mọi service đã sẵn sàng.

### 2. Dùng thử
```bash
curl -s -X POST localhost:8080/api/links -H 'content-type: application/json' \
  -d '{"url":"https://techcoban.com/hoc/docker/"}'
# {"code":"QlVMYF","short":"http://localhost:8080/QlVMYF",...}
curl -sI localhost:8080/QlVMYF | head -2          # 302 + location
curl -s localhost:8080/api/links/QlVMYF/stats     # clicks tăng
```
Hoặc mở http://localhost:8080 trong trình duyệt.
**Kiểm tra:** `stats` trả `"clicks": 1` sau một lần mở link.

### 3. Thứ tự khởi động
Xem [`compose.yaml`](compose.yaml): `api` và `worker` chờ `postgres` và `redis` **healthy**; `web` chờ `api` healthy.
```bash
docker compose down && docker compose up -d --wait
docker compose logs api | head -3
```
**Kiểm tra:** log `api` không có lỗi `ECONNREFUSED`: lúc `api` chạy, database đã nhận kết nối.
`depends_on` không có `condition` chỉ chờ container **chạy**, không chờ database **sẵn sàng**.

### 4. Hàng đợi: tắt worker không mất click
```bash
docker compose stop worker
for i in 1 2 3 4 5; do curl -s -o /dev/null localhost:8080/QlVMYF; done
docker compose exec redis redis-cli llen clicks     # 5 click đang chờ
docker compose start worker
docker compose exec redis redis-cli llen clicks     # 0
curl -s localhost:8080/api/links/QlVMYF/stats       # clicks đã cộng đủ
```
**Kiểm tra:** `llen` từ `5` về `0`, `clicks` tăng thêm 5.

### 5. Mạng tách biệt
```bash
docker compose exec worker wget -qO- -T 3 https://example.com || echo "worker không ra Internet"
docker compose exec web wget -qO- -T 3 http://postgres:5432  || echo "web không thấy postgres"
```
**Kiểm tra:** cả hai lệnh in dòng `echo`. Chỉ `web` mở cổng ra máy (`127.0.0.1:8080`); postgres và redis không có `ports`.

### 6. Dữ liệu còn sau khi tạo lại
```bash
docker compose down            # KHÔNG thêm -v
docker compose up -d --wait
curl -s localhost:8080/api/links/QlVMYF/stats
```
**Kiểm tra:** link và số click vẫn còn (volume `pgdata`, `redisdata`).

### 7. Tài nguyên
```bash
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'
```
**Kiểm tra:** mỗi container có LIMIT riêng (64–256 MiB), tổng giới hạn khoảng 640 MiB, vừa VPS 1–2 GB.

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| `required variable POSTGRES_PASSWORD is missing` | chưa có `.env` | `cp .env.example .env` |
| `api` khởi động lỗi `ECONNREFUSED 5432` | `depends_on` thiếu `condition: service_healthy` | thêm healthcheck cho postgres và condition |
| `password authentication failed` sau khi đổi mật khẩu | postgres chỉ đặt mật khẩu **lần đầu** tạo volume | đổi bằng `ALTER USER`, hoặc xoá volume nếu là dữ liệu thử |
| `502` ở mọi link ngắn | `api` đang dừng hoặc unhealthy | `docker compose ps`, `docker compose logs api` |
| cổng 8080 bận | app khác đang dùng | đổi `127.0.0.1:8080:80` thành cổng khác và `BASE_URL` |

## Dọn dẹp
```bash
docker compose down -v      # -v xoá luôn volume dữ liệu
```
