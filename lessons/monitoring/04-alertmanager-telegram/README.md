# 4. Alertmanager gửi cảnh báo về Telegram: 2 lỗi khiến cảnh báo im lặng

📚 Chủ đề: [Giám sát](../) · ▶️ Video: sắp ra

Bài 1 cài kube-prometheus-stack. Nó có sẵn 30 PrometheusRule (luật cảnh báo), nhưng Alertmanager chỉ có một receiver tên `"null"`.
Trước bài này, cluster lab đang có cảnh báo thật `NodeClockNotSynchronising` (đang kêu từ 06:24 sáng 23/12). Alertmanager nhận được nó rồi gửi vào `"null"`, nên **không ai biết**.

Bài này viết luật cảnh báo cho [linkngan](../../../apps/linkngan) và cho Alertmanager gửi cảnh báo về Telegram.
Trên đường đi có **2 lỗi thật** làm cảnh báo không bao giờ tới.
Mọi lệnh và kết quả đã chạy thật ngày 23/12/2026 trên k3s (cluster bài 1): kube-prometheus-stack 96.9.1, Prometheus 3.17.0, Alertmanager 0.35.1.

```
04-alertmanager-telegram/
  rules.yaml                    PrometheusRule: LinkNganApiDown, LinkNganSlow
  telegram-secret.sh            hỏi token bot (không hiện), tạo Secret app/telegram-bot, lưu chat ID vào .env
  alertmanagerconfig.yaml       AlertmanagerConfig: route + receiver Telegram
  apply-alertmanagerconfig.sh   điền chat ID từ .env rồi apply
```

## Luồng cảnh báo
```
Prometheus (đánh giá rule mỗi 30 s) → pending (chờ đủ for) → firing → Alertmanager → route theo nhãn → receiver → Telegram
```
Prometheus chỉ đọc PrometheusRule có nhãn `release: kps`. Alertmanager của chart nhận mọi AlertmanagerConfig (selector `{}`).

## Lỗi thật 1: `up == 0` không bao giờ kêu
Bản đầu tiên của luật:
```yaml
expr: up{job="linkngan-api"} == 0
for: 1m
```
Thử: hạ api xuống 0 replica lúc 07:13:09.
```
07:13:39  count(up{job="linkngan-api"}) = 2
07:14:10  không còn series nào
07:14:10 → 07:16:12   không có cảnh báo linkngan nào (3 phút)
```
`up == 0` chỉ đúng khi Prometheus **còn target** mà gọi không được. Pod bị xoá hết thì target biến mất, series `up` biến mất theo.
Không có series thì phép so sánh không ra kết quả, nên luật không bao giờ kêu.

Sửa: kêu khi **không còn series `up == 1` nào**:
```yaml
expr: absent(up{job="linkngan-api"} == 1)
```
Apply lúc 07:16:21, kết quả:
```
07:18:04  pending  LinkNganApiDown  activeAt 07:17:50
07:19:06  firing   LinkNganApiDown
          Alertmanager: active, receiver ['null']
```

## Nối Telegram
1. Trong Telegram: **@BotFather** → `/newbot` → nhận token. Mở bot, bấm Start, gửi 1 tin bất kỳ (để lấy được chat ID).
2. Chạy `./telegram-secret.sh`. Script hỏi token, lúc gõ không hiện gì. Nó tạo Secret `app/telegram-bot` và ghi `TELEGRAM_CHAT_ID` vào `.env` (đã gitignore).
3. Chạy `./apply-alertmanagerconfig.sh`.

[alertmanagerconfig.yaml](alertmanagerconfig.yaml):
```yaml
route:
  receiver: telegram
  groupBy: [alertname]
  groupWait: 30s
  groupInterval: 5m
  repeatInterval: 4h
receivers:
  - name: telegram
    telegramConfigs:
      - botToken: {name: telegram-bot, key: token}
        chatID: ${TELEGRAM_CHAT_ID}
        sendResolved: true
        parseMode: HTML
```
Route thật mà operator sinh ra trong Alertmanager (rút gọn):
```yaml
routes:
  - receiver: app/telegram/telegram
    matchers:
      - namespace="app"     # operator tự thêm
```
AlertmanagerConfig nằm ở namespace `app`, nên **chỉ nhận cảnh báo có nhãn `namespace="app"`**.

## Lỗi thật 2: cảnh báo kêu nhưng đi vào `"null"`
Hạ api xuống 0 lúc 20:02:41:
```
20:05:04  active  LinkNganApiDown  namespace=None  receiver ['null']
20:07:26  vẫn ['null'], Telegram gửi 0 tin
```
`absent()` trả về series **không có nhãn nào** ngoài những gì luật tự thêm, nên không có `namespace`, không khớp route, rơi về `"null"`.
`LinkNganSlow` dùng `sum by (le)` cũng bị mất `namespace` y như vậy.

Sửa: gắn nhãn ngay trong luật ([rules.yaml](rules.yaml)):
```yaml
labels:
  severity: critical
  namespace: app
```
Apply lúc 20:07:35:
```
20:10:03  active  LinkNganApiDown  namespace=app  receiver ['app/telegram/telegram']
20:10:24  alertmanager_notifications_total{integration="telegram"} = 1, failed = 0
```

## Tin "đã khỏi" (resolved)
Bật lại api lúc 20:11:57:
```
20:12:39  cảnh báo hết active
20:15:23  notifications_total = 2, failed = 0
```
Tin resolved đến **sau khoảng 3,5 phút**, không phải ngay. Alertmanager gom tin theo nhóm và mỗi nhóm chỉ gửi lại sau `groupInterval` (5m) kể từ lần gửi trước.
Muốn biết nhanh hơn thì giảm `groupInterval`, đổi lại là nhận nhiều tin hơn.

## Kiểm tra nhanh
```promql
ALERTS{alertname="LinkNganApiDown"}                                   # pending / firing trong Prometheus
sum by (integration) (alertmanager_notifications_total)              # số tin đã gửi theo kênh
sum by (integration) (alertmanager_notifications_failed_total)       # số tin gửi lỗi
```

## Dọn
```bash
kubectl -n app delete alertmanagerconfig telegram
kubectl -n app delete prometheusrule linkngan
kubectl -n app delete secret telegram-bot
```
