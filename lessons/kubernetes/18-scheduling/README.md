# 18. Scheduling: affinity, taint/toleration, topology spread, PriorityClass

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Kubernetes scheduling](https://techcoban.com/kubernetes-scheduling/) (Phần II, chương 18)

Cần cluster ít nhất 3 node (ví dụ k3s trong Docker: 1 server + 2 agent). Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1, mỗi node 2 CPU.

| File | Nội dung |
|---|---|
| [topology-spread.yaml](topology-spread.yaml) | namespace `xep-lich`, Deployment `web` 6 bản rải đều theo node, `nodeTaintsPolicy: Honor` |
| [anti-affinity.yaml](anti-affinity.yaml) | 4 bản, bắt buộc khác node: bản thứ 4 Pending trên cluster 3 node |
| [dedicated-node.yaml](dedicated-node.yaml) | `db` chỉ chạy trên node có nhãn `dedicated=db` (toleration + node affinity) |
| [priority.yaml](priority.yaml) | PriorityClass `thap`/`cao`, Deployment `lap-day` xin 1500m CPU mỗi bản |
| [quan-trong.yaml](quan-trong.yaml) | Pod ưu tiên `cao` đuổi một Pod `lap-day` |

## Các bước
```bash
kubectl apply -f topology-spread.yaml
kubectl -n xep-lich get pods -l app=web -o jsonpath='{range .items[*]}{.spec.nodeName}{"\n"}{end}' | sort | uniq -c

kubectl apply -f anti-affinity.yaml               # 1 bản Pending: didn't match pod anti-affinity rules

kubectl label node <node> dedicated=db
kubectl taint node <node> dedicated=db:NoSchedule
kubectl apply -f dedicated-node.yaml              # db chỉ nằm trên <node>
# Bỏ dòng nodeTaintsPolicy trong topology-spread.yaml, scale web 0 -> 6: 4 bản Pending

kubectl taint node <node> dedicated=db:NoSchedule-   # gỡ taint trước khi thử priority
kubectl apply -f priority.yaml
kubectl apply -f quan-trong.yaml
kubectl -n xep-lich get events | grep -i preempt
```

## Dọn dẹp
```bash
kubectl delete namespace xep-lich
kubectl delete priorityclass thap cao
kubectl label node <node> dedicated-
```
