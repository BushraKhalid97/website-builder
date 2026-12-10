// Fixed-window rate limiter stored in Postgres, so it works across many
// serverless instances (Vercel) as well as a single server.
const db = require('./db');

// Records one hit for `key`; resolves false once more than `limit` hits happened within `windowMs`.
async function hit(key, limit, windowMs) {
  const now = Date.now();
  const row = await db.get(
    `INSERT INTO rate_limits (key, n, reset_at) VALUES (?, 1, ?)
     ON CONFLICT (key) DO UPDATE SET
       n = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.n + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ? THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
     RETURNING n`,
    key, now + windowMs, now, now);
  return row.n <= limit;
}

// Checks without recording a hit.
async function blocked(key, limit) {
  const row = await db.get('SELECT n FROM rate_limits WHERE key = ? AND reset_at > ?', key, Date.now());
  return !!row && row.n >= limit;
}

async function clear(key) {
  await db.run('DELETE FROM rate_limits WHERE key = ?', key);
}

module.exports = { hit, blocked, clear };
