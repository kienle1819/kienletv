# 6. Gom log bằng Grafana Loki: log của pod đã chết vẫn còn

`kubectl logs` chỉ đọc được log của container **đang chạy** và **lần chạy ngay trước** (`--previous`).
Pod sập 5 lần thì 4 lần đầu mất log. Pod bị xoá thì mất hết.
Bài này gom log mọi pod về Loki, xem trong Grafana, và đi qua 3 lỗi thật khi cài.

Lab chạy trên cluster k3s của [bài 1](../01-kube-prometheus-stack) (kube-prometheus-stack 96.9.1, Grafana 13.4.0) với app linkngan.
Kết quả bên dưới là output thật, ngày 24/12/2026, giờ Việt Nam.

| Thành phần | Chart | Phiên bản |
|---|---|---|
| Loki (1 pod, lưu trên filesystem) | `grafana-community/loki` 22.6.1 | Loki 3.7.11 |
| Alloy (đọc log pod, đẩy về Loki) | `grafana/alloy` 1.17.0 | Alloy v1.23.0 |

> Từ 16/3/2026, chart Loki bản OSS chuyển sang repo **grafana-community**. Chart `grafana/loki` (7.x) giờ dành cho Grafana Enterprise Logs.

## Cài

```bash
helm repo add grafana https://grafana.github.io/helm-charts
helm repo add grafana-community https://grafana-community.github.io/helm-charts
helm repo update

helm upgrade --install loki grafana-community/loki --version 22.6.1 \
  -n loki --create-namespace -f loki-values.yaml --wait
helm upgrade --install alloy grafana/alloy --version 1.17.0 \
  -n loki -f alloy-values.yaml --set-file alloy.configMap.content=alloy.alloy --wait
kubectl apply -f datasource.yaml
```

[loki-values.yaml](loki-values.yaml): 1 pod Monolithic, lưu filesystem 5 Gi, giữ log 72 giờ.
Tắt memcached (chunks/results cache), canary, gateway: mặc định `chunksCache.allocatedMemory` là 8192 MB, bằng cả RAM máy lab (8 GiB).
Loki chạy sau 48 giây (20:23:05 → 20:23:53).

## Lỗi 1: chép nguyên ví dụ trong tài liệu, log không có nhãn namespace

[alloy-v1.alloy](alloy-v1.alloy) là ví dụ trong tài liệu Alloy: `discovery.kubernetes` → `loki.source.kubernetes` → `loki.write`.
Log về đủ, nhưng nhãn chỉ có:

```
$ curl -s localhost:3101/loki/api/v1/labels
{"status":"success","data":["instance","job","service_name"]}
```

`service_name` của mọi stream đều là `loki.source.kubernetes.pods`. Truy vấn theo namespace không ra gì:

```
{namespace="app"}       → 0 stream
```

Các nhãn `__meta_kubernetes_*` của discovery bị bỏ đi trước khi gửi. Phải tự đổi chúng thành nhãn thật bằng `discovery.relabel`
([alloy.alloy](alloy.alloy)): `namespace`, `pod`, `container`, `app`. Sau khi Alloy nạp cấu hình mới (khoảng 1 phút):

```
{"status":"success","data":["app","container","instance","job","namespace","pod","service_name"]}
```

> Log có giờ gốc của nó. Lần đầu Alloy đọc từ đầu container, nên log cũ (vài ngày) nằm ở quá khứ: chọn khoảng thời gian đủ rộng khi xem.

## Lỗi 2: datasource đặt sai namespace, Grafana không thấy

Sidecar datasource của kube-prometheus-stack đọc ConfigMap có nhãn `grafana_datasource=1`, nhưng **chỉ trong namespace `monitoring`**
(khác sidecar dashboard, cái đó đặt `NAMESPACE=ALL`).

```
ConfigMap ở namespace loki, 30 giây sau:      ['Alertmanager', 'Prometheus']
ConfigMap ở namespace monitoring (20:28:16):   ['Alertmanager', 'Loki', 'Prometheus']   (20:28:21)
GET /api/datasources/uid/loki/health:          {"message":"Data source successfully connected.","status":"OK"}
```

[datasource.yaml](datasource.yaml) đặt ở `monitoring`.

## Sự cố thật: tắt Postgres 81 giây

Tải nền bằng [load.js](../05-grafana-dashboard/load.js) của bài 5. Tắt Postgres lúc 20:29:23, bật lại 20:30:44.
App thiếu `pool.on('error')` (lỗi của [bài 3](../03-logs-metrics-traces)) nên sập:

| Pod | RESTARTS trước | sau |
|---|---|---|
| linkngan-api (mỗi pod) | 4 | 9 |
| linkngan-worker | 4 | 8 |

App chạy lại đủ lúc 20:32:44. Giờ đi tìm nguyên nhân bằng `kubectl`:

```
$ kubectl -n app logs linkngan-api-6f894c5d9-5z6zr
api listening on 3000

$ kubectl -n app logs linkngan-api-6f894c5d9-5z6zr --previous
Error: getaddrinfo ENOTFOUND linkngan-postgres
    at /app/node_modules/pg-pool/index.js:45:11
    ...
```

`--previous` chỉ còn lần sập **cuối**: không tìm thấy Postgres lúc khởi động. Nguyên nhân gốc đã mất. Loki còn đủ 5 lần:

```
{namespace="app", pod="linkngan-api-6f894c5d9-5z6zr", container="api"}
20:29:23  error: terminating connection due to administrator command
20:29:25  Error: getaddrinfo ENOTFOUND linkngan-postgres
20:29:37  Error: getaddrinfo ENOTFOUND linkngan-postgres
20:30:04  Error: getaddrinfo ENOTFOUND linkngan-postgres
20:30:46  Error: getaddrinfo ENOTFOUND linkngan-postgres
20:32:24  api listening on 3000
```

Lần sập đầu: Postgres cắt kết nối đang mở, app không bắt lỗi, Node.js thoát. 4 lần sau: khởi động lại khi Postgres chưa về.

Đếm bằng LogQL (lúc 20:34:00):

```logql
sum by (pod) (count_over_time({namespace="app"} |= "Error: getaddrinfo ENOTFOUND" [6m]))
```
```
linkngan-api-6f894c5d9-5z6zr     4
linkngan-api-6f894c5d9-nz87z     4
linkngan-worker-885f947d-dt2f8   3
```

## Lỗi 3: một lần sập thành 282 dòng log

Mỗi dòng của stack trace bị lưu thành một entry riêng:

```
lần sập đầu (20:29:23–20:29:25):   282 entry
mỗi lần ENOTFOUND:                  10 entry
cả pod từ 20:29 tới lúc chạy lại:   323 entry
```

Tìm "terminating" chỉ thấy 1 dòng lẻ, không thấy stack trace đi kèm. Sửa: `stage.multiline` trong `loki.process`.
Dòng bắt đầu bằng khoảng trắng hoặc `}` thuộc về entry trước. `max_lines` mặc định là 128, nâng lên 1000 vì lần sập đầu dài 282 dòng:

```alloy
loki.process "multiline" {
  stage.multiline {
    firstline     = "^[^\\s}]"
    max_lines     = 1000
    max_wait_time = "3s"
  }
  forward_to = [loki.write.local.receiver]
}
```

Tắt Postgres lần 2 (20:35:56 → 20:37:16). Cùng một lần sập giờ còn 4 entry:

```
20:35:56     4 dòng | node:events:497
20:35:56    10 dòng | error: terminating connection due to administrator command
20:35:56   267 dòng | Emitted 'error' event on BoundPool instance at:
20:35:56     1 dòng | Node.js v22.24.0
20:38:39     1 dòng | api listening on 3000
```

## Pod bị xoá: kubectl hết đọc được, Loki vẫn còn

```
$ kubectl -n app rollout restart deploy/linkngan-api       (20:39:19, xong 20:39:33)
$ kubectl -n app logs linkngan-api-6f894c5d9-5z6zr
Error from server (NotFound): pods "linkngan-api-6f894c5d9-5z6zr" not found
```
```logql
{namespace="app", pod="linkngan-api-6f894c5d9-5z6zr"} |= "terminating connection"
```
```
20:29:23  error: terminating connection due to administrator command
20:35:56  error: terminating connection due to administrator command
```

## Tốn bao nhiêu

```
$ kubectl top pods -n loki          (20:39:38)
alloy-6fcc799444-fsnkh   6m   245Mi
loki-0                   8m   220Mi
```

## Truy vấn hay dùng

```logql
{namespace="app", container="api"}                                   # log của api
{namespace="app"} |= "Error"                                         # chỉ dòng có chữ Error
sum by (pod) (count_over_time({namespace="app"} |= "Error" [5m]))    # đếm lỗi theo pod
```

Nhãn nên ít và cố định (namespace, pod, container, app). Đừng đưa user id, URL hay request id thành nhãn: mỗi giá trị là một stream mới.

## Dọn

```bash
kubectl delete -f datasource.yaml
helm uninstall alloy -n loki
helm uninstall loki -n loki
kubectl delete namespace loki     # xoá cả PVC chứa log
```
