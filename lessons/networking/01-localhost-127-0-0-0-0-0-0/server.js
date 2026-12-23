// Server nhỏ nhất: lắng nghe ở HOST:PORT, trả về địa chỉ nó đang nghe.
const http = require('http');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
http.createServer((req, res) => res.end(`xin chao tu ${host}:${port}\n`))
  .listen(port, host, () => console.log(`listening on ${host}:${port}`));
