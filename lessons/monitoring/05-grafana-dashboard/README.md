# 5. Dashboard Grafana cho app: 1 màn hình trả lời "app có khoẻ không?"

📚 Chủ đề: [Giám sát](../) · ▶️ Video: sắp ra

kube-prometheus-stack (bài 1) cài sẵn **25 dashboard**: API server, CoreDNS, node, Prometheus... nhưng không cái nào nói app **linkngan** có khoẻ không.
Bài này viết một dashboard 5 panel cho app, dạng **code** (file JSON trong ConfigMap), rồi gây một sự cố thật để xem panel nào nói thật.
Mọi kết quả chạy thật ngày 24/12/2026: k3s, kube-prometheus-stack 96.9.1, Grafana 13.4.0, sidecar k8s-sidecar 2.18.0, app linkngan-api 1.2 (bài 2).

```
05-grafana-dashboard/
  make_dashboard.py     sinh linkngan.json: v1 (viết theo thói quen) hoặc v2 (đã sửa)
  linkngan.json         dashboard bản cuối (v2)
  apply-dashboard.sh    linkngan.json → ConfigMap app/linkngan-dashboard có nhãn grafana_dashboard=1
  load.js               tải đều: mỗi vòng tạo 1 link rồi mở nó 3 lần, nghỉ 200 ms
```

## Dashboard dạng code
Grafana của chart có container phụ (sidecar) theo dõi ConfigMap có nhãn `grafana_dashboard=1` ở **mọi namespace**
(`LABEL=grafana_dashboard`, `LABEL_VALUE=1`, `NAMESPACE=ALL`), chép JSON vào Grafana rồi gọi reload.
```bash
python3 make_dashboard.py v2 && ./apply-dashboard.sh
```
Log sidecar ngay giây apply (18:19:30): `Writing /tmp/dashboards/linkngan.json`. Sửa JSON, apply lại: Grafana lên version mới.
Datasource trong JSON trỏ bằng `uid: prometheus`, uid mà chart đặt cho Prometheus.

Sửa tay trong giao diện rồi lưu thì Grafana từ chối:
```
{"message":"Cannot save provisioned dashboard"}
```
Muốn đổi thì đổi file JSON, commit, apply. Ai cũng thấy ai đổi gì, khi nào.

## Dashboard bản 1: viết theo thói quen
Tải nền bằng [load.js](load.js) (khoảng 18,5 request/giây). Kết quả từng panel, lấy bằng chính truy vấn của panel qua `/api/ds/query`:
| Panel | Truy vấn v1 | Kết quả |
|---|---|---|
| Request/giây | `sum(rate(linkngan_http_requests_total[5m]))` | **No data** |
| Tỉ lệ lỗi 5xx | `sum(rate(…_count{status=~"5.."}[5m])) / sum(rate(…_count[5m]))` | **No data** |
| Pod api đang chạy | `sum(up{job="linkngan-api"})` | 2 |
| p95 theo route | `histogram_quantile(0.95, rate(…_bucket[5m]))` | **6 đường**, chậm nhất `/metrics` 77 ms |

### Lỗi 1: metric không tồn tại
App không có `linkngan_http_requests_total`. Số request nằm sẵn trong histogram: `linkngan_http_request_duration_seconds_count`.
Grafana không báo sai tên, chỉ hiện "No data".

### Lỗi 2: không có lỗi thì "No data", không phải 0%
Khi chưa có request 5xx nào, vế trên của phép chia không có series, cả phép chia rỗng. Sửa: `(… or vector(0)) / …`.

### Lỗi 3: đếm cả request của máy
`/healthz` (kubelet kiểm tra) và `/metrics` (Prometheus lấy số) cũng là request:
```
/healthz  0,40 request/giây
/metrics  0,27 request/giây
```
Không ai dùng app, panel request vẫn báo 0,67 request/giây; p95 thì vẽ `/metrics` thành route "chậm nhất".
Thêm `route!~"/metrics|/healthz"`, và `sum by (le, route)` để mỗi route một đường thay vì mỗi pod × route:
```promql
histogram_quantile(0.95, sum by (le, route) (rate(linkngan_http_request_duration_seconds_bucket{job="linkngan-api",route!~"/metrics|/healthz"}[2m])))
```
Bản 2: request 18,49/giây, lỗi 0%, 2 pod, p95 còn đúng 2 route: `/:code` 4,9 ms, `/api/links` 6,7 ms.

## Sự cố thật: tắt Postgres 83 giây
```bash
kubectl -n app scale sts linkngan-postgres --replicas=0   # 18:22:27
kubectl -n app scale sts linkngan-postgres --replicas=1   # 18:23:50
```
| Giờ | Request/giây | Tỉ lệ lỗi 5xx | Pod api đang chạy |
|---|---|---|---|
| 18:22:47 | 18,49 | 0% | 2 |
| 18:23:08 | 14,82 | **0%** | **0** |
| 18:23:49 | 10,17 | **0%** | **0** |
| 18:24:10 | 10,17 | 0% | 1 |
| 18:24:31 | 10,17 | 0% | 2 |
| 18:26:35 | 18,40 | 0% | 2 |

Sau sự cố: cả 2 pod api `RESTARTS 4`, worker cũng 4.
**Tỉ lệ lỗi báo 0% suốt sự cố**: app thiếu `pool.on('error')` (lỗi 4 của [bài 3](../03-logs-metrics-traces)) nên sập khi mất Postgres.
App chết thì không trả mã 5xx nào, không có gì để đếm. Panel nói thật là **Pod api đang chạy** (2 → 0).

Phía người dùng, `kubectl -n default logs load5` sau 25 phút tạo tải:

```
{"POST 201":6487,"GET 302":19461,"lỗi UND_ERR_SOCKET":1,"lỗi ECONNREFUSED":9,"lỗi UND_ERR_CONNECT_TIMEOUT":9}
```

19 lỗi, đều là lỗi kết nối, không lỗi nào là mã 5xx. Người dùng thấy lỗi, còn metrics phía server không ghi được lỗi nào.

### Lỗi 4: dashboard chỉ đếm request đã trả lời
Thêm panel đếm số lần khởi động lại (kube-state-metrics có sẵn trong chart), và tô màu theo ngưỡng:
```promql
sum(increase(kube_pod_container_status_restarts_total{namespace="app",container="api"}[15m]))   # 8,2975 → hiện 8 (decimals 0)
```
- Pod api đang chạy: đỏ khi dưới 2.
- Khởi động lại (15 phút): đỏ từ 1.

`increase()` ngoại suy theo khung thời gian nên ra số lẻ (8,2975 thay vì 8): đặt `decimals: 0`.

## Dashboard bản cuối
| Panel | Trả lời câu hỏi |
|---|---|
| Request/giây | có ai dùng không? |
| Tỉ lệ lỗi 5xx | người dùng có nhận lỗi không? |
| Pod api đang chạy | app có đang sống không? |
| Khởi động lại (15 phút) | app có vừa chết không? |
| p95 theo route | có chậm không, chậm ở đâu? |

## Dọn
```bash
kubectl -n app delete configmap linkngan-dashboard
kubectl -n default delete pod load5; kubectl -n default delete configmap load5
```
