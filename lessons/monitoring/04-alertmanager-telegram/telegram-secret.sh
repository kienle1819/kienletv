#!/usr/bin/env bash
# Tạo Secret chứa token bot Telegram và lưu chat ID vào .env (đã gitignore). Token không hiện ra màn hình.
# Trước khi chạy: tạo bot với @BotFather, rồi nhắn cho bot một tin bất kỳ (để getUpdates thấy chat của bạn).
# Chạy: ./telegram-secret.sh   (kubectl mặc định: docker exec k3s-demo kubectl; đổi bằng KUBECTL="kubectl")
set -euo pipefail
cd "$(dirname "$0")"
KUBECTL=${KUBECTL:-"docker exec -i k3s-demo kubectl"}
read -rsp "Token bot Telegram (không hiện khi gõ): " TOKEN; echo
CHAT_ID=$(curl -fsS "https://api.telegram.org/bot${TOKEN}/getUpdates" | python3 -c '
import json, sys
r = json.load(sys.stdin).get("result", [])
ids = [u[k]["chat"]["id"] for u in r for k in ("message", "channel_post") if k in u]
print(ids[-1] if ids else "")')
[ -n "$CHAT_ID" ] || { echo "Không thấy chat nào: nhắn cho bot một tin rồi chạy lại."; exit 1; }
$KUBECTL -n app create secret generic telegram-bot --from-literal=token="$TOKEN" --dry-run=client -o yaml | $KUBECTL apply -f -
echo "TELEGRAM_CHAT_ID=$CHAT_ID" > .env
echo "Xong: Secret app/telegram-bot đã tạo, chat ID đã lưu vào .env (không in ra)."
