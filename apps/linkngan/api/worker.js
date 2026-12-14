// linkngan worker: lấy lượt click từ hàng đợi Redis "clicks" và cộng vào Postgres.
const { pool, migrate, redis } = require('./db');

async function main() {
  await migrate();
  const queue = await redis();
  let stopping = false;
  process.on('SIGTERM', () => { stopping = true; });
  console.log('worker started');

  while (!stopping) { // NOSONAR: stopping đổi trong handler SIGTERM, chạy được vì vòng lặp có await
    const item = await queue.brPop('clicks', 5); // chờ tối đa 5 giây rồi kiểm tra lại cờ dừng
    if (!item) continue;
    await pool.query('UPDATE links SET clicks = clicks + 1 WHERE code = $1', [item.element]);
  }
  await queue.quit();
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
