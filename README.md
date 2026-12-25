# KIEN LE TECH · Tutorials

Code và hướng dẫn thực hành cho các video trên kênh YouTube **KIEN LE TECH** (*Explain Tech. Simply.*).

## Chủ đề (series mới)

| Chủ đề | Thư mục | Ghi chú |
|---|---|---|
| Docker: từ máy dev lên VPS production | [lessons/docker](lessons/docker) | bài 4–12 |
| Kubernetes: k3s, Helm từ cơ bản đến production | [lessons/kubernetes](lessons/kubernetes) | bài 2–8 |
| CI/CD và GitOps: GitHub Actions, Argo CD | [lessons/cicd](lessons/cicd) | bài 1–6 |
| DevSecOps: bảo mật pipeline, container, Kubernetes | [lessons/devsecops](lessons/devsecops) | bài 1–6 |
| Giám sát trên Kubernetes: Prometheus, Grafana | [lessons/monitoring](lessons/monitoring) | bài 1–8 |
| Rust cho người làm DevOps | [lessons/rust](lessons/rust) | bài 1 |
| System design: Load Balancer, API Gateway | [lessons/system-design](lessons/system-design) | bài 1 |
| Mạng cho DevOps: localhost, 127.0.0.1, 0.0.0.0 | [lessons/networking](lessons/networking) | bài 1 |

App dùng chung cho các bài từ Docker 11 trở đi: [apps/linkngan](apps/linkngan) (rút gọn link: web, api, postgres, redis, worker).

### Cách dùng

1. Xem video, mở thư mục bài tương ứng (link có trong mô tả video).
2. Làm theo `README.md` của bài; mỗi bước có lệnh kiểm tra "làm đúng chưa".
3. Thử trên máy ảo hoặc VPS thử nghiệm trước, đừng thử thẳng trên server đang chạy thật.

Trong `lessons/` và `apps/` không có file `.env` thật hay bí mật nào: chỉ có `*.example`.

## Homelab (video cũ)

File compose và ghi chú của các video trước, giữ nguyên nội dung, nay nằm trong [homelab/](homelab).

| Nhóm | Thư mục |
|---|---|
| Reverse proxy, SSL, tên miền | [caddy](homelab/caddy) · [traefik](homelab/traefik) · [nginx](homelab/nginx) · [docker-nginx-auto-ssl](homelab/docker-nginx-auto-ssl) · [npm-goaccess](homelab/npm-goaccess) · [zoraxy](homelab/zoraxy) · [duckdns](homelab/duckdns) |
| Giám sát | [prometheus-grafana](homelab/prometheus-grafana) · [docker-monitoring-stack](homelab/docker-monitoring-stack) · [docker-grafana-loki](homelab/docker-grafana-loki) · [zabbix](homelab/zabbix) · [beszel](homelab/beszel) · [uptime-kuma](homelab/uptime-kuma) |
| CI/CD, IaC, Kubernetes | [jenkins-101](homelab/jenkins-101) · [gitlab-runner](homelab/gitlab-runner) · [argocd-tutorial](homelab/argocd-tutorial) · [helm-webapp](homelab/helm-webapp) · [terraform](homelab/terraform) · [node](homelab/node) |
| Ứng dụng tự host | [arcane](homelab/arcane) · [memos](homelab/memos) · [nexterm](homelab/nexterm) · [guacamole](homelab/guacamole) · [pihole](homelab/pihole) · [wordpress](homelab/wordpress) · [wormhole](homelab/wormhole) · [dokemondata](homelab/dokemondata) · [docker-vpn](homelab/docker-vpn) |
| Linux, mạng, VoIP | [iptables](homelab/iptables) · [asterisk](homelab/asterisk) · [scripts](homelab/scripts) · [sysops-roadmap](homelab/sysops-roadmap) |

Link cũ dạng `github.com/kienle1819/kienletv/tree/main/<tên>` giờ là `…/tree/main/homelab/<tên>`.

## Playlist

- [DevOps](https://www.youtube.com/playlist?list=PLEpJ2JwS52iA-WNnvcWXiVqGbIxkt0pPO)
- [Linux](https://www.youtube.com/playlist?list=PLEpJ2JwS52iBukVgkFt8ijoWggD3sESmD)
- [FreePBX / FusionPBX](https://www.youtube.com/playlist?list=PLEpJ2JwS52iCeO46gCAo-3q8L1nUSPeZZ)
- [Git](https://www.youtube.com/playlist?list=PLEpJ2JwS52iDFkODoPjahyQb65oKqlpaP)
- [VPS](https://www.youtube.com/playlist?list=PLEpJ2JwS52iA2n6Bcx75AEHE_zVoAWTBy)

## Kết nối

🎥 [YouTube](https://www.youtube.com/channel/UC2So3jI5sB6kG0F6eDhexPQ?sub_confirmation=1) · 💼 [Facebook](https://facebook.com/kienletv) · 🎙 [TikTok](https://www.tiktok.com/@kienletv) · 📚 [Blog](https://vuihoctech.com) · 🌐 [techcoban.com](https://techcoban.com)

[![Star History Chart](https://api.star-history.com/svg?repos=kienle1819/kienletv&type=Date)](https://www.star-history.com/#kienle1819/kienletv&Date)
