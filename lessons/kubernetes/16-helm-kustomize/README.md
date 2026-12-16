# 16. Helm và Kustomize

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Helm chart và Kustomize](https://techcoban.com/helm-chart/) (Phần II, chương 16)

Phần Helm dùng chart của [bài 7](../07-helm-chart) với file giá trị theo môi trường; phần Kustomize đóng gói api của [bài 10](../10-probe-resource) thành base + overlay.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1, Helm v4.3.3, Kustomize v5.8.1 (trong kubectl 1.37).

| File | Nội dung |
|---|---|
| [values-prod.yaml](values-prod.yaml) | giá trị production cho chart linkngan: 3 bản api, `baseUrl` |
| [kustomize/base](kustomize/base) | Deployment + Service api, `configMapGenerator`, nhãn `app.kubernetes.io/part-of` |
| [kustomize/overlays/staging](kustomize/overlays/staging) | namespace `linkngan-staging`, `BASE_URL` staging |
| [kustomize/overlays/prod](kustomize/overlays/prod) | namespace `linkngan`, 3 bản, tag image, `BASE_URL`, patch memory limit 256Mi |

## Helm
```bash
kubectl create namespace lk
kubectl -n lk create secret generic linkngan-db --from-literal=password='<mật-khẩu>'
helm upgrade --install linkngan ../07-helm-chart/linkngan -n lk -f values-prod.yaml
helm history linkngan -n lk
kubectl -n lk get secret -l owner=helm            # mỗi revision là một Secret
```
Không `helm upgrade --set` từng giá trị: lần sau thiếu `--set` nào là giá trị đó quay về mặc định.

## Kustomize
```bash
cd kustomize
kubectl kustomize overlays/prod                   # xem YAML, không apply
kubectl diff -k overlays/prod                     # so với cluster
kubectl apply -k overlays/prod
kubectl -n linkngan get cm -l app.kubernetes.io/part-of=linkngan   # linkngan-config-<hash>
```
Đổi `BASE_URL` trong overlay rồi `apply -k` lại: ConfigMap mới có hash mới, Deployment tự rolling update.

## Dọn dẹp
```bash
helm uninstall linkngan -n lk && kubectl delete namespace lk
```
