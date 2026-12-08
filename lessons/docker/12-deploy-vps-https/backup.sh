#!/bin/bash
# backup.sh: dump Postgres ra backups/, giữ 7 bản mới nhất.
# Cron mỗi đêm 3 giờ: 0 3 * * * cd ~/tutorials/lessons/docker/12-deploy-vps-https && ./backup.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
f="backups/linkngan-$(date +%F-%H%M).dump"
docker compose exec -T postgres pg_dump -U linkngan -Fc linkngan > "$f"
echo "đã lưu $f ($(du -h "$f" | cut -f1))"
# shellcheck disable=SC2012  # tên file do script tự đặt
ls -1t backups/linkngan-*.dump | tail -n +8 | xargs -r rm --
