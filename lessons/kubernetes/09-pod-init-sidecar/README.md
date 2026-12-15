# 9. Pod: init container, native sidecar và CrashLoopBackOff

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Kubernetes Pod là gì](https://techcoban.com/kubernetes-pod-la-gi/) (Phần I, chương 5)

Một Pod có init container chờ Redis, một native sidecar đọc log và container chính ghi log, dùng chung volume `emptyDir`.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1.

| File | Nội dung |
|---|---|
| [pod-sidecar.yaml](pod-sidecar.yaml) | init container `cho-redis`, sidecar `log-shipper` (`restartPolicy: Always`), container `app` |

## Bạn cần
- Cluster k3s và `kubectl` ([bài 2](../02-cai-k3s)). Native sidecar cần Kubernetes từ 1.33.

## Các bước

### 1. Init container chờ phụ thuộc
```bash
kubectl apply -f pod-sidecar.yaml
kubectl get pod app-co-sidecar                     # Init:0/2
kubectl logs app-co-sidecar -c cho-redis --tail=2  # nc: bad address 'redis' / chờ redis...
```

### 2. Tạo Redis, Pod tự chạy tiếp
```bash
kubectl create deployment redis --image=redis:8-alpine
kubectl expose deployment redis --port=6379
kubectl get pod app-co-sidecar -w                  # tới 2/2 Running (có thể mất vài chục giây)
kubectl logs app-co-sidecar -c log-shipper --tail=3
```

### 3. CrashLoopBackOff
```bash
kubectl run hong --image=busybox:1.37 -- sh -c 'echo "không kết nối được DB"; exit 1'
kubectl get pod hong -w                            # Error ↔ CrashLoopBackOff, RESTARTS tăng dần
kubectl logs hong
kubectl get events --field-selector involvedObject.name=hong,reason=BackOff
```

## Dọn dẹp
```bash
kubectl delete -f pod-sidecar.yaml
kubectl delete pod hong
kubectl delete deployment,service redis
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| Kẹt `Init:0/2` dù Redis đã chạy | CoreDNS còn nhớ câu trả lời "không tồn tại", hoặc Redis đang kéo image | đợi thêm; `kubectl logs ... -c cho-redis` |
| Init container dùng `nslookup` không bao giờ thoát | `nslookup` của busybox trả mã 1 khi một lần thử theo search domain thất bại | thử cổng bằng `nc -z <tên> <cổng>` |
| `Init:CrashLoopBackOff` | init container thoát với mã khác 0 | `kubectl logs <pod> -c <tên-init>` |
