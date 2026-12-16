# 10. Probe và resources: liveness, readiness, startup, requests/limits, QoS, quota

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Probe và resources](https://techcoban.com/kubernetes-probe-resource/) (Phần II, chương 10)

api và worker của linkngan có đủ 3 probe, requests/limits; thêm LimitRange và ResourceQuota cho namespace.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1, cluster 3 node.

| File | Nội dung |
|---|---|
| [api.yaml](api.yaml) | api (startupProbe `/metrics`, readinessProbe `/healthz`, livenessProbe `/metrics`, requests/limits, `maxSurge: 1`/`maxUnavailable: 0`) + Service + worker |
| [quota.yaml](quota.yaml) | LimitRange `mac-dinh` (requests/limits mặc định) và ResourceQuota `tong` |
| [oom.yaml](oom.yaml) | Pod `an-ram` vượt memory limit 32Mi để xem OOMKilled |

## Bạn cần
- Namespace `linkngan`, Secret `linkngan-db`, ConfigMap `linkngan-config` ([bài 5](../05-configmap-secret)), Postgres và Redis đang chạy ([bài 3](../03-pod-deployment-service)).

## Các bước
```bash
kubectl apply -f api.yaml
kubectl get pods -l app=api                       # 2/2 Ready

# readiness: Redis tắt thì api bị rút khỏi Service, KHÔNG restart
kubectl scale deploy/redis --replicas=0
kubectl get pods -l app=api                       # 0/1 Running, RESTARTS 0
kubectl describe svc api | grep Endpoints         # trống
kubectl scale deploy/redis --replicas=1

# OOMKilled
kubectl apply -f oom.yaml
kubectl get pod an-ram -o jsonpath='{.status.containerStatuses[0].state.terminated}'   # reason OOMKilled, exitCode 137

# QoS, mức dùng thật
kubectl get pod -l app=api -o jsonpath='{.items[0].status.qosClass}'   # Burstable
kubectl top pods

# LimitRange + ResourceQuota
kubectl apply -f quota.yaml
kubectl describe resourcequota tong
kubectl scale deploy/api --replicas=20            # dừng ở giới hạn quota, event FailedCreate exceeded quota
```

## Dọn dẹp
```bash
kubectl scale deploy/api --replicas=2
kubectl delete -f quota.yaml -f oom.yaml
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| RESTARTS tăng khi Redis/Postgres chậm | livenessProbe gọi endpoint phụ thuộc DB | liveness chỉ hỏi process (`/metrics`), readiness mới hỏi DB |
| Pod `OOMKilled`, exit 137 | vượt memory limit | tăng limit nếu app cần, sửa rò rỉ nếu RAM tăng mãi |
| `0/3 nodes are available: 3 Insufficient cpu` | requests lớn hơn chỗ trống trên mọi node | giảm requests hoặc thêm node |
| `exceeded quota: tong` | namespace vượt ResourceQuota | tăng quota hoặc giảm replicas/requests |
| `must specify limits.memory` | quota có `limits.memory` mà Pod thiếu limit, không có LimitRange | thêm LimitRange mặc định hoặc đặt limit |
