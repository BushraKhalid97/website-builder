const crypto = require('crypto');
const db = require('./db');
const { PROTOCOL } = require('./config');
const { effectivePlan } = require('./plans');

// Accounts with these emails are always admins (comma-separated env var), plus any user with is_admin = true.
const ADMIN_EMAILS = new Set(String(process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));

const SESSION_DAYS = 30;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return 'scrypt$' + salt.toString('hex') + '$' + hash.toString('hex');
}

function verifyPassword(pw, stored) {
  const [, saltHex, hashHex] = String(stored).split('$');
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { /* bad cookie */ }
    }
  });
  return out;
}

const currentToken = (req) => parseCookies(req.headers.cookie).sid || '';

async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, userId, Date.now() + SESSION_DAYS * 864e5);
  // Host-only cookie (no Domain attribute) so it is never sent to user sites on subdomains.
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${PROTOCOL === 'https' ? '; Secure' : ''}`);
}

async function destroySession(req, res) {
  const token = currentToken(req);
  if (token) await db.run('DELETE FROM sessions WHERE token = ?', token);
  res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

// Signs the user out everywhere except the session making this request.
async function destroyOtherSessions(req, userId) {
  await db.run('DELETE FROM sessions WHERE user_id = ? AND token != ?', userId, currentToken(req));
}

async function loadUser(req, res, next) {
  req.user = null;
  const token = currentToken(req);
  if (token) {
    const row = await db.get(`SELECT u.id, u.email, u.name, u.plan, u.plan_status, u.plan_renews_at, u.cancel_at_period_end,
        u.stripe_customer_id, u.stripe_subscription_id, u.is_admin, u.suspended
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`, token, Date.now());
    if (row && !row.suspended) {
      req.user = row;
      req.user.planInfo = effectivePlan(row);
      req.user.isAdmin = row.is_admin || ADMIN_EMAILS.has(row.email);
    }
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  if (!req.user.isAdmin) return res.status(404).send('Not found');
  next();
}

function requireUser(req, res, next) {
  if (req.user) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

module.exports = { hashPassword, verifyPassword, createSession, destroySession, destroyOtherSessions, loadUser, requireUser, requireAdmin, ADMIN_EMAILS };
