# 8. Đo uptime và SLO bằng Blackbox exporter: 3 lỗi khiến con số uptime nói sai

Prometheus của bài 1–7 hỏi app **từ bên trong**: app tự báo nó có bao nhiêu request, bao nhiêu lỗi.
Khi app chết hẳn, nó không báo được gì. **Blackbox exporter** đứng ngoài và gọi vào app giống một người dùng:
gọi được thì `probe_success = 1`, không gọi được thì `0`. Từ con số đó ra **uptime** và **SLO**.

Bài này đo app linkngan bằng Blackbox exporter, đặt SLO 99,5% cho 30 ngày, viết cảnh báo "đốt ngân sách lỗi",
và đi qua 3 lỗi thật làm con số uptime nói sai.

Lab chạy tiếp trên cluster k3s của [bài 1](../01-kube-prometheus-stack), dùng Telegram của [bài 4](../04-alertmanager-telegram).
Kết quả bên dưới là output thật, ngày 25/12/2026, giờ Việt Nam.

| Thành phần | Chart / image | Phiên bản |
|---|---|---|
| Blackbox exporter | `prometheus-community/prometheus-blackbox-exporter` 12.1.1 | blackbox_exporter v0.30.0 |
| Prometheus, Alertmanager | `kube-prometheus-stack` của bài 1 | |

```
08-blackbox-slo/
  blackbox-values.yaml   2 module: http_2xx (mặc định của chart) và http_302 cho link rút gọn
  probe-v1.yaml          bản đầu: thiếu nhãn release: kps, Prometheus không nhận
  probe.yaml             bản cuối: /healthz dùng http_2xx, link rút gọn dùng http_302 (lỗi 1)
  slo-rules-v1.yaml      bản đầu: gom cả series cũ của link rút gọn (lỗi 2)
  slo-rules.yaml         bản cuối: SLO 99,5%, cảnh báo đốt ngân sách nhanh, nhãn namespace: app (lỗi 3)
```

## Cài

```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update

helm upgrade --install blackbox prometheus-community/prometheus-blackbox-exporter --version 12.1.1 \
  -n monitoring -f blackbox-values.yaml --wait
kubectl apply -f probe.yaml
kubectl apply -f slo-rules.yaml
```

Cài xong trong 13 giây (21:11:34 → 21:11:47). Blackbox exporter dùng 1m CPU và 22 Mi RAM.

Một **Probe** nói với Prometheus: "cứ 30 giây, nhờ Blackbox exporter gọi các URL này". Probe phải có nhãn `release: kps`,
vì Prometheus của kube-prometheus-stack chỉ nhận Probe có nhãn đó (`probeSelector`), giống ServiceMonitor ở [bài 2](../02-app-metrics).
Bản đầu [probe-v1.yaml](probe-v1.yaml) thiếu nhãn: sau 70 giây vẫn **0 target probe**. Thêm nhãn: 2 target lên.

## Lỗi 1: link rút gọn báo sập, nhưng app không sao

App linkngan rút gọn link: gọi `/H98_bM` thì app trả `302` và chỉ sang trang đích. Mình tạo 2 link thật:

```
21:11:56 tạo link: {"code":"-Ls-62", ..., "url":"https://example.com"}
21:15:31 tạo link 2: {"code":"H98_bM", ..., "url":"https://example.com/trang-da-xoa"}
app GET /H98_bM -> 302 location=https://example.com/trang-da-xoa
```

Đo cả 2 link bằng module `http_2xx` mặc định của chart (output thật, rút gọn):

```
probe_success           /healthz 1    /-Ls-62 1    /H98_bM 0
probe_http_status_code  /healthz 200  /-Ls-62 200  /H98_bM 404
probe_duration_seconds  /healthz 0.012 /-Ls-62 0.140 /H98_bM 0.169
```

App trả `302` đúng, nhưng Blackbox báo `/H98_bM` **sập** với mã `404`. Lý do: module mặc định có `follow_redirects: true`,
nên Blackbox đi theo chuyển hướng sang example.com và đo **trang của người khác**. Trang đích bị xoá thì uptime của mình rớt.
Thời gian đo 0,14–0,17 giây cũng là thời gian tải example.com, không phải của app.

Sửa: thêm module `http_302` trong [blackbox-values.yaml](blackbox-values.yaml): không đi theo chuyển hướng, chỉ chấp nhận `302`,
và tách link rút gọn sang Probe thứ hai trong [probe.yaml](probe.yaml).

```yaml
http_302:
  prober: http
  http:
    follow_redirects: false
    valid_status_codes: [302]
```

Kết quả sau khi sửa (21:19:12):
```
probe_success           /-Ls-62 1    /H98_bM 1
probe_http_status_code  /-Ls-62 302  /H98_bM 302
probe_duration_seconds  /-Ls-62 0.010 /H98_bM 0.003
```

## Postgres tắt 10 giây, người dùng lỗi 49 giây

Để biết người dùng thật thấy gì, mình gọi `/probe` của Blackbox **mỗi giây** (qua port-forward), song song với Prometheus đo 30 giây một lần.
Tắt Postgres 10 giây (21:22:20 → 21:22:31):

```
gọi mỗi giây:     lỗi đầu 21:22:22, lỗi cuối 21:23:10   → 49 giây lỗi
Prometheus 30s:   21:22:04=1 21:22:34=0 21:23:04=0 21:23:34=1
```

Postgres chỉ tắt 10 giây, nhưng người dùng lỗi gần 5 lần lâu hơn: khi mất kết nối, api sập
(`Unhandled 'error' event`, `terminating connection due to administrator command`, như ở [bài 6](../06-grafana-loki))
và phải khởi động lại. Blackbox đo đúng cái người dùng thấy, không phải cái Postgres thấy.

## SLO, ngân sách lỗi, và cảnh báo đốt ngân sách

- **SLI**: tỉ lệ lần gọi `/healthz` thành công, `avg_over_time(probe_success[...])`.
- **SLO**: 99,5% trong 30 ngày.
- **Ngân sách lỗi**: 0,5% của 30 ngày = **216 phút** được phép lỗi.
- **Tốc độ đốt** (burn rate) = tỉ lệ lỗi / 0,5%. Đốt 1 lần thì vừa hết ngân sách sau đúng 30 ngày.
  Đốt 14,4 lần trong 1 giờ là mất 2% ngân sách trong 1 giờ: phải báo ngay.

[slo-rules.yaml](slo-rules.yaml) tính tỉ lệ trên 3 cửa sổ (5 phút, 1 giờ, 30 ngày) và báo khi **cả** cửa sổ 1 giờ **và** 5 phút cùng đốt trên 14,4 lần.
Cửa sổ 1 giờ để không kêu vì một lần lỗi lẻ, cửa sổ 5 phút để cảnh báo tự tắt sớm khi đã hết sự cố.

## Lỗi 2: "SLO 30 ngày" chỉ tính trên 13 phút, lại gom cả series cũ

Bản đầu [slo-rules-v1.yaml](slo-rules-v1.yaml) lọc theo `job` (21:27:53):

```
slo:linkngan_probe_success:ratio_30d                           [1.0, 0.0, 0.8519]
count_over_time(probe_success{job="probe/monitoring/linkngan"}[30d])  [7, 5, 27]
```

Ra **3** con số thay vì 1. Hai series thừa là 2 link rút gọn từng nằm trong Probe `linkngan` trước khi tách (lỗi 1);
series của `/H98_bM` còn mang 5 mẫu `0` từ lúc đo nhầm trang 404. Sửa: lọc thêm `instance=".../healthz"`.

Con số thứ 3 cũng không phải "30 ngày": `[30d]` chỉ tính trên những mẫu **đang có**.
Blackbox mới đo `/healthz` từ khoảng 21:14, nên "30 ngày" lúc này là **27 mẫu, 13,5 phút**. Prometheus của lab còn chỉ giữ dữ liệu **7 ngày**
(`retention=7d` từ bài 1), nên SLO 30 ngày ở đây tối đa cũng chỉ là 7 ngày. Muốn SLO 30 ngày thật,
đặt `prometheus.prometheusSpec.retention` từ 30 ngày trở lên (và đủ ổ đĩa), luôn xem kèm `count_over_time` để biết con số tính trên bao nhiêu dữ liệu.

## Sự cố thật: Postgres tắt 3 phút

Tắt Postgres 3 phút (21:29:53 → 21:32:53), vẫn gọi mỗi giây và xem trạng thái cảnh báo mỗi 15 giây:

```
gọi mỗi giây:   lỗi đầu 21:29:54, hồi phục 21:34:18      → 4 phút 24 giây lỗi
21:30:23  LinknganSLOBurnFast  pending  (đốt 31,25 lần, cửa sổ 1 giờ)
21:31:23  LinknganSLOBurnFast  firing   (41,2 lần)
21:36:10  LinknganSLOBurnFast  firing   (60,5 lần)
21:39:14  LinknganSLOBurnFast  hết
```

Cảnh báo chuyển `pending` sau 30 giây, `firing` sau 1 phút 30 giây (có `for: 1m`), tự tắt khoảng 5 phút sau khi app hồi phục.
Lần này người dùng lỗi 4 phút 24 giây cho 3 phút Postgres tắt: api lại sập và khởi động lại.
4 phút 24 giây là khoảng **2%** ngân sách 216 phút của cả tháng, chỉ trong một lần.

## Lỗi 3: cảnh báo kêu, nhưng không ai nhận

Trong lúc `firing`, hỏi Alertmanager:

```
alertmanager LinknganSLOBurnFast active receivers ['null'] labels {'namespace': 'monitoring', 'severity': 'critical', ...}
```

Cảnh báo vào receiver `null`, tức là **không gửi đi đâu**. Như ở [bài 4](../04-alertmanager-telegram), AlertmanagerConfig gửi Telegram
nằm trong namespace `app`, nên chỉ nhận cảnh báo có nhãn `namespace="app"`. Probe nằm trong namespace `monitoring`,
nên cảnh báo mang `namespace="monitoring"`.

Sửa: thêm nhãn `namespace: app` vào cảnh báo trong [slo-rules.yaml](slo-rules.yaml). Kiểm tra đường đi bằng `amtool` trong pod Alertmanager:

```
amtool namespace=monitoring → null
amtool namespace=app → app/telegram/telegram
```

Mình kiểm tra đường đi bằng `amtool`, chưa cho cảnh báo kêu lại để gửi tin Telegram thật.

## Truy vấn hay dùng

| Câu hỏi | PromQL |
|---|---|
| App có đang lên không | `probe_success{instance=~".*/healthz"}` |
| Mã HTTP Blackbox nhận được | `probe_http_status_code` |
| Mỗi lần gọi mất bao lâu | `probe_duration_seconds` |
| Uptime 1 giờ qua | `slo:linkngan_probe_success:ratio_1h` |
| Tỉ lệ trên tính từ bao nhiêu mẫu | `count_over_time(probe_success{instance=~".*/healthz"}[30d])` |
| Còn bao nhiêu % ngân sách tháng | `1 - (1 - slo:linkngan_probe_success:ratio_30d) / 0.005` |

## Dọn

```bash
kubectl delete -f slo-rules.yaml
kubectl delete -f probe.yaml
helm uninstall blackbox -n monitoring
```
