#!/bin/bash
# setup-vps.sh: chạy MỘT lần bằng root trên VPS Ubuntu 24.04 mới.
# Tạo user deploy (dùng chung SSH key của root), tắt đăng nhập root và mật khẩu,
# bật tường lửa 22/80/443, thêm 1 GB swap, cài Docker.
set -euo pipefail
USER_NAME="${1:-deploy}"

# 1. User riêng, có sudo, đăng nhập bằng đúng key đang dùng cho root
id "$USER_NAME" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$USER_NAME"
usermod -aG sudo "$USER_NAME"
echo "$USER_NAME ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/90-$USER_NAME"
chmod 440 "/etc/sudoers.d/90-$USER_NAME"
install -d -m 700 -o "$USER_NAME" -g "$USER_NAME" "/home/$USER_NAME/.ssh"
install -m 600 -o "$USER_NAME" -g "$USER_NAME" /root/.ssh/authorized_keys "/home/$USER_NAME/.ssh/authorized_keys"

# 2. SSH: chỉ key, không root
cat > /etc/ssh/sshd_config.d/10-hardening.conf <<'CONF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
CONF
sshd -t && systemctl reload ssh

# 3. Tường lửa: chỉ 22, 80, 443
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# 4. Swap 1 GB cho VPS 1 GB RAM (build image không bị OOM)
if ! grep -q /swapfile /proc/swaps; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 5. Docker từ repo chính thức + log xoay vòng mặc định (bài 10)
curl -fsSL https://get.docker.com | sh
cat > /etc/docker/daemon.json <<'CONF'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
CONF
systemctl restart docker
usermod -aG docker "$USER_NAME"

echo "Xong. Đăng nhập lại: ssh $USER_NAME@<ip>"
