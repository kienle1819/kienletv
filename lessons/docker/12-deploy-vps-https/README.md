# 12. Deploy app lên VPS từ A–Z: VPS trống → HTTPS với Docker Compose

▶️ Video: https://youtu.be/5mG7yO_Apzw · 📚 Chủ đề: [Docker](../) · 🧩 App: [apps/linkngan](../../../apps/linkngan)

Đưa app 5 service của [bài 11](../11-compose-multi-service) lên một VPS Ubuntu 24.04 mới, có domain và HTTPS thật.
Mọi bước đã chạy thật trên droplet DigitalOcean 1 vCPU / 1 GB (Docker 29, Compose v5).

## Bạn cần
- Một VPS Ubuntu 24.04, tối thiểu 1 GB RAM, đã gắn SSH key cho `root` khi tạo.
- Một domain (hoặc subdomain) bạn quản lý DNS.
- Máy bạn có SSH key (`~/.ssh/id_ed25519`).

## Các bước

### 1. Dọn VPS mới (chạy một lần, bằng root)
```bash
scp setup-vps.sh root@<ip>:
ssh root@<ip> 'bash setup-vps.sh'
```
[`setup-vps.sh`](setup-vps.sh) làm 5 việc: tạo user `deploy` (dùng chung key của root), tắt đăng nhập root và mật khẩu,
bật `ufw` chỉ cho 22/80/443, thêm 1 GB swap, cài Docker kèm log xoay vòng.

**Kiểm tra:**
```bash
ssh root@<ip>             # Permission denied (publickey)
ssh deploy@<ip> 'docker compose version && sudo ufw status && free -m'
```
> Nhóm `docker` có quyền tương đương root. Chỉ thêm user bạn tin.

### 2. Trỏ domain về VPS
Tạo bản ghi **A** `link.example.com → <ip>`. Trên Cloudflare để **DNS only** (mây xám) lúc xin chứng chỉ lần đầu.
```bash
dig +short link.example.com    # phải ra đúng <ip>
```

### 3. Lấy code và tạo `.env`
```bash
ssh deploy@<ip>
git clone https://github.com/kienle1819/kienletv.git tutorials
cd tutorials/lessons/docker/12-deploy-vps-https
cp .env.example .env
nano .env      # DOMAIN=link.example.com, POSTGRES_PASSWORD=$(openssl rand -hex 16)
chmod 600 .env
```

### 4. Chạy
```bash
docker compose up -d --build --wait
docker compose ps
```
**Kiểm tra:** 5 service `Up`, `api` `postgres` `redis` là `healthy`. Lần đầu build mất khoảng 40 giây trên VPS 1 GB.

### 5. HTTPS tự động
[`Caddyfile`](Caddyfile) chỉ cần `{$DOMAIN} { ... }`: Caddy tự xin chứng chỉ Let's Encrypt, tự gia hạn, tự chuyển HTTP sang HTTPS.
```bash
curl -sI http://link.example.com | head -3       # 308 → https://
curl -sI https://link.example.com | head -1      # HTTP/2 200
curl -s -X POST https://link.example.com/api/links -H 'content-type: application/json' \
  -d '{"url":"https://techcoban.com/hoc/docker/"}'
```
Chứng chỉ nằm trong volume `caddy_data`. Đừng xoá volume này: Let's Encrypt giới hạn số lần cấp lại.

### 6. Backup và khôi phục database
```bash
./backup.sh                                   # backups/linkngan-<ngày>.dump, giữ 7 bản
crontab -e                                    # 0 3 * * * cd ~/tutorials/lessons/docker/12-deploy-vps-https && ./backup.sh
docker compose exec -T postgres pg_restore -U linkngan -d linkngan --clean --if-exists < backups/<file>.dump
```
**Kiểm tra:** xoá thử `DELETE FROM links`, link trả 404; restore xong link và số click quay lại.
Chép thư mục `backups/` ra khỏi VPS (bài 7: restic) thì mới gọi là backup.

### 7. Cập nhật và quay lại bản cũ
```bash
git pull && docker compose up -d --build --wait        # cập nhật
git log --oneline -3
git checkout <commit-cũ> && docker compose up -d --build --wait   # rollback
```
`--wait` trả lỗi nếu service mới không healthy: script deploy dừng lại thay vì báo thành công.

### 8. Reboot thử
```bash
sudo reboot
```
**Kiểm tra:** khoảng 30 giây sau trang chạy lại, vì mọi service có `restart: unless-stopped`.

## Checklist trước khi chạy thật
- [ ] Đăng nhập bằng key, root và mật khẩu đã tắt
- [ ] Chỉ mở 22/80/443 (ufw **và** firewall của nhà cung cấp)
- [ ] Database, Redis **không** có `ports:` (Docker mở cổng vượt qua ufw)
- [ ] `.env` quyền 600, không commit
- [ ] Mỗi service có giới hạn RAM và log xoay vòng
- [ ] Backup chạy hằng đêm và **đã thử restore**
- [ ] Reboot thử, app tự chạy lại

## Lỗi hay gặp
| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Caddy log `challenge failed`, không có HTTPS | DNS chưa trỏ đúng IP, hoặc cổng 80 bị chặn | `dig +short <domain>`, mở 80/443 ở cả ufw và firewall cloud |
| `too many certificates` | xoá volume `caddy_data` rồi xin lại nhiều lần | giữ volume; thử nghiệm thì dùng staging |
| Build bị `Killed` | VPS 1 GB hết RAM | thêm swap (setup-vps.sh đã làm) |
| Postgres mở ra Internet dù ufw chặn | thêm `ports: 5432:5432` | bỏ `ports`, Docker ghi luật iptables trước ufw |
| `permission denied ... docker.sock` | user chưa vào nhóm docker | đăng xuất rồi SSH lại sau setup |

## Dọn dẹp
```bash
docker compose down -v     # xoá cả dữ liệu và chứng chỉ
```
Rồi xoá VPS và bản ghi DNS trên nhà cung cấp.
