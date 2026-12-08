// App mẫu cho series Docker: trả về một trang nhỏ ở cổng 3000.
const http = require('http');
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`Xin chào từ KIEN LE TECH · uid ${process.getuid()}\n`);
}).listen(port, () => console.log(`listening on ${port}`));
