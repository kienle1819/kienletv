# 13. Job, CronJob, DaemonSet

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Job, CronJob và DaemonSet](https://techcoban.com/kubernetes-job-cronjob-daemonset/) (Phần II, chương 13)

Migration chạy một lần bằng Job, backup Postgres mỗi đêm bằng CronJob, agent chạy trên mọi node bằng DaemonSet.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1, cluster 3 node.

| File | Nội dung |
|---|---|
| [migrate-job.yaml](migrate-job.yaml) | Job `migrate`: `backoffLimit`, `activeDeadlineSeconds`, `ttlSecondsAfterFinished` |
| [backup-cronjob.yaml](backup-cronjob.yaml) | PVC `backup` + CronJob `pg-backup` lúc 2:00 giờ Việt Nam, giữ 7 bản |
| [node-agent-daemonset.yaml](node-agent-daemonset.yaml) | DaemonSet `node-agent`, lấy tên node bằng Downward API |

## Bạn cần
- Postgres StatefulSet của [bài 6](../06-pvc-statefulset), Secret `linkngan-db`, ConfigMap `linkngan-config`.

## Các bước
```bash
kubectl apply -f migrate-job.yaml
kubectl wait --for=condition=complete job/migrate --timeout=90s
kubectl logs job/migrate                          # migrate xong

kubectl apply -f backup-cronjob.yaml
kubectl get cronjob pg-backup                     # TIMEZONE Asia/Ho_Chi_Minh
kubectl create job --from=cronjob/pg-backup backup-thu   # chạy thử ngay
kubectl logs job/backup-thu                       # đã ghi /backup/linkngan-....sql.gz

kubectl apply -f node-agent-daemonset.yaml
kubectl get daemonset node-agent                  # DESIRED = số node
kubectl logs -l app=node-agent --prefix
```

## Dọn dẹp
```bash
kubectl delete -f node-agent-daemonset.yaml -f backup-cronjob.yaml -f migrate-job.yaml
kubectl delete job backup-thu
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Job `Failed`, `BackoffLimitExceeded` | container thoát mã khác 0 quá số lần | `kubectl logs <pod-lỗi>` (Pod lỗi được giữ lại khi `restartPolicy: Never`) |
| CronJob chạy lệch 7 tiếng | thiếu `timeZone` | `timeZone: Asia/Ho_Chi_Minh` |
| `pg_dump: server version mismatch` | image client cũ hơn server | dùng `postgres` cùng bản major |
| DaemonSet DESIRED ít hơn số node | node có taint | thêm `tolerations` |
