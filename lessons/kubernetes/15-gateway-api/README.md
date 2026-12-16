# 15. Gateway API trên k3s với Traefik

📚 Chủ đề: [Kubernetes](../) · 📖 Ebook: [Kubernetes Gateway API](https://techcoban.com/tim-hieu-ve-kubernetes-gateway-api-voi-kong-ingress-controller/) (Phần II, chương 15)

Chuyển Ingress HTTPS của [bài 4](../04-ingress-https) sang Gateway + HTTPRoute, dùng ReferenceGrant cho cert ở namespace khác, rồi canary 90/10 và theo header.
Mọi lệnh và output đã chạy thật trên k3s v1.37.3+k3s1 (Traefik 3.7.19, Gateway API CRD v1.7.0 có sẵn), cluster 3 node.

| File | Nội dung |
|---|---|
| [traefik-gateway-config.yaml](traefik-gateway-config.yaml) | HelmChartConfig bật provider Gateway API cho Traefik của k3s |
| [gateway.yaml](gateway.yaml) | Namespace `ha-tang`, Gateway `web` (listener http 8000, https 8443), ReferenceGrant cho Secret `api-tls` |
| [httproute.yaml](httproute.yaml) | HTTPRoute `api-http` (redirect https) và `api` (→ Service api) |
| [canary.yaml](canary.yaml) | Deployment/Service `api-v2` + HTTPRoute `api` chia 90/10, header `x-canary: 1` vào v2 |

Tên miền trong file là `link.172-18-0-2.sslip.io` (IP node của cluster lab); đổi thành tên miền của bạn.
Secret `api-tls` là cert cert-manager đã xin ở [bài 4](../04-ingress-https).

## Các bước
```bash
kubectl apply -f traefik-gateway-config.yaml
kubectl get gatewayclass                          # traefik  ACCEPTED True (khoảng nửa phút)
kubectl delete ingress api                        # gỡ Ingress cũ cùng host
kubectl apply -f gateway.yaml
kubectl -n ha-tang get gateway web                # PROGRAMMED True
kubectl apply -f httproute.yaml
kubectl get httproute api -o jsonpath='{.status.parents[0].conditions}'   # NotAllowedByListeners
kubectl label namespace linkngan gateway-access=true
curl -sI http://<tên-miền>/healthz                # 301 -> https
curl -s https://<tên-miền>/healthz

kubectl apply -f canary.yaml
for i in $(seq 1 200); do curl -s https://<tên-miền>/healthz; echo; done | sort | uniq -c   # khoảng 180 dev / 20 v2
curl -s -H 'x-canary: 1' https://<tên-miền>/healthz   # luôn v2
```

## Dọn dẹp
```bash
kubectl delete -f canary.yaml
kubectl delete -f httproute.yaml --ignore-not-found
kubectl delete -f gateway.yaml
kubectl label namespace linkngan gateway-access-
```

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| `kubectl get gatewayclass` trống | Traefik chưa bật Gateway API | apply `traefik-gateway-config.yaml` |
| HTTPRoute `Accepted=False (NotAllowedByListeners)` | namespace không khớp `allowedRoutes` | gắn nhãn `gateway-access=true` |
| Listener https `RefNotPermitted … missing ReferenceGrant` | Secret ở namespace khác | tạo ReferenceGrant ở namespace chứa Secret |
| Gateway `PROGRAMMED False`, `PortUnavailable … no matching entryPoint for port 80` | Traefik cần cổng entrypoint | listener dùng 8000/8443 |
