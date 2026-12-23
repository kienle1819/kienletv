#!/usr/bin/env bash
# Điền chat ID từ .env vào alertmanagerconfig.yaml rồi apply (không in chat ID).
set -euo pipefail
cd "$(dirname "$0")"
KUBECTL=${KUBECTL:-"docker exec -i k3s-demo kubectl"}
set -a; . ./.env; set +a
python3 -c 'import os,sys; sys.stdout.write(open("alertmanagerconfig.yaml").read().replace("${TELEGRAM_CHAT_ID}", os.environ["TELEGRAM_CHAT_ID"]))' | $KUBECTL apply -f -
