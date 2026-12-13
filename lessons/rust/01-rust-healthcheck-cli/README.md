# 1. Viết tool DevOps đầu tiên bằng Rust: health check cho linkngan

📚 Chủ đề: [Rust cho người làm DevOps](../) · ▶️ Video: sắp ra

`linkngan-check` gọi `GET /healthz` của linkngan, in độ trễ, **thoát mã 1 nếu lỗi**: dùng được trong cron, CI (bước smoke test sau deploy) hay script.
Chỉ dùng thư viện chuẩn của Rust (`std`), không crate ngoài. Mọi số liệu bên dưới đo thật ngày 13/12/2026 (rustc 1.100.1, Docker trên Mac Apple Silicon).

| File | Vai trò |
|---|---|
| [`src/main.rs`](src/main.rs) | ~40 dòng: kết nối TCP, gửi HTTP/1.0, đọc mã trạng thái, timeout 2 giây |
| [`Cargo.toml`](Cargo.toml) | không có dependency; `strip = true` cho bản release |
| [`Dockerfile`](Dockerfile) | build trong `rust:alpine` (musl → binary tĩnh), chạy trong image rỗng `FROM scratch` |
| [`compare-node/`](compare-node) | bản Node tương đương, chỉ để so kích thước và tốc độ |

## Làm theo (không cần cài Rust, chỉ cần Docker)

```bash
cd lessons/rust/01-rust-healthcheck-cli
docker build -t linkngan-check:rust .
docker images linkngan-check
```
**Kiểm tra:** image `rust` vài trăm kB.

Chạy linkngan (Postgres, Redis, api 1.0.1 từ GHCR) trong một network rồi kiểm tra:
```bash
docker network create lnk
docker run -d --name pg --network lnk -e POSTGRES_USER=linkngan -e POSTGRES_PASSWORD=test -e POSTGRES_DB=linkngan postgres:17-alpine
docker run -d --name redis --network lnk redis:7-alpine
docker run -d --name api --network lnk -e PGHOST=pg -e PGPASSWORD=test -e REDIS_URL=redis://redis:6379 ghcr.io/kienle1819/linkngan-api:1.0.1
docker run --rm --network lnk linkngan-check:rust api:3000; echo "exit=$?"
```
**Kiểm tra:** `OK   api:3000/healthz … {"ok":true,"version":"1.0.1"}` và `exit=0`. Thử `docker stop redis` rồi chạy lại: `FAIL … quá 2 giây không trả lời`, `exit=1`.
Dọn: `docker rm -f api pg redis && docker network rm lnk`.

Build cho VPS amd64 từ Mac Apple Silicon: `docker build --platform linux/amd64 -t linkngan-check:rust-amd64 .`

## Kết quả thật

| | Rust (`FROM scratch`) | Node (`node:22-alpine`) |
|---|---|---|
| `docker images` (kích thước nén) | **247 kB** | 61,2 MB |
| Trên đĩa | binary 463 KB | 173 MB |
| 100 lần chạy liên tiếp (gồm cả gọi HTTP) | **0,25 s** | 2,77 s |
| Thư viện ngoài | 0 | 0 |

- `cargo build --release`: 0,67 s; binary debug 5,4 MB, release (đã strip) 463 KB, liên kết tĩnh (`ldd`: *Not a valid dynamic program*).
- Build bản amd64 trên Mac arm64 (giả lập): cả `docker build` 16,7 s, riêng `cargo build` 3,35 s.

## Compiler bắt lỗi gì khi viết tool này

- **`E0277`**: dùng `?` trong `fn main() -> ExitCode`. `?` chỉ dùng được trong hàm trả về `Result`/`Option`; ở đây `main` phải tự `match` để chọn mã thoát.
- **`E0004`**: `match` chỉ có nhánh `Ok((200, body))` và `Err(e)`. Compiler báo thiếu `Ok((0..=199, _))` và `Ok((201..=u16::MAX, _))`:
  quên xử lý 404, 500 là lỗi kinh điển của script health check, ở Rust thì không build được.

## Lỗi thật lúc chạy lần đầu (compiler không bắt được)

| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| Body in ra `1d`, `{"ok":true,…}`, `0` trên 3 dòng | gửi `HTTP/1.1` nên server trả `Transfer-Encoding: chunked` | gửi `HTTP/1.0` (tool không cần keep-alive) |
| Redis tắt: `FAIL Resource temporarily unavailable (os error 11)` | `/healthz` của api treo khi chờ Redis, hết `set_read_timeout` 2 giây | đổi `WouldBlock`/`TimedOut` thành "quá 2 giây không trả lời" |
| Bản Node treo hơn 2 phút khi Redis tắt, phải `docker kill` | option `timeout` của `http.get` chỉ phát sự kiện, không tự huỷ request | thêm `.on('timeout', function () { this.destroy(…) })` |

## Giới hạn

- Chỉ `http://`. Muốn `https://` cần TLS: thêm crate như `ureq` (kèm `rustls`), binary sẽ lớn hơn và `FROM scratch` cần chứng chỉ CA.
- Image build trên Mac là arm64; VPS amd64 cần `--platform linux/amd64` hoặc build đa nền tảng trong CI.
