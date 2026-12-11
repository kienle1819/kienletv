# 3. Pod, Deployment, Service: chạy app linkngan trên k3s

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Viết YAML từ đầu để chạy [linkngan](../../../apps/linkngan) trên k3s: Postgres, Redis, api (2 bản) và worker.
Mọi lệnh và output trong video đã chạy thật trên k3s v1.37.3+k3s1.

| File | Nội dung |
|---|---|
| [pod.yaml](pod.yaml) | một Pod nginx chạy thẳng, chỉ để thử |
| [data.yaml](data.yaml) | Deployment + Service cho `postgres` và `redis` |
| [api.yaml](api.yaml) | Deployment + Service `api` (2 bản), Deployment `worker` |

## Bạn cần
- Cluster k3s và `kubectl` dùng được từ máy bạn ([bài 2](../02-cai-k3s)).
- Docker trên máy bạn để build image api.

## Các bước

### 1. Thử một Pod chạy thẳng
```bash
kubectl apply -f pod.yaml
kubectl get pods -o wide      # thu   1/1   Running   10.42.0.x
kubectl delete pod thu
kubectl get pods              # No resources found: không ai tạo lại
```

### 2. Đưa image api lên k3s
Image chưa có trên registry, nên build trên máy rồi nạp thẳng vào k3s qua SSH:
```bash
# từ thư mục gốc của repo
docker build --platform linux/amd64 -t linkngan-api:1.0 apps/linkngan/api
docker save linkngan-api:1.0 | ssh root@<ip> k3s ctr images import -
```
Mac chip M phải có `--platform linux/amd64`, nếu không image là arm64 và VPS không chạy được (`exec format error`).
Trong `api.yaml`, `imagePullPolicy: Never` bảo k3s dùng image đã nạp, không kéo từ internet.

### 3. Postgres và Redis
```bash
kubectl create secret generic linkngan-db --from-literal=password="$(openssl rand -hex 16)"
kubectl apply -f data.yaml
kubectl rollout status deploy/postgres
kubectl get pods,svc
```
Mật khẩu nằm trong Secret, không ghi vào file YAML (Secret học kỹ ở bài 5).
> Postgres chưa có ổ lưu bền: pod bị tạo lại là **mất dữ liệu**. Bài 6 thêm PVC + StatefulSet.

### 4. api và worker
```bash
kubectl apply -f api.yaml
kubectl rollout status deploy/api
kubectl get pods -l app=api -o wide
kubectl get endpointslices -l kubernetes.io/service-name=api   # 2 IP pod, cổng 3000
kubectl exec deploy/api -- nslookup postgres                    # postgres.default.svc.cluster.local
```

### 5. Gọi thử
```bash
kubectl port-forward svc/api 8080:80
# terminal khác:
curl -s -X POST localhost:8080/api/links -H 'content-type: application/json' -d '{"url":"https://kubernetes.io/docs/"}'
curl -sI localhost:8080/<code>                # 302, location: https://kubernetes.io/docs/
curl -s localhost:8080/api/links/<code>/stats # clicks tăng nhờ worker
```

### 6. Scale
```bash
kubectl scale deploy/api --replicas=3
kubectl get endpointslices -l kubernetes.io/service-name=api   # thêm IP thứ 3, không sửa Service
```

### 7. Dọn dẹp
```bash
kubectl delete -f api.yaml -f data.yaml
kubectl delete secret linkngan-db
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| Pod `Running` nhưng gọi Service bị timeout, `Endpoints: <none>` | `selector` của Service không khớp nhãn pod | `kubectl describe svc <tên>` và `kubectl get pods --show-labels`, sửa cho khớp |
| `ErrImageNeverPull` | chưa nạp image vào k3s | chạy lại bước 2 |
| `exec format error` trong log | image build cho arm64 | build lại với `--platform linux/amd64` |
| api có `RESTARTS 1` ngay lúc đầu, log `duplicate key ... pg_type_typname_nsp_index` | 2 bản api cùng chạy `CREATE TABLE` khi khởi động | tự hết sau khi khởi động lại; về lâu dài tách migrate ra một Job chạy 1 lần |
| `CrashLoopBackOff` | app lỗi khi khởi động | `kubectl logs <pod> --previous` |
| Pod `Pending` | thiếu RAM/CPU | `kubectl describe pod <pod>`, xem phần Events |
