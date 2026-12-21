# Load Balancer vs API Gateway: lab thật với NGINX và Kong

Video: Load Balancer vs API Gateway (KIEN LE TECH).

Mọi lệnh và kết quả đã chạy thật ngày 21/12/2026 trên Docker Desktop: nginx 1.31.11 (`nginx:alpine`),
Kong Gateway 3.16.0.5 (`kong/kong-gateway:3.16`, chạy không cần license, DB-less), app [linkngan](../../../apps/linkngan) `linkngan-api:1.2`.

## Một câu cho mỗi thứ

- **Load balancer** chia request cho nhiều bản của cùng một app và bỏ qua bản đã chết. Nó không quan tâm ai gọi, gọi gì.
- **API gateway** là cửa vào của API: kiểm tra ai gọi (API key, JWT), giới hạn tốc độ, chỉ mở những đường dẫn đã khai báo, rồi mới chuyển tiếp.
- Hai thứ chồng lên nhau một phần (gateway cũng chia tải được), và thường đứng cùng nhau: load balancer → nhiều node gateway → các service.

## Cấu trúc lab

```
client ─► lb (nginx :8080) ──────────────► api1, api2, api3      phần A: load balancer
client ─► kong1 (:8000) ─────────────────► api1, api2, api3      phần B: API gateway
client ─► edge (nginx :8090) ─► kong1, kong2 ─► api1, api2, api3 phần C: kết hợp
```

```bash
cp .env.example .env          # đổi POSTGRES_PASSWORD
docker compose up -d          # api2, api3 đợi api1 khoẻ (api1 chạy migrate trước)
```

Các file: [compose.yaml](compose.yaml), [nginx/lb.conf](nginx/lb.conf), [nginx/edge.conf](nginx/edge.conf), [kong/kong.yml](kong/kong.yml).
Các file trong repo là bản **đã sửa**; README ghi lại cả bản lỗi trước đó.

## A. Load balancer (nginx)

### A1. Round-robin không chia đều
Bản đầu của `lb.conf` chỉ có 3 dòng `server`. 9 request vào `/healthz`: api1 4 lần, api2 3, api3 2.
nginx chạy 2 worker, mỗi worker giữ vòng round-robin riêng. Thêm `zone api 64k;` vào `upstream` để các worker dùng chung trạng thái: 3/3/3.

### A2. Load balancer cho qua mọi thứ
```
POST /api/links không key         → 201 Created
20 POST liên tục                  → 20 × 201
GET /metrics, /healthz, /stats    → 200
```
Load balancer không kiểm tra ai gọi, không giới hạn, không giấu đường dẫn nội bộ.

### A3. Lỗi thật: một bản api chết làm khách chờ 38 giây
`docker compose stop api2`, rồi 9 request (cấu hình mặc định):
```
200 X-Upstream: 172.18.0.5:3000, 172.18.0.6:3000  time=38.578299s
200 X-Upstream: 172.18.0.5:3000, 172.18.0.6:3000  time=3.065048s
connect() failed (113: Host is unreachable) ... upstream server temporarily disabled
```
Mọi request vẫn trả 200 (nginx thử bản khác), nhưng có khách chờ 38,6 giây. Sau `fail_timeout` mặc định 10 giây, nginx thử lại api2: lại một khách chờ 3 giây, cứ thế lặp.
nginx bản miễn phí chỉ kiểm tra **bị động**: phải có request thật bị lỗi mới biết server chết. Health check chủ động (`health_check`) chỉ có trong NGINX Plus.

Sửa trong [nginx/lb.conf](nginx/lb.conf):
```nginx
upstream api {
    zone api 64k;
    server api1:3000 max_fails=1 fail_timeout=30s;
    ...
}
location / {
    proxy_connect_timeout 1s;     # mặc định 60s
```
Sau khi sửa: tắt api2 thì chỉ **1** request chậm 1,0 giây, 25 request sau đó không cái nào chậm hơn 0,5 giây.

### A4. Lỗi thật: reload nginx khi một backend đang tắt
```
nginx: [emerg] host not found in upstream "api2:3000"
```
Container đã dừng thì không còn tên DNS. Reload thất bại (nginx giữ cấu hình cũ). Restart hẳn: `lb Exited (1)`, `GET :8080/healthz` → 000, một bản app chết kéo sập cả load balancer. Sửa cấu hình khi mọi backend đang chạy, hoặc dùng `resolver` + `server ... resolve` (nginx 1.27.3+).

## B. API gateway (Kong DB-less)

### B1. Lỗi thật: Kong 3.16 trả 426 cho mọi request
```
HTTP/1.1 426
{"message":"Please use HTTPS protocol"}
```
Từ Kong 3.14, route mới mặc định `protocols: [https]` (trước đó `http, https`). Lab kết thúc TLS ở lớp trước gateway nên khai báo rõ `protocols: ["http", "https"]` cho từng route.

### B2. Key, giới hạn, đường dẫn
```
POST /api/links không key   → 401 {"message":"No API key found in request"}
POST /api/links key sai     → 401 {"message":"Unauthorized"}
POST /api/links key đúng    → 201, RateLimit-Limit: 5, RateLimit-Remaining: 4
7 POST trong 1 phút         → 5 × 201, rồi 429 {"message":"API rate limit exceeded"}
GET /lInFhV (không key)     → 302 (route chuyển hướng là công khai)
GET /api/links/lInFhV/stats → 404 {"message":"no Route matched with those values"}
```

### B2b. key-auth chạy trước rate-limiting
10 POST không key → 10 × 401; ngay sau đó 1 POST có key → 201, `RateLimit-Remaining: 4`. Request bị chặn ở bước xác thực không bị tính vào giới hạn.

### B3. Lỗi thật: regex route làm lộ /metrics
Route chuyển hướng bản đầu: `paths: ['~/[A-Za-z0-9_-]+$']`. Qua gateway: `/metrics` → **200** (toàn bộ số liệu của app), `/healthz` → 200.
"metrics" cũng khớp mẫu mã link. Mã linkngan luôn dài 6 ký tự, sửa thành `~/[A-Za-z0-9_-]{6}$`: `/metrics` → 404, `/healthz` → 404, `/lInFhV` → 302.

### B4. Gateway cũng chia tải
`upstreams` trong `kong.yml` có 3 target. 30 request chuyển hướng qua Kong: mỗi bản api 10.

## C. Load balancer trước 2 node gateway

### C1. Lỗi thật: giới hạn 5 lần/phút nhưng 10 lần lọt qua
`rate-limiting` với `policy: local`, 12 POST có key qua `edge :8090`: **10/12** thành công. Mỗi node Kong đếm riêng: 2 node = 10 lần/phút.
Sửa: `policy: redis` (Redis dùng chung): **5/12** thành công, khoá đếm nằm trong Redis (`ratelimit:...:minute`).

### C1b. Redis chết: giới hạn biến mất
`docker compose stop redis`, 8 POST có key qua `edge :8090`: **8 × 201**, không còn header RateLimit. Log Kong: `[rate-limiting] failed to connect to Redis`.
Mặc định Kong cho qua để gateway không sập theo Redis: trong lúc Redis chết, không có giới hạn.
App linkngan cũng dùng chính Redis đó: `GET :8090/lInFhV` treo đến khi curl bỏ cuộc sau 20 giây. Gateway và app dùng chung một Redis thì một chỗ hỏng kéo cả hai.

### C2. Health check chủ động của Kong
Không có health check, tắt api2: request đầu chờ 38,7 giây, rồi cứ mỗi request thứ hai lại chờ 3 giây (Kong không tự loại target).
Bật `healthchecks.active` (gọi `/healthz` mỗi 2 giây, timeout 1 giây): tắt api2, đợi 5 giây, 9 request không request nào chậm; log `unhealthy TIMEOUT increment (1/1) for 'api2(172.18.0.5:3000)'`.
Bật lại api2: 6 giây sau, 30 request chia 10/10/10, api2 tự quay lại.

## D. Thêm gateway chậm bao nhiêu
300 `GET /lInFhV` mỗi đường (302, cùng máy):
```
NGINX :8080          trung vị 2.76 ms · p95 5.04 ms
Kong :8000           trung vị 3.06 ms · p95 5.28 ms
edge → Kong :8090    trung vị 3.16 ms · p95 6.35 ms
```
Một request qua đủ 3 lớp: `Server: nginx/1.31.11`, `Via: 1.1 kong/3.16.0.5-enterprise-edition`, `X-Kong-Proxy-Latency: 1`, `X-Kong-Upstream-Latency: 1`.
Admin API của Kong bản miễn phí không có mật khẩu: lab tắt hẳn bằng `KONG_ADMIN_LISTEN: "off"` (DB-less, cấu hình nằm trong file).

## Kiểm tra
```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:8000/api/links -H 'content-type: application/json' -d '{"url":"https://example.com"}'   # 401
curl -s -o /dev/null -w '%{http_code}\n' localhost:8000/metrics      # 404
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/metrics      # 200: load balancer không chặn gì
```

## Dọn dẹp
```bash
docker compose down -v
```

## Ghi chú
- `key-lab-linkngan` trong `kong.yml` là key của lab. Dùng thật thì không để key trong file commit; dùng decK + secret, hoặc JWT.
- Trên Kubernetes, Service (kube-proxy) và Ingress Controller làm phần load balancer; Kong cũng có Kong Ingress Controller.
