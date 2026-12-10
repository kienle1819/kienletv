# 2. Cài k3s trên VPS, dùng kubectl từ máy mình

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Cài một cluster k3s một node lên VPS Ubuntu 24.04, khoá cổng API bằng firewall và điều khiển nó bằng `kubectl` từ máy bạn qua SSH tunnel.
Mọi bước đã chạy thật trên droplet DigitalOcean 1 vCPU / 2 GB (Ubuntu 24.04.5, k3s v1.37.3+k3s1).

## Bạn cần
- Một VPS Ubuntu 24.04, **tối thiểu 2 GB RAM**, đăng nhập SSH bằng key.
- `kubectl` trên máy bạn (cùng phiên bản chính với k3s, lệch tối đa 1 bản minor).

## Các bước

### 1. Cài k3s (trên VPS)
```bash
ssh root@<ip>
curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION=v1.37.3+k3s1 sh -
```
Bỏ `INSTALL_K3S_VERSION` để lấy bản stable mới nhất. Script tải binary từ GitHub releases của k3s, kiểm tra sha256,
tạo service systemd `k3s` và các lệnh `kubectl`, `crictl`, `k3s-uninstall.sh`.

**Kiểm tra:**
```bash
systemctl is-active k3s     # active
kubectl get nodes           # STATUS Ready
kubectl get pods -A         # coredns, traefik, local-path-provisioner, metrics-server: Running/Completed
```
Một node k3s rảnh tay đã dùng khoảng 1,2 GB RAM (`kubectl top node`), vì vậy 1 GB là không đủ.

### 2. Khoá cổng 6443
k3s mở API server ở cổng **6443 trên mọi địa chỉ**. VPS không có firewall thì ai cũng gọi tới được
(`curl -k https://<ip>:6443/version` trả về `401 Unauthorized`: không vào được, nhưng đang bị phơi ra).
```bash
ufw allow OpenSSH
ufw allow from 10.42.0.0/16 to any   # mạng pod của k3s
ufw allow from 10.43.0.0/16 to any   # mạng service của k3s
ufw --force enable
```
Hai dòng `10.42/10.43` là bắt buộc khi bật ufw với k3s, thiếu thì pod không gọi được nhau.

**Kiểm tra (từ máy bạn):** `curl -k -m 5 https://<ip>:6443/version` phải bị timeout.

### 3. kubectl từ máy bạn qua SSH tunnel
```bash
scp root@<ip>:/etc/rancher/k3s/k3s.yaml ~/.kube/k3s-vps.yaml
chmod 600 ~/.kube/k3s-vps.yaml
ssh -fN -L 6443:127.0.0.1:6443 root@<ip>       # mở tunnel, chạy nền
export KUBECONFIG=~/.kube/k3s-vps.yaml
kubectl get nodes
```
File kubeconfig đã trỏ sẵn `https://127.0.0.1:6443`, nên đi qua tunnel không cần sửa gì.
> `k3s.yaml` là quyền **admin** của cả cluster. Không commit, không gửi qua chat.

### 4. Deploy thử
```bash
kubectl apply -f hello.yaml
kubectl rollout status deploy/hello
kubectl port-forward svc/hello 8080:80     # mở http://localhost:8080 → "Welcome to nginx!"
```

### 5. Dọn dẹp
```bash
kubectl delete -f hello.yaml
# Gỡ hẳn k3s khỏi VPS (xoá cluster và dữ liệu):
/usr/local/bin/k3s-uninstall.sh
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| `kubectl` báo `connection refused` 127.0.0.1:6443 | tunnel chưa mở hoặc đã tắt | chạy lại `ssh -fN -L 6443:...` |
| Pod `Pending`, node `MemoryPressure` | VPS 1 GB RAM | dùng VPS 2 GB |
| Pod gọi nhau / DNS không được sau khi bật ufw | thiếu rule 10.42.0.0/16 và 10.43.0.0/16 | thêm 2 rule ở bước 2 |
| Cảnh báo lệch phiên bản kubectl | kubectl máy bạn cũ hơn server quá 1 bản | cập nhật kubectl |
