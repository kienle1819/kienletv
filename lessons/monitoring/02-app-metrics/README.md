# 2. Prometheus metrics cho app: /metrics, ServiceMonitor và label route

📚 Chủ đề: [Giám sát](../) · ▶️ Video: sắp ra

Bài 1 đo được cluster: node, pod, Deployment. Nhưng Prometheus chưa biết app có chậm không, mỗi giây chuyển hướng bao nhiêu link.
Bài này cho [linkngan](../../../apps/linkngan) một endpoint `/metrics` chuẩn (thư viện chính thức `@prometheus-io/client`), thêm ServiceMonitor vào chart,
rồi đo độ trễ p95 bằng PromQL. Lab có 3 lỗi thật: 2 lỗi làm Prometheus **im lặng bỏ qua** app, 1 lỗi làm số series phình theo số link.
Mọi lệnh và kết quả đã chạy thật ngày 21/12/2026: k3s v1.37.3, kube-prometheus-stack 96.9.1 (bài 1), Node 22, `@prometheus-io/client` 0.16.1.

```
02-app-metrics/
  linkngan/   chart 0.5.0: Service có port tên "http", template ServiceMonitor (label release: kps)
```
Code app: [apps/linkngan/api/server.js](../../../apps/linkngan/api/server.js) (image `linkngan-api:1.2`).

## Bạn cần
- [Bài 1](../01-kube-prometheus-stack): kube-prometheus-stack đã cài, release tên `kps`.
- linkngan chạy trong namespace `app` ([DevSecOps bài 4](../../devsecops/04-rbac-networkpolicy), Helm dùng `HELM_DRIVER=configmap`).

## Các bước

### 1. Viết /metrics bằng thư viện
`prom-client` (gói quen thuộc nhiều năm) giờ báo `deprecated`: *"prom-client has been replaced by @prometheus-io/client"*.
Gói mới nằm trong tổ chức Prometheus trên GitHub, API giữ nguyên:
```bash
cd apps/linkngan/api && npm install @prometheus-io/client
```
```js
const client = require('@prometheus-io/client');
client.collectDefaultMetrics(); // RAM, CPU, event loop lag, GC của tiến trình Node
const httpDuration = new client.Histogram({
  name: 'linkngan_http_request_duration_seconds', help: 'Thời gian xử lý request',
  labelNames: ['method', 'route', 'status'], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
});
// mỗi request: const end = httpDuration.startTimer(); res.on('finish', () => end({ method, route, status }))
// GET /metrics: res.end(await client.register.metrics())
```
Build và nạp image vào k3s (lab không dùng registry):
```bash
docker build --build-arg APP_VERSION=1.1 -t linkngan-api:1.1 .
docker save linkngan-api:1.1 | sudo k3s ctr images import -      # k3s chạy trong Docker: docker exec -i <container> ctr -n k8s.io images import -
```

### 2. Lỗi thật 1: ServiceMonitor đã tạo, Prometheus không đọc
Chart thêm [templates/servicemonitor.yaml](linkngan/templates/servicemonitor.yaml). Bật lên:
```bash
export HELM_DRIVER=configmap
helm upgrade linkngan ./linkngan -n app --set hpa.enabled=false --set metrics.serviceMonitor.enabled=true --wait
kubectl -n app get servicemonitor        # linkngan-api   17s
```
90 giây sau: **0 target** linkngan trong Prometheus. Không có lỗi ở đâu cả. Lý do nằm ở Prometheus do chart bài 1 tạo:
```bash
kubectl -n monitoring get prometheus -o jsonpath='{.items[0].spec.serviceMonitorSelector}'
#   {"matchLabels":{"release":"kps"}}
```
Prometheus chỉ đọc ServiceMonitor có label `release: kps` (tên release ở bài 1). Thêm vào [values.yaml](linkngan/values.yaml):
```yaml
metrics:
  serviceMonitor:
    labels:
      release: kps
```

### 3. Lỗi thật 2: Prometheus thấy pod nhưng loại hết
Sau khi thêm label, job `serviceMonitor/app/linkngan-api/0` đã vào cấu hình Prometheus, nhưng vẫn 0 target đang chạy.
Xem target bị loại (dropped) của job này: lab có 4, trong đó 2 là pod api (`10.42.0.52:3000`, `10.42.0.54:3000`), và không cái nào có tên port
(`discoveredLabels` thiếu hẳn `__meta_kubernetes_endpointslice_port_name`):
```bash
curl -s 'localhost:9090/api/v1/targets?state=dropped&scrapePool=serviceMonitor/app/linkngan-api/0'
```
ServiceMonitor chọn port theo **tên** (`port: http`), còn Service của chart cũ chỉ có `port: 80`. Đặt tên:
```yaml
  ports:
    - name: http
      port: 80
      targetPort: 3000
```
60 giây sau: 2 target `up` (`http://10.42.0.52:3000/metrics`, `http://10.42.0.54:3000/metrics`).
> 2 lỗi này không sinh ra log nào. Khi thêm ServiceMonitor mà không thấy target: kiểm tra label `release` trước, rồi tên port.

### 4. Lỗi thật 3: label route bằng đường dẫn thật
Bản 1.1 gắn `route: url.pathname`. Tạo 300 link rồi mở mỗi link một lần (pod [load.js](load.js) trong namespace `default`):
```
count by (route): 303 giá trị route (/-IAqY0, /-cy3Oz, ...)
count(linkngan_http_request_duration_seconds_bucket): 3050 series
count({job="linkngan-api"}): 3907 series
```
Mỗi mã link là một giá trị label mới, nhân với 10 bucket cộng `_sum`, `_count`: khoảng 12 series cho mỗi link. App càng nhiều người dùng, Prometheus càng tốn RAM.
Label chỉ dùng cho giá trị **có hạn**: gắn mẫu đường dẫn, không gắn mã, id, email, URL đầy đủ (bản 1.2):
```js
let route = 'other';            // gán '/healthz', '/metrics', '/api/links', '/api/links/:code/stats', '/:code' trong từng nhánh
res.on('finish', () => end({ method: req.method, route, status: res.statusCode }));
```
Cùng 300 link với bản 1.2: **60 series bucket**, cả job **321 series**.

### 5. Hỏi Prometheus
```promql
sum(rate(linkngan_redirects_total[2m]))                                                   # 3,33 lần chuyển hướng/giây ngay sau 1 đợt tải
histogram_quantile(0.95, sum by (le, route) (rate(linkngan_http_request_duration_seconds_bucket[2m])))
#   /:code 4,8 ms · /api/links 4,8 ms (p95), p50 2,5 ms
process_resident_memory_bytes{job="linkngan-api"} / 1024 / 1024                          # ~72–80 MiB mỗi pod (limit 128 Mi)
```
- Luôn `sum(rate(...))` trên bộ đếm: mỗi pod đếm riêng và về 0 khi pod khởi động lại; `rate()` tự xử lý chuyện về 0.
- `histogram_quantile` ra `nan` khi chưa có request trong khung thời gian. Lab gặp cả trường hợp series vừa xuất hiện đã mang sẵn giá trị 300:
  `rate()` không thấy mức tăng nên cũng ra `nan`, phải có thêm request mới có số.
- Nhờ label `pod`: cả 300 `POST /api/links` của một đợt tải đều rơi vào **một** pod. Service chia theo kết nối, client giữ kết nối (keep-alive) thì dồn một pod.

## Kiểm tra
```bash
kubectl -n app get servicemonitor linkngan-api --show-labels      # có release=kps
curl -s 'localhost:9090/api/v1/targets?state=active&scrapePool=serviceMonitor/app/linkngan-api/0' | grep -o '"health":"up"' | wc -l   # 2
curl -s localhost:9090/api/v1/label/route/values                    # chỉ có mẫu đường dẫn (cộng các mã cũ của bản 1.1 tới khi hết hạn lưu)
```

## Dọn dẹp
```bash
helm upgrade linkngan ./linkngan -n app --set hpa.enabled=false --set metrics.serviceMonitor.enabled=false   # tắt ServiceMonitor
kubectl -n default delete pod load; kubectl -n default delete configmap loadjs
```

## Tiếp theo
Bài 3: cảnh báo Alertmanager gửi Telegram khi p95 vượt ngưỡng hoặc app trả lỗi 5xx.
