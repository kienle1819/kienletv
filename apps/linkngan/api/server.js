// linkngan api: tạo link ngắn, chuyển hướng, thống kê. Lượt click đẩy vào hàng đợi Redis cho worker cộng.
const http = require('http');
const crypto = require('crypto');
const { pool, migrate, redis } = require('./db');

const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || 'http://localhost:8080';
const CACHE_TTL = 3600;
const VERSION = process.env.APP_VERSION || 'dev'; // CI gắn khi build image
const metrics = { requests: 0, redirects: 0, created: 0 };

const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

const readJson = (req) => new Promise((resolve, reject) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > 10_000) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(new Error('bad json')); } });
});

const newCode = () => crypto.randomBytes(6).toString('base64url').slice(0, 6);

async function main() {
  await migrate();
  const cache = await redis();

  http.createServer(async (req, res) => {
    metrics.requests++;
    const url = new URL(req.url, 'http://x'); // NOSONAR: base giả để tách path, không gọi ra ngoài
    try {
      if (req.method === 'GET' && url.pathname === '/healthz') {
        await pool.query('SELECT 1');
        await cache.ping();
        return send(res, 200, { ok: true, version: VERSION });
      }

      if (req.method === 'GET' && url.pathname === '/metrics') {
        res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
        return res.end(Object.entries(metrics)
          .map(([k, v]) => `linkngan_${k}_total ${v}`).join('\n') + '\n');
      }

      if (req.method === 'POST' && url.pathname === '/api/links') {
        const target = String((await readJson(req)).url || '').trim(); // dán link hay dính dấu cách
        if (!/^https?:\/\/\S+$/.test(target)) return send(res, 400, { error: 'url phải bắt đầu bằng http:// hoặc https://' });
        const code = newCode();
        await pool.query('INSERT INTO links (code, url) VALUES ($1, $2)', [code, target]);
        metrics.created++;
        return send(res, 201, { code, short: `${BASE_URL}/${code}`, url: target });
      }

      const stats = url.pathname.match(/^\/api\/links\/([\w-]{6})\/stats$/);
      if (req.method === 'GET' && stats) {
        const { rows } = await pool.query('SELECT code, url, clicks::int AS clicks, created_at FROM links WHERE code = $1', [stats[1]]);
        return rows[0] ? send(res, 200, rows[0]) : send(res, 404, { error: 'không có link này' });
      }

      const go = url.pathname.match(/^\/([\w-]{6})$/);
      if ((req.method === 'GET' || req.method === 'HEAD') && go) {
        const code = go[1];
        let target = await cache.get(`link:${code}`);
        if (!target) {
          const { rows } = await pool.query('SELECT url FROM links WHERE code = $1', [code]);
          if (!rows[0]) return send(res, 404, { error: 'không có link này' });
          target = rows[0].url;
          await cache.set(`link:${code}`, target, { EX: CACHE_TTL });
        }
        await cache.lPush('clicks', code);
        metrics.redirects++;
        return send(res, 302, undefined, { location: target });
      }

      send(res, 404, { error: 'not found' });
    } catch (e) {
      console.error(e);
      send(res, e.message === 'bad json' ? 400 : 500, { error: e.message === 'bad json' ? 'JSON không hợp lệ' : 'lỗi server' });
    }
  }).listen(PORT, () => console.log(`api listening on ${PORT}`));
}

process.on('SIGTERM', () => process.exit(0)); // thoát êm: Kubernetes gửi SIGTERM, và coverage của test chỉ được ghi khi thoát bình thường
main().catch((e) => { console.error(e); process.exit(1); });
