# 9. GitHub Actions deploy Docker lên VPS

▶️ Video: https://youtu.be/98GPVS1qvaI · 📚 Chủ đề: [Docker](../)

`git push` lên `main` → GitHub Actions build image → Trivy quét → đẩy lên GHCR → SSH vào VPS → `docker compose up -d --wait`.

## Mục tiêu
- Workflow build, quét và đẩy image theo mã commit (không dùng `latest`).
- Khoá SSH chỉ chạy được **một lệnh** deploy, không mở được shell.
- Deploy chờ container healthy; lỗi thì dừng, bản cũ vẫn chạy.

## Bạn cần
- Repo app trên GitHub có `Dockerfile` (dùng [`../app`](../app) nếu chưa có).
- VPS có Docker Compose v2, đã làm bài 3 (app chạy bằng compose ở `/root/app`).

## File trong bài

| File | Đặt ở đâu |
|---|---|
| [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) | `.github/workflows/deploy.yml` trong **repo app của bạn** (thư mục này chỉ là mẫu, nó không chạy ở repo tutorials) |
| [`deploy-app`](deploy-app) | `/usr/local/bin/deploy-app` trên VPS |
| [`compose.yaml`](compose.yaml), [`.env.example`](.env.example) | `/root/app/compose.yaml`, `/root/app/.env` trên VPS |
| [`authorized_keys.example`](authorized_keys.example) | thêm 1 dòng vào `/root/.ssh/authorized_keys` |
| [`sshd_config.snippet`](sshd_config.snippet) | `/etc/ssh/sshd_config` |

## Các bước

### 1. Tạo khoá deploy riêng (trên máy bạn)
```bash
ssh-keygen -t ed25519 -f deploy_key -N "" -C github-deploy
```
**Kiểm tra:** có `deploy_key` (bí mật, đưa vào GitHub) và `deploy_key.pub` (đưa lên server).

### 2. Chuẩn bị VPS
```bash
install -m 755 deploy-app /usr/local/bin/deploy-app
mkdir -p /root/app && cp compose.yaml /root/app/ && cp .env.example /root/app/.env
```
Đổi `ghcr.io/ban/app` thành `ghcr.io/<user>/<repo>` (chữ thường) trong `compose.yaml`.

Nếu package GHCR để riêng tư, đăng nhập một lần trên server bằng token **classic** chỉ có quyền `read:packages`:
```bash
docker login ghcr.io -u <user>     # dán token khi được hỏi
```

### 3. Khoá SSH chỉ chạy một lệnh
Thêm vào `/root/.ssh/authorized_keys` **một dòng duy nhất** (không xuống dòng):
```
restrict,command="/usr/local/bin/deploy-app" ssh-ed25519 AAAA... github-deploy
```
Rồi sửa `/etc/ssh/sshd_config` theo [`sshd_config.snippet`](sshd_config.snippet):
```bash
sshd -t && systemctl reload ssh
```
> Giữ phiên SSH đang mở. Mở cửa sổ mới thử đăng nhập bằng khoá của bạn trước khi đóng phiên cũ.

**Kiểm tra:**
```bash
ssh -i deploy_key root@<ip> ls          # → "tag sai": khoá không chạy được lệnh khác
```

### 4. Secrets trên GitHub
Repo app → Settings → Secrets and variables → Actions:

| Secret | Giá trị |
|---|---|
| `SSH_KEY` | toàn bộ nội dung file `deploy_key` |
| `SSH_HOST` | IP hoặc tên miền VPS |
| `SSH_KNOWN_HOSTS` | kết quả `ssh-keyscan -t ed25519 <ip>` |

So vân tay trước khi tin `ssh-keyscan`:
```bash
ssh-keyscan -t ed25519 <ip> | ssh-keygen -lf -          # trên máy bạn
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub        # trên VPS, phải trùng
```
`GITHUB_TOKEN` có sẵn, không cần tạo. Xong thì xoá `deploy_key` khỏi máy nếu không cần nữa.

### 5. Thêm workflow và push
Chép [`deploy.yml`](.github/workflows/deploy.yml) vào repo app, đổi tên image, rồi:
```bash
git add .github/workflows/deploy.yml && git commit -m "ci: deploy" && git push
```
**Kiểm tra:** tab Actions xanh; trên VPS `grep TAG /root/app/.env` ra đúng mã commit, `docker compose ps` thấy `healthy`.

### 6. Bảo vệ nhánh main
Settings → Rules → Rulesets → nhánh `main`: bật **Require a pull request before merging** và **Block force pushes**.

### 7. Quay lại bản cũ
- Nhanh: mở lần chạy cũ trong tab Actions → **Re-run all jobs** (deploy lại đúng mã commit đó).
- Gọn: `git revert <commit>` rồi push.

## Lỗi hay gặp

| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| `denied` khi push GHCR | thiếu `packages: write` hoặc tên image có chữ hoa | kiểm tra `permissions` và tên image chữ thường |
| `Host key verification failed` | `SSH_KNOWN_HOSTS` sai hoặc thiếu | chạy lại `ssh-keyscan`, so vân tay |
| `tag sai` | lệnh SSH gửi không phải mã commit 40 ký tự | kiểm tra dòng `ssh ... ${{ github.sha }}` |
| `Permission denied (publickey)` | dòng authorized_keys bị xuống dòng, hoặc sshd chưa reload | viết trên 1 dòng, `systemctl reload ssh` |
| `--wait` báo lỗi | container không healthy | `docker compose logs app`; bản cũ có thể đã bị thay, deploy lại commit cũ (bước 7) |

## Dọn dẹp
Xoá dòng khoá deploy trong `authorized_keys`, xoá secrets trên GitHub, `rm /usr/local/bin/deploy-app`.
