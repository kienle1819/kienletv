# 3. Logs, Metrics, Traces là gì: 2 sự cố thật, 3 cách nhìn

📚 Chủ đề: [Giám sát](../) · ▶️ Video: sắp ra

Khi hệ thống có chuyện, bạn cần trả lời 3 câu hỏi:

| Câu hỏi | Dữ liệu | Hình dung |
|---|---|---|
| Có chuyện không? Nặng cỡ nào? | **Metrics**: con số theo thời gian (request/giây, p95, `up`) | đồng hồ trên xe |
| Chuyện gì đã xảy ra? | **Logs**: từng dòng sự kiện, có chữ | nhật ký |
| Chậm hay hỏng ở bước nào? | **Traces**: hành trình một request qua từng bước (span) | tra cứu hành trình đơn hàng |

Lab này chạy [linkngan](../../../apps/linkngan) (image `linkngan-api:1.2`), gắn **OpenTelemetry tự động, không sửa code**,
rồi gây 2 sự cố thật để xem mỗi loại dữ liệu thấy gì và **không** thấy gì.
Mọi lệnh và kết quả đã chạy thật ngày 22/12/2026: Docker Compose, Node 22.24, `@opentelemetry/auto-instrumentations-node` 0.85.0,
Jaeger 2.23.0, Prometheus 3.17.0, Postgres 17, Redis 7.

```
03-logs-metrics-traces/
  compose.yaml       postgres, redis, api (+OpenTelemetry), jaeger (traces), prometheus (metrics)
  Dockerfile.otel    linkngan-api:1.2 + npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node
  prometheus.yml     lấy api:3000/metrics mỗi 5 giây
  Dockerfile.fix     bản vá 2 lỗi tìm thấy trong bài (chạy qua compose.fix.yaml)
```

## Chạy lab
```bash
cp .env.example .env            # đổi mật khẩu
docker compose up -d --build
# Jaeger:     http://localhost:16686   Prometheus: http://localhost:9090   app: http://localhost:3000
```
Gắn OpenTelemetry chỉ bằng biến môi trường ([compose.yaml](compose.yaml)):
```yaml
NODE_OPTIONS: --require @opentelemetry/auto-instrumentations-node/register
OTEL_SERVICE_NAME: linkngan-api
OTEL_TRACES_EXPORTER: otlp
OTEL_EXPORTER_OTLP_ENDPOINT: http://jaeger:4318
OTEL_METRICS_EXPORTER: none     # metrics đã có /metrics cho Prometheus
OTEL_LOGS_EXPORTER: none
OTEL_NODE_RESOURCE_DETECTORS: env,host,os,process
```

### Lỗi thật 1: cảnh báo lúc khởi động
Không có dòng `OTEL_NODE_RESOURCE_DETECTORS`, log app có ngay:
```
(node:1) MetadataLookupWarning: received unexpected error = All promises were rejected code = ETIMEDOUT, ENOTFOUND
```
Mặc định OpenTelemetry dò xem app có chạy trên cloud không (GCP, AWS...) bằng cách gọi địa chỉ metadata của cloud. Chạy local thì không có, nên timeout.
Chỉ bật các bộ dò cần thiết: `env,host,os,process`. Cảnh báo hết.

## Một trace bình thường
Tạo 1 link rồi mở nó. Trace trong Jaeger (đây là output thật, in dạng cây từ API `/api/v3/traces`):
```
POST                               +     0.0 ms       13.0 ms
  pg-pool.connect                  +     1.0 ms        0.4 ms
  pg.query:INSERT linkngan         +     2.0 ms        9.3 ms

GET /cjE96Z (link đã có trong cache)
GET                                +     0.0 ms        7.6 ms
  redis-GET                        +     2.0 ms        2.4 ms
  redis-LPUSH                      +     5.0 ms        0.9 ms
```
Không viết dòng code nào: OpenTelemetry tự bọc thư viện `http`, `pg`, `redis` để ghi lại từng bước (span).
Mở link đã có trong cache chỉ chạm Redis, không chạm Postgres.

Tải nền cho 2 sự cố: mỗi 0,5 giây 1 POST tạo link + 1 GET mở link. Mốc bình thường: p95 khoảng 14 ms cho cả hai route.

## Sự cố 1: tạo link chậm 20 giây
Một phiên psql chạy migration mà chưa commit, giữ khoá bảng `links` 20 giây:
```sql
BEGIN; ALTER TABLE links ADD COLUMN ghi_chu text; SELECT pg_sleep(20); ROLLBACK;
```
**Khách thấy** (22 giây, đo bằng curl): POST 45 request, chậm nhất **19,9 s**, trung vị 8,5 s. GET 45 request, chậm nhất 0,024 s: mở link không bị ảnh hưởng.

**Metrics** (Prometheus), p95 trong 1 phút:
```promql
histogram_quantile(0.95, sum by (le, route) (rate(linkngan_http_request_duration_seconds_bucket[1m])))
#   /api/links 2.5      /:code 0.009
```
Metrics trả lời được "có chuyện, ở route `/api/links`". Nhưng:

### Lỗi thật 2: p95 báo 2,5 s trong khi khách chờ 19,9 s
Bucket lớn nhất của histogram ở [bài 2](../02-app-metrics) là `2.5`. Request chậm hơn chỉ rơi vào `+Inf`, và `histogram_quantile`
không thể ước lượng vượt bucket hữu hạn lớn nhất. Sửa: thêm bucket cho mức chậm bạn muốn thấy, ví dụ `..., 2.5, 5, 10, 30`.
Chạy lại đúng sự cố trên bản vá: p95 `/api/links` = **24,4 s** (thực tế chậm nhất 19,6 s; Prometheus nội suy trong bucket 10–30 nên hơi cao, nhưng đúng tầm).

**Logs** (`docker compose logs api`) trong lúc sự cố: **không có dòng nào**. Chậm không phải lỗi, app không ghi gì.

### Lỗi thật 3: logs im lặng khi app chậm
**Traces** chỉ ra chỗ chậm. Trace POST chậm nhất:
```
POST                               +     0.0 ms    19895.6 ms
  pg-pool.connect                  +     2.0 ms        0.2 ms
  pg.query:INSERT linkngan         +     2.0 ms    19893.4 ms
```
Và 37 trace POST trên 1 giây chia làm 2 kiểu: **5** trace chậm ở `pg.query:INSERT` (đang chờ khoá), **32** trace chậm ở
`pg-pool.connect` (chờ lấy kết nối, vì pool chỉ có `max: 5` kết nối và cả 5 đang kẹt). Một trace ví dụ kiểu thứ hai:
```
POST                               +     0.0 ms     5455.4 ms
  pg-pool.connect                  +     5.0 ms     5431.4 ms
  pg.query:INSERT linkngan         +  5436.0 ms       18.7 ms
```
Trace nói "kẹt ở Postgres", Postgres nói ai giữ khoá:
```sql
SELECT pid, state, wait_event_type AS wait, left(query,45) AS query, pg_blocking_pids(pid) AS blocked_by FROM pg_stat_activity WHERE datname='linkngan';
--  170 | active | Timeout | BEGIN; ALTER TABLE links ADD COLUMN ghi_chu t | {}
--  123 | active | Lock    | INSERT INTO links (code, url) VALUES ($1, $2) | {170}
--  ... 4 INSERT nữa, cùng bị pid 170 chặn
```

## Sự cố 2: Postgres tắt 15 giây
```bash
docker compose stop postgres; sleep 15; docker compose start postgres
```
**Khách thấy**: 33/37 POST và **33/37 GET** trả `000` (không kết nối được). Kể cả mở link đã có trong cache Redis.

**Metrics**: `up{job="linkngan"}` từ 1 xuống 0 trong khoảng 20 giây. Biết app chết, không biết vì sao.

**Traces**: không có gì. App chết thì không gửi được trace.

**Logs** trả lời vì sao:
```
node:events:497
      throw er; // Unhandled 'error' event
error: terminating connection due to administrator command
Emitted 'error' event on BoundPool instance at:
```
Sau đó app khởi động lại **7 lần** (`docker inspect` RestartCount=7), lần nào cũng chết ở bước migrate với `Error: getaddrinfo ENOTFOUND postgres`.

### Lỗi thật 4: pool Postgres không có handler 'error'
Postgres tắt thì các kết nối đang rảnh trong pool báo lỗi. `pg.Pool` phát sự kiện `error`; không ai nghe thì Node làm sập cả tiến trình.
Client Redis trong [db.js](../../../apps/linkngan/api/db.js) đã có `client.on('error', ...)`, pool Postgres thì chưa. Sửa 1 dòng:
```js
pool.on('error', (e) => console.error('pg pool:', e.message)); // không để lỗi kết nối rảnh làm sập app
```
Chạy lại trên bản vá (`docker compose -f compose.yaml -f compose.fix.yaml up -d --build api`):
- GET mở link: **37/37 302**, không request nào lỗi.
- POST: 30 request trả `500` ngay (chậm nhất 0,039 s) thay vì treo; app khởi động lại 0 lần.
- Logs: 30 dòng `Error: getaddrinfo ENOTFOUND postgres` + 1 dòng `pg pool: terminating connection...`.
- Traces: 30 trace POST có span lỗi, chỉ rõ bước hỏng:
```
POST                             +    0.0 ms      3.5 ms  ✗   status=500
  dns.lookup                       +    1.0 ms      1.9 ms  ✗ getaddrinfo ENOTFOUND postgres
  tcp.connect                      +    1.0 ms      2.1 ms  ✗ getaddrinfo ENOTFOUND postgres
  pg.connect                       +    1.0 ms      2.3 ms  ✗ getaddrinfo ENOTFOUND postgres
  pg-pool.connect                  +    1.0 ms      2.5 ms  ✗ getaddrinfo ENOTFOUND postgres
```

## Tóm tắt
| | Sự cố 1: chậm | Sự cố 2: Postgres tắt |
|---|---|---|
| Metrics | p95 tăng ở `/api/links` (cần bucket đủ lớn) | `up` = 0 |
| Logs | im lặng | nói vì sao app sập |
| Traces | chỉ đúng bước chậm: chờ khoá hay chờ pool | không có (app chết); sau bản vá chỉ đúng bước lỗi |

Thứ tự hay dùng: **metrics** báo có chuyện → **traces** khoanh vùng bước → **logs** cho chi tiết lỗi.

## Kiểm tra
```bash
curl -s localhost:16686/api/v3/services                 # {"services":["linkngan-api","jaeger"]}
curl -s localhost:9090/api/v1/query --data-urlencode 'query=up{job="linkngan"}'
```

## Dọn dẹp
```bash
docker compose down -v
```
