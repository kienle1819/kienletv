#!/bin/sh
# Quét image mỗi tuần; còn lỗ hổng HIGH/CRITICAL có bản sửa thì báo lỗi qua Healthchecks.
# Đặt HC_URL (https://hc-ping.com/<UUID>) và IMAGE trước khi chạy, ví dụ trong crontab.
set -u
IMAGE="${IMAGE:-app:1.0}"
HC_URL="${HC_URL:?đặt HC_URL=https://hc-ping.com/<UUID>}"
if docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache \
    aquasec/trivy:0.69.3 image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 "$IMAGE"; then
  curl -fsS -m 10 "$HC_URL" >/dev/null
else
  curl -fsS -m 10 "$HC_URL/fail" >/dev/null
fi
