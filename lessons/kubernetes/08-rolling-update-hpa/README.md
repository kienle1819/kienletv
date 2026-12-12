# 8. Rolling update, probe, HPA và rollback

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Bài cuối của series. Chart [linkngan](linkngan) bản **0.2.0** (nâng từ [bài 7](../07-helm-chart)) thêm 4 thứ để cập nhật app không gây sự cố:
readinessProbe, livenessProbe, chiến lược rolling update và tự tăng giảm số bản (HPA).
Mọi lệnh và output trong video đã chạy thật trên k3s v1.37.3+k3s1 (có metrics-server) với Helm v4.3.3.

| File | Thay đổi so với bài 7 |
|---|---|
| [linkngan/values.yaml](linkngan/values.yaml) | `api.maxSurge`, `api.maxUnavailable`, `api.readinessPath`, `api.livenessPath`, `api.resources`, khối `hpa` |
| [linkngan/templates/api.yaml](linkngan/templates/api.yaml) | `strategy.rollingUpdate`, `readinessProbe`, `livenessProbe`, `resources`; bỏ `replicas` khi bật HPA |
| [linkngan/templates/hpa.yaml](linkngan/templates/hpa.yaml) | HorizontalPodAutoscaler `autoscaling/v2` theo % CPU |

Vì sao chọn như vậy:
- **readinessProbe `/healthz`**: `/healthz` hỏi cả Postgres và Redis. Pod chỉ nhận request khi trả 200.
- **livenessProbe `/metrics`**: chỉ cần biết process còn sống. **Không** dùng `/healthz` cho liveness: Postgres chậm vài giây là kubelet restart cả loạt pod api.
- **`maxSurge: 1`, `maxUnavailable: 0`**: tạo pod mới trước, chỉ tắt pod cũ khi pod mới đã Ready.
- **`resources.requests.cpu: 50m`**: HPA tính % CPU dựa trên con số này. Không có requests thì HPA không chạy.

## Bạn cần
- Cluster k3s (metrics-server có sẵn; nếu đã tắt bằng `--disable=metrics-server` thì bật lại), Helm 3 hoặc 4.
- Image `linkngan-api` ([bài 3](../03-pod-deployment-service)), Secret `linkngan-db` ([bài 5](../05-configmap-secret)).
- Một pod để gọi thử: `kubectl run may --image=curlimages/curl --restart=Never --command -- sleep 1d`

## Các bước

### 1. Nâng lên chart 0.2.0
```bash
helm upgrade --install linkngan ./linkngan --set image.tag=1.0
kubectl get hpa                                   # TARGETS hiện % CPU sau khoảng 1 phút
kubectl describe deploy linkngan-api | grep -E 'RollingUpdateStrategy|Readiness|Liveness'
```
Khi đã cài bằng chart bài 7, **đừng** dùng `--reuse-values` lúc nâng chart: Helm dùng lại giá trị cũ và bỏ qua giá trị mặc định mới
(`api.maxSurge`, `hpa`…). Đặt lại giá trị bằng `--set` hoặc `-f values-prod.yaml`.

### 2. Cập nhật app và theo dõi
Ở cửa sổ khác, gọi liên tục để đếm lỗi:
```bash
kubectl exec may -- sh -c 'for i in $(seq 1 500); do curl -s -o /dev/null -w "%{http_code}\n" --max-time 2 http://linkngan-api/api/links/<mã>/stats; sleep 0.05; done | sort | uniq -c'
```
```bash
helm upgrade linkngan ./linkngan --set image.tag=<tag-mới>
kubectl rollout status deploy/linkngan-api
```
Bản mới lỗi: pod mới đứng ở `0/1`, rollout dừng, pod cũ vẫn phục vụ. Quay lại:
```bash
helm history linkngan
helm rollback linkngan <revision-trước>
# hoặc để Helm tự rollback khi bản mới không Ready (Helm 4; Helm 3 là --atomic):
helm upgrade linkngan ./linkngan --set image.tag=<tag-mới> --rollback-on-failure --timeout 60s
```

### 3. Thử HPA
```bash
kubectl exec may -- sh -c 'for j in $(seq 1 10); do (end=$(($(date +%s)+180)); while [ $(date +%s) -lt $end ]; do curl -s -o /dev/null http://linkngan-api/api/links/<mã>/stats; done) & done; wait'
kubectl get hpa -w                                # cửa sổ khác
```
Số bản tăng trong vòng 1–2 phút. Hết tải, HPA chờ khoảng 5 phút (cửa sổ ổn định mặc định) rồi mới giảm về `minReplicas`.

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Rollout báo `successfully rolled out` nhưng app không trả lời | không có readinessProbe, pod "Running" là nhận request | thêm readinessProbe gọi endpoint thật của app |
| Pod mới `0/1 Running`, `Readiness probe failed … connection refused` | bản mới không nghe đúng cổng / không lên | xem `kubectl logs`; `helm rollback` |
| `Liveness probe failed: HTTP probe failed with statuscode: 404`, RESTARTS tăng đều | sai đường dẫn liveness | sửa `api.livenessPath` |
| `kubectl get hpa` TARGETS `<unknown>`, event `missing request for cpu` | container không có `resources.requests.cpu` | đặt `api.resources.requests.cpu` |
| TARGETS `<unknown>` ngay sau khi cài | metrics-server chưa có số liệu | chờ khoảng 1 phút |
| `UPGRADE FAILED … has been rolled back due to rollback-on-failure` | bản mới không Ready trong `--timeout` | đúng thiết kế: release đã quay lại bản trước |
