# 11. Storage: PV, PVC, StorageClass

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Persistent Volume](https://techcoban.com/kubernetes-persistent-volume/) (Phần II, chương 11)

Một PVC trên StorageClass `local-path` của k3s và Pod ghi file vào đó; xem PV được tạo ở đâu, vì sao Pod bị gắn vào node.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1, cluster 3 node.

| File | Nội dung |
|---|---|
| [pvc-demo.yaml](pvc-demo.yaml) | PVC `du-lieu` 100Mi RWO + Pod `ghi-file` ghi ngày giờ vào `/data/nhat-ky.txt` |

## Các bước
```bash
kubectl get storageclass                          # local-path (default), WaitForFirstConsumer
kubectl apply -f pvc-demo.yaml
kubectl get pvc du-lieu                           # Pending, rồi Bound khi Pod được xếp lịch
kubectl get pv -o jsonpath='{.items[0].spec.hostPath.path}'
kubectl get pv -o jsonpath='{.items[0].spec.nodeAffinity}'

# PV gắn vào node: cordon node đó rồi tạo lại Pod -> Pending
NODE=$(kubectl get pod ghi-file -o jsonpath='{.spec.nodeName}')
kubectl delete pod ghi-file && kubectl cordon $NODE
kubectl apply -f pvc-demo.yaml
kubectl describe pod ghi-file | grep FailedScheduling   # didn't match PersistentVolume's node affinity
kubectl uncordon $NODE
kubectl exec ghi-file -- cat /data/nhat-ky.txt    # dữ liệu cũ vẫn còn
```

## Dọn dẹp
```bash
kubectl delete -f pvc-demo.yaml                   # reclaimPolicy Delete: PV và dữ liệu bị xoá theo
```
