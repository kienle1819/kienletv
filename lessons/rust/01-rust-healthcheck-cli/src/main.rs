// linkngan-check: gọi GET /healthz của linkngan, in độ trễ, thoát mã 1 nếu lỗi.
// Không dùng thư viện ngoài: chỉ std (TcpStream). Chỉ hỗ trợ http:// (health check nội bộ).
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::process::ExitCode;
use std::time::{Duration, Instant};

fn check(host: &str, path: &str) -> Result<(u16, String), String> {
    let addr = host.to_socket_addrs().map_err(|e| format!("không phân giải được {host}: {e}"))?
        .next().ok_or(format!("{host}: không có địa chỉ"))?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(2)).map_err(|e| format!("{host}: {e}"))?;
    s.set_read_timeout(Some(Duration::from_secs(2))).ok();
    // HTTP/1.0: server trả nguyên body, không chia chunk như HTTP/1.1
    write!(s, "GET {path} HTTP/1.0\r\nHost: {host}\r\n\r\n").map_err(|e| e.to_string())?;
    let mut resp = String::new();
    s.read_to_string(&mut resp).map_err(|e| match e.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => format!("{host}: quá 2 giây không trả lời"),
        _ => e.to_string(),
    })?;
    let code = resp.split_whitespace().nth(1).and_then(|c| c.parse().ok()).ok_or("phản hồi không phải HTTP")?;
    let body = resp.split("\r\n\r\n").nth(1).unwrap_or("").trim().to_string();
    Ok((code, body))
}

fn main() -> ExitCode {
    // linkngan-check host:port [path]   ví dụ: linkngan-check api:3000 /healthz
    let args: Vec<String> = std::env::args().collect();
    let host = args.get(1).map(String::as_str).unwrap_or("127.0.0.1:3000");
    let path = args.get(2).map(String::as_str).unwrap_or("/healthz");
    let t = Instant::now();
    match check(host, path) {
        Ok((200, body)) => { println!("OK   {host}{path} {} ms {body}", t.elapsed().as_millis()); ExitCode::SUCCESS }
        Ok((code, body)) => { eprintln!("FAIL {host}{path} HTTP {code} {body}"); ExitCode::FAILURE }
        Err(e) => { eprintln!("FAIL {e}"); ExitCode::FAILURE }
    }
}
