# 10. Giới hạn RAM, CPU container và xoay vòng log

▶️ Video: https://youtu.be/5EYWHHz0hYY · 📚 Chủ đề: [Docker](../)

## Mục tiêu
- Đo container dùng bao nhiêu RAM/CPU và chọn mức giới hạn hợp lý.
- Giới hạn RAM (không swap), CPU và số tiến trình cho từng service.
- Xoay vòng log để `*-json.log` không làm đầy ổ đĩa.
- Biết khi một container bị giết vì hết RAM.

## Bạn cần
- Docker và Docker Compose v2 (đã thử trên Docker 29).
- Quyền root trên VPS cho bước 5 (`daemon.json`, journald).

## Các bước

### 1. Đo trước khi giới hạn
```bash
docker stats --no-stream
```
**Kiểm tra:** cột `MEM USAGE / LIMIT`. Nếu LIMIT bằng toàn bộ RAM máy thì container chưa bị giới hạn.
Đo lúc app đang bận, lấy mức cao nhất × 1,5–2 làm giới hạn.

### 2. Xem tận mắt container bị giết vì hết RAM
```bash
docker run --name oom -m 64m --memory-swap 64m node:22-alpine \
  node -e "const a=[];setInterval(()=>{a.push(Buffer.alloc(1e7,1));console.log(a.length*10,'MB')},100)"
docker inspect -f '{{.State.OOMKilled}} {{.State.ExitCode}}' oom
docker rm oom
```
**Kiểm tra:** in `30 MB`, `40 MB`, `50 MB` rồi dừng; `inspect` ra `true 137`.

Thử CPU:
```bash
docker run -d --name cpu --cpus 0.5 alpine sh -c 'yes > /dev/null'
docker stats --no-stream cpu      # ~50%
docker rm -f cpu
```

### 3. Chạy app với giới hạn và xoay vòng log
Xem [`compose.yaml`](compose.yaml): `mem_limit` = `memswap_limit`, `cpus`, `pids_limit`, `NODE_OPTIONS`, và anchor `x-logging`.
```bash
docker compose up -d --build --wait
docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}} {{.HostConfig.PidsLimit}} {{.HostConfig.LogConfig}}' 10-limits-logs-app-1
docker compose exec app node -e "console.log(require('v8').getHeapStatistics().heap_size_limit/1048576|0, 'MB heap')"
```
**Kiểm tra:** `268435456 500000000 100 {json-file map[max-file:3 max-size:10m]}` và heap khoảng `195 MB`
(không có `NODE_OPTIONS`, Node 22 đặt heap ≈ 259 MB, gần bằng cả giới hạn).

### 4. Áp dụng cho app thật của bạn
- Thêm `mem_limit`, `memswap_limit`, `cpus`, `pids_limit`, `logging: *logging` cho **mọi** service.
- Tổng các `mem_limit` < RAM máy, chừa ~20% cho hệ điều hành.
- App Node.js: `NODE_OPTIONS=--max-old-space-size=<~75% mem_limit>`.
- CPU thấp làm app khởi động chậm: tăng `healthcheck.start_period` nếu cần.
- Cấu hình log chỉ áp dụng cho container **tạo mới**:
```bash
docker compose up -d --force-recreate
```

### 5. Cho cả máy (trên VPS)
```bash
du -sh /var/lib/docker/containers/*/*-json.log | sort -h | tail -3
cp daemon.json /etc/docker/daemon.json          # nếu đã có file này, gộp tay thay vì ghi đè
dockerd --validate --config-file /etc/docker/daemon.json   # phải ra "configuration OK"
systemctl restart docker                         # container có restart policy sẽ tự chạy lại
```
Log của chính máy chủ:
```bash
journalctl --disk-usage
journalctl --vacuum-size=200M
# giữ lâu dài: SystemMaxUse=200M trong /etc/systemd/journald.conf, rồi
systemctl restart systemd-journald
```
Docker chiếm bao nhiêu đĩa:
```bash
docker system df
docker image prune -af --filter "until=168h"     # không prune volume: đó là dữ liệu
```

### 6. Biết khi container bị giết
```bash
docker events --filter event=oom      # in "oom <tên container>" ngay lúc bị giết
```
Lâu dài: dùng cAdvisor + Prometheus ([bài 6](https://youtu.be/AJZLTqwrGnQ)), cảnh báo khi
`container_memory_working_set_bytes / container_spec_memory_limit_bytes > 0.9`.

## Lỗi hay gặp

| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| Container thoát mã `137` liên tục | giới hạn quá thấp hoặc app rò rỉ RAM | tăng `mem_limit`, rồi tìm chỗ rò |
| `JavaScript heap out of memory` | `--max-old-space-size` thấp quá | tăng lên ~75% `mem_limit` |
| Healthcheck lỗi ngay sau khi up | `cpus` thấp, app khởi động chậm | tăng `start_period` |
| Log vẫn phình | container chưa được tạo lại | `docker compose up -d --force-recreate` |
| Docker không khởi động sau khi sửa `daemon.json` | JSON sai | `dockerd --validate --config-file …` |

## Dọn dẹp
```bash
docker compose down --rmi local
```
