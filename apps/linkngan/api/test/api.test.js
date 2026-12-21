// Test tích hợp cho api: chạy server.js thật, nói chuyện với Postgres và Redis thật (biến môi trường PG*, REDIS_URL).
// Chạy: npm test (cần Postgres + Redis; trong CI là service container).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const PORT = 3999;
const base = `http://127.0.0.1:${PORT}`;
let server;

before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, BASE_URL: 'https://l.example' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server không khởi động sau 10 giây')), 10_000);
    server.stdout.on('data', (d) => { if (d.toString().includes('listening')) { clearTimeout(t); resolve(); } });
    server.on('exit', (c) => reject(new Error(`server thoát, mã ${c}`)));
  });
});

after(() => server?.kill());

const post = (url) => fetch(`${base}/api/links`, { method: 'POST', body: JSON.stringify({ url }) });

test('healthz: Postgres và Redis đều trả lời', async () => {
  const r = await fetch(`${base}/healthz`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).version, 'dev');
});

test('tạo link: bỏ dấu cách thừa quanh url', async () => {
  const r = await post('  https://kubernetes.io  ');
  assert.equal(r.status, 201);
  assert.equal((await r.json()).url, 'https://kubernetes.io');
});

test('tạo link: trả 201 và mã 6 ký tự', async () => {
  const r = await post('https://kubernetes.io');
  assert.equal(r.status, 201);
  const body = await r.json();
  assert.match(body.code, /^[\w-]{6}$/);
  assert.equal(body.short, `https://l.example/${body.code}`);
});

test('url không có http(s) bị từ chối với 400', async () => {
  const r = await post('ftp://abc');
  assert.equal(r.status, 400);
});

test('mở link ngắn: 302 về đúng url gốc', async () => {
  const { code } = await (await post('https://github.com/features/actions')).json();
  const r = await fetch(`${base}/${code}`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://github.com/features/actions');
});

test('mã không tồn tại: 404', async () => {
  const r = await fetch(`${base}/api/links/zzzzzz/stats`);
  assert.equal(r.status, 404);
});

test('metrics: có bộ đếm link đã tạo', async () => {
  const r = await fetch(`${base}/metrics`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /^linkngan_created_total \d+$/m);
});

test('metrics: route là mẫu đường dẫn, không phải mã link', async () => {
  const { code } = await (await post('https://example.com/route-test')).json();
  await fetch(`${base}/${code}`, { redirect: 'manual' });
  const text = await (await fetch(`${base}/metrics`)).text();
  assert.match(text, /linkngan_http_request_duration_seconds_count\{method="GET",route="\/:code",status="302"\} \d+/);
  assert.doesNotMatch(text, new RegExp(`route="/${code}"`));
});
