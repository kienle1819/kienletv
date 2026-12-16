# 17. HPA, PodDisruptionBudget và drain node

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [HPA và autoscaling](https://techcoban.com/kubernetes-hpa-autoscaling/) (Phần II, chương 17)

Dùng chart 0.2.0 của [bài 8](../08-rolling-update-hpa) (có HPA 2–5 bản), tạo tải cho api tự tăng bản, rồi thêm PDB và drain một node.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1, Helm v4.3.3, cluster 3 node.

| File | Nội dung |
|---|---|
| [pdb.yaml](pdb.yaml) | PodDisruptionBudget `linkngan-api`, `maxUnavailable: 1` |

## Các bước
```bash
kubectl create namespace lk
kubectl -n lk create secret generic linkngan-db --from-literal=password='<mật-khẩu>'
helm install linkngan ../08-rolling-update-hpa/linkngan -n lk --wait
kubectl -n lk run may --image=curlimages/curl --restart=Never --command -- sleep 1d
kubectl -n lk exec may -- curl -s -X POST http://linkngan-api/api/links -H 'content-type: application/json' -d '{"url":"https://kubernetes.io"}'
# tải 3 phút, thay <mã> bằng code vừa nhận
kubectl -n lk exec may -- sh -c 'for j in $(seq 1 10); do (end=$(($(date +%s)+180)); while [ $(date +%s) -lt $end ]; do curl -s -o /dev/null http://linkngan-api/api/links/<mã>/stats; done) & done; wait'
kubectl -n lk get hpa -w                          # cửa sổ khác: 2 -> 4 -> 5

kubectl -n lk delete pod may                      # Pod trần chặn drain
kubectl apply -f pdb.yaml
kubectl drain <node> --ignore-daemonsets --delete-emptydir-data   # "would violate the pod's disruption budget" rồi thử lại
kubectl uncordon <node>
```

## Dọn dẹp
```bash
kubectl delete -f pdb.yaml
helm uninstall linkngan -n lk && kubectl delete namespace lk
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| TARGETS `<unknown>`, `missing request for cpu` | thiếu `requests.cpu` | đặt requests |
| Hết tải 5 phút mới giảm bản | stabilization window mặc định 300 giây | đúng thiết kế; chỉnh `behavior.scaleDown` |
| `cannot delete Pods that declare no controller` | Pod trần trên node | xoá Pod đó hoặc `--force` |
| Drain xong Postgres `Pending`, `didn't match PersistentVolume's node affinity` | volume `local-path` nằm trên node đang drain | uncordon; dài hạn dùng storage mạng hoặc database có replica |
