#!/usr/bin/env bash
# Đưa linkngan.json vào ConfigMap có nhãn grafana_dashboard=1: sidecar của Grafana tự nạp (mọi namespace).
set -euo pipefail
cd "$(dirname "$0")"
KUBECTL=${KUBECTL:-kubectl}
$KUBECTL -n app create configmap linkngan-dashboard --from-file=linkngan.json --dry-run=client -o yaml \
  | $KUBECTL label --local -f - grafana_dashboard=1 -o yaml | $KUBECTL apply -f -
