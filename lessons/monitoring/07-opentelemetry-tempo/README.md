# 7. Lần theo request bằng OpenTelemetry + Grafana Tempo: tìm request chậm 19,8 giây

App trả `201` cho mọi request, không ghi dòng log nào, nhưng có khách phải chờ gần 20 giây.
Metrics báo "có chậm", log im lặng. **Trace** chỉ ra request đó chờ ở bước nào.
Bài này gửi trace của app linkngan qua Alloy về Tempo, tìm request chậm bằng TraceQL trong Grafana, và đi qua 3 lỗi thật khi cài.

Lab chạy tiếp trên cluster k3s của [bài 1](../01-kube-prometheus-stack), dùng Loki + Alloy của [bài 6](../06-grafana-loki).
Kết quả bên dưới là output thật, ngày 25/12/2026, giờ Việt Nam.

| Thành phần | Chart / image | Phiên bản |
|---|---|---|
| Tempo (1 pod, lưu trên PVC) | `grafana-community/tempo` 3.2.2 | Tempo 3.1.2 |
| Alloy (nhận OTLP từ app, gửi sang Tempo) | `grafana/alloy` 1.17.0 | Alloy v1.23.0 |
| App gắn OpenTelemetry tự động | `linkngan-api:1.2-otel` ([Dockerfile.otel](../03-logs-metrics-traces/Dockerfile.otel) ở bài 3) | OpenTelemetry JS SDK 3.2.0 |

```
07-opentelemetry-tempo/
  tempo-values.yaml         Tempo: tắt báo cáo ẩn danh, giữ 72h, chỉ nhận OTLP, lưu trên PVC 2Gi
  alloy-values.yaml         như bài 6 + mở cổng 4317/4318 trên Service của Alloy
  alloy-v1.alloy            bản đầu: trace theo đúng ví dụ trong tài liệu (lỗi 1)
  alloy.alloy               bản cuối: nghe 0.0.0.0, bỏ trace /healthz và /metrics
  networkpolicy-otlp.yaml   mở đường api -> Alloy:4318 (lỗi 2)
  api-otel-patch.yaml       đổi image api sang bản có OpenTelemetry + biến môi trường OTEL_*
  datasource.yaml           datasource Tempo cho Grafana, nối từ span sang log Loki của đúng pod
```

## Cài

```bash
helm repo add grafana-community https://grafana-community.github.io/helm-charts
helm repo update

helm upgrade --install tempo grafana-community/tempo --version 3.2.2 \
  -n tempo --create-namespace -f tempo-values.yaml --wait
helm upgrade alloy grafana/alloy --version 1.17.0 \
  -n loki -f alloy-values.yaml --set-file alloy.configMap.content=alloy.alloy
kubectl apply -f networkpolicy-otlp.yaml

# image app có OpenTelemetry: build ở bài 3, nạp vào k3s (cluster k3s chạy trong Docker tên k3s-demo)
docker save linkngan-api:1.2-otel | docker exec -i k3s-demo ctr -n k8s.io images import -
kubectl -n app patch deploy linkngan-api --patch-file api-otel-patch.yaml

kubectl apply -f datasource.yaml
```

Tempo cài xong trong 32 giây (07:02:17 → 07:02:49). Chart có 3 mặc định cần đổi cho lab, xem [tempo-values.yaml](tempo-values.yaml):

| Mặc định của chart | Vấn đề | Đổi thành |
|---|---|---|
| `persistence.enabled: false` | trace nằm trong ổ tạm của pod | PVC 2Gi |
| `tempo.reportingEnabled: true` | gửi thống kê ẩn danh về Grafana Labs | `false` |
| `tempo.retention: 24h` | | `72h` |

Bật OpenTelemetry cho app **không sửa code**, chỉ thêm biến môi trường ([api-otel-patch.yaml](api-otel-patch.yaml)):
```yaml
NODE_OPTIONS: --require @opentelemetry/auto-instrumentations-node/register
OTEL_SERVICE_NAME: linkngan-api
OTEL_TRACES_EXPORTER: otlp
OTEL_EXPORTER_OTLP_ENDPOINT: http://alloy.loki.svc:4318
OTEL_METRICS_EXPORTER: none     # metrics đã có /metrics cho Prometheus (bài 2)
OTEL_LOGS_EXPORTER: none
```

## Lỗi 1: chép ví dụ trong tài liệu, Alloy chỉ nghe ở 127.0.0.1

Bản đầu [alloy-v1.alloy](alloy-v1.alloy) chép khối `otelcol.receiver.otlp` từ tài liệu Alloy:
```alloy
grpc { endpoint = "127.0.0.1:4317" }
http { endpoint = "127.0.0.1:4318" }
```
Gửi 20 request: app trả `201` / `200` đủ cả 20, **Tempo trống**, log của app **không có dòng lỗi nào**:
```
07:05:19 20 request vào app
201 200 201 200 ... (20 request)
07:05:34 Tempo search
{"traces":[],"metrics":{"completedJobs":3,"totalJobs":3}}
```
Gọi thử từ trong pod api, và xem Alloy đang nghe ở đâu (`/proc/net/tcp`, `10DD` = 4317, `10DE` = 4318, `0100007F` = 127.0.0.1):
```
$ node -e "fetch('http://alloy.loki.svc:4318/v1/traces', ...)"
lỗi: ECONNREFUSED
0100007F:10DD 0A
0100007F:10DE 0A
```
`127.0.0.1` chỉ nhận kết nối từ chính container Alloy. Pod khác gọi tới bị từ chối.
SDK OpenTelemetry bỏ trace và **không in lỗi**: app vẫn chạy bình thường, trace mất trong im lặng.

Sửa trong [alloy.alloy](alloy.alloy): `0.0.0.0:4317` và `0.0.0.0:4318`. Alloy nghe trên mọi địa chỉ (`00000000...:10DE`), nhưng **vẫn ECONNREFUSED**.

## Lỗi 2: NetworkPolicy của namespace app chặn đường ra

Gọi cả cổng 12345 (trang web của Alloy) cũng bị từ chối, vậy không phải lỗi của Alloy:
```
http://alloy.loki.svc:12345/-/ready lỗi: ECONNREFUSED
http://alloy.loki.svc:4318/v1/traces lỗi: ECONNREFUSED
```
Namespace `app` có `linkngan-default-deny` từ [DevSecOps 4](../../devsecops/04-rbac-networkpolicy): pod api chỉ được ra Postgres 5432, Redis 6379 và DNS 53.
Sửa: [networkpolicy-otlp.yaml](networkpolicy-otlp.yaml) mở đúng 1 đường, api → pod Alloy trong namespace `loki`, cổng 4318.
```
07:12:48 apply networkpolicy-otlp
07:12:51 HTTP 200
```
Hai lỗi độc lập, phải sửa cả hai. Thử lại với NetworkPolicy đã mở nhưng Alloy quay về bản v1:
```
07:13:38 socket 0100007F:10DE 0A
07:13:38 lỗi: ECONNREFUSED
07:14:48 bản cuối, socket 00000000000000000000000000000000:10DE 0A
07:14:48 HTTP 200
```

## Lỗi 3: trace của health check nhiều gần 7 lần request thật

Trace đã về Tempo. Đếm bằng TraceQL trong cửa sổ từ lúc thông (07:12:51) đến 07:15:35 (đếm lúc 07:24:25, khi trace đã về đủ):

| TraceQL | Số trace | Từ đâu |
|---|---|---|
| `{ span.url.path = "/healthz" }` | 41 | readinessProbe của 2 pod, mỗi 5 giây (user agent `kube-probe/1.37`) |
| `{ span.url.path = "/metrics" }` | 27 | livenessProbe mỗi 10 giây (20) + Prometheus lấy metrics (7) |
| `{ span.url.path = "/api/links" }` | 10 | request thật |

Mỗi trace `/healthz` còn kèm span `pg.query:SELECT` và `redis-PING`. Tìm request thật trong Tempo như mò kim đáy bể.

Sửa: thêm `otelcol.processor.tail_sampling` trong Alloy, chính sách `drop` bỏ cả trace có `url.path` là `/healthz` hoặc `/metrics`:
```alloy
otelcol.processor.tail_sampling "default" {
  decision_wait = "10s" // mặc định 30s: trace hiện trong Tempo chậm nửa phút
  policy {
    name = "bo-healthz-metrics"
    type = "drop"
    drop {
      drop_sub_policy {
        name = "url-path"
        type = "string_attribute"
        string_attribute {
          key                    = "url.path"
          values                 = ["^/(healthz|metrics)$"]
          enabled_regex_matching = true
        }
      }
    }
  }
  policy {
    name = "giu-con-lai"
    type = "always_sample"
  }
  ...
}
```
Alloy nạp lại lúc 07:17:03. Gửi 10 POST, đếm 2 phút sau (07:17:13 → 07:19:13):
```
{ span.url.path = "/healthz" } -> 0
{ span.url.path = "/metrics" } -> 0
{ span.url.path = "/api/links" } -> 10
```

> Lệnh `node -e` chạy trong pod api để thử kết nối cũng được gắn OpenTelemetry (vì `NODE_OPTIONS`), nên Tempo có thêm 2 trace `POST` của chính lệnh thử. Không tính vào bảng trên.

## Sự cố thật: tạo link chậm 19,8 giây

Như [bài 3](../03-logs-metrics-traces): một phiên psql chạy migration chưa commit, giữ khoá bảng `links` 20 giây, trong lúc có tải 2 POST/giây.
```
07:20:06 bắt đầu tải: 2 POST/giây trong 40 giây
07:20:16 psql: BEGIN; ALTER TABLE links ADD COLUMN ghi_chu text; SELECT pg_sleep(20); ROLLBACK;
07:20:37 psql xong (ROLLBACK)
curl: 80 request {'201': 80} chậm nhất 19.8 s trung vị 0.02 s trên 5 s: 29
```
80 request đều `201`. Không có lỗi nào, nhưng 29 khách chờ hơn 5 giây.

**Trace**, tìm bằng TraceQL trong Grafana (Explore → Tempo):
```
{ duration > 5s }                                    -> 29 trace; dài nhất 19799 ms
{ span.url.path = "/api/links" && duration > 5s }    -> 29 trace
{ status = error }                                   -> 0 trace
```
Đúng 29, khớp với số request chậm mà curl đo. Mở trace dài nhất:
```
07:20:17.371  19.799 s POST
07:20:17.372  19.798 s pg.query:INSERT linkngan
07:20:17.372   0.000 s pg-pool.connect
```
Lấy kết nối từ pool mất 0 giây, câu `INSERT` mất 19,798 giây: request **chờ khoá bảng**, không phải thiếu kết nối.

**Log**, từ span bấm "Logs for this span" (datasource nối `host.name` của trace với nhãn `pod` của Loki, cửa sổ ±1 phút):
```
{pod="linkngan-api-646bbb9584-25fjh"}  07:19:17–07:21:37  -> 0 dòng
{pod="linkngan-postgres-0"}           07:19:17–07:21:37  -> 0 dòng
```
App chỉ ghi log khi khởi động và khi lỗi. Chậm không phải lỗi, nên log im lặng. Chỉ trace thấy được.

## Trace còn sau khi pod Tempo khởi động lại

Có PVC, xoá pod `tempo-0` rồi đọc lại trace dài nhất:
```
07:22:14 xoá pod tempo-0 (PVC giữ trace?)
07:23:06 tempo-0 Ready lại
07:23:10 GET trace 71ff3dd0… sau khi pod chạy lại: HTTP 200
```

## Tốn bao nhiêu

`kubectl top` lúc 07:22:14:

| Pod | CPU | RAM |
|---|---|---|
| tempo-0 | 4m | 242Mi |
| alloy (log + trace) | 9m | 327Mi |

## Truy vấn TraceQL hay dùng

```
{ duration > 5s }                                   # request chậm hơn 5 giây
{ status = error }                                  # trace có span lỗi
{ span.url.path = "/api/links" && duration > 1s }   # chậm ở một route
{ name = "pg.query:INSERT linkngan" }               # theo tên span
{ resource.host.name = "linkngan-api-646bbb9584-25fjh" }   # theo pod
```

## Gặp thêm: node hết inotify khi nhiều pod khởi động lại

Lúc rollout api (07:03:45–07:03:57), Loki nhận các dòng sau dưới tên pod api và redis:
```
failed to create fsnotify watcher: couldn't initialize inotify: too many open files
```
Dòng này do kubelet trả về trong luồng log khi node hết inotify (`fs.inotify.max_user_instances` = 128 trên node lab), không phải log của app.
Alloy tự thử lại. Nếu thấy dòng này thường xuyên, tăng `fs.inotify.max_user_instances` trên node.

## Dọn

```bash
kubectl delete -f datasource.yaml
kubectl delete -f networkpolicy-otlp.yaml
kubectl -n app rollout undo deploy/linkngan-api         # về image linkngan-api:1.2, bỏ OTEL_*
helm upgrade alloy grafana/alloy --version 1.17.0 -n loki \
  -f ../06-grafana-loki/alloy-values.yaml --set-file alloy.configMap.content=../06-grafana-loki/alloy.alloy
helm uninstall tempo -n tempo
kubectl delete namespace tempo                            # xoá cả PVC chứa trace
```
