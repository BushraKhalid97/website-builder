// The Express application. Exported for Vercel (api/index.js) and started by src/server.js locally.
const path = require('path');
const crypto = require('crypto');
const dns = require('dns').promises;
const express = require('express');

const cfg = require('./config');
const db = require('./db');
const R = require('./renderer');
const V = require('./views');
const { TEMPLATES } = require('./templates');
const { hashPassword, verifyPassword, createSession, destroySession, destroyOtherSessions, loadUser, requireUser, requireAdmin } = require('./auth');
const { PLANS, ORDER, effectivePlan, stripePriceFor } = require('./plans');
const billing = require('./billing');
const { sendMail } = require('./mailer');
const RL = require('./ratelimit');
const { saveUpload, UPLOAD_DIR } = require('./storage');
const vercel = require('./vercel');

// Express 4 doesn't catch rejected promises; wrap async handlers so errors reach the error handler.
const a = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------------------------------------------------------------- startup (once per instance)
let initPromise;
function init() {
  if (!initPromise) {
    initPromise = (async () => {
      await db.ready();
      for (const t of TEMPLATES) {
        await db.run(
          'INSERT INTO templates (builtin_key, name, description, category, is_public, data) VALUES (?, ?, ?, ?, true, ?) ON CONFLICT (builtin_key) DO NOTHING',
          t.key, t.name, t.description, t.category, JSON.stringify(t.data));
      }
    })().catch((e) => { initPromise = null; throw e; });
  }
  return initPromise;
}

// Expired rows are cleaned up now and then (no long-running timers on serverless).
let lastCleanup = 0;
function maybeCleanup() {
  if (Date.now() - lastCleanup < 3600e3) return;
  lastCleanup = Date.now();
  const now = Date.now();
  Promise.all([
    db.run('DELETE FROM sessions WHERE expires_at < ?', now),
    db.run('DELETE FROM password_resets WHERE expires_at < ?', now - 864e5),
    db.run('DELETE FROM rate_limits WHERE reset_at < ?', now),
  ]).catch((e) => console.error('cleanup failed:', e.message));
}

// ---------------------------------------------------------------- helpers
const VERIFY_PREFIX = '_siteforge-verify.';
const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HOSTNAME_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const portSuffix = cfg.PUBLIC_PORT && !['80', '443'].includes(cfg.PUBLIC_PORT) ? ':' + cfg.PUBLIC_PORT : '';
const appUrl = (p) => `${cfg.PROTOCOL}://${cfg.APP_HOST}${portSuffix}${p}`;
const siteBaseUrl = (sub) => (cfg.PATH_SITES ? appUrl('/s/' + sub) : `${cfg.PROTOCOL}://${sub}.${cfg.ROOT_DOMAIN}${portSuffix}`);

async function siteUrls(site) {
  const doms = await db.all('SELECT hostname FROM domains WHERE site_id = ? AND verified_at IS NOT NULL ORDER BY id', site.id);
  const custom = doms.map((d) => `${cfg.PROTOCOL}://${d.hostname}${cfg.isLocal ? portSuffix : ''}`);
  const sub = siteBaseUrl(site.subdomain);
  return { primary: custom[0] || sub, all: [...custom, sub], proto: cfg.PROTOCOL };
}

function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'site';
}

async function uniqueSubdomain(base) {
  base = slugify(base);
  if (cfg.RESERVED_SUBDOMAINS.has(base)) base += '-site';
  let candidate = base;
  while (await db.get('SELECT 1 FROM sites WHERE subdomain = ?', candidate)) {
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

const page = (req, title, body, extra = {}) => V.layout({ title, user: req.user, body, ...extra });

async function getOwnedSite(req, res) {
  const site = await db.get('SELECT * FROM sites WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  if (!site) res.status(404).send(page(req, 'Not found', V.message('Site not found', 'It may have been deleted.', { href: '/dashboard', label: 'Back to my sites' })));
  return site;
}

function flashRedirect(res, url, msg, type = 'ok') {
  res.redirect(url + (url.includes('?') ? '&' : '?') + 'm=' + encodeURIComponent(msg) + '&t=' + type);
}
const readFlash = (req) => (req.query.m ? { msg: String(req.query.m).slice(0, 300), type: req.query.t === 'err' ? 'err' : 'ok' } : null);

// ---------------------------------------------------------------- host resolution
function hostOf(req) {
  return String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

// Builder hosts: APP_HOST, the root domain, www, and (on Vercel) the project's *.vercel.app URLs.
function isAppHost(host) {
  if (host === cfg.APP_HOST || host === cfg.ROOT_DOMAIN || host === 'www.' + cfg.ROOT_DOMAIN || host === '127.0.0.1') return true;
  if (cfg.onVercel && host.endsWith('.vercel.app')) return true;
  return false;
}

// Published sites are loaded with their owner's plan (for the badge) and suspension flag.
const SITE_WITH_OWNER = `SELECT s.*, u.plan AS owner_plan, u.plan_status AS owner_plan_status, u.suspended AS owner_suspended
  FROM sites s JOIN users u ON u.id = s.owner_id`;
const isServable = (site) => site && site.published_data && !site.owner_suspended;
const siteBadge = (site) => (effectivePlan({ plan: site.owner_plan, plan_status: site.owner_plan_status }).limits.badge
  ? { text: 'Made with ' + V.APP_NAME, href: appUrl('/') } : null);

// Returns { kind: 'app' } | { kind: 'site', site } | { kind: 'unknown' }
async function resolveHost(host) {
  if (isAppHost(host)) return { kind: 'app' };
  if (host.endsWith('.' + cfg.ROOT_DOMAIN)) {
    const sub = host.slice(0, -(cfg.ROOT_DOMAIN.length + 1));
    if (!sub.includes('.')) {
      const site = await db.get(SITE_WITH_OWNER + ' WHERE s.subdomain = ?', sub);
      return site ? { kind: 'site', site } : { kind: 'unknown' };
    }
  }
  const site = await db.get(SITE_WITH_OWNER + ' JOIN domains d ON d.site_id = s.id WHERE d.hostname = ? AND d.verified_at IS NOT NULL', host);
  return site ? { kind: 'site', site } : { kind: 'unknown' };
}

// ---------------------------------------------------------------- app
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', cfg.TRUST_PROXY === 'true' ? true : cfg.TRUST_PROXY);

// Static assets & locally stored uploads are served on every host.
app.get('/static/renderer.js', (req, res) => res.sendFile(path.join(__dirname, 'renderer.js')));
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: cfg.isLocal ? 0 : '1h' }));
if (!cfg.onVercel) app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));

app.get('/healthz', (req, res) => res.send('ok'));

app.use(a(async (req, res, next) => {
  await init();
  maybeCleanup();
  next();
}));

// Stripe webhook: needs the raw body for signature checks, so it's registered before any body parser.
app.post('/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), a(async (req, res) => {
  if (!billing.verifyWebhook(req.body, req.headers['stripe-signature'])) return res.status(400).send('Invalid signature');
  let event;
  try { event = JSON.parse(req.body.toString('utf8')); } catch (e) { return res.status(400).send('Invalid JSON'); }
  await billing.handleEvent(event);
  res.json({ received: true });
}));

// For self-hosting with Caddy: Caddy asks this before issuing a certificate for a hostname.
app.get('/internal/tls-ask', a(async (req, res) => {
  const r = await resolveHost(String(req.query.domain || '').toLowerCase());
  res.sendStatus(r.kind === 'app' || (r.kind === 'site' && isServable(r.site)) ? 200 : 404);
}));

// ---- Published site router (subdomains & custom domains)
const siteRouter = express.Router();
siteRouter.post('/__form', express.urlencoded({ extended: false, limit: '20kb' }), a(async (req, res) => {
  const site = req.siteRow;
  const b = req.body || {};
  if (!b.website) { // honeypot field must stay empty
    const { n } = await db.get("SELECT COUNT(*)::int AS n FROM submissions WHERE site_id = ? AND created_at > now() - interval '1 hour'", site.id);
    if (n < 100) {
      await db.run('INSERT INTO submissions (site_id, page, name, email, message) VALUES (?, ?, ?, ?, ?)',
        site.id, String(b.page || '').slice(0, 60), String(b.name || '').slice(0, 200), String(b.email || '').slice(0, 200), String(b.message || '').slice(0, 5000));
    }
  }
  res.send(R.renderPage(JSON.parse(site.published_data), b.page, { mode: 'live', base: req.siteBase, badge: siteBadge(site), notice: 'Thanks! Your message has been sent.' }));
}));
siteRouter.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nAllow: /\n'));
siteRouter.get(/^\/([a-z0-9-]*)\/?$/, (req, res) => {
  const data = JSON.parse(req.siteRow.published_data);
  const slug = req.params[0] || '';
  if (!R.findPage(data, slug)) {
    return res.status(404).send(R.renderPage({ ...data, pages: [{ slug: '', title: 'Not found', blocks: [{ type: 'text', props: { heading: 'Page not found', body: 'Sorry, that page does not exist. [Go to the home page](/)', align: 'center' } }] }] }, '', { mode: 'live', base: req.siteBase }));
  }
  res.set('Cache-Control', 'public, max-age=60');
  res.send(R.renderPage(data, slug, { mode: 'live', base: req.siteBase, badge: siteBadge(req.siteRow) }));
});
siteRouter.use((req, res) => res.status(404).send('Not found'));

app.use(a(async (req, res, next) => {
  const r = await resolveHost(hostOf(req));
  if (r.kind === 'app') return next();
  if (r.kind === 'site' && isServable(r.site)) {
    req.siteRow = r.site;
    req.siteBase = '/';
    return siteRouter(req, res, next);
  }
  res.status(404).type('html').send(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Site not found</title>
    <div style="font:18px system-ui;text-align:center;padding:15vh 20px;color:#444"><h1>There's nothing here yet</h1>
    <p>This site hasn't been published, or the address is wrong.</p><p><a href="${appUrl('/')}">Build your own site with ${V.APP_NAME}</a></p></div>`);
}));

// ---- Published sites by path on the app host: /s/<subdomain>/<page>
// (used as the site address when there's no platform domain, e.g. a fresh Vercel deploy)
app.use('/s/:sub', a(async (req, res, next) => {
  const sub = String(req.params.sub || '').toLowerCase();
  const site = SUBDOMAIN_RE.test(sub) ? await db.get(SITE_WITH_OWNER + ' WHERE s.subdomain = ?', sub) : null;
  if (!isServable(site)) return res.status(404).send(page(req, 'Not found', V.message("There's nothing here yet", "This site hasn't been published, or the address is wrong.", { href: '/', label: 'Go home' })));
  if (req.originalUrl.split('?')[0] === '/s/' + req.params.sub) return res.redirect(301, '/s/' + sub + '/');
  req.siteRow = site;
  req.siteBase = '/s/' + sub + '/';
  siteRouter(req, res, next);
}));

// ---- Builder app (app hosts only from here on)
app.use(a(loadUser));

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

app.get('/', a(async (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  const templates = await db.all('SELECT id, owner_id, builtin_key, name, category FROM templates WHERE owner_id IS NULL ORDER BY id');
  res.send(page(req, '', V.landing({ templates, user: req.user }), { shell: 'public' }));
}));
app.get('/pricing', (req, res) => res.send(page(req, 'Pricing', V.pricingPage(), { shell: 'public' })));

// ---- auth
function safeNext(n) {
  n = String(n || '');
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '';
}

const AUTH = { shell: 'auth' };
app.get('/signup', (req, res) => res.send(page(req, 'Sign up', V.authForm('signup', { next: req.query.next }), AUTH)));
app.post('/signup', a(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 80);
  const pw = String(req.body.password || '');
  const err = (e) => res.status(400).send(page(req, 'Sign up', V.authForm('signup', { error: e, email, name, next: req.query.next }), AUTH));
  if (!(await RL.hit('signup-ip:' + req.ip, 10, 3600e3))) return err('Too many sign-ups from your network. Please try again later.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err('Please enter a valid email.');
  if (!name) return err('Please enter your name.');
  if (pw.length < 8) return err('Password must be at least 8 characters.');
  if (await db.get('SELECT 1 FROM users WHERE email = ?', email)) return err('An account with that email already exists.');
  const u = await db.get('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING id', email, name, hashPassword(pw));
  if (!u) return err('An account with that email already exists.');
  await createSession(res, u.id);
  res.redirect(safeNext(req.query.next) || '/templates');
}));

app.get('/login', (req, res) => res.send(page(req, 'Log in', V.authForm('login', { next: req.query.next }), AUTH)));
app.post('/login', a(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const fail = (status, error) => res.status(status).send(page(req, 'Log in', V.authForm('login', { error, email, next: req.query.next }), AUTH));
  // Count failed attempts per IP and per account; lock out for 15 minutes after too many.
  const ipKey = 'login-ip:' + req.ip, emailKey = 'login-email:' + email;
  if ((await RL.blocked(ipKey, 30)) || (await RL.blocked(emailKey, 8))) {
    return fail(429, 'Too many failed attempts. Please wait 15 minutes, or reset your password.');
  }
  const user = await db.get('SELECT * FROM users WHERE email = ?', email);
  if (!user || !verifyPassword(String(req.body.password || ''), user.password_hash)) {
    await RL.hit(ipKey, 30, 900e3);
    await RL.hit(emailKey, 8, 900e3);
    return fail(401, 'Wrong email or password.');
  }
  if (user.suspended) return fail(403, 'This account has been suspended. Please contact support.');
  await RL.clear(emailKey);
  await db.run('UPDATE users SET last_login_at = now() WHERE id = ?', user.id);
  await createSession(res, user.id);
  res.redirect(safeNext(req.query.next) || '/dashboard');
}));
app.post('/logout', a(async (req, res) => { await destroySession(req, res); res.redirect('/'); }));

// ---- password reset
const RESET_TTL = 3600e3;
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function findReset(token) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return null;
  return db.get('SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?', sha256(token), Date.now());
}

app.get('/forgot', (req, res) => res.send(page(req, 'Reset password', V.forgotPage(), AUTH)));
app.post('/forgot', a(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  if (!(await RL.hit('forgot-ip:' + req.ip, 10, 900e3))) {
    return res.status(429).send(page(req, 'Reset password', V.forgotPage({ email, error: 'Too many requests. Please try again in a few minutes.' }), AUTH));
  }
  const user = await db.get('SELECT id, email, name FROM users WHERE email = ?', email);
  // At most 3 emails per account per hour; the response is the same either way,
  // so this page can't be used to find out which emails have accounts.
  if (user && (await RL.hit('forgot-email:' + email, 3, 3600e3))) {
    const token = crypto.randomBytes(32).toString('hex');
    await db.run('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), user.id, Date.now() + RESET_TTL);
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
  res.send(page(req, 'Reset password', V.forgotPage({ sent: true, email }), AUTH));
}));

app.get('/reset', a(async (req, res) => {
  const token = String(req.query.token || '');
  res.set('Referrer-Policy', 'no-referrer');
  res.send(page(req, 'New password', V.resetPage({ token, invalid: !(await findReset(token)) }), AUTH));
}));
app.post('/reset', a(async (req, res) => {
  const token = String(req.body.token || '');
  const r = await findReset(token);
  if (!r) return res.status(400).send(page(req, 'New password', V.resetPage({ invalid: true }), AUTH));
  const pw = String(req.body.password || '');
  const err = (e) => res.status(400).send(page(req, 'New password', V.resetPage({ token, error: e }), AUTH));
  if (pw.length < 8) return err('Password must be at least 8 characters.');
  if (pw !== String(req.body.password2 || '')) return err("The two passwords don't match.");
  await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(pw), r.user_id);
  await db.run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', Date.now(), r.user_id);
  await db.run('DELETE FROM sessions WHERE user_id = ?', r.user_id);
  const u = await db.get('SELECT email FROM users WHERE id = ?', r.user_id);
  if (u) await RL.clear('login-email:' + u.email);
  await createSession(res, r.user_id);
  flashRedirect(res, '/dashboard', 'Your password has been changed.');
}));

// ---- account
app.get('/account', requireUser, (req, res) => res.send(page(req, 'Account', V.accountPage(req.user), { flash: readFlash(req), nav: 'account' })));
app.post('/account/profile', requireUser, a(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  if (!name) return flashRedirect(res, '/account', 'Name cannot be empty.', 'err');
  await db.run('UPDATE users SET name = ? WHERE id = ?', name, req.user.id);
  flashRedirect(res, '/account', 'Name saved.');
}));
app.post('/account/password', requireUser, a(async (req, res) => {
  const user = await db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  const pw = String(req.body.password || '');
  if (!(await RL.hit('pwchange:' + req.user.id, 10, 900e3))) return flashRedirect(res, '/account', 'Too many attempts. Please wait a few minutes.', 'err');
  if (!verifyPassword(String(req.body.current || ''), user.password_hash)) return flashRedirect(res, '/account', 'Your current password is wrong.', 'err');
  if (pw.length < 8) return flashRedirect(res, '/account', 'New password must be at least 8 characters.', 'err');
  if (pw !== String(req.body.password2 || '')) return flashRedirect(res, '/account', "The two new passwords don't match.", 'err');
  await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(pw), req.user.id);
  await destroyOtherSessions(req, req.user.id);
  flashRedirect(res, '/account', 'Password changed. Other devices have been signed out.');
}));
app.post('/account/logout-others', requireUser, a(async (req, res) => {
  await destroyOtherSessions(req, req.user.id);
  flashRedirect(res, '/account', 'Signed out of all other devices.');
}));

// ---- templates
function visibleTemplates(user) {
  const uid = user ? user.id : -1;
  return db.all(`SELECT id, owner_id, name, description, category, is_public, updated_at FROM templates
                 WHERE owner_id IS NULL OR is_public OR owner_id = ?
                 ORDER BY owner_id IS NOT NULL, (owner_id = ?) IS TRUE DESC, id`, uid, uid);
}
async function getVisibleTemplate(req, id) {
  const t = await db.get('SELECT * FROM templates WHERE id = ?', Number(id) || 0);
  if (!t) return null;
  if (t.owner_id == null || t.is_public || (req.user && t.owner_id === req.user.id)) return t;
  return null;
}

app.get('/templates', a(async (req, res) => {
  const f = req.query.f ? String(req.query.f) : '';
  res.send(page(req, 'Templates', V.templatesPage(await visibleTemplates(req.user), req.user, f), { flash: readFlash(req), nav: 'templates' }));
}));

app.get(/^\/templates\/(\d+)\/preview\/([a-z0-9-]*)\/?$/, a(async (req, res) => {
  const t = await getVisibleTemplate(req, req.params[0]);
  if (!t) return res.status(404).send('Template not found');
  res.send(R.renderPage(JSON.parse(t.data), req.params[1], { mode: 'preview', base: `/templates/${t.id}/preview/` }));
}));

app.post('/templates/new', requireUser, a(async (req, res) => {
  const blank = TEMPLATES.find((t) => t.key === 'blank').data;
  const t = await db.get('INSERT INTO templates (owner_id, name, description, category, data) VALUES (?, ?, ?, ?, ?) RETURNING id',
    req.user.id, 'My new template', '', 'Custom', JSON.stringify(blank));
  res.redirect('/editor/template/' + t.id);
}));

app.post('/templates/:id/duplicate', requireUser, a(async (req, res) => {
  const t = await getVisibleTemplate(req, req.params.id);
  if (!t) return res.status(404).send('Template not found');
  const c = await db.get('INSERT INTO templates (owner_id, name, description, category, data) VALUES (?, ?, ?, ?, ?) RETURNING id',
    req.user.id, (t.name + ' (copy)').slice(0, 80), t.description, t.category, t.data);
  res.redirect('/editor/template/' + c.id);
}));

app.post('/templates/:id/delete', requireUser, a(async (req, res) => {
  await db.run('DELETE FROM templates WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  flashRedirect(res, '/templates?f=mine', 'Template deleted.');
}));

app.post('/templates/:id/use', requireUser, a(async (req, res) => {
  const t = await getVisibleTemplate(req, req.params.id);
  if (!t) return res.status(404).send('Template not found');
  const plan = req.user.planInfo;
  const { n } = await db.get('SELECT COUNT(*)::int AS n FROM sites WHERE owner_id = ?', req.user.id);
  if (n >= plan.limits.sites) {
    return flashRedirect(res, '/billing', `Your ${plan.name} plan includes ${plan.limits.sites} website${plan.limits.sites === 1 ? '' : 's'}. Upgrade to create more.`, 'err');
  }
  const name = String(req.body.name || '').trim().slice(0, 80) || t.name;
  const data = JSON.parse(t.data);
  data.seo = { ...(data.seo || {}), title: name };
  const s = await db.get('INSERT INTO sites (owner_id, name, subdomain, data, template_id) VALUES (?, ?, ?, ?, ?) RETURNING id',
    req.user.id, name, await uniqueSubdomain(name), JSON.stringify(data), t.id);
  res.redirect('/editor/site/' + s.id);
}));

// ---- dashboard & site settings
app.get('/dashboard', requireUser, a(async (req, res) => {
  const sites = await db.all('SELECT id, name, subdomain, published_at, updated_at FROM sites WHERE owner_id = ? ORDER BY updated_at DESC', req.user.id);
  const urls = new Map();
  for (const s of sites) urls.set(s.id, await siteUrls(s));
  const { n: messages } = await db.get('SELECT COUNT(*)::int AS n FROM submissions m JOIN sites s ON s.id = m.site_id WHERE s.owner_id = ?', req.user.id);
  res.send(page(req, 'My sites', V.dashboard(sites, (s) => urls.get(s.id), req.user, { messages }), { flash: readFlash(req), nav: 'sites' }));
}));

app.get('/sites/:id/settings', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  const domains = await db.all('SELECT * FROM domains WHERE site_id = ? ORDER BY id', site.id);
  const subs = await db.all('SELECT * FROM submissions WHERE site_id = ? ORDER BY id DESC LIMIT 200', site.id);
  const urls = await siteUrls(site);
  res.send(page(req, site.name, V.settingsPage(site, domains, () => urls, subs, req.user), { flash: readFlash(req), nav: 'sites' }));
}));

app.post('/sites/:id/publish', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  await db.run('UPDATE sites SET published_data = data, published_at = now() WHERE id = ?', site.id);
  flashRedirect(res, `/sites/${site.id}/settings`, 'Published! Your site is live at ' + (await siteUrls(site)).primary);
}));

app.post('/sites/:id/unpublish', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  await db.run('UPDATE sites SET published_data = NULL, published_at = NULL WHERE id = ?', site.id);
  flashRedirect(res, `/sites/${site.id}/settings`, 'Site is now offline.');
}));

app.post('/sites/:id/subdomain', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  const sub = String(req.body.subdomain || '').trim().toLowerCase();
  const back = `/sites/${site.id}/settings`;
  if (!SUBDOMAIN_RE.test(sub)) return flashRedirect(res, back, 'Invalid subdomain.', 'err');
  if (cfg.RESERVED_SUBDOMAINS.has(sub)) return flashRedirect(res, back, 'That subdomain is reserved.', 'err');
  if (await db.get('SELECT 1 FROM sites WHERE subdomain = ? AND id != ?', sub, site.id)) return flashRedirect(res, back, 'That subdomain is taken.', 'err');
  await db.run('UPDATE sites SET subdomain = ?, updated_at = now() WHERE id = ?', sub, site.id);
  flashRedirect(res, back, `Subdomain changed to ${sub}.${cfg.ROOT_DOMAIN}`);
}));

app.post('/sites/:id/domains', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  const back = `/sites/${site.id}/settings`;
  const host = String(req.body.hostname || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!HOSTNAME_RE.test(host)) return flashRedirect(res, back, 'Please enter a valid domain like www.example.com', 'err');
  if (host === cfg.ROOT_DOMAIN || host.endsWith('.' + cfg.ROOT_DOMAIN) || host.endsWith('.vercel.app')) return flashRedirect(res, back, `Use the subdomain setting for ${cfg.ROOT_DOMAIN} addresses.`, 'err');
  if (await db.get('SELECT 1 FROM domains WHERE hostname = ?', host)) return flashRedirect(res, back, 'That domain is already connected to a site.', 'err');
  const plan = req.user.planInfo;
  const { n: domainCount } = await db.get('SELECT COUNT(*)::int AS n FROM domains d JOIN sites s ON s.id = d.site_id WHERE s.owner_id = ?', req.user.id);
  if (domainCount >= plan.limits.domains) {
    return flashRedirect(res, plan.limits.domains ? back : '/billing', plan.limits.domains
      ? `Your ${plan.name} plan includes ${plan.limits.domains} custom domain${plan.limits.domains === 1 ? '' : 's'}. Upgrade to add more.`
      : `Custom domains are available on the Pro and Business plans.`, 'err');
  }

  if (cfg.onVercel && !vercel.enabled) {
    return flashRedirect(res, back, 'Custom domains need VERCEL_API_TOKEN and VERCEL_PROJECT_ID set in the Vercel project settings (see README).', 'err');
  }
  // On Vercel: attach the domain to the project so Vercel routes it here and issues HTTPS.
  let providerRecords = null;
  if (vercel.enabled) {
    try {
      const r = await vercel.addDomain(host);
      providerRecords = JSON.stringify(r.verified ? [] : r.verification || []);
    } catch (e) {
      return flashRedirect(res, back, `Couldn't add ${host}: ${e.message}`, 'err');
    }
  }
  await db.run('INSERT INTO domains (site_id, hostname, verify_token, provider_records) VALUES (?, ?, ?, ?)',
    site.id, host, crypto.randomBytes(12).toString('hex'), providerRecords);
  flashRedirect(res, back, `${host} added. Now create the DNS records below and click Verify.`);
}));

app.post('/sites/:id/domains/:did/verify', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  const back = `/sites/${site.id}/settings`;
  const d = await db.get('SELECT * FROM domains WHERE id = ? AND site_id = ?', Number(req.params.did) || 0, site.id);
  if (!d) return flashRedirect(res, back, 'Domain not found.', 'err');

  // 1. Ownership: our TXT record.
  let ok = cfg.SKIP_DOMAIN_VERIFY;
  if (!ok) {
    try {
      const records = (await dns.resolveTxt(VERIFY_PREFIX + d.hostname)).map((r) => r.join(''));
      ok = records.includes('siteforge-verify=' + d.verify_token);
    } catch (e) { ok = false; }
  }
  if (!ok) return flashRedirect(res, back, `Couldn't find the TXT record for ${d.hostname} yet. DNS can take a while to update — try again in a few minutes.`, 'err');

  // 2. Vercel may need its own TXT record when the domain was used on another Vercel account.
  if (vercel.enabled) {
    try {
      const r = await vercel.verifyDomain(d.hostname);
      if (!r.verified) {
        await db.run('UPDATE domains SET provider_records = ? WHERE id = ?', JSON.stringify(r.verification || []), d.id);
        return flashRedirect(res, back, `Vercel also needs the extra TXT record shown for ${d.hostname}. Add it, then click Verify again.`, 'err');
      }
      await db.run("UPDATE domains SET provider_records = '[]' WHERE id = ?", d.id);
    } catch (e) {
      return flashRedirect(res, back, `Vercel couldn't verify ${d.hostname} yet: ${e.message}`, 'err');
    }
  }

  await db.run('UPDATE domains SET verified_at = now() WHERE id = ?', d.id);

  // 3. Routing: warn if the CNAME/A record doesn't point here yet.
  let routingNote = '';
  try {
    if (vercel.enabled) {
      const c = await vercel.domainConfig(d.hostname);
      if (c.misconfigured) routingNote = ' Note: the CNAME/A record does not point to Vercel yet — add it so visitors reach your site.';
    } else if (!cfg.SKIP_DOMAIN_VERIFY) {
      const [cname, a4] = await Promise.all([dns.resolveCname(d.hostname).catch(() => []), dns.resolve4(d.hostname).catch(() => [])]);
      const here = cname.map((c) => c.toLowerCase().replace(/\.$/, '')).includes(cfg.CNAME_TARGET) || (cfg.SERVER_IP && a4.includes(cfg.SERVER_IP));
      if (!here) routingNote = ' Note: the CNAME/A record does not point here yet — add it so visitors reach your site.';
    }
  } catch (e) { /* informational only */ }
  flashRedirect(res, back, `${d.hostname} verified!${routingNote}`);
}));

app.post('/sites/:id/domains/:did/delete', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  const d = await db.get('SELECT * FROM domains WHERE id = ? AND site_id = ?', Number(req.params.did) || 0, site.id);
  if (d) {
    if (vercel.enabled) await vercel.removeDomain(d.hostname).catch((e) => console.error('Vercel remove failed:', e.message));
    await db.run('DELETE FROM domains WHERE id = ?', d.id);
  }
  flashRedirect(res, `/sites/${site.id}/settings`, 'Domain removed.');
}));

app.post('/sites/:id/delete', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  if (vercel.enabled) {
    for (const d of await db.all('SELECT hostname FROM domains WHERE site_id = ?', site.id)) {
      await vercel.removeDomain(d.hostname).catch((e) => console.error('Vercel remove failed:', e.message));
    }
  }
  await db.run('DELETE FROM sites WHERE id = ?', site.id);
  flashRedirect(res, '/dashboard', 'Site deleted.');
}));

// Draft preview (owner only)
app.get(/^\/preview\/site\/(\d+)\/([a-z0-9-]*)\/?$/, requireUser, a(async (req, res) => {
  req.params.id = req.params[0];
  const site = await getOwnedSite(req, res);
  if (!site) return;
  res.send(R.renderPage(JSON.parse(site.data), req.params[1], { mode: 'preview', base: `/preview/site/${site.id}/` }));
}));

// ---- billing
async function usageFor(userId) {
  const { sites } = await db.get('SELECT COUNT(*)::int AS sites FROM sites WHERE owner_id = ?', userId);
  const { domains } = await db.get('SELECT COUNT(*)::int AS domains FROM domains d JOIN sites s ON s.id = d.site_id WHERE s.owner_id = ?', userId);
  return { sites, domains };
}

app.get('/billing', requireUser, a(async (req, res) => {
  let notice = '';
  if (req.query.session_id && billing.enabled) {
    try {
      if (await billing.syncCheckoutSession(String(req.query.session_id), req.user.id)) {
        return flashRedirect(res, '/billing', 'Thank you! Your subscription is active.');
      }
    } catch (e) { console.error('checkout sync failed:', e.message); }
    notice = 'Payment received. Your plan will update in a moment — refresh this page shortly.';
  }
  if (!billing.enabled) notice = 'Online payments are not set up yet. Contact us to change your plan.';
  const payments = await db.all('SELECT * FROM billing_events WHERE user_id = ? ORDER BY id DESC LIMIT 24', req.user.id);
  res.send(page(req, 'Plan & billing', V.billingPage(req.user, await usageFor(req.user.id), payments, { notice, billingEnabled: billing.enabled }), { flash: readFlash(req), nav: 'billing' }));
}));

app.post('/billing/checkout', requireUser, a(async (req, res) => {
  const planId = String(req.body.plan || '');
  if (!PLANS[planId] || planId === 'free') return flashRedirect(res, '/billing', 'Unknown plan.', 'err');
  if (!billing.enabled) return flashRedirect(res, '/billing', 'Online payments are not set up yet.', 'err');
  // Already subscribed: switching plans happens in the Stripe portal, so nobody pays twice.
  if (req.user.stripe_subscription_id && req.user.stripe_customer_id) {
    const portal = await billing.createPortal(req.user.stripe_customer_id, appUrl('/billing'));
    return res.redirect(303, portal.url);
  }
  const price = stripePriceFor(planId);
  if (!price) return flashRedirect(res, '/billing', `The ${PLANS[planId].name} plan isn't available for purchase yet.`, 'err');
  try {
    const session = await billing.createCheckout(req.user, planId, price, {
      success: appUrl('/billing?session_id={CHECKOUT_SESSION_ID}'),
      cancel: appUrl('/billing'),
    });
    res.redirect(303, session.url);
  } catch (e) {
    console.error('checkout failed:', e.message);
    flashRedirect(res, '/billing', 'Could not start checkout. Please try again.', 'err');
  }
}));

app.post('/billing/portal', requireUser, a(async (req, res) => {
  if (!billing.enabled || !req.user.stripe_customer_id) return flashRedirect(res, '/billing', 'No billing account yet.', 'err');
  try {
    const portal = await billing.createPortal(req.user.stripe_customer_id, appUrl('/billing'));
    res.redirect(303, portal.url);
  } catch (e) {
    console.error('portal failed:', e.message);
    flashRedirect(res, '/billing', 'Could not open the billing portal. Please try again.', 'err');
  }
}));

// ---- admin
const ADMIN_PAGE = 50;
const PAYING = "plan <> 'free' AND plan_status IN ('active', 'trialing', 'past_due')";

app.get('/admin', requireUser, requireAdmin, a(async (req, res) => {
  const one = (sql, ...p) => db.get(sql, ...p);
  const [u, u7, paying, manual, sites, live, domains, rev] = await Promise.all([
    one('SELECT COUNT(*)::int AS n FROM users'),
    one("SELECT COUNT(*)::int AS n FROM users WHERE created_at > now() - interval '7 days'"),
    one(`SELECT COUNT(*)::int AS n FROM users WHERE ${PAYING}`),
    one("SELECT COUNT(*)::int AS n FROM users WHERE plan <> 'free' AND plan_status = 'manual'"),
    one('SELECT COUNT(*)::int AS n FROM sites'),
    one('SELECT COUNT(*)::int AS n FROM sites WHERE published_at IS NOT NULL'),
    one('SELECT COUNT(*)::int AS n FROM domains WHERE verified_at IS NOT NULL'),
    one("SELECT COALESCE(SUM(amount), 0)::int AS n FROM billing_events WHERE type = 'payment' AND created_at > now() - interval '30 days'"),
  ]);
  const planRows = await db.all(`SELECT CASE WHEN plan <> 'free' AND plan_status IN ('active','trialing','past_due','manual') THEN plan ELSE 'free' END AS p, COUNT(*)::int AS n FROM users GROUP BY 1`);
  const byPlan = {};
  planRows.forEach((r) => (byPlan[r.p] = r.n));
  const payingRows = await db.all(`SELECT plan, COUNT(*)::int AS n FROM users WHERE ${PAYING} GROUP BY plan`);
  const mrr = payingRows.reduce((sum, r) => sum + (PLANS[r.plan] ? PLANS[r.plan].price * r.n : 0), 0);
  const recent = await db.all('SELECT id, name, email, plan, plan_status, created_at FROM users ORDER BY id DESC LIMIT 8');
  const payments = await db.all('SELECT b.*, u.name FROM billing_events b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.id DESC LIMIT 8');
  res.send(page(req, 'Admin', V.adminOverview({
    users: u.n, users7: u7.n, paying: paying.n, manual: manual.n, mrr, sites: sites.n, live: live.n, domains: domains.n,
    revenue30: rev.n, byPlan, recent, payments, billingEnabled: billing.enabled,
  }), { nav: 'admin' }));
}));

app.get('/admin/users', requireUser, requireAdmin, a(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const plan = String(req.query.plan || '');
  const where = [], params = [];
  if (q) { where.push('(u.name ILIKE ? OR u.email ILIKE ?)'); params.push('%' + q + '%', '%' + q + '%'); }
  if (plan === 'suspended') where.push('u.suspended');
  else if (plan === 'free') where.push("(u.plan = 'free' OR u.plan_status NOT IN ('active','trialing','past_due','manual'))");
  else if (PLANS[plan]) { where.push("u.plan = ? AND u.plan_status IN ('active','trialing','past_due','manual')"); params.push(plan); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const { n: total } = await db.get(`SELECT COUNT(*)::int AS n FROM users u ${w}`, ...params);
  const pages = Math.max(1, Math.ceil(total / ADMIN_PAGE));
  const pg = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
  const users = await db.all(`SELECT u.id, u.name, u.email, u.plan, u.plan_status, u.is_admin, u.suspended, u.created_at, u.last_login_at,
      (SELECT COUNT(*)::int FROM sites s WHERE s.owner_id = u.id) AS sites,
      (SELECT COUNT(*)::int FROM sites s WHERE s.owner_id = u.id AND s.published_at IS NOT NULL) AS live,
      (SELECT COUNT(*)::int FROM domains d JOIN sites s ON s.id = d.site_id WHERE s.owner_id = u.id) AS domains
    FROM users u ${w} ORDER BY u.id DESC LIMIT ${ADMIN_PAGE} OFFSET ${(pg - 1) * ADMIN_PAGE}`, ...params);
  res.send(page(req, 'Customers', V.adminUsers({ users, q, plan, page: pg, pages, total }), { flash: readFlash(req), nav: 'admin-users' }));
}));

async function adminTarget(req, res) {
  const u = await db.get('SELECT * FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u) res.status(404).send(page(req, 'Not found', V.message('Customer not found', 'They may have been deleted.', { href: '/admin/users', label: 'Back to customers' }), { nav: 'admin-users' }));
  return u;
}

app.get('/admin/users/:id', requireUser, requireAdmin, a(async (req, res) => {
  const u = await adminTarget(req, res);
  if (!u) return;
  const sites = await db.all('SELECT id, name, subdomain, published_at FROM sites WHERE owner_id = ? ORDER BY id', u.id);
  const payments = await db.all('SELECT * FROM billing_events WHERE user_id = ? ORDER BY id DESC LIMIT 50', u.id);
  res.send(page(req, u.name, V.adminUser({ u, sites, payments, me: req.user, urls: (s) => siteBaseUrl(s.subdomain) }), { flash: readFlash(req), nav: 'admin-users' }));
}));

app.post('/admin/users/:id/plan', requireUser, requireAdmin, a(async (req, res) => {
  const u = await adminTarget(req, res);
  if (!u) return;
  const plan = String(req.body.plan || '');
  if (!PLANS[plan]) return flashRedirect(res, '/admin/users/' + u.id, 'Unknown plan.', 'err');
  await db.run('UPDATE users SET plan = ?, plan_status = ? WHERE id = ?', plan, plan === 'free' ? 'active' : 'manual', u.id);
  flashRedirect(res, '/admin/users/' + u.id, `${u.name} is now on the ${PLANS[plan].name} plan.`);
}));

app.post('/admin/users/:id/suspend', requireUser, requireAdmin, a(async (req, res) => {
  const u = await adminTarget(req, res);
  if (!u) return;
  if (u.id === req.user.id) return flashRedirect(res, '/admin/users/' + u.id, "You can't suspend yourself.", 'err');
  await db.run('UPDATE users SET suspended = ? WHERE id = ?', !u.suspended, u.id);
  if (!u.suspended) await db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  flashRedirect(res, '/admin/users/' + u.id, u.suspended ? 'Account reactivated.' : 'Account suspended and signed out. Their sites are offline.');
}));

app.post('/admin/users/:id/admin', requireUser, requireAdmin, a(async (req, res) => {
  const u = await adminTarget(req, res);
  if (!u) return;
  if (u.id === req.user.id) return flashRedirect(res, '/admin/users/' + u.id, "You can't change your own admin access.", 'err');
  await db.run('UPDATE users SET is_admin = ? WHERE id = ?', !u.is_admin, u.id);
  flashRedirect(res, '/admin/users/' + u.id, u.is_admin ? 'Admin access removed.' : `${u.name} is now an admin.`);
}));

app.post('/admin/users/:id/logout', requireUser, requireAdmin, a(async (req, res) => {
  const u = await adminTarget(req, res);
  if (!u) return;
  await db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  flashRedirect(res, '/admin/users/' + u.id, 'Signed out of all devices.');
}));

app.get('/admin/sites', requireUser, requireAdmin, a(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const like = '%' + q + '%';
  const sites = await db.all(`SELECT s.id, s.name, s.subdomain, s.published_at, s.updated_at, s.owner_id, u.name AS owner_name, u.email AS owner_email
    FROM sites s JOIN users u ON u.id = s.owner_id
    ${q ? 'WHERE s.name ILIKE ? OR s.subdomain ILIKE ? OR u.email ILIKE ? OR u.name ILIKE ?' : ''}
    ORDER BY s.updated_at DESC LIMIT 200`, ...(q ? [like, like, like, like] : []));
  res.send(page(req, 'All sites', V.adminSites({ sites, q, urls: (s) => siteBaseUrl(s.subdomain) }), { nav: 'admin-sites' }));
}));

// ---- editor
app.get('/editor/site/:id', requireUser, a(async (req, res) => {
  const site = await getOwnedSite(req, res);
  if (!site) return;
  res.send(V.editorPage({ kind: 'site', id: site.id, name: site.name, data: JSON.parse(site.data), meta: { published: !!site.published_at, url: (await siteUrls(site)).primary } }));
}));

app.get('/editor/template/:id', requireUser, a(async (req, res) => {
  const t = await db.get('SELECT * FROM templates WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  if (!t) return res.status(404).send(page(req, 'Not found', V.message('Template not found', 'You can only edit your own templates. Use "Copy & customize" to make an editable copy of a built-in one.', { href: '/templates', label: 'Templates' })));
  res.send(V.editorPage({ kind: 'template', id: t.id, name: t.name, data: JSON.parse(t.data), meta: { description: t.description, category: t.category, is_public: !!t.is_public } }));
}));

// ---- JSON API used by the editor
const api = express.Router();
api.use(requireUser);
api.use(express.json({ limit: '3mb' }));

api.put('/sites/:id', a(async (req, res) => {
  const site = await db.get('SELECT id FROM sites WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  let json;
  try { json = cleanSiteData(req.body.data); } catch (e) { return res.status(400).json({ error: e.message }); }
  const name = String(req.body.name || '').trim().slice(0, 80) || 'Untitled site';
  await db.run('UPDATE sites SET data = ?, name = ?, updated_at = now() WHERE id = ?', json, name, site.id);
  res.json({ ok: true });
}));

api.post('/sites/:id/publish', a(async (req, res) => {
  const site = await db.get('SELECT * FROM sites WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  await db.run('UPDATE sites SET published_data = data, published_at = now() WHERE id = ?', site.id);
  res.json({ ok: true, url: (await siteUrls(site)).primary });
}));

api.post('/sites/:id/save-as-template', a(async (req, res) => {
  const site = await db.get('SELECT * FROM sites WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  const name = String(req.body.name || site.name + ' template').trim().slice(0, 80);
  const t = await db.get('INSERT INTO templates (owner_id, name, description, category, is_public, data) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    req.user.id, name, String(req.body.description || '').slice(0, 300), String(req.body.category || 'Custom').slice(0, 40) || 'Custom', !!req.body.is_public, site.data);
  res.json({ ok: true, id: t.id });
}));

api.put('/templates/:id', a(async (req, res) => {
  const t = await db.get('SELECT id FROM templates WHERE id = ? AND owner_id = ?', Number(req.params.id) || 0, req.user.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  let json;
  try { json = cleanSiteData(req.body.data); } catch (e) { return res.status(400).json({ error: e.message }); }
  const m = req.body.meta || {};
  await db.run('UPDATE templates SET data = ?, name = ?, description = ?, category = ?, is_public = ?, updated_at = now() WHERE id = ?',
    json, String(req.body.name || 'Untitled template').slice(0, 80), String(m.description || '').slice(0, 300), String(m.category || 'Custom').slice(0, 40) || 'Custom', !!m.is_public, t.id);
  res.json({ ok: true });
}));

// Vercel functions accept request bodies up to 4.5 MB, so uploads are capped at 4 MB.
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
api.post('/upload', express.raw({ type: Object.keys(IMAGE_TYPES), limit: '4mb' }), a(async (req, res) => {
  const ext = IMAGE_TYPES[req.headers['content-type']];
  if (!ext || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Upload a PNG, JPEG, GIF or WebP image (max 4 MB).' });
  try {
    const url = await saveUpload(crypto.randomBytes(12).toString('hex') + '.' + ext, req.body, req.headers['content-type']);
    res.json({ url });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}));

app.use('/api', api);

app.use((req, res) => res.status(404).send(page(req, 'Not found', V.message('Page not found', "We couldn't find that page.", { href: '/', label: 'Go home' }))));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return req.path.startsWith('/api/') ? res.status(413).json({ error: 'That file is too large (max 4 MB).' }) : res.status(413).send('Request too large');
  }
  console.error(err);
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  res.status(500).send(page(req, 'Error', V.message('Something went wrong', 'Please try again in a moment.', { href: '/', label: 'Go home' })));
});

module.exports = { app, init, portSuffix };
