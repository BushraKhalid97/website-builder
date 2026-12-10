const crypto = require('crypto');
const { q } = require('./db');
const { PROTOCOL } = require('./config');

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
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  q('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  // Host-only cookie (no Domain attribute) so it is never sent to user sites on subdomains.
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${PROTOCOL === 'https' ? '; Secure' : ''}`);
}

function destroySession(req, res) {
  const token = parseCookies(req.headers.cookie).sid;
  if (token) q('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function currentToken(req) {
  return parseCookies(req.headers.cookie).sid || '';
}

// Signs the user out everywhere except the session making this request.
function destroyOtherSessions(req, userId) {
  q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, currentToken(req));
}

function loadUser(req, res, next) {
  const token = parseCookies(req.headers.cookie).sid;
  req.user = null;
  if (token) {
    const row = q('SELECT u.id, u.email, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token);
    if (row && row.expires_at > Date.now()) req.user = { id: row.id, email: row.email, name: row.name };
    else if (row) q('DELETE FROM sessions WHERE token = ?').run(token);
  }
  next();
}

function requireUser(req, res, next) {
  if (req.user) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

module.exports = { hashPassword, verifyPassword, createSession, destroySession, destroyOtherSessions, loadUser, requireUser };
