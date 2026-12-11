# 4. Ingress + HTTPS tự động: Traefik có sẵn của k3s + cert-manager

📚 Chủ đề: [Kubernetes](../) · ▶️ Video: sắp ra

Mở app [linkngan](../../../apps/linkngan) ra ngoài theo tên miền bằng Ingress (Traefik có sẵn trong k3s),
rồi để cert-manager tự xin và tự gia hạn cert Let's Encrypt.
Mọi lệnh và output trong video đã chạy thật trên k3s v1.37.3+k3s1, Traefik 3.7.19, cert-manager v1.21.3.

| File | Nội dung |
|---|---|
| [ingress.yaml](ingress.yaml) | Ingress `api`: tên miền → Service `api`, chưa có HTTPS |
| [issuer.yaml](issuer.yaml) | 2 ClusterIssuer: `letsencrypt-staging` và `letsencrypt` (prod), HTTP-01 qua Traefik |
| [ingress-https.yaml](ingress-https.yaml) | Ingress `api` + annotation `cert-manager.io/cluster-issuer` + khối `tls` |
| [redirect.yaml](redirect.yaml) | Middleware Traefik: http → https |
| [pebble.yaml](pebble.yaml) | chỉ để tập trên máy: server ACME thử nghiệm Pebble + ClusterIssuer `pebble` |

## Bạn cần
- App linkngan đang chạy trên k3s ([bài 3](../03-pod-deployment-service)).
- Một tên miền có bản ghi A trỏ về IP VPS, và cổng **80** + **443** mở ở `ufw` lẫn firewall của nhà cung cấp.
  HTTP-01 luôn đi qua cổng 80, kể cả khi bạn chỉ dùng HTTPS.

Trong các file, đổi `link.172-17-0-2.sslip.io` thành tên miền của bạn.

## Các bước

### 1. Ingress: mở app theo tên miền
```bash
kubectl -n kube-system get svc traefik      # LoadBalancer, EXTERNAL-IP = IP VPS
curl -si http://<tên-miền>/                 # 404 page not found: Traefik chưa có luật
kubectl apply -f ingress.yaml
kubectl get ingress                         # ADDRESS phải có IP
curl -si http://<tên-miền>/healthz          # 200 {"ok":true}
curl -sS https://<tên-miền>/healthz         # lỗi: self-signed (TRAEFIK DEFAULT CERT)
```

### 2. Cài cert-manager
```bash
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/v1.21.3/cert-manager.yaml
kubectl -n cert-manager rollout status deploy/cert-manager-webhook
kubectl -n cert-manager get pods            # 3 pod Running
```

### 3. ClusterIssuer
```bash
kubectl apply -f issuer.yaml
kubectl get clusterissuer                   # READY True
```
Lần đầu, sửa annotation trong `ingress-https.yaml` thành `letsencrypt-staging`. Prod giới hạn 5 cert trùng
đúng bộ tên miền mỗi 7 ngày; staging rộng hơn nhiều nhưng cert không được trình duyệt tin.

### 4. Gắn HTTPS vào Ingress
```bash
kubectl apply -f ingress-https.yaml
kubectl get certificate,order,challenge     # False / pending lúc đầu
kubectl get ingress                         # thêm cm-acme-http-solver-xxxxx (Ingress tạm trả token)
kubectl get certificate                     # vài chục giây sau: READY True
kubectl describe certificate api-tls        # Events + Renewal Time (30 ngày trước hạn)
curl -sSv https://<tên-miền>/healthz -o /dev/null   # SSL certificate verify ok
```
Staging chạy được rồi thì đổi annotation sang `letsencrypt`, apply lại, `kubectl delete secret api-tls` để xin cert thật.

### 5. http → https
```bash
kubectl apply -f redirect.yaml
kubectl annotate ingress api traefik.ingress.kubernetes.io/router.middlewares=default-https@kubernetescrd
curl -sI http://<tên-miền>/healthz          # 308 Permanent Redirect → https://
kubectl set env deploy/api BASE_URL=https://<tên-miền>
```
Redirect không chặn gia hạn: cert-manager dùng Ingress tạm riêng cho `/.well-known/acme-challenge/`.

## Tập trên máy, chưa có VPS
Let's Encrypt phải gọi được vào tên miền qua internet, nên trên máy (k3s trong Docker, xem [bài 3](../03-pod-deployment-service))
dùng [Pebble](https://github.com/letsencrypt/pebble), server ACME thử nghiệm của Let's Encrypt, cùng quy trình Order/Challenge HTTP-01:
```bash
kubectl apply -f pebble.yaml                # Pebble + ClusterIssuer "pebble"
kubectl -n kube-system get svc traefik      # lấy EXTERNAL-IP, ví dụ 172.17.0.2
# host trong các file: link.<IP, chấm đổi thành gạch>.sslip.io, ví dụ link.172-17-0-2.sslip.io
sed 's/cluster-issuer: letsencrypt/cluster-issuer: pebble/' ingress-https.yaml | kubectl apply -f -
```
Máy Mac không gọi thẳng được IP trong Docker, nên gọi thử từ một pod:
```bash
kubectl run may --image=curlimages/curl --command -- sleep infinity
kubectl exec may -- curl -sk https://pebble.pebble.svc:15000/roots/0 -o /tmp/pebble-root.pem
kubectl exec may -- curl -sS --cacert /tmp/pebble-root.pem https://link.172-17-0-2.sslip.io/healthz
```

## Dọn dẹp
```bash
kubectl delete -f redirect.yaml -f ingress-https.yaml -f issuer.yaml
kubectl delete secret api-tls
kubectl delete -f https://github.com/cert-manager/cert-manager/releases/download/v1.21.3/cert-manager.yaml
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Challenge kẹt `pending`, `failed to perform self check GET request … context deadline exceeded` | tên miền chưa trỏ về VPS, hoặc cổng 80 bị chặn | `dig +short <tên-miền>` phải ra IP VPS; mở 80 ở `ufw` và firewall nhà cung cấp; cert-manager tự thử lại |
| Ingress tạo được nhưng `ADDRESS` trống, gọi vào ra `404 page not found` | `ingressClassName` sai (ví dụ `nginx`), k3s chỉ có `traefik` | `kubectl get ingressclass`, sửa cho khớp |
| `too many certificates` | đụng giới hạn prod | chờ hết 7 ngày; thử bằng `letsencrypt-staging` |
| `READY True` nhưng trình duyệt vẫn báo không tin | đang dùng staging | đổi annotation sang `letsencrypt`, xoá Secret để xin lại |
| Cert của tên miền này bị thay bằng cert tên miền khác | 2 Ingress dùng chung `secretName` | mỗi tên miền một Secret |
