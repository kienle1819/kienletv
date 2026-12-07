// Kết nối Postgres và Redis dùng chung cho api và worker. Cấu hình lấy từ biến môi trường.
const { Pool } = require('pg');
const { createClient } = require('redis');

const pool = new Pool({
  host: process.env.PGHOST || 'postgres',
  user: process.env.PGUSER || 'linkngan',
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE || 'linkngan',
  max: 5,
});

async function migrate() {
  await pool.query(`CREATE TABLE IF NOT EXISTS links (
    code       text PRIMARY KEY,
    url        text NOT NULL,
    clicks     bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
}

async function redis() {
  const client = createClient({ url: process.env.REDIS_URL || 'redis://redis:6379' });
  client.on('error', (e) => console.error('redis:', e.message));
  await client.connect();
  return client;
}

module.exports = { pool, migrate, redis };
