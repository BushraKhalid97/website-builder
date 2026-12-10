const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const dns = require('dns').promises;
const express = require('express');

const cfg = require('./config');
const { db, q } = require('./db');
const R = require('./renderer');
const V = require('./views');
const { TEMPLATES } = require('./templates');
const { hashPassword, verifyPassword, createSession, destroySession, destroyOtherSessions, loadUser, requireUser } = require('./auth');
const { sendMail } = require('./mailer');
const RL = require('./ratelimit');

// ---------------------------------------------------------------- seed templates
for (const t of TEMPLATES) {
  if (!q('SELECT 1 FROM templates WHERE builtin_key = ?').get(t.key)) {
    q('INSERT INTO templates (builtin_key, name, description, category, is_public, data) VALUES (?, ?, ?, ?, 1, ?)')
      .run(t.key, t.name, t.description, t.category, JSON.stringify(t.data));
  }
}

// ---------------------------------------------------------------- helpers
const VERIFY_PREFIX = '_siteforge-verify.';
const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HOSTNAME_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const portSuffix = cfg.PUBLIC_PORT && !['80', '443'].includes(cfg.PUBLIC_PORT) ? ':' + cfg.PUBLIC_PORT : '';
const siteBaseUrl = (sub) => `${cfg.PROTOCOL}://${sub}.${cfg.ROOT_DOMAIN}${portSuffix}`;

function siteUrls(site) {
  const doms = q('SELECT hostname FROM domains WHERE site_id = ? AND verified_at IS NOT NULL ORDER BY id').all(site.id);
  const custom = doms.map((d) => `${cfg.PROTOCOL}://${d.hostname}${cfg.isLocal ? portSuffix : ''}`);
  const sub = siteBaseUrl(site.subdomain);
  return { primary: custom[0] || sub, all: [...custom, sub], proto: cfg.PROTOCOL };
}

function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'site';
}

function uniqueSubdomain(base) {
  base = slugify(base);
  if (cfg.RESERVED_SUBDOMAINS.has(base)) base += '-site';
  let candidate = base;
  while (q('SELECT 1 FROM sites WHERE subdomain = ?').get(candidate)) {
    candidate = base + '-' + crypto.randomBytes(2).toString('hex');
  }
  return candidate;
}

// Validate & normalise editor data so nothing malformed is stored.
function cleanSiteData(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.pages)) throw new Error('Invalid site data');
  if (d.pages.length === 0) throw new Error('A site needs at least one page');
  if (d.pages.length > 50) throw new Error('Too many pages');
  const slugs = new Set();
  const pages = d.pages.map((p, i) => {
    let slug = i === 0 ? '' : String(p.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60);
    if (i > 0 && !slug) slug = 'page-' + i;
    if (slugs.has(slug)) throw new Error('Duplicate page URL: /' + slug);
    slugs.add(slug);
    return {
      id: String(p.id || R.uid()).slice(0, 40),
      slug,
      title: String(p.title || 'Page').slice(0, 80),
      hideInNav: !!p.hideInNav,
      blocks: (Array.isArray(p.blocks) ? p.blocks : []).filter((b) => b && R.BLOCKS[b.type]).slice(0, 100).map((b) => ({
        id: String(b.id || R.uid()).slice(0, 40), type: b.type, props: b.props && typeof b.props === 'object' ? b.props : {},
      })),
    };
  });
  const json = JSON.stringify({ seo: d.seo || {}, theme: d.theme || {}, pages });
  if (json.length > 2_000_000) throw new Error('Site is too large');
  return json;
}

function getOwnedSite(req, res) {
  const site = q('SELECT * FROM sites WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!site) res.status(404).send(page(req, 'Not found', V.message('Site not found', 'It may have been deleted.', { href: '/dashboard', label: 'Back to my sites' })));
  return site;
}

function page(req, title, body, extra = {}) {
  return V.layout({ title, user: req.user, body, ...extra });
}

function flashRedirect(res, url, msg, type = 'ok') {
  res.redirect(url + (url.includes('?') ? '&' : '?') + 'm=' + encodeURIComponent(msg) + '&t=' + type);
}
const readFlash = (req) => (req.query.m ? { msg: String(req.query.m).slice(0, 300), type: req.query.t === 'err' ? 'err' : 'ok' } : null);

// ---------------------------------------------------------------- host resolution
function hostOf(req) {
  return String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

// Returns { kind: 'app' } | { kind: 'site', site } | { kind: 'unknown' }
function resolveHost(host) {
  if (host === cfg.APP_HOST || host === cfg.ROOT_DOMAIN || host === 'www.' + cfg.ROOT_DOMAIN || host === '127.0.0.1') return { kind: 'app' };
  if (host.endsWith('.' + cfg.ROOT_DOMAIN)) {
    const sub = host.slice(0, -(cfg.ROOT_DOMAIN.length + 1));
    if (!sub.includes('.')) {
      const site = q('SELECT * FROM sites WHERE subdomain = ?').get(sub);
      return site ? { kind: 'site', site } : { kind: 'unknown' };
    }
  }
  const dom = q('SELECT s.* FROM domains d JOIN sites s ON s.id = d.site_id WHERE d.hostname = ? AND d.verified_at IS NOT NULL').get(host);
  return dom ? { kind: 'site', site: dom } : { kind: 'unknown' };
}

// ---------------------------------------------------------------- app
const app = express();
app.disable('x-powered-by');
// Only trust X-Forwarded-For from a local reverse proxy (Caddy), so clients can't fake their IP.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback, linklocal, uniquelocal');

// Uploaded images & static assets are served on every host.
app.use('/uploads', express.static(path.join(cfg.DATA_DIR, 'uploads'), { maxAge: '30d', immutable: true }));
app.get('/static/renderer.js', (req, res) => res.sendFile(path.join(__dirname, 'renderer.js')));
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: cfg.isLocal ? 0 : '1h' }));

// Caddy "on demand TLS" asks this endpoint before issuing a certificate for a hostname.
app.get('/internal/tls-ask', (req, res) => {
  const host = String(req.query.domain || '').toLowerCase();
  const r = resolveHost(host);
  res.sendStatus(r.kind === 'app' || (r.kind === 'site' && r.site.published_at) ? 200 : 404);
});

app.get('/healthz', (req, res) => res.send('ok'));

// ---- Published site router (subdomains & custom domains)
const siteRouter = express.Router();
siteRouter.post('/__form', express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
  const site = req.siteRow;
  const b = req.body || {};
  if (!b.website) { // honeypot field must stay empty
    const recent = q("SELECT COUNT(*) AS n FROM submissions WHERE site_id = ? AND created_at > datetime('now', '-1 hour')").get(site.id).n;
    if (recent < 100) {
      q('INSERT INTO submissions (site_id, page, name, email, message) VALUES (?, ?, ?, ?, ?)')
        .run(site.id, String(b.page || '').slice(0, 60), String(b.name || '').slice(0, 200), String(b.email || '').slice(0, 200), String(b.message || '').slice(0, 5000));
    }
  }
  const data = JSON.parse(site.published_data);
  res.send(R.renderPage(data, b.page, { mode: 'live', notice: 'Thanks! Your message has been sent.' }));
});
siteRouter.get(/^\/([a-z0-9-]*)\/?$/, (req, res) => {
  const site = req.siteRow;
  const data = JSON.parse(site.published_data);
  const slug = req.params[0] || '';
  if (!R.findPage(data, slug)) return res.status(404).send(R.renderPage({ ...data, pages: [{ slug: '', title: 'Not found', blocks: [{ type: 'text', props: { heading: 'Page not found', body: 'Sorry, that page does not exist. [Go to the home page](/)', align: 'center' } }] }] }, '', { mode: 'live' }));
  res.set('Cache-Control', 'public, max-age=60');
  res.send(R.renderPage(data, slug, { mode: 'live' }));
});
siteRouter.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nAllow: /\n'));
siteRouter.use((req, res) => res.status(404).send('Not found'));

app.use((req, res, next) => {
  const r = resolveHost(hostOf(req));
  if (r.kind === 'app') return next();
  if (r.kind === 'site' && r.site.published_data) {
    req.siteRow = r.site;
    return siteRouter(req, res, next);
  }
  res.status(404).type('html').send(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Site not found</title>
    <div style="font:18px system-ui;text-align:center;padding:15vh 20px;color:#444"><h1>There's nothing here yet</h1>
    <p>This site hasn't been published, or the address is wrong.</p><p><a href="${cfg.PROTOCOL}://${cfg.APP_HOST}${portSuffix}">Build your own site with ${V.APP_NAME}</a></p></div>`);
});

// ---- Builder app (APP_HOST only from here on)
app.use(loadUser);

// CSRF defence in depth (cookies are SameSite=Lax too): reject cross-origin state-changing requests.
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.headers.origin;
  if (origin) {
    let h = '';
    try { h = new URL(origin).hostname.toLowerCase(); } catch (e) { /* ignore */ }
    if (h !== hostOf(req)) return res.status(403).send('Cross-origin request blocked');
  }
  next();
});

app.use(express.urlencoded({ extended: false, limit: '100kb' }));

app.get('/', (req, res) => (req.user ? res.redirect('/dashboard') : res.send(page(req, '', V.landing()))));

// ---- auth
app.get('/signup', (req, res) => res.send(page(req, 'Sign up', V.authForm('signup', { next: req.query.next }))));
app.post('/signup', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 80);
  const pw = String(req.body.password || '');
  const err = (e) => res.status(400).send(page(req, 'Sign up', V.authForm('signup', { error: e, email, name, next: req.query.next })));
  if (!RL.hit('signup-ip:' + req.ip, 10, 3600e3)) return err('Too many sign-ups from your network. Please try again later.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err('Please enter a valid email.');
  if (!name) return err('Please enter your name.');
  if (pw.length < 8) return err('Password must be at least 8 characters.');
  if (q('SELECT 1 FROM users WHERE email = ?').get(email)) return err('An account with that email already exists.');
  const { lastInsertRowid } = q('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(email, name, hashPassword(pw));
  createSession(res, Number(lastInsertRowid));
  res.redirect(safeNext(req.query.next) || '/templates');
});

app.get('/login', (req, res) => res.send(page(req, 'Log in', V.authForm('login', { next: req.query.next }))));
app.post('/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const fail = (status, error) => res.status(status).send(page(req, 'Log in', V.authForm('login', { error, email, next: req.query.next })));
  // Count failed attempts per IP and per account; lock out for 15 minutes after too many.
  const ipKey = 'login-ip:' + req.ip, emailKey = 'login-email:' + email;
  if (RL.blocked(ipKey, 30) || RL.blocked(emailKey, 8)) {
    return fail(429, 'Too many failed attempts. Please wait 15 minutes, or reset your password.');
  }
  const user = q('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(String(req.body.password || ''), user.password_hash)) {
    RL.hit(ipKey, 30, 900e3);
    RL.hit(emailKey, 8, 900e3);
    return fail(401, 'Wrong email or password.');
  }
  RL.clear(emailKey);
  createSession(res, user.id);
  res.redirect(safeNext(req.query.next) || '/dashboard');
});
app.post('/logout', (req, res) => { destroySession(req, res); res.redirect('/'); });

// ---- password reset
const RESET_TTL = 3600e3;
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
const appUrl = (p) => `${cfg.PROTOCOL}://${cfg.APP_HOST}${portSuffix}${p}`;

function findReset(token) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return null;
  const r = q('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token));
  return r && !r.used_at && r.expires_at > Date.now() ? r : null;
}

app.get('/forgot', (req, res) => res.send(page(req, 'Reset password', V.forgotPage())));
app.post('/forgot', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  if (!RL.hit('forgot-ip:' + req.ip, 10, 900e3)) {
    return res.status(429).send(page(req, 'Reset password', V.forgotPage({ email, error: 'Too many requests. Please try again in a few minutes.' })));
  }
  const user = q('SELECT id, email, name FROM users WHERE email = ?').get(email);
  // At most 3 emails per account per hour; the response is the same either way,
  // so this page can't be used to find out which emails have accounts.
  if (user && RL.hit('forgot-email:' + email, 3, 3600e3)) {
    const token = crypto.randomBytes(32).toString('hex');
    q('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), user.id, Date.now() + RESET_TTL);
    try {
      await sendMail({
        to: user.email,
        subject: `Reset your ${V.APP_NAME} password`,
        text: `Hi ${user.name},\n\nSomeone asked to reset the password for your ${V.APP_NAME} account. If that was you, open this link within 1 hour:\n\n${appUrl('/reset?token=' + token)}\n\nIf you didn't ask for this, you can ignore this email; your password won't change.\n`,
      });
    } catch (e) {
      console.error('Password reset email failed:', e.message);
    }
  }
  res.send(page(req, 'Reset password', V.forgotPage({ sent: true, email })));
});

app.get('/reset', (req, res) => {
  const token = String(req.query.token || '');
  res.set('Referrer-Policy', 'no-referrer');
  res.send(page(req, 'New password', V.resetPage({ token, invalid: !findReset(token) })));
});
app.post('/reset', (req, res) => {
  const token = String(req.body.token || '');
  const r = findReset(token);
  if (!r) return res.status(400).send(page(req, 'New password', V.resetPage({ invalid: true })));
  const pw = String(req.body.password || '');
  const err = (e) => res.status(400).send(page(req, 'New password', V.resetPage({ token, error: e })));
  if (pw.length < 8) return err('Password must be at least 8 characters.');
  if (pw !== String(req.body.password2 || '')) return err("The two passwords don't match.");
  q('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), r.user_id);
  q('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(Date.now(), r.user_id);
  q('DELETE FROM sessions WHERE user_id = ?').run(r.user_id);
  const u = q('SELECT email FROM users WHERE id = ?').get(r.user_id);
  if (u) RL.clear('login-email:' + u.email);
  createSession(res, r.user_id);
  flashRedirect(res, '/dashboard', 'Your password has been changed.');
});

// ---- account
app.get('/account', requireUser, (req, res) => res.send(page(req, 'Account', V.accountPage(req.user), { flash: readFlash(req) })));
app.post('/account/profile', requireUser, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  if (!name) return flashRedirect(res, '/account', 'Name cannot be empty.', 'err');
  q('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  flashRedirect(res, '/account', 'Name saved.');
});
app.post('/account/password', requireUser, (req, res) => {
  const user = q('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  const pw = String(req.body.password || '');
  if (!RL.hit('pwchange:' + req.user.id, 10, 900e3)) return flashRedirect(res, '/account', 'Too many attempts. Please wait a few minutes.', 'err');
  if (!verifyPassword(String(req.body.current || ''), user.password_hash)) return flashRedirect(res, '/account', 'Your current password is wrong.', 'err');
  if (pw.length < 8) return flashRedirect(res, '/account', 'New password must be at least 8 characters.', 'err');
  if (pw !== String(req.body.password2 || '')) return flashRedirect(res, '/account', "The two new passwords don't match.", 'err');
  q('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), req.user.id);
  destroyOtherSessions(req, req.user.id);
  flashRedirect(res, '/account', 'Password changed. Other devices have been signed out.');
});
app.post('/account/logout-others', requireUser, (req, res) => {
  destroyOtherSessions(req, req.user.id);
  flashRedirect(res, '/account', 'Signed out of all other devices.');
});

function safeNext(n) {
  n = String(n || '');
  return n.startsWith('/') && !n.startsWith('//') ? n : '';
}

// ---- templates
function visibleTemplates(user) {
  return q(`SELECT id, owner_id, name, description, category, is_public, updated_at FROM templates
            WHERE owner_id IS NULL OR is_public = 1 OR owner_id = ? ORDER BY owner_id IS NOT NULL, owner_id = ? DESC, id`).all(user ? user.id : -1, user ? user.id : -1);
}
function getVisibleTemplate(req) {
  const t = q('SELECT * FROM templates WHERE id = ?').get(Number(req.params.id));
  if (!t) return null;
  if (t.owner_id == null || t.is_public || (req.user && t.owner_id === req.user.id)) return t;
  return null;
}

app.get('/templates', (req, res) => {
  const f = req.query.f ? String(req.query.f) : '';
  res.send(page(req, 'Templates', V.templatesPage(visibleTemplates(req.user), req.user, f), { wide: true, flash: readFlash(req) }));
});

app.get(/^\/templates\/(\d+)\/preview\/([a-z0-9-]*)\/?$/, (req, res) => {
  req.params.id = req.params[0];
  const t = getVisibleTemplate(req);
  if (!t) return res.status(404).send('Template not found');
  res.send(R.renderPage(JSON.parse(t.data), req.params[1], { mode: 'preview', base: `/templates/${t.id}/preview/` }));
});

app.post('/templates/new', requireUser, (req, res) => {
  const blank = TEMPLATES.find((t) => t.key === 'blank').data;
  const { lastInsertRowid } = q('INSERT INTO templates (owner_id, name, description, category, data) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, 'My new template', '', 'Custom', JSON.stringify(blank));
  res.redirect('/editor/template/' + lastInsertRowid);
});

app.post('/templates/:id/duplicate', requireUser, (req, res) => {
  const t = getVisibleTemplate(req);
  if (!t) return res.status(404).send('Template not found');
  const { lastInsertRowid } = q('INSERT INTO templates (owner_id, name, description, category, data) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, (t.name + ' (copy)').slice(0, 80), t.description, t.category, t.data);
  res.redirect('/editor/template/' + lastInsertRowid);
});

app.post('/templates/:id/delete', requireUser, (req, res) => {
  q('DELETE FROM templates WHERE id = ? AND owner_id = ?').run(Number(req.params.id), req.user.id);
  flashRedirect(res, '/templates?f=mine', 'Template deleted.');
});

app.post('/templates/:id/use', requireUser, (req, res) => {
  const t = getVisibleTemplate(req);
  if (!t) return res.status(404).send('Template not found');
  const name = String(req.body.name || '').trim().slice(0, 80) || t.name;
  const data = JSON.parse(t.data);
  data.seo = { ...(data.seo || {}), title: name };
  const { lastInsertRowid } = q('INSERT INTO sites (owner_id, name, subdomain, data, template_id) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, name, uniqueSubdomain(name), JSON.stringify(data), t.id);
  res.redirect('/editor/site/' + lastInsertRowid);
});

// ---- dashboard & site settings
app.get('/dashboard', requireUser, (req, res) => {
  const sites = q('SELECT id, name, subdomain, published_at, updated_at FROM sites WHERE owner_id = ? ORDER BY updated_at DESC').all(req.user.id);
  res.send(page(req, 'My sites', V.dashboard(sites, siteUrls), { flash: readFlash(req) }));
});

app.get('/sites/:id/settings', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  const domains = q('SELECT * FROM domains WHERE site_id = ? ORDER BY id').all(site.id);
  const subs = q('SELECT * FROM submissions WHERE site_id = ? ORDER BY id DESC LIMIT 200').all(site.id);
  res.send(page(req, site.name, V.settingsPage(site, domains, siteUrls, subs), { flash: readFlash(req) }));
});

app.post('/sites/:id/publish', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  q("UPDATE sites SET published_data = data, published_at = datetime('now') WHERE id = ?").run(site.id);
  flashRedirect(res, `/sites/${site.id}/settings`, 'Published! Your site is live at ' + siteUrls(site).primary);
});

app.post('/sites/:id/unpublish', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  q('UPDATE sites SET published_data = NULL, published_at = NULL WHERE id = ?').run(site.id);
  flashRedirect(res, `/sites/${site.id}/settings`, 'Site is now offline.');
});

app.post('/sites/:id/subdomain', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  const sub = String(req.body.subdomain || '').trim().toLowerCase();
  const back = `/sites/${site.id}/settings`;
  if (!SUBDOMAIN_RE.test(sub)) return flashRedirect(res, back, 'Invalid subdomain.', 'err');
  if (cfg.RESERVED_SUBDOMAINS.has(sub)) return flashRedirect(res, back, 'That subdomain is reserved.', 'err');
  if (q('SELECT 1 FROM sites WHERE subdomain = ? AND id != ?').get(sub, site.id)) return flashRedirect(res, back, 'That subdomain is taken.', 'err');
  q("UPDATE sites SET subdomain = ?, updated_at = datetime('now') WHERE id = ?").run(sub, site.id);
  flashRedirect(res, back, `Subdomain changed to ${sub}.${cfg.ROOT_DOMAIN}`);
});

app.post('/sites/:id/domains', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  const back = `/sites/${site.id}/settings`;
  let host = String(req.body.hostname || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!HOSTNAME_RE.test(host)) return flashRedirect(res, back, 'Please enter a valid domain like www.example.com', 'err');
  if (host === cfg.ROOT_DOMAIN || host.endsWith('.' + cfg.ROOT_DOMAIN)) return flashRedirect(res, back, `Use the subdomain setting for ${cfg.ROOT_DOMAIN} addresses.`, 'err');
  if (q('SELECT 1 FROM domains WHERE hostname = ?').get(host)) return flashRedirect(res, back, 'That domain is already connected to a site.', 'err');
  if (q('SELECT COUNT(*) AS n FROM domains WHERE site_id = ?').get(site.id).n >= 10) return flashRedirect(res, back, 'Domain limit reached.', 'err');
  q('INSERT INTO domains (site_id, hostname, verify_token) VALUES (?, ?, ?)').run(site.id, host, crypto.randomBytes(12).toString('hex'));
  flashRedirect(res, back, `${host} added. Now create the DNS records below and click Verify.`);
});

app.post('/sites/:id/domains/:did/verify', requireUser, async (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  const back = `/sites/${site.id}/settings`;
  const d = q('SELECT * FROM domains WHERE id = ? AND site_id = ?').get(Number(req.params.did), site.id);
  if (!d) return flashRedirect(res, back, 'Domain not found.', 'err');

  let ok = cfg.SKIP_DOMAIN_VERIFY;
  if (!ok) {
    try {
      const records = (await dns.resolveTxt(VERIFY_PREFIX + d.hostname)).map((r) => r.join(''));
      ok = records.includes('siteforge-verify=' + d.verify_token);
    } catch (e) { ok = false; }
  }
  if (!ok) return flashRedirect(res, back, `Couldn't find the TXT record for ${d.hostname} yet. DNS can take a while to update — try again in a few minutes.`, 'err');

  q("UPDATE domains SET verified_at = datetime('now') WHERE id = ?").run(d.id);

  // Ownership is proven; also check that traffic is routed here, and warn if not.
  let routingNote = '';
  try {
    const [cname, a] = await Promise.all([dns.resolveCname(d.hostname).catch(() => []), dns.resolve4(d.hostname).catch(() => [])]);
    const pointsHere = cname.map((c) => c.toLowerCase().replace(/\.$/, '')).includes(cfg.CNAME_TARGET) || (cfg.SERVER_IP && a.includes(cfg.SERVER_IP));
    if (!pointsHere && !cfg.SKIP_DOMAIN_VERIFY) routingNote = ' Note: the CNAME/A record does not point here yet — add it so visitors reach your site.';
  } catch (e) { /* ignore */ }
  flashRedirect(res, back, `${d.hostname} verified!${routingNote}`);
});

app.post('/sites/:id/domains/:did/delete', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  q('DELETE FROM domains WHERE id = ? AND site_id = ?').run(Number(req.params.did), site.id);
  flashRedirect(res, `/sites/${site.id}/settings`, 'Domain removed.');
});

app.post('/sites/:id/delete', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  q('DELETE FROM sites WHERE id = ?').run(site.id);
  flashRedirect(res, '/dashboard', 'Site deleted.');
});

// Draft preview (owner only)
app.get(/^\/preview\/site\/(\d+)\/([a-z0-9-]*)\/?$/, requireUser, (req, res) => {
  req.params.id = req.params[0];
  const site = getOwnedSite(req, res);
  if (!site) return;
  res.send(R.renderPage(JSON.parse(site.data), req.params[1], { mode: 'preview', base: `/preview/site/${site.id}/` }));
});

// ---- editor
app.get('/editor/site/:id', requireUser, (req, res) => {
  const site = getOwnedSite(req, res);
  if (!site) return;
  res.send(V.editorPage({ kind: 'site', id: site.id, name: site.name, data: JSON.parse(site.data), meta: { published: !!site.published_at, url: siteUrls(site).primary } }));
});

app.get('/editor/template/:id', requireUser, (req, res) => {
  const t = q('SELECT * FROM templates WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!t) return res.status(404).send(page(req, 'Not found', V.message('Template not found', 'You can only edit your own templates. Use "Copy & customize" to make an editable copy of a built-in one.', { href: '/templates', label: 'Templates' })));
  res.send(V.editorPage({ kind: 'template', id: t.id, name: t.name, data: JSON.parse(t.data), meta: { description: t.description, category: t.category, is_public: !!t.is_public } }));
});

// ---- JSON API used by the editor
const api = express.Router();
api.use(requireUser);
api.use(express.json({ limit: '3mb' }));

api.put('/sites/:id', (req, res) => {
  const site = q('SELECT id FROM sites WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  try {
    const json = cleanSiteData(req.body.data);
    const name = String(req.body.name || '').trim().slice(0, 80) || 'Untitled site';
    q("UPDATE sites SET data = ?, name = ?, updated_at = datetime('now') WHERE id = ?").run(json, name, site.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

api.post('/sites/:id/publish', (req, res) => {
  const site = q('SELECT * FROM sites WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  q("UPDATE sites SET published_data = data, published_at = datetime('now') WHERE id = ?").run(site.id);
  res.json({ ok: true, url: siteUrls(site).primary });
});

api.post('/sites/:id/save-as-template', (req, res) => {
  const site = q('SELECT * FROM sites WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  const name = String(req.body.name || site.name + ' template').trim().slice(0, 80);
  const { lastInsertRowid } = q('INSERT INTO templates (owner_id, name, description, category, is_public, data) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.user.id, name, String(req.body.description || '').slice(0, 300), String(req.body.category || 'Custom').slice(0, 40) || 'Custom', req.body.is_public ? 1 : 0, site.data);
  res.json({ ok: true, id: Number(lastInsertRowid) });
});

api.put('/templates/:id', (req, res) => {
  const t = q('SELECT id FROM templates WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  try {
    const json = cleanSiteData(req.body.data);
    const m = req.body.meta || {};
    q("UPDATE templates SET data = ?, name = ?, description = ?, category = ?, is_public = ?, updated_at = datetime('now') WHERE id = ?")
      .run(json, String(req.body.name || 'Untitled template').slice(0, 80), String(m.description || '').slice(0, 300), String(m.category || 'Custom').slice(0, 40) || 'Custom', m.is_public ? 1 : 0, t.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
api.post('/upload', express.raw({ type: Object.keys(IMAGE_TYPES), limit: '8mb' }), (req, res) => {
  const ext = IMAGE_TYPES[req.headers['content-type']];
  if (!ext || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Upload a PNG, JPEG, GIF or WebP image (max 8 MB).' });
  const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(cfg.DATA_DIR, 'uploads', name), req.body);
  res.json({ url: '/uploads/' + name });
});

app.use('/api', api);

app.use((req, res) => res.status(404).send(page(req, 'Not found', V.message('Page not found', "We couldn't find that page.", { href: '/', label: 'Go home' }))));

// Housekeeping: drop expired sessions hourly.
setInterval(() => {
  q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  q('DELETE FROM password_resets WHERE expires_at < ?').run(Date.now() - 864e5);
}, 3600e3).unref();

app.listen(cfg.PORT, () => {
  console.log(`${V.APP_NAME} running`);
  console.log(`  Builder:  ${cfg.PROTOCOL}://${cfg.APP_HOST}${portSuffix}`);
  console.log(`  Sites:    ${cfg.PROTOCOL}://<subdomain>.${cfg.ROOT_DOMAIN}${portSuffix}`);
});

module.exports = { app, db };
