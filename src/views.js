// Server-rendered pages for the builder: marketing site, auth, dashboard, billing and admin.
const { esc } = require('./renderer');
const { ROOT_DOMAIN, CNAME_TARGET, SERVER_IP, PATH_SITES, APP_HOST } = require('./config');
const { PLANS, ORDER } = require('./plans');

const APP_NAME = process.env.APP_NAME || 'SiteForge';

// How a site address is shown: 'name.example.com', or 'app.vercel.app/s/name' without a platform domain.
const addrPrefix = PATH_SITES ? APP_HOST + '/s/' : '';
const addrSuffix = PATH_SITES ? '' : '.' + ROOT_DOMAIN;
const addr = (name) => addrPrefix + name + addrSuffix;

// Dates come back from Postgres as Date objects.
const fmt = (d) => (d ? esc(new Date(d).toISOString().slice(0, 16).replace('T', ' ')) : '');
const day = (d) => (d ? esc(new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })) : '—');
function ago(d) {
  if (!d) return 'never';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago';
  return day(d);
}
const money = (cents, cur = 'usd') => esc((cur || 'usd').toUpperCase() === 'USD' ? '$' + (cents / 100).toFixed(2) : (cents / 100).toFixed(2) + ' ' + cur.toUpperCase());
const initials = (n) => esc(String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase());

// ---------------------------------------------------------------- icons (stroke icons, 24px grid)
const ICONS = {
  sites: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
  templates: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  billing: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  logout: '<path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2 .6 3.5 2.4 3.5 5.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  dollar: '<path d="M12 2v20M17 6.5C17 4.6 14.8 3.5 12 3.5S7 4.8 7 7s2.2 3 5 3.5 5 1.5 5 3.8-2.2 3.2-5 3.2-5-1.2-5-3"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  palette: '<path d="M12 3a9 9 0 100 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 004-4c0-4.5-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const logo = () => `<a class="logo" href="/"><span class="logo-mark">${icon('layers')}</span><span>${esc(APP_NAME)}</span></a>`;

const flashHtml = (flash) => (flash ? `<div class="flash ${esc(flash.type || 'ok')}" role="status">${icon(flash.type === 'err' ? 'shield' : 'check')}<span>${esc(flash.msg)}</span></div>` : '');

const SCRIPT = `<script>
document.querySelectorAll('[data-confirm]').forEach(function(f){f.addEventListener('submit',function(e){if(!confirm(f.dataset.confirm))e.preventDefault()})});
document.querySelectorAll('[data-open]').forEach(function(b){b.addEventListener('click',function(){var d=document.getElementById(b.dataset.open);if(!d)return;if(b.dataset.action){d.querySelector('form').action=b.dataset.action}if(b.dataset.title){var t=d.querySelector('[data-slot=title]');if(t)t.textContent=b.dataset.title}d.showModal();var i=d.querySelector('input:not([type=hidden])');if(i){i.focus();i.select()}})});
document.querySelectorAll('dialog').forEach(function(d){d.addEventListener('click',function(e){if(e.target===d)d.close()})});
document.querySelectorAll('[data-close]').forEach(function(b){b.addEventListener('click',function(){b.closest('dialog').close()})});
</script>`;

function head(title, extraClass) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title ? title + ' · ' + APP_NAME : APP_NAME + ' — Build a beautiful website in minutes')}</title>
<meta name="description" content="Pick a template, customize it visually and publish on your own domain.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="/static/app.css"></head><body class="${extraClass || ''}">`;
}

// shell: 'app' (sidebar), 'public' (marketing), 'auth' (split screen)
function layout({ title, user, body, flash, shell, nav }) {
  shell = shell || (user ? 'app' : 'public');
  if (shell === 'auth') {
    return head(title, 'auth-body') + `<div class="auth-split">
      <div class="auth-left">${logo()}<div class="auth-form">${flashHtml(flash)}${body}</div><p class="auth-foot muted small">© ${new Date().getFullYear()} ${esc(APP_NAME)}</p></div>
      <div class="auth-right"><div class="auth-art">
        <div class="glass-card float1"><span class="dot live"></span> Published · <b>${esc(addr('bloom-cafe'))}</b></div>
        <div class="auth-quote"><div class="stars">★★★★★</div><p>“I launched my bakery’s website on a Sunday afternoon. Customers think I hired a designer.”</p><span>— Amira K., Bloom Café</span></div>
        <div class="glass-card float2">${icon('globe')} Custom domain connected · HTTPS ✓</div>
      </div></div></div>` + SCRIPT + '</body></html>';
  }
  if (shell === 'app' && user) {
    const item = (key, href, ic, label) => `<a href="${href}" class="${nav === key ? 'on' : ''}">${icon(ic)}<span>${label}</span></a>`;
    const p = user.planInfo || PLANS.free;
    return head(title, 'app-body') + `<input type="checkbox" id="navt" class="navt" hidden>
<aside class="side">
  <div class="side-top">${logo()}<label for="navt" class="side-close" aria-label="Close menu">✕</label></div>
  <nav class="side-nav">
    ${item('sites', '/dashboard', 'sites', 'My sites')}
    ${item('templates', '/templates', 'templates', 'Templates')}
    ${item('billing', '/billing', 'billing', 'Plan & billing')}
    ${item('account', '/account', 'user', 'Account')}
    ${user.isAdmin ? `<div class="side-label">Admin</div>${item('admin', '/admin', 'chart', 'Overview')}${item('admin-users', '/admin/users', 'users', 'Customers')}${item('admin-sites', '/admin/sites', 'globe', 'All sites')}` : ''}
  </nav>
  <div class="side-bottom">
    ${p.id === 'free' ? `<a class="upsell" href="/billing">${icon('sparkles')}<div><b>Upgrade to Pro</b><span>Custom domains, more sites, no badge</span></div></a>` : `<div class="plan-chip">${icon('sparkles')} ${esc(p.name)} plan</div>`}
    <div class="me"><span class="avatar">${initials(user.name)}</span><div class="me-txt"><b>${esc(user.name)}</b><span>${esc(user.email)}</span></div>
      <form method="post" action="/logout"><button class="icon-btn" title="Log out" aria-label="Log out">${icon('logout')}</button></form></div>
  </div>
</aside>
<label for="navt" class="side-scrim" aria-hidden="true"></label>
<div class="main">
  <header class="mobile-top">${logo()}<label for="navt" class="icon-btn" aria-label="Menu">${icon('menu')}</label></header>
  <main class="page">${flashHtml(flash)}${body}</main>
</div>` + SCRIPT + '</body></html>';
  }
  // public
  return head(title, 'public-body') + `<header class="pub-nav"><div class="pub-in">${logo()}
    <nav><a href="/#templates">Templates</a><a href="/#features">Features</a><a href="/pricing">Pricing</a></nav>
    <div class="pub-cta">${user ? `<a class="btn" href="/dashboard">Dashboard</a>` : `<a class="btn-text" href="/login">Log in</a><a class="btn" href="/signup">Start free</a>`}</div></div></header>
  <main class="pub-main">${flash ? `<div class="pub-in">${flashHtml(flash)}</div>` : ''}${body}</main>
  <footer class="pub-foot"><div class="pub-in"><div>${logo()}<p class="muted">Beautiful websites without code.</p></div>
    <nav><a href="/templates">Templates</a><a href="/pricing">Pricing</a><a href="/login">Log in</a><a href="/signup">Sign up</a></nav>
    <p class="muted small">© ${new Date().getFullYear()} ${esc(APP_NAME)}</p></div></footer>` + SCRIPT + '</body></html>';
}

// ---------------------------------------------------------------- marketing
function browserFrame(src, label) {
  return `<div class="browser"><div class="browser-bar"><i></i><i></i><i></i><span>${esc(label)}</span></div>
    <div class="browser-view"><iframe src="${esc(src)}" loading="lazy" tabindex="-1" scrolling="no" title="Template preview"></iframe></div></div>`;
}

function pricingCards(current, opts = {}) {
  return `<div class="pricing">${ORDER.map((id) => {
    const p = PLANS[id];
    const isCur = current && current === id;
    let cta;
    if (opts.billing) {
      cta = isCur
        ? `<button class="btn ghost full" disabled>Current plan</button>`
        : id === 'free'
          ? (opts.hasSub ? `<form method="post" action="/billing/portal"><button class="btn ghost full">Downgrade</button></form>` : `<button class="btn ghost full" disabled>Included</button>`)
          : `<form method="post" action="/billing/checkout"><input type="hidden" name="plan" value="${id}"><button class="btn ${p.highlight ? '' : 'dark'} full">${current && ORDER.indexOf(id) < ORDER.indexOf(current) ? 'Switch to ' : 'Upgrade to '}${esc(p.name)}</button></form>`;
    } else {
      cta = `<a class="btn ${p.highlight ? '' : 'dark'} full" href="/signup">${id === 'free' ? 'Start free' : 'Start with ' + esc(p.name)}</a>`;
    }
    return `<div class="price-card ${p.highlight ? 'hl' : ''} ${isCur ? 'cur' : ''}">
      ${p.highlight ? '<span class="ribbon">Most popular</span>' : ''}
      <h3>${esc(p.name)}</h3><p class="muted">${esc(p.tagline)}</p>
      <div class="amount">$${p.price}<small>/month</small></div>
      ${cta}
      <ul>${p.features.map((f) => `<li>${icon('check')}${esc(f)}</li>`).join('')}</ul></div>`;
  }).join('')}</div>`;
}

const FAQ = [
  ['Do I need to know how to code?', 'Not at all. Click any part of your page to edit text, images and colors. Everything updates live as you type.'],
  ['Can I use my own domain?', `Yes. Pro and Business plans connect your own domain (like www.yourbusiness.com) with free HTTPS. Every site also gets a free ${addr('yourname')} address.`],
  ['Can I cancel anytime?', 'Yes. Plans are month-to-month. You can upgrade, downgrade or cancel from the billing page in one click.'],
  ['What happens to my site if I downgrade?', 'Your sites stay online. You just can’t create more sites or domains than your new plan includes, and the small “Made with” badge comes back on the free plan.'],
];

function landing({ templates = [], user } = {}) {
  const hero = templates.find((t) => t.builtin_key === 'saas') || templates[0];
  const show = templates.filter((t) => t.owner_id == null && t.builtin_key !== 'blank').slice(0, 5);
  return `<section class="hero-x">
    <div class="glow g1"></div><div class="glow g2"></div>
    <div class="pub-in hero-grid">
      <div class="hero-copy">
        <a class="pill" href="/templates">${icon('sparkles')} New: 18 design blocks & live mobile preview ${icon('arrow')}</a>
        <h1>Websites that look <span class="grad">designed</span>.<br>Built in minutes.</h1>
        <p class="lead">Pick a stunning template, make it yours with a visual editor, and publish on a free address or your own domain — no code, no designer.</p>
        <div class="row"><a class="btn lg" href="${user ? '/dashboard' : '/signup'}">${user ? 'Go to dashboard' : 'Start building — it’s free'} ${icon('arrow')}</a><a class="btn lg ghost" href="#templates">Browse templates</a></div>
        <div class="trust"><span>${icon('check')} Free forever plan</span><span>${icon('check')} No credit card</span><span>${icon('check')} Free HTTPS</span></div>
      </div>
      <div class="hero-visual">
        ${hero ? browserFrame(`/templates/${hero.id}/preview/`, addr('flowly')) : ''}
        <div class="float-card fc1"><span class="dot live"></span><div><b>Site published</b><span>${esc(addr('flowly'))}</span></div></div>
        <div class="float-card fc2">${icon('globe')}<div><b>www.flowly.app</b><span>Domain connected · HTTPS</span></div></div>
      </div>
    </div></section>

  <section class="sec-x" id="how"><div class="pub-in">
    <div class="sec-hd"><span class="kicker">How it works</span><h2>From idea to live website in three steps</h2></div>
    <div class="steps-x">
      <div><span class="num">1</span><h3>Choose a template</h3><p>Start from a professionally designed layout for your business, portfolio, restaurant or startup.</p></div>
      <div><span class="num">2</span><h3>Make it yours</h3><p>Click to edit text and photos, change colors and fonts, add pages and sections. See every change live.</p></div>
      <div><span class="num">3</span><h3>Publish</h3><p>Go live instantly on a free address, or connect your own domain with automatic HTTPS.</p></div>
    </div></div></section>

  <section class="sec-x alt" id="templates"><div class="pub-in">
    <div class="sec-hd"><span class="kicker">Templates</span><h2>Start with a design you love</h2><p class="muted">Every template is fully customizable — colors, fonts, layout and content.</p></div>
    <div class="showcase">${show.map((t) => `<a class="show-card" href="/templates/${t.id}/preview/" target="_blank">
      <div class="show-thumb"><iframe src="/templates/${t.id}/preview/" loading="lazy" tabindex="-1" scrolling="no" title="${esc(t.name)}"></iframe></div>
      <div class="show-meta"><b>${esc(t.name)}</b><span>${esc(t.category)}</span></div></a>`).join('')}</div>
    <div class="center"><a class="btn ghost" href="/templates">See all templates ${icon('arrow')}</a></div>
  </div></section>

  <section class="sec-x" id="features"><div class="pub-in">
    <div class="sec-hd"><span class="kicker">Features</span><h2>Everything you need, nothing you don’t</h2></div>
    <div class="feat-grid">
      ${[['edit', 'Visual editor', 'Click anything to edit. Reorder sections by dragging. Undo-free confidence with draft and publish.'],
    ['phone', 'Mobile-perfect', 'Every template is responsive. Preview desktop, tablet and phone side by side.'],
    ['globe', 'Your own domain', 'Connect www.yourbusiness.com in minutes with step-by-step DNS help and free HTTPS.'],
    ['palette', 'Your brand', 'Color presets, Google Fonts, rounded or sharp corners — or add custom CSS.'],
    ['inbox', 'Contact forms', 'Visitors message you from your site. Every submission lands in your inbox here.'],
    ['bolt', 'Fast & secure', 'Pages load fast from a global network, with security built in and spam protection on forms.']]
    .map(([i, h, p]) => `<div class="feat"><span class="feat-ic">${icon(i)}</span><h3>${h}</h3><p>${p}</p></div>`).join('')}
    </div></div></section>

  <section class="sec-x alt" id="pricing"><div class="pub-in">
    <div class="sec-hd"><span class="kicker">Pricing</span><h2>Simple plans that grow with you</h2><p class="muted">Start free. Upgrade when you need your own domain.</p></div>
    ${pricingCards(null)}
  </div></section>

  <section class="sec-x"><div class="pub-in narrow-in">
    <div class="sec-hd"><span class="kicker">FAQ</span><h2>Questions, answered</h2></div>
    <div class="faq-x">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
  </div></section>

  <section class="cta-band"><div class="pub-in"><h2>Your website is one afternoon away.</h2><p>Join creators and small businesses building with ${esc(APP_NAME)}.</p>
    <a class="btn lg light" href="${user ? '/dashboard' : '/signup'}">Create your website ${icon('arrow')}</a></div></section>`;
}

function pricingPage() {
  return `<section class="sec-x"><div class="pub-in">
    <div class="sec-hd"><span class="kicker">Pricing</span><h1 class="h1-sm">Simple plans that grow with you</h1><p class="muted">Start free. Upgrade when you need your own domain. Cancel anytime.</p></div>
    ${pricingCards(null)}
    <div class="narrow-in faq-x" style="margin-top:64px">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
  </div></section>`;
}

// ---------------------------------------------------------------- auth
function authForm(kind, { error, next, email = '', name = '' } = {}) {
  const signup = kind === 'signup';
  return `<h1>${signup ? 'Create your account' : 'Welcome back'}</h1>
  <p class="muted sub">${signup ? 'Start free — no credit card needed.' : 'Log in to keep building.'}</p>
  ${error ? `<div class="flash err">${icon('shield')}<span>${esc(error)}</span></div>` : ''}
  <form method="post" action="/${kind}${next ? '?next=' + encodeURIComponent(next) : ''}" class="stack">
    ${signup ? `<label>Full name<input name="name" required maxlength="80" value="${esc(name)}" autocomplete="name" placeholder="Jane Cooper"></label>` : ''}
    <label>Email<input name="email" type="email" required value="${esc(email)}" autocomplete="email" placeholder="you@company.com"></label>
    <label><span class="lbl-row">Password ${signup ? '' : '<a href="/forgot">Forgot?</a>'}</span><input name="password" type="password" required minlength="${signup ? 8 : 1}" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="${signup ? 'At least 8 characters' : '••••••••'}"></label>
    <button class="btn lg full">${signup ? 'Create account' : 'Log in'} ${icon('arrow')}</button>
  </form>
  <p class="muted center switch">${signup ? 'Already have an account? <a href="/login">Log in</a>' : 'New here? <a href="/signup">Create an account</a>'}</p>`;
}

function forgotPage({ sent, error, email = '' } = {}) {
  if (sent) {
    return `<div class="big-ic">${icon('mail')}</div><h1>Check your email</h1><p class="muted sub">If an account exists for <b>${esc(email)}</b>, we’ve sent a link to reset your password. It works for 1 hour.</p><a class="btn ghost full" href="/login">Back to log in</a>`;
  }
  return `<h1>Reset your password</h1><p class="muted sub">Enter your account email and we’ll send you a reset link.</p>
  ${error ? `<div class="flash err">${icon('shield')}<span>${esc(error)}</span></div>` : ''}
  <form method="post" action="/forgot" class="stack"><label>Email<input name="email" type="email" required value="${esc(email)}" placeholder="you@company.com"></label>
  <button class="btn lg full">Send reset link</button></form>
  <p class="muted center switch"><a href="/login">Back to log in</a></p>`;
}

function resetPage({ token, error, invalid } = {}) {
  if (invalid) {
    return `<div class="big-ic warn">${icon('lock')}</div><h1>Link expired</h1><p class="muted sub">This reset link is invalid, already used, or older than 1 hour.</p><a class="btn lg full" href="/forgot">Send a new link</a>`;
  }
  return `<h1>Choose a new password</h1><p class="muted sub">Use at least 8 characters.</p>
  ${error ? `<div class="flash err">${icon('shield')}<span>${esc(error)}</span></div>` : ''}
  <form method="post" action="/reset" class="stack"><input type="hidden" name="token" value="${esc(token)}">
  <label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
  <label>Repeat new password<input name="password2" type="password" required minlength="8" autocomplete="new-password"></label>
  <button class="btn lg full">Save new password</button></form>`;
}

// ---------------------------------------------------------------- app pages
function pageHead(title, sub, actions = '') {
  return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
}

function useDialog() {
  return `<dialog id="use-dlg" class="dlg"><form method="post" class="stack">
    <h2>Create a new site</h2><p class="muted">From <b data-slot="title">this template</b>. You can rename it any time.</p>
    <label>Site name<input name="name" required maxlength="80" placeholder="e.g. Bloom Café"></label>
    <div class="row end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Create site ${icon('arrow')}</button></div>
  </form></dialog>`;
}

function templateCard(t, user) {
  const mine = user && t.owner_id === user.id;
  const badge = t.owner_id == null ? '' : mine ? (t.is_public ? 'Yours · Public' : 'Yours · Private') : 'Community';
  return `<div class="tcard">
    <div class="tthumb"><iframe src="/templates/${t.id}/preview/" loading="lazy" tabindex="-1" scrolling="no" title="${esc(t.name)}"></iframe>
      <div class="thover">
        ${user ? `<button class="btn" data-open="use-dlg" data-action="/templates/${t.id}/use" data-title="${esc(t.name)}">${icon('plus')} Use template</button>` : `<a class="btn" href="/signup">${icon('plus')} Use template</a>`}
        <a class="btn glass" href="/templates/${t.id}/preview/" target="_blank">${icon('eye')} Preview</a>
      </div></div>
    <div class="tbody">
      <div class="trow"><h3>${esc(t.name)}</h3><span class="tag">${esc(t.category)}</span></div>
      <p class="muted">${esc(t.description || 'Custom template')}</p>
      ${user ? `<div class="tlinks">${badge ? `<span class="tag ${mine ? 'mine' : ''}">${badge}</span>` : ''}
        ${mine ? `<a href="/editor/template/${t.id}">Edit</a>` : ''}
        <form method="post" action="/templates/${t.id}/duplicate"><button class="link">${mine ? 'Duplicate' : 'Customize a copy'}</button></form>
        ${mine ? `<form method="post" action="/templates/${t.id}/delete" data-confirm="Delete this template?"><button class="link danger">Delete</button></form>` : ''}</div>` : ''}
    </div></div>`;
}

function templatesPage(templates, user, filter) {
  const cats = [...new Set(templates.map((t) => t.category))];
  const shown = filter === 'mine' ? templates.filter((t) => user && t.owner_id === user.id) : filter ? templates.filter((t) => t.category === filter) : templates;
  const chips = `<div class="chips"><a href="/templates" class="${!filter ? 'on' : ''}">All</a>${user ? `<a href="/templates?f=mine" class="${filter === 'mine' ? 'on' : ''}">My templates</a>` : ''}
    ${cats.map((c) => `<a href="/templates?f=${encodeURIComponent(c)}" class="${filter === c ? 'on' : ''}">${esc(c)}</a>`).join('')}</div>`;
  const grid = `<div class="tgrid">${shown.map((t) => templateCard(t, user)).join('') || '<div class="empty-x">No templates here yet.</div>'}</div>`;
  if (!user) {
    return `<section class="sec-x"><div class="pub-in"><div class="sec-hd"><span class="kicker">Templates</span><h1 class="h1-sm">Start with a design you love</h1><p class="muted">Fully customizable. Free to start.</p></div>${chips}${grid}</div></section>`;
  }
  return pageHead('Templates', 'Start a new site from a template, or design your own reusable templates.',
    `<form method="post" action="/templates/new"><button class="btn ghost">${icon('layers')} New blank template</button></form>`) + chips + grid + useDialog();
}

function usageBar(used, limit, label) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  if (!limit) return `<div class="usage"><div class="usage-top"><span>${label}</span><b>Not included</b></div><div class="bar"><i style="width:0"></i></div></div>`;
  return `<div class="usage"><div class="usage-top"><span>${label}</span><b>${used} / ${limit}</b></div><div class="bar"><i style="width:${pct}%" class="${pct >= 100 ? 'full' : ''}"></i></div></div>`;
}

function dashboard(sites, urls, user, usage) {
  const p = user.planInfo || PLANS.free;
  const hour = new Date().getUTCHours();
  const greet = `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${esc(String(user.name).split(' ')[0])}`;
  const atLimit = sites.length >= p.limits.sites;
  const newBtn = atLimit ? `<a class="btn" href="/billing">${icon('sparkles')} Upgrade for more sites</a>` : `<a class="btn" href="/templates">${icon('plus')} New site</a>`;
  const stats = `<div class="stat-row">
    <div class="stat"><span class="stat-ic">${icon('sites')}</span><div><b>${sites.length}</b><span>Websites</span></div></div>
    <div class="stat"><span class="stat-ic green">${icon('globe')}</span><div><b>${sites.filter((s) => s.published_at).length}</b><span>Live</span></div></div>
    <div class="stat"><span class="stat-ic amber">${icon('inbox')}</span><div><b>${usage.messages}</b><span>Form messages</span></div></div>
    <div class="stat plan-stat"><div class="grow">${usageBar(sites.length, p.limits.sites, esc(p.name) + ' plan · sites')}</div>${p.id === 'free' ? `<a class="btn sm" href="/billing">Upgrade</a>` : ''}</div>
  </div>`;
  if (!sites.length) {
    return pageHead(greet, 'Let’s build something great today.') + stats + `<div class="empty-hero">
      <div class="empty-art"><div class="mini-browser"><i></i><i></i><i></i></div>${icon('sparkles')}</div>
      <h2>Create your first website</h2><p class="muted">Choose a template to get started. You can change everything later.</p>
      <a class="btn lg" href="/templates">Choose a template ${icon('arrow')}</a></div>`;
  }
  return pageHead(greet, 'Here’s what’s happening with your websites.', newBtn) + stats + `<div class="sgrid">${sites.map((s) => {
    const u = urls(s);
    return `<div class="scard">
      <a class="sthumb" href="/editor/site/${s.id}"><iframe src="/preview/site/${s.id}/" loading="lazy" tabindex="-1" scrolling="no" title="${esc(s.name)}"></iframe><span class="edit-hint">${icon('edit')} Open editor</span></a>
      <div class="sbody">
        <div class="trow"><h3>${esc(s.name)}</h3><span class="status ${s.published_at ? 'live' : ''}">${s.published_at ? '<i></i>Live' : 'Draft'}</span></div>
        ${s.published_at ? `<a class="url" href="${esc(u.primary)}" target="_blank">${icon('globe')} ${esc(u.primary.replace(/^https?:\/\//, ''))}</a>` : `<span class="url muted">${icon('globe')} Not published yet</span>`}
        <p class="muted small">Edited ${ago(s.updated_at)}</p>
        <div class="row"><a class="btn sm" href="/editor/site/${s.id}">${icon('edit')} Edit</a><a class="btn sm ghost" href="/sites/${s.id}/settings">${icon('globe')} Publish & domains</a></div>
      </div></div>`;
  }).join('')}
  ${atLimit ? '' : `<a class="scard add-card" href="/templates"><span>${icon('plus')}</span><b>New website</b><small class="muted">Start from a template</small></a>`}
  </div>`;
}

// Extra records the hosting provider (Vercel) asks for, e.g. a _vercel TXT record.
function providerRecords(d) {
  try { return JSON.parse(d.provider_records || '[]') || []; } catch (e) { return []; }
}

function dnsInstructions(d) {
  const apex = d.hostname.split('.').length === 2;
  return `<div class="dns-wrap"><table class="tbl dns"><thead><tr><th>Type</th><th>Name / Host</th><th>Value / Points to</th></tr></thead><tbody>
    <tr><td><span class="tag">TXT</span></td><td><code>_siteforge-verify.${esc(d.hostname)}</code></td><td><code>siteforge-verify=${esc(d.verify_token)}</code></td></tr>
    ${apex
      ? `<tr><td><span class="tag">A</span></td><td><code>${esc(d.hostname)}</code> or <code>@</code></td><td><code>${esc(SERVER_IP || '<your server IP>')}</code></td></tr>`
      : `<tr><td><span class="tag">CNAME</span></td><td><code>${esc(d.hostname)}</code></td><td><code>${esc(CNAME_TARGET)}</code></td></tr>`}
    ${providerRecords(d).map((r) => `<tr><td><span class="tag">${esc(r.type)}</span></td><td><code>${esc(r.domain)}</code></td><td><code>${esc(r.value)}</code></td></tr>`).join('')}
  </tbody></table></div>
  <p class="muted small">${apex ? 'Root domains can’t use CNAME at most DNS providers, so use the A record. Want www too? Add it as a separate domain. ' : ''}DNS changes take a few minutes up to 48 hours. HTTPS is set up automatically.</p>`;
}

function settingsPage(site, domains, urls, submissions, user) {
  const u = urls(site);
  const p = (user && user.planInfo) || PLANS.free;
  const canDomain = p.limits.domains > 0;
  return `<a class="back" href="/dashboard">← My sites</a>
  ${pageHead(esc(site.name), site.published_at ? `<span class="status live"><i></i>Live</span> Last published ${ago(site.published_at)}` : '<span class="status">Draft</span> Not published yet',
    `<a class="btn ghost" href="/preview/site/${site.id}/" target="_blank">${icon('eye')} Preview</a><a class="btn" href="/editor/site/${site.id}">${icon('edit')} Open editor</a>`)}
  <div class="settings-grid"><div class="col">
  <section class="panel">
    <div class="panel-h"><span class="panel-ic">${icon('bolt')}</span><div><h2>Publish</h2><p class="muted">Publishing copies your draft to your live site. Later edits stay private until you publish again.</p></div></div>
    <div class="row">
      <form method="post" action="/sites/${site.id}/publish"><button class="btn">${icon('bolt')} ${site.published_at ? 'Publish latest changes' : 'Publish site'}</button></form>
      ${site.published_at ? `<form method="post" action="/sites/${site.id}/unpublish" data-confirm="Take this site offline?"><button class="btn ghost danger">Unpublish</button></form>` : ''}
    </div>
    ${site.published_at ? `<div class="live-links">${u.all.map((x) => `<a href="${esc(x)}" target="_blank">${icon('external')} ${esc(x.replace(/^https?:\/\//, ''))}</a>`).join('')}</div>` : ''}
  </section>

  <section class="panel">
    <div class="panel-h"><span class="panel-ic">${icon('sites')}</span><div><h2>Free ${PATH_SITES ? 'address' : 'subdomain'}</h2><p class="muted">Lowercase letters, numbers and hyphens.</p></div></div>
    <form method="post" action="/sites/${site.id}/subdomain" class="inline-form">
      <div class="affix">${addrPrefix ? `<span class="pre">${esc(addrPrefix)}</span>` : ''}<input name="subdomain" value="${esc(site.subdomain)}" pattern="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?" required maxlength="63">${addrSuffix ? `<span>${esc(addrSuffix)}</span>` : ''}</div>
      <button class="btn ghost">Save</button>
    </form>
  </section>

  <section class="panel">
    <div class="panel-h"><span class="panel-ic">${icon('globe')}</span><div><h2>Custom domain ${canDomain ? '' : '<span class="tag pro">Pro</span>'}</h2><p class="muted">Use your own domain like <code>www.mybusiness.com</code>. Add it, create the DNS records shown at your registrar, then click Verify.</p></div></div>
    ${canDomain
    ? `<form method="post" action="/sites/${site.id}/domains" class="inline-form"><input name="hostname" placeholder="www.example.com" required maxlength="253"><button class="btn">${icon('plus')} Add domain</button></form>`
    : `<div class="locked">${icon('lock')}<div><b>Custom domains are on Pro and Business</b><span class="muted">Upgrade to connect your own domain with free HTTPS.</span></div><a class="btn sm" href="/billing">See plans</a></div>`}
    ${domains.map((d) => `<div class="domain">
      <div class="trow"><strong>${icon('globe')} ${esc(d.hostname)}</strong><span class="status ${d.verified_at ? 'live' : 'pending'}">${d.verified_at ? '<i></i>Connected' : 'Waiting for DNS'}</span></div>
      ${d.verified_at ? `<p class="small muted">Verified ${ago(d.verified_at)} · <a href="${esc(u.proto + '://' + d.hostname)}" target="_blank">Open site ↗</a></p>` : dnsInstructions(d)}
      <div class="row">
        ${d.verified_at ? '' : `<form method="post" action="/sites/${site.id}/domains/${d.id}/verify"><button class="btn sm">Verify DNS</button></form>`}
        <form method="post" action="/sites/${site.id}/domains/${d.id}/delete" data-confirm="Remove ${esc(d.hostname)}?"><button class="btn sm ghost danger">Remove</button></form>
      </div></div>`).join('')}
  </section>
  </div><div class="col">
  <section class="panel">
    <div class="panel-h"><span class="panel-ic">${icon('inbox')}</span><div><h2>Messages <span class="count">${submissions.length}</span></h2><p class="muted">From your site’s contact form.</p></div></div>
    ${submissions.length ? `<div class="msgs">${submissions.map((s) => `<div class="msg"><div class="trow"><b>${esc(s.name)}</b><span class="muted small">${ago(s.created_at)}</span></div><a href="mailto:${esc(s.email)}" class="small">${esc(s.email)}</a><p>${esc(s.message)}</p></div>`).join('')}</div>` : '<div class="empty-x small">No messages yet.</div>'}
  </section>
  <section class="panel danger-zone">
    <div class="panel-h"><span class="panel-ic red">${icon('trash')}</span><div><h2>Delete site</h2><p class="muted">Permanently removes the site, its pages and messages.</p></div></div>
    <form method="post" action="/sites/${site.id}/delete" data-confirm="Permanently delete this site and all its data?"><button class="btn ghost danger">Delete site</button></form>
  </section></div></div>`;
}

function billingPage(user, usage, payments, opts = {}) {
  const p = user.planInfo || PLANS.free;
  const status = user.plan_status;
  let sub = 'You’re on the free plan.';
  if (status === 'manual') sub = 'Your plan was set by an administrator.';
  else if (p.id !== 'free') sub = user.cancel_at_period_end ? `Cancels on ${day(user.plan_renews_at)}.` : `Renews on ${day(user.plan_renews_at)}.`;
  if (status === 'past_due') sub = 'Your last payment failed. Please update your card to keep your plan.';
  return pageHead('Plan & billing', 'Manage your subscription, usage and invoices.') + `
  ${opts.notice ? `<div class="flash warn">${icon('shield')}<span>${esc(opts.notice)}</span></div>` : ''}
  <div class="cur-plan">
    <div><span class="kicker">Current plan</span><h2>${esc(p.name)} ${p.price ? `<small>$${p.price}/mo</small>` : ''}</h2><p class="muted">${sub}</p>
      ${user.stripe_customer_id && opts.billingEnabled ? `<form method="post" action="/billing/portal"><button class="btn ghost">${icon('billing')} Manage billing & invoices</button></form>` : ''}</div>
    <div class="cur-usage">${usageBar(usage.sites, p.limits.sites, 'Websites')}${usageBar(usage.domains, p.limits.domains, 'Custom domains')}</div>
  </div>
  <h2 class="h2-sec">Plans</h2>
  ${pricingCards(p.id, { billing: true, hasSub: !!user.stripe_subscription_id })}
  ${payments.length ? `<h2 class="h2-sec">Payment history</h2><div class="panel flush"><table class="tbl"><thead><tr><th>Date</th><th>Description</th><th class="r">Amount</th></tr></thead><tbody>
    ${payments.map((x) => `<tr><td>${day(x.created_at)}</td><td>${esc(x.description || 'Payment')}</td><td class="r">${money(x.amount, x.currency)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <p class="muted small center" style="margin-top:28px">${icon('lock')} Payments are processed securely by Stripe. We never see your card details.</p>`;
}

function accountPage(user) {
  return pageHead('Account', esc(user.email)) + `<div class="settings-grid"><div class="col">
  <section class="panel"><div class="panel-h"><span class="panel-ic">${icon('user')}</span><div><h2>Profile</h2><p class="muted">Your name as shown in the dashboard.</p></div></div>
    <form method="post" action="/account/profile" class="inline-form"><input name="name" required maxlength="80" value="${esc(user.name)}" aria-label="Name"><button class="btn ghost">Save</button></form></section>
  <section class="panel"><div class="panel-h"><span class="panel-ic">${icon('lock')}</span><div><h2>Change password</h2><p class="muted">Changing it signs you out on all other devices.</p></div></div>
    <form method="post" action="/account/password" class="stack narrow">
      <label>Current password<input name="current" type="password" required autocomplete="current-password"></label>
      <label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
      <label>Repeat new password<input name="password2" type="password" required minlength="8" autocomplete="new-password"></label>
      <button class="btn">Change password</button></form></section></div>
  <div class="col"><section class="panel"><div class="panel-h"><span class="panel-ic">${icon('shield')}</span><div><h2>Sessions</h2><p class="muted">Lost a device? Sign it out remotely.</p></div></div>
    <form method="post" action="/account/logout-others"><button class="btn ghost">Sign out of all other devices</button></form></section></div></div>`;
}

function editorPage({ kind, id, name, data, meta }) {
  // JSON is embedded in a <script type="application/json">; escape "<" so "</script>" can't break out.
  const boot = JSON.stringify({ kind, id, name, data, meta }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} · Editor</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/static/editor.css"></head><body>
<script id="boot" type="application/json">${boot}</script>
<div id="app"></div>
<script src="/static/renderer.js"></script><script src="/static/editor.js"></script></body></html>`;
}

function message(title, text, link) {
  return `<div class="empty-hero"><h2>${esc(title)}</h2><p class="muted">${esc(text)}</p>${link ? `<a class="btn" href="${esc(link.href)}">${esc(link.label)}</a>` : ''}</div>`;
}

// ---------------------------------------------------------------- admin
const planPill = (u) => {
  const id = (PLANS[u.plan] && u.plan) || 'free';
  const bad = !['active', 'trialing', 'manual'].includes(u.plan_status) && id !== 'free';
  return `<span class="plan-pill p-${id}">${esc(PLANS[id].name)}</span>${bad ? ` <span class="tag warn">${esc(u.plan_status.replace('_', ' '))}</span>` : u.plan_status === 'manual' ? ' <span class="tag">manual</span>' : ''}`;
};

function adminOverview(s) {
  const kpi = (ic, label, val, sub, cls = '') => `<div class="kpi"><span class="stat-ic ${cls}">${icon(ic)}</span><span class="kpi-l">${label}</span><b>${val}</b><span class="kpi-s">${sub}</span></div>`;
  const total = Math.max(1, s.users);
  return pageHead('Admin overview', 'Your platform at a glance.', `<a class="btn ghost" href="/admin/users">${icon('users')} All customers</a>`) + `
  <div class="kpis">
    ${kpi('users', 'Customers', s.users, `+${s.users7} in the last 7 days`)}
    ${kpi('sparkles', 'Paying customers', s.paying, `${Math.round((s.paying / total) * 100)}% conversion`, 'green')}
    ${kpi('dollar', 'Monthly recurring revenue', '$' + s.mrr.toLocaleString('en-US'), `${s.manual} complimentary plan${s.manual === 1 ? '' : 's'}`, 'amber')}
    ${kpi('globe', 'Websites', s.sites, `${s.live} live · ${s.domains} custom domains`, 'blue')}
  </div>
  <div class="settings-grid"><div class="col">
    <section class="panel"><div class="panel-h"><div><h2>Customers by plan</h2></div></div>
      <div class="stack-bar">${ORDER.map((id) => `<i class="p-${id}" style="flex:${s.byPlan[id] || 0}" title="${esc(PLANS[id].name)}: ${s.byPlan[id] || 0}"></i>`).join('')}</div>
      <div class="legend">${ORDER.map((id) => `<a href="/admin/users?plan=${id}"><span class="sw p-${id}"></span>${esc(PLANS[id].name)} <b>${s.byPlan[id] || 0}</b></a>`).join('')}</div>
    </section>
    <section class="panel flush"><div class="panel-h pad"><div><h2>Newest customers</h2></div><a href="/admin/users" class="small">View all →</a></div>
      <table class="tbl"><tbody>${s.recent.map((u) => `<tr><td><a class="who-cell" href="/admin/users/${u.id}"><span class="avatar sm">${initials(u.name)}</span><span><b>${esc(u.name)}</b><small>${esc(u.email)}</small></span></a></td><td>${planPill(u)}</td><td class="r muted small">${ago(u.created_at)}</td></tr>`).join('') || '<tr><td class="muted">No customers yet.</td></tr>'}</tbody></table></section>
  </div><div class="col">
    <section class="panel flush"><div class="panel-h pad"><div><h2>Recent payments</h2><p class="muted">${money(s.revenue30)} in the last 30 days</p></div></div>
      <table class="tbl"><tbody>${s.payments.map((p) => `<tr><td>${p.user_id ? `<a href="/admin/users/${p.user_id}">${esc(p.name || 'Customer')}</a>` : 'Unknown'}</td><td class="muted small">${day(p.created_at)}</td><td class="r"><b>${money(p.amount, p.currency)}</b></td></tr>`).join('') || `<tr><td class="muted">No payments yet${s.billingEnabled ? '' : ' — connect Stripe to start charging (see README)'}.</td></tr>`}</tbody></table></section>
  </div></div>`;
}

function adminUsers({ users, q, plan, page, pages, total }) {
  const qs = (p) => '?' + new URLSearchParams({ ...(q ? { q } : {}), ...(plan ? { plan } : {}), ...(p > 1 ? { page: p } : {}) }).toString();
  return pageHead('Customers', `${total} registered customer${total === 1 ? '' : 's'}`) + `
  <form class="toolbar" method="get">
    <div class="search">${icon('search')}<input name="q" value="${esc(q || '')}" placeholder="Search name or email…"></div>
    <select name="plan" onchange="this.form.submit()"><option value="">All plans</option>${ORDER.map((id) => `<option value="${id}" ${plan === id ? 'selected' : ''}>${esc(PLANS[id].name)}</option>`).join('')}<option value="suspended" ${plan === 'suspended' ? 'selected' : ''}>Suspended</option></select>
    <button class="btn ghost">Search</button>
  </form>
  <div class="panel flush"><div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Customer</th><th>Plan</th><th class="r">Sites</th><th class="r">Live</th><th class="r">Domains</th><th>Joined</th><th>Last login</th></tr></thead>
    <tbody>${users.map((u) => `<tr class="${u.suspended ? 'dim' : ''}">
      <td><a class="who-cell" href="/admin/users/${u.id}"><span class="avatar sm">${initials(u.name)}</span><span><b>${esc(u.name)}${u.is_admin ? ' <span class="tag">admin</span>' : ''}${u.suspended ? ' <span class="tag warn">suspended</span>' : ''}</b><small>${esc(u.email)}</small></span></a></td>
      <td>${planPill(u)}</td><td class="r">${u.sites}</td><td class="r">${u.live}</td><td class="r">${u.domains}</td>
      <td class="muted small">${day(u.created_at)}</td><td class="muted small">${ago(u.last_login_at)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted center">No customers match.</td></tr>'}</tbody>
  </table></div></div>
  ${pages > 1 ? `<div class="pager">${page > 1 ? `<a class="btn ghost sm" href="${qs(page - 1)}">← Previous</a>` : ''}<span class="muted">Page ${page} of ${pages}</span>${page < pages ? `<a class="btn ghost sm" href="${qs(page + 1)}">Next →</a>` : ''}</div>` : ''}`;
}

function adminUser({ u, sites, payments, me, urls }) {
  const self = me.id === u.id;
  return `<a class="back" href="/admin/users">← Customers</a>
  <div class="profile-head"><span class="avatar xl">${initials(u.name)}</span><div><h1>${esc(u.name)}</h1><p class="muted">${esc(u.email)} · Joined ${day(u.created_at)} · Last login ${ago(u.last_login_at)}</p>
    <div class="row">${planPill(u)}${u.is_admin ? '<span class="tag">admin</span>' : ''}${u.suspended ? '<span class="tag warn">suspended</span>' : ''}</div></div></div>
  <div class="settings-grid"><div class="col">
    <section class="panel"><div class="panel-h"><span class="panel-ic">${icon('sparkles')}</span><div><h2>Subscription</h2><p class="muted">${u.plan_status === 'manual' ? 'Set manually by an admin.' : u.stripe_subscription_id ? `Stripe status: <b>${esc(u.plan_status)}</b>${u.plan_renews_at ? ` · ${u.cancel_at_period_end ? 'cancels' : 'renews'} ${day(u.plan_renews_at)}` : ''}` : 'No paid subscription.'}</p></div></div>
      <form method="post" action="/admin/users/${u.id}/plan" class="inline-form">
        <select name="plan">${ORDER.map((id) => `<option value="${id}" ${u.plan === id ? 'selected' : ''}>${esc(PLANS[id].name)} — $${PLANS[id].price}/mo</option>`).join('')}</select>
        <button class="btn">Set plan</button></form>
      <p class="muted small">Setting a plan here gives it free of charge${u.stripe_subscription_id ? '. It does <b>not</b> cancel their Stripe subscription — do that in Stripe' : ''}.</p>
      ${u.stripe_customer_id ? `<p class="small"><a href="https://dashboard.stripe.com/customers/${esc(u.stripe_customer_id)}" target="_blank" rel="noopener">${icon('external')} Open in Stripe</a></p>` : ''}
    </section>
    <section class="panel flush"><div class="panel-h pad"><div><h2>Websites <span class="count">${sites.length}</span></h2></div></div>
      <table class="tbl"><tbody>${sites.map((s) => `<tr><td><b>${esc(s.name)}</b><small class="block muted">${esc(addr(s.subdomain))}</small></td><td>${s.published_at ? '<span class="status live"><i></i>Live</span>' : '<span class="status">Draft</span>'}</td><td class="r">${s.published_at ? `<a href="${esc(urls(s))}" target="_blank">Visit ↗</a>` : ''}</td></tr>`).join('') || '<tr><td class="muted">No websites yet.</td></tr>'}</tbody></table></section>
  </div><div class="col">
    <section class="panel"><div class="panel-h"><span class="panel-ic">${icon('shield')}</span><div><h2>Account actions</h2></div></div>
      ${self ? '<p class="muted small">You can’t suspend or demote your own account.</p>' : `<div class="stack-btns">
        <form method="post" action="/admin/users/${u.id}/suspend" ${u.suspended ? '' : 'data-confirm="Suspend this customer? They will be logged out and their sites taken offline."'}><button class="btn ghost ${u.suspended ? '' : 'danger'} full">${u.suspended ? 'Unsuspend account' : 'Suspend account'}</button></form>
        <form method="post" action="/admin/users/${u.id}/admin" data-confirm="${u.is_admin ? 'Remove admin access?' : 'Give this person full admin access?'}"><button class="btn ghost full">${u.is_admin ? 'Remove admin access' : 'Make admin'}</button></form>
        <form method="post" action="/admin/users/${u.id}/logout"><button class="btn ghost full">Sign out of all devices</button></form>
      </div>`}
    </section>
    <section class="panel flush"><div class="panel-h pad"><div><h2>Payments</h2></div></div>
      <table class="tbl"><tbody>${payments.map((p) => `<tr><td>${day(p.created_at)}</td><td class="muted small">${esc(p.description || '')}</td><td class="r"><b>${money(p.amount, p.currency)}</b></td></tr>`).join('') || '<tr><td class="muted">No payments.</td></tr>'}</tbody></table></section>
  </div></div>`;
}

function adminSites({ sites, q, urls }) {
  return pageHead('All sites', `${sites.length} shown`) + `
  <form class="toolbar" method="get"><div class="search">${icon('search')}<input name="q" value="${esc(q || '')}" placeholder="Search site, address or owner…"></div><button class="btn ghost">Search</button></form>
  <div class="panel flush"><div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Site</th><th>Owner</th><th>Status</th><th>Updated</th><th></th></tr></thead>
    <tbody>${sites.map((s) => `<tr><td><b>${esc(s.name)}</b><small class="block muted">${esc(addr(s.subdomain))}</small></td>
      <td><a href="/admin/users/${s.owner_id}">${esc(s.owner_name)}</a><small class="block muted">${esc(s.owner_email)}</small></td>
      <td>${s.published_at ? '<span class="status live"><i></i>Live</span>' : '<span class="status">Draft</span>'}</td>
      <td class="muted small">${ago(s.updated_at)}</td><td class="r">${s.published_at ? `<a href="${esc(urls(s))}" target="_blank">Visit ↗</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted center">No sites.</td></tr>'}</tbody>
  </table></div></div>`;
}

module.exports = {
  layout, landing, pricingPage, authForm, forgotPage, resetPage, accountPage, templatesPage, dashboard, settingsPage,
  billingPage, editorPage, message, adminOverview, adminUsers, adminUser, adminSites, APP_NAME, addr,
};
