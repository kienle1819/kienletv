# 8. Bảo mật container: Trivy, non-root, bớt quyền

▶️ Video: https://youtu.be/qOtX6FcPAaQ · 📚 Chủ đề: [Docker](../)

## Mục tiêu
- Quét lỗ hổng image bằng Trivy, chỉ giữ lại những gì sửa được.
- Chạy container bằng user thường (uid 1000).
- Bớt quyền: hệ thống file chỉ đọc, bỏ mọi capability, chặn leo thang quyền.
- Quét tự động mỗi tuần, báo lỗi qua Healthchecks.

## Bạn cần
- Docker và Docker Compose v2 (máy dev hoặc VPS thử nghiệm).
- Tuỳ chọn: tài khoản [Healthchecks.io](https://healthchecks.io) cho bước 5.

## Các bước

### 1. Build và chạy app
```bash
docker compose up -d --build
curl http://127.0.0.1:3000/
```
**Kiểm tra:** thấy `Xin chào từ KIEN LE TECH · uid 1000`.

### 2. Quét image bằng Trivy
```bash
T="docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache aquasec/trivy:0.69.3"
$T image app:1.0
$T image --severity HIGH,CRITICAL --ignore-unfixed app:1.0
```
> Ghim phiên bản Trivy, đừng dùng `latest`: tháng 3/2026 từng có bản Trivy giả mạo chứa mã độc
> ([GHSA-69fq-xp46-6x23](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23)).

**Kiểm tra:** dòng `Total:` của lệnh lọc là số việc cần làm. Lần đầu chạy chậm vì phải tải cơ sở dữ liệu lỗ hổng.

### 3. Sửa những gì sửa được
```bash
docker compose build --pull     # lấy base image mới nhất, đã vá
docker compose up -d
$T image --severity HIGH,CRITICAL --ignore-unfixed app:1.0
```
Lỗ hổng trong thư viện app: nâng đúng phiên bản ở cột **Fixed** (`npm audit fix`), commit `package-lock.json`, build lại.
Image của người khác (postgres, caddy…): `docker compose pull` để lấy bản vá của cùng tag.

### 4. Kiểm tra non-root và bớt quyền
```bash
docker compose exec app id                      # uid=1000(node)
docker compose exec -u root app touch /x        # Read-only file system
docker compose exec app touch /tmp/x            # ghi được (tmpfs)
docker run --rm -v "$PWD/..:/src" aquasec/trivy:0.69.3 config /src   # quét Dockerfile/compose tìm cấu hình sai
```
Xem [`compose.yaml`](compose.yaml): `read_only`, `tmpfs`, `cap_drop: [ALL]`, `no-new-privileges:true`.

### 5. Quét mỗi tuần
```bash
cp scan.sh /root/scan.sh && chmod +x /root/scan.sh
crontab -e
# 0 6 * * 1 HC_URL=https://hc-ping.com/<UUID> IMAGE=app:1.0 /root/scan.sh >> /var/log/scan.log 2>&1
```
**Kiểm tra:** chạy tay `HC_URL=… /root/scan.sh` rồi xem Healthchecks nhận ping.

## Lỗi hay gặp
| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| `Read-only file system` khi app chạy | app ghi vào thư mục khác ngoài `/tmp` | thêm `tmpfs` hoặc volume cho đúng thư mục đó |
| `EACCES: permission denied` | volume cũ thuộc root | `chown -R 1000:1000` thư mục volume |
| Không mở được cổng 80 | user thường không mở được cổng < 1024 | app nghe cổng ≥ 1024, Caddy đứng trước nhận 80/443 |
| Lần quét đầu rất chậm | Trivy tải cơ sở dữ liệu | giữ volume `trivy-cache` |

> Đừng mount `docker.sock` vào container của app: ai điều khiển được Docker socket là có quyền root trên máy chủ.
> Chỉ mount cho công cụ tin cậy, chạy `--rm`, ghim phiên bản như lệnh Trivy ở trên.

## Dọn dẹp
```bash
docker compose down --rmi local
docker volume rm trivy-cache
```
