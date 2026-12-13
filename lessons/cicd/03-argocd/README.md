# 3. Argo CD: cài và deploy app đầu tiên

📚 Chủ đề: [CI/CD và GitOps](../) · ▶️ Video: sắp ra

Cài Argo CD lên k3s, cho nó deploy chart [linkngan](../../kubernetes/07-helm-chart/linkngan) thẳng từ repo GitHub này,
rồi thử sửa tay, xoá tay, khai sai đường dẫn và xoá Application để xem Argo CD phản ứng thế nào.
Mọi lệnh và số đo đã chạy thật ngày 13/12/2026: k3s v1.37.3+k3s1 trong Docker (arm64), Argo CD v3.6.6, argocd CLI v3.6.6.

| File | Vai trò |
|---|---|
| [`linkngan-app.yaml`](linkngan-app.yaml) | Application: repo + path chart → namespace `linkngan`; có finalizer, `syncPolicy` để sẵn dưới dạng comment |

## Bạn cần
- Cluster k3s ([Kubernetes bài 2](../../kubernetes/02-cai-k3s)), `kubectl`, [`argocd` CLI](https://argo-cd.readthedocs.io/en/stable/cli_installation/) cùng phiên bản với server.
- Image `linkngan-api:1.0` có trong cluster ([Kubernetes bài 3](../../kubernetes/03-pod-deployment-service)).
  Image trên GHCR ([CI/CD bài 2](../02-semver-release-ghcr)) chỉ có bản amd64, nên trên máy ARM cần build và import vào k3s.
- Secret mật khẩu Postgres (tạo tay, **không** nằm trong Git):
  ```bash
  kubectl create namespace linkngan
  kubectl -n linkngan create secret generic linkngan-db --from-literal=password='<mật-khẩu>'
  ```

## Các bước

### 1. Cài Argo CD (ghim phiên bản)
```bash
kubectl create namespace argocd
kubectl apply -n argocd --server-side --force-conflicts \
  -f https://raw.githubusercontent.com/argoproj/argo-cd/v3.6.6/manifests/install.yaml
kubectl -n argocd wait --for=condition=Ready pod --all --timeout=600s
```
`--server-side`: vài CRD của Argo CD quá lớn cho `kubectl apply` thường. Trong lab, 60 tài nguyên, 7 pod Ready sau khoảng 60 giây.

### 2. Đăng nhập
```bash
argocd admin initial-password -n argocd                   # mật khẩu admin cho giao diện web
kubectl -n argocd port-forward svc/argocd-server 8080:443 # web: https://localhost:8080, user admin
# CLI không cần mật khẩu: đi thẳng qua kubeconfig
kubectl config set-context --current --namespace=argocd
argocd login --core
```

### 3. Application đầu tiên
```bash
kubectl apply -f linkngan-app.yaml
argocd app get linkngan        # OutOfSync · Missing: Git có, cluster chưa có
argocd app sync linkngan       # tạo 8 tài nguyên
argocd app wait linkngan --health
```

### 4. Bật tự đồng bộ
```bash
argocd app set linkngan --sync-policy automated --self-heal --auto-prune
```
| Cờ | Ý nghĩa |
|---|---|
| `automated` | Git đổi → tự sync |
| `--self-heal` | cluster bị sửa tay → đưa về đúng Git |
| `--auto-prune` | tài nguyên bị bỏ khỏi Git → xoá khỏi cluster |

Thử: `kubectl -n linkngan scale deploy linkngan-api --replicas=5`. Trong lab, `spec.replicas` về lại 2 sau 0,4 giây;
xoá `deploy linkngan-worker` thì 6 giây sau nó được tạo lại. Muốn đổi số bản: sửa Git (tập sau).

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| `argocd app create` báo `InvalidSpecError … app path does not exist` | sai `path` | sửa path đúng thư mục chart trong repo |
| Application tạo bằng YAML: `Unknown` + `ComparisonError … app path does not exist` | sai `path`, YAML không được kiểm tra lúc tạo | như trên; xem `argocd app get` |
| Xoá Application nhưng pod vẫn chạy | Application không có finalizer | thêm `resources-finalizer.argocd.argoproj.io/foreground` |
| `Warning: metadata.finalizers: "resources-finalizer.argocd.argoproj.io": prefer a domain-qualified finalizer name including a path (/)` | Kubernetes mới cảnh báo tên finalizer không có `/` | dùng bản `…/foreground` (hoặc `…/background`) |
| Xoá app có finalizer nhưng PVC và Secret còn lại | PVC do StatefulSet tạo, Secret tạo tay: Argo CD không quản lý | xoá tay nếu thật sự muốn mất dữ liệu |

## Tốn bao nhiêu tài nguyên
`kubectl top pods -n argocd` trong lab (lúc rảnh): 7 pod dùng tổng **21m CPU, 365 Mi RAM** (controller 134 Mi),
nhiều hơn cả app linkngan 5 pod (khoảng 134 Mi). VPS 2 GB RAM cần tính trước.

## Gỡ
```bash
kubectl -n argocd delete application linkngan   # có finalizer: gỡ luôn tài nguyên của app
kubectl delete namespace argocd
```
