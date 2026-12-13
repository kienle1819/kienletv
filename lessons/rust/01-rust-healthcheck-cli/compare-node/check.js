// Bản Node tương đương linkngan-check, chỉ để so kích thước image và thời gian khởi động.
const http = require('node:http');
const [host = '127.0.0.1:3000', path = '/healthz'] = process.argv.slice(2);
const [hostname, port] = host.split(':');
const t = Date.now();
http.get({ hostname, port, path, timeout: 2000 }, (res) => {
  let body = '';
  res.on('data', (c) => { body += c; });
  res.on('end', () => {
    if (res.statusCode === 200) { console.log(`OK   ${host}${path} ${Date.now() - t} ms ${body.trim()}`); process.exit(0); }
    console.error(`FAIL ${host}${path} HTTP ${res.statusCode} ${body.trim()}`); process.exit(1);
  });
}).on('timeout', function () { this.destroy(new Error('quá 2 giây không trả lời')); }) // timeout chỉ báo, không tự huỷ
  .on('error', (e) => { console.error(`FAIL ${host}: ${e.message}`); process.exit(1); });
