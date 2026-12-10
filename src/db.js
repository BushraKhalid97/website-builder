// Postgres access.
// - DATABASE_URL (or POSTGRES_URL) set: a real Postgres server (Neon / Vercel Postgres / any).
// - Otherwise: PGlite, an embedded Postgres stored in DATA_DIR, for local development.
// Queries use "?" placeholders, converted to $1, $2... here.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./config');

const URL_ = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  used_at BIGINT
);
CREATE TABLE IF NOT EXISTS templates (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  builtin_key TEXT UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  is_public BOOLEAN NOT NULL DEFAULT false,
  data TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sites (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  subdomain TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,
  published_data TEXT,
  published_at TIMESTAMPTZ,
  template_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS domains (
  id SERIAL PRIMARY KEY,
  site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  hostname TEXT NOT NULL UNIQUE,
  verify_token TEXT NOT NULL,
  verified_at TIMESTAMPTZ,
  provider_records TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS submissions (
  id SERIAL PRIMARY KEY,
  site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  page TEXT, name TEXT, email TEXT, message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sub_site ON submissions(site_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_renews_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_stripe_customer ON users(stripe_customer_id);
CREATE INDEX IF NOT EXISTS idx_sites_owner ON sites(owner_id);
CREATE TABLE IF NOT EXISTS billing_events (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  stripe_id TEXT UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  reset_at BIGINT NOT NULL
);
`;

let client; // { query(sql, params) -> { rows, rowCount } , exec(sql) }

if (URL_) {
  const { Pool, types } = require('pg');
  types.setTypeParser(20, (v) => parseInt(v, 10)); // BIGINT -> number (timestamps in ms fit easily)
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(URL_);
  const pool = new Pool({
    connectionString: URL_,
    max: parseInt(process.env.DB_POOL_MAX || '5', 10),
    ssl: local || /sslmode=disable/.test(URL_) ? false : { rejectUnauthorized: false },
    idleTimeoutMillis: 10000,
  });
  client = {
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
  };
} else {
  if (process.env.VERCEL) {
    throw new Error('DATABASE_URL is not set. Add a Postgres database (Vercel → Storage → Neon) to this project.');
  }
  const { PGlite } = require('@electric-sql/pglite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const pg = new PGlite(path.join(DATA_DIR, 'pgdata'));
  client = {
    query: async (sql, params) => {
      const r = await pg.query(sql, params);
      return { rows: r.rows.map(fixBigints), rowCount: r.affectedRows || 0 };
    },
    exec: (sql) => pg.exec(sql),
  };
}

// PGlite returns BIGINT as JS BigInt; convert to number like the pg driver above.
function fixBigints(row) {
  for (const k in row) if (typeof row[k] === 'bigint') row[k] = Number(row[k]);
  return row;
}

function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + ++i);
}

let readyPromise;
function ready() {
  if (!readyPromise) readyPromise = client.exec(SCHEMA).catch((e) => { readyPromise = null; throw e; });
  return readyPromise;
}

async function query(sql, params) {
  await ready();
  return client.query(toPg(sql), params);
}

const db = {
  ready,
  get: async (sql, ...params) => (await query(sql, params)).rows[0],
  all: async (sql, ...params) => (await query(sql, params)).rows,
  run: async (sql, ...params) => query(sql, params),
};

module.exports = db;
