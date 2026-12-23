# localhost vs 127.0.0.1 vs 0.0.0.0: vì sao app trong Docker không vào được

▶️ Video: sắp ra (Short)

| Địa chỉ | Là gì | Ai gọi được server nghe ở đó |
|---|---|---|
| `127.0.0.1` | địa chỉ **loopback**: request quay về chính máy, không ra mạng | chỉ chính máy đó |
| `localhost` | **một cái tên**, `/etc/hosts` trỏ tới `127.0.0.1` và `::1` (IPv6) | như trên |
| `0.0.0.0` | khi **nghe**: nhận ở mọi địa chỉ của máy (loopback, Wi-Fi, LAN) | mọi máy tới được máy đó |

Mọi kết quả dưới đây chạy thật ngày 23/12/2026 trên macOS: Node 26.15 (host), Node 22.24 (container), Docker 27.5.1.
IP mạng LAN của máy lab được che thành `LAN_IP`.

[server.js](server.js) là server nhỏ nhất: nghe ở `HOST:PORT`, trả về địa chỉ nó đang nghe.

## 1. Trên máy: server nghe ở đâu thì ai gọi được
```bash
HOST=127.0.0.1 node server.js   # rồi đổi thành 0.0.0.0, ::1
```
| server nghe | `curl 127.0.0.1:3000` | `curl localhost:3000` | `curl [::1]:3000` | `curl LAN_IP:3000` |
|---|---|---|---|---|
| `127.0.0.1` | ✅ | ✅ | ❌ | ❌ |
| `0.0.0.0` | ✅ | ✅ | ❌ | ✅ |
| `::1` | ❌ | ✅ | ✅ | ❌ |

❌ ở đây là `curl: (7) Failed to connect to … port 3000 after 0 ms: Couldn't connect to server`.
`curl localhost` chạy được cả khi server chỉ nghe `127.0.0.1` hay chỉ nghe `::1`, vì `localhost` có cả hai địa chỉ và curl thử lần lượt.
`0.0.0.0` chỉ nhận IPv4. Nghe `::` thì nhận cả hai: thử thật, cả 4 lệnh curl ở trên đều trả `xin chao tu :::3000`.

## 2. Lỗi thật: app trong Docker nghe 127.0.0.1
```bash
docker run --rm -e HOST=127.0.0.1 -p 3000:3000 -v "$PWD/server.js:/s/server.js:ro" node:22-alpine node /s/server.js
```
```
$ curl localhost:3000
curl: (52) Empty reply from server
$ docker exec <container> wget -qO- 127.0.0.1:3000
xin chao tu 127.0.0.1:3000          ← bên trong container vẫn chạy
```
(Output bên dưới chạy bằng một image Node 22.24 có sẵn trên máy lab, không phải `node:22-alpine`.)

Mỗi container có loopback riêng. Docker chuyển request từ cổng 3000 của máy vào card mạng (`eth0`) của container, không vào loopback của nó.
App chỉ nghe `127.0.0.1` nên không ai nhận. Sửa: `HOST=0.0.0.0`:
```
$ curl localhost:3000
xin chao tu 0.0.0.0:3000
```

## 3. Ngược lại: `-p 3000:3000` mở cho cả mạng LAN
```
$ docker run -p 3000:3000 …           $ docker run -p 127.0.0.1:3000:3000 …
$ docker port <container>             $ docker port <container>
3000/tcp -> 0.0.0.0:3000              3000/tcp -> 127.0.0.1:3000
3000/tcp -> [::]:3000
$ curl LAN_IP:3000                    $ curl LAN_IP:3000
xin chao tu 0.0.0.0:3000              curl: (7) … Couldn't connect to server
```
Database, Redis hay trang quản trị chỉ cần cho chính máy: luôn publish kiểu `127.0.0.1:5432:5432`.
