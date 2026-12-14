#!/usr/bin/env bash
# Chuẩn bị một server SonarQube MỚI (admin/admin) cho linkngan api:
#   đổi mật khẩu admin thành chuỗi ngẫu nhiên, tạo project, tạo Quality Gate xét TOÀN BỘ code, tạo token.
# Dùng cho server tạm (CI, lab). In ra SONAR_TOKEN=...; trong GitHub Actions thì ghi vào $GITHUB_ENV và che giá trị.
# Vì sao không dùng gate "Sonar way": nó chỉ xét code mới; server tạm không có lịch sử nên code mới luôn rỗng → luôn PASSED.
set -euo pipefail
URL=${SONAR_HOST_URL:-http://localhost:9000}
KEY=${SONAR_PROJECT:-linkngan-api}

for i in $(seq 1 90); do
  curl -fs "$URL/api/system/status" | grep -q '"status":"UP"' && break
  sleep 2
done
curl -fs "$URL/api/system/status" | grep -q '"status":"UP"' || { echo "SonarQube chưa lên sau 180 giây" >&2; exit 1; }

PASS="Aa1!$(openssl rand -hex 16)"
[ -n "${GITHUB_ACTIONS:-}" ] && echo "::add-mask::$PASS"
curl -fs -u admin:admin -X POST "$URL/api/users/change_password" \
  --data-urlencode login=admin --data-urlencode previousPassword=admin --data-urlencode "password=$PASS"
api() { curl -fs -u "admin:$PASS" -X POST "$URL/api/$1" "${@:2}"; }

api projects/create -d project="$KEY" -d name="$KEY" >/dev/null
api qualitygates/create -d name=linkngan-ci >/dev/null
api qualitygates/create_condition -d gateName=linkngan-ci -d metric=violations -d op=GT -d error=0 >/dev/null   # không còn issue nào
api qualitygates/create_condition -d gateName=linkngan-ci -d metric=coverage -d op=LT -d error=80 >/dev/null    # coverage toàn bộ ≥ 80%
api qualitygates/create_condition -d gateName=linkngan-ci -d metric=security_hotspots_reviewed -d op=LT -d error=100 >/dev/null
api qualitygates/select -d gateName=linkngan-ci -d projectKey="$KEY"

TOKEN=$(api user_tokens/generate -d name=ci -d type=GLOBAL_ANALYSIS_TOKEN | sed -E 's/.*"token":"([^"]+)".*/\1/')
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::add-mask::$TOKEN"
  echo "SONAR_TOKEN=$TOKEN" >> "$GITHUB_ENV"
  echo "đã ghi SONAR_TOKEN vào GITHUB_ENV"
else
  echo "SONAR_TOKEN=$TOKEN"
fi
