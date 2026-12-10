// Server-rendered pages for the builder dashboard.
const { esc } = require('./renderer');
const { ROOT_DOMAIN, CNAME_TARGET, SERVER_IP, PATH_SITES, APP_HOST } = require('./config');
// How a site address is shown: 'name.example.com', or 'app.vercel.app/s/name' without a platform domain.
const addrPrefix = PATH_SITES ? APP_HOST + '/s/' : '';
const addrSuffix = PATH_SITES ? '' : '.' + ROOT_DOMAIN;

const APP_NAME = process.env.APP_NAME || 'SiteForge';

// Dates come back from Postgres as Date objects; show them as "2026-12-10 14:55".
const fmt = (d) => (d ? esc(new Date(d).toISOString().slice(0, 16).replace('T', ' ')) : '');

function layout({ title, user, body, flash, wide }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title ? title + ' · ' + APP_NAME : APP_NAME)}</title><link rel="stylesheet" href="/static/app.css"></head><body>
<header class="topbar"><a class="logo" href="/">◆ ${esc(APP_NAME)}</a>
<nav>${user
    ? `<a href="/dashboard">My sites</a><a href="/templates">Templates</a><a class="who" href="/account">${esc(user.name)}</a><form method="post" action="/logout"><button class="link">Log out</button></form>`
    : `<a href="/templates">Templates</a><a href="/login">Log in</a><a class="btn sm" href="/signup">Get started</a>`}</nav></header>
<main class="${wide ? 'container wide' : 'container'}">${flash ? `<div class="flash ${esc(flash.type || 'ok')}">${esc(flash.msg)}</div>` : ''}${body}</main>
<script>document.querySelectorAll('[data-confirm]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirm))e.preventDefault()}))</script>
</body></html>`;
}

function landing() {
  return `<section class="landing">
  <h1>Build a beautiful website in minutes</h1>
  <p class="lead">Pick a template, customize every block with a visual editor, and publish to a free <b>${esc(addrPrefix)}yourname${esc(addrSuffix)}</b> address — or connect your own domain.</p>
  <div class="row"><a class="btn" href="/signup">Start for free</a><a class="btn ghost" href="/templates">Browse templates</a></div>
  <div class="steps">
    <div><b>1. Choose</b><span>Start from a professionally designed template or a blank page.</span></div>
    <div><b>2. Customize</b><span>Edit text, images, colors, fonts and pages in the live editor.</span></div>
    <div><b>3. Publish</b><span>Go live on a subdomain instantly, or connect a custom domain with free HTTPS.</span></div>
  </div></section>`;
}

function authForm(kind, { error, next, email = '', name = '' } = {}) {
  const signup = kind === 'signup';
  return `<div class="auth card">
  <h1>${signup ? 'Create your account' : 'Welcome back'}</h1>
  ${error ? `<div class="flash err">${esc(error)}</div>` : ''}
  <form method="post" action="/${kind}${next ? '?next=' + encodeURIComponent(next) : ''}">
    ${signup ? `<label>Name<input name="name" required maxlength="80" value="${esc(name)}"></label>` : ''}
    <label>Email<input name="email" type="email" required value="${esc(email)}"></label>
    <label>Password<input name="password" type="password" required minlength="${signup ? 8 : 1}"></label>
    ${signup ? '' : '<p class="small forgot"><a href="/forgot">Forgot password?</a></p>'}
    <button class="btn full">${signup ? 'Create account' : 'Log in'}</button>
  </form>
  <p class="muted">${signup ? 'Already have an account? <a href="/login">Log in</a>' : 'New here? <a href="/signup">Create an account</a>'}</p></div>`;
}

function templateCard(t, user, opts = {}) {
  const mine = user && t.owner_id === user.id;
  const badge = t.owner_id == null ? 'Built-in' : mine ? (t.is_public ? 'Mine · Public' : 'Mine · Private') : 'Community';
  return `<div class="tcard">
    <a class="thumb" href="/templates/${t.id}/preview/" target="_blank"><iframe src="/templates/${t.id}/preview/" loading="lazy" tabindex="-1" scrolling="no"></iframe></a>
    <div class="tbody"><div class="tmeta"><span class="tag">${esc(t.category)}</span><span class="tag ${mine ? 'mine' : ''}">${badge}</span></div>
    <h3>${esc(t.name)}</h3><p class="muted">${esc(t.description)}</p>
    <div class="row">
      ${user ? `<form method="post" action="/templates/${t.id}/use" class="use-form"><input name="name" placeholder="Site name" required maxlength="80" value="${esc(opts.defaultName || '')}"><button class="btn sm">Use template</button></form>` : `<a class="btn sm" href="/signup">Use template</a>`}
    </div>
    <div class="row small">
      <a href="/templates/${t.id}/preview/" target="_blank">Preview ↗</a>
      ${mine ? `<a href="/editor/template/${t.id}">Edit template</a>` : ''}
      ${user ? `<form method="post" action="/templates/${t.id}/duplicate"><button class="link">${mine ? 'Duplicate' : 'Copy & customize'}</button></form>` : ''}
      ${mine ? `<form method="post" action="/templates/${t.id}/delete" data-confirm="Delete this template?"><button class="link danger">Delete</button></form>` : ''}
    </div></div></div>`;
}

function templatesPage(templates, user, filter) {
  const cats = [...new Set(templates.map((t) => t.category))];
  const shown = filter === 'mine' ? templates.filter((t) => user && t.owner_id === user.id) : filter ? templates.filter((t) => t.category === filter) : templates;
  return `<div class="head-row"><div><h1>Templates</h1><p class="muted">Start a new site from a template, or create and customize your own templates.</p></div>
  ${user ? `<form method="post" action="/templates/new"><button class="btn">+ New blank template</button></form>` : ''}</div>
  <div class="chips"><a href="/templates" class="${!filter ? 'on' : ''}">All</a>${user ? `<a href="/templates?f=mine" class="${filter === 'mine' ? 'on' : ''}">My templates</a>` : ''}
  ${cats.map((c) => `<a href="/templates?f=${encodeURIComponent(c)}" class="${filter === c ? 'on' : ''}">${esc(c)}</a>`).join('')}</div>
  <div class="tgrid">${shown.map((t) => templateCard(t, user)).join('') || '<p class="muted">No templates here yet.</p>'}</div>`;
}

function dashboard(sites, urls) {
  if (!sites.length) {
    return `<div class="empty card"><h1>Create your first website</h1><p class="muted">Choose a template to get started — you can change everything later.</p><a class="btn" href="/templates">Choose a template</a></div>`;
  }
  return `<div class="head-row"><h1>My sites</h1><a class="btn" href="/templates">+ New site</a></div>
  <div class="sgrid">${sites.map((s) => `<div class="scard card">
    <div class="srow"><h3>${esc(s.name)}</h3><span class="status ${s.published_at ? 'live' : ''}">${s.published_at ? 'Live' : 'Draft'}</span></div>
    ${s.published_at ? `<a class="url" href="${esc(urls(s).primary)}" target="_blank">${esc(urls(s).primary.replace(/^https?:\/\//, ''))} ↗</a>` : `<span class="muted url">Not published yet</span>`}
    <p class="muted small">Updated ${fmt(s.updated_at)} UTC</p>
    <div class="row"><a class="btn sm" href="/editor/site/${s.id}">Edit</a><a class="btn sm ghost" href="/sites/${s.id}/settings">Publish & domains</a></div>
  </div>`).join('')}</div>`;
}

// Extra records the hosting provider (Vercel) asks for, e.g. a _vercel TXT record.
function providerRecords(d) {
  try { return JSON.parse(d.provider_records || '[]') || []; } catch (e) { return []; }
}

function dnsInstructions(d) {
  const labels = d.hostname.split('.');
  const apex = labels.length === 2;
  const txtHost = '_siteforge-verify.' + d.hostname;
  return `<table class="dns"><tr><th>Type</th><th>Name / Host</th><th>Value / Points to</th></tr>
    <tr><td>TXT</td><td><code>${esc(txtHost)}</code></td><td><code>siteforge-verify=${esc(d.verify_token)}</code></td></tr>
    ${apex
      ? `<tr><td>A</td><td><code>${esc(d.hostname)}</code> (or <code>@</code>)</td><td><code>${esc(SERVER_IP || '<your server IP>')}</code></td></tr>`
      : `<tr><td>CNAME</td><td><code>${esc(d.hostname)}</code></td><td><code>${esc(CNAME_TARGET)}</code></td></tr>`}
    ${providerRecords(d).map((r) => `<tr><td>${esc(r.type)}</td><td><code>${esc(r.domain)}</code></td><td><code>${esc(r.value)}</code></td></tr>`).join('')}
  </table>
  <p class="muted small">${apex ? 'Root domains cannot use CNAME at most DNS providers — use the A record. If you also want <code>www.' + esc(d.hostname) + '</code>, add it as a separate domain.' : ''} DNS changes can take a few minutes up to 48 hours. HTTPS certificates are issued automatically once the domain points here.</p>`;
}

function settingsPage(site, domains, urls, submissions, flash) {
  const u = urls(site);
  return `<a class="back" href="/dashboard">← My sites</a>
  <div class="head-row"><div><h1>${esc(site.name)}</h1><p class="muted">${site.published_at ? `Live since last publish on ${fmt(site.published_at)} UTC` : 'Draft — not published yet'}</p></div>
  <div class="row"><a class="btn ghost" href="/preview/site/${site.id}/" target="_blank">Preview draft ↗</a><a class="btn" href="/editor/site/${site.id}">Open editor</a></div></div>

  <section class="card">
    <h2>1. Publish</h2>
    <p class="muted">Publishing copies your current draft to your live site. Later edits stay private until you publish again.</p>
    <div class="row">
      <form method="post" action="/sites/${site.id}/publish"><button class="btn">${site.published_at ? 'Publish latest changes' : 'Publish site'}</button></form>
      ${site.published_at ? `<form method="post" action="/sites/${site.id}/unpublish" data-confirm="Take this site offline?"><button class="btn ghost danger">Unpublish</button></form>` : ''}
    </div>
    ${site.published_at ? `<p>Live at: ${u.all.map((x) => `<a href="${esc(x)}" target="_blank">${esc(x.replace(/^https?:\/\//, ''))}</a>`).join(' · ')}</p>` : ''}
  </section>

  <section class="card">
    <h2>2. Free ${PATH_SITES ? 'address' : 'subdomain'}</h2>
    <form method="post" action="/sites/${site.id}/subdomain" class="inline-form">
      <div class="affix">${addrPrefix ? `<span class="pre">${esc(addrPrefix)}</span>` : ''}<input name="subdomain" value="${esc(site.subdomain)}" pattern="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?" required maxlength="63">${addrSuffix ? `<span>${esc(addrSuffix)}</span>` : ''}</div>
      <button class="btn sm">Save</button>
    </form>
    <p class="muted small">Lowercase letters, numbers and hyphens.</p>
  </section>

  <section class="card">
    <h2>3. Custom domain</h2>
    <p class="muted">Use your own domain like <code>www.mybusiness.com</code>. Add it below, then create the DNS records shown at your domain registrar and click <b>Verify</b>.</p>
    <form method="post" action="/sites/${site.id}/domains" class="inline-form"><input name="hostname" placeholder="www.example.com" required maxlength="253"><button class="btn sm">Add domain</button></form>
    ${domains.map((d) => `<div class="domain">
      <div class="srow"><strong>${esc(d.hostname)}</strong>
        <span class="status ${d.verified_at ? 'live' : 'pending'}">${d.verified_at ? 'Connected' : 'Pending DNS'}</span></div>
      ${d.verified_at
        ? `<p class="small">Verified ${fmt(d.verified_at)} UTC · <a href="${esc((u.proto) + '://' + d.hostname)}" target="_blank">Open ↗</a></p>`
        : dnsInstructions(d)}
      <div class="row">
        ${d.verified_at ? '' : `<form method="post" action="/sites/${site.id}/domains/${d.id}/verify"><button class="btn sm">Verify DNS</button></form>`}
        <form method="post" action="/sites/${site.id}/domains/${d.id}/delete" data-confirm="Remove ${esc(d.hostname)}?"><button class="btn sm ghost danger">Remove</button></form>
      </div></div>`).join('')}
  </section>

  <section class="card">
    <h2>Form submissions <span class="muted">(${submissions.length})</span></h2>
    ${submissions.length ? `<table class="subs"><tr><th>Date</th><th>Name</th><th>Email</th><th>Message</th></tr>${submissions.map((s) => `<tr><td>${fmt(s.created_at)}</td><td>${esc(s.name)}</td><td><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></td><td>${esc(s.message)}</td></tr>`).join('')}</table>` : '<p class="muted">Messages sent through your contact form will show up here.</p>'}
  </section>

  <section class="card danger-zone">
    <h2>Danger zone</h2>
    <form method="post" action="/sites/${site.id}/delete" data-confirm="Permanently delete this site and all its data?"><button class="btn ghost danger">Delete site</button></form>
  </section>`;
}

function editorPage({ kind, id, name, data, meta }) {
  // JSON is embedded in a <script type="application/json">; escape "<" so "</script>" can't break out.
  const boot = JSON.stringify({ kind, id, name, data, meta }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} · Editor</title><link rel="stylesheet" href="/static/editor.css"></head><body>
<script id="boot" type="application/json">${boot}</script>
<div id="app"></div>
<script src="/static/renderer.js"></script><script src="/static/editor.js"></script></body></html>`;
}

function forgotPage({ sent, error, email = '' } = {}) {
  if (sent) {
    return `<div class="auth card"><h1>Check your email</h1><p class="muted">If an account exists for <b>${esc(email)}</b>, we've sent a link to reset your password. The link works for 1 hour.</p><a href="/login">Back to log in</a></div>`;
  }
  return `<div class="auth card"><h1>Reset your password</h1>
  <p class="muted">Enter your account email and we'll send you a reset link.</p>
  ${error ? `<div class="flash err">${esc(error)}</div>` : ''}
  <form method="post" action="/forgot"><label>Email<input name="email" type="email" required value="${esc(email)}"></label>
  <button class="btn full">Send reset link</button></form>
  <p class="muted"><a href="/login">Back to log in</a></p></div>`;
}

function resetPage({ token, error, invalid } = {}) {
  if (invalid) {
    return `<div class="auth card"><h1>Link expired</h1><p class="muted">This reset link is invalid, already used, or older than 1 hour.</p><a class="btn" href="/forgot">Send a new link</a></div>`;
  }
  return `<div class="auth card"><h1>Choose a new password</h1>
  ${error ? `<div class="flash err">${esc(error)}</div>` : ''}
  <form method="post" action="/reset"><input type="hidden" name="token" value="${esc(token)}">
  <label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
  <label>Repeat new password<input name="password2" type="password" required minlength="8" autocomplete="new-password"></label>
  <button class="btn full">Save new password</button></form></div>`;
}

function accountPage(user) {
  return `<h1>Account</h1><p class="muted">${esc(user.email)}</p>
  <section class="card"><h2>Profile</h2>
    <form method="post" action="/account/profile" class="inline-form"><input name="name" required maxlength="80" value="${esc(user.name)}" aria-label="Name"><button class="btn sm">Save name</button></form></section>
  <section class="card"><h2>Change password</h2>
    <form method="post" action="/account/password" class="narrow">
      <label>Current password<input name="current" type="password" required autocomplete="current-password"></label>
      <label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
      <label>Repeat new password<input name="password2" type="password" required minlength="8" autocomplete="new-password"></label>
      <button class="btn">Change password</button></form>
    <p class="muted small">Changing your password signs you out on all other devices.</p></section>
  <section class="card"><h2>Sessions</h2>
    <form method="post" action="/account/logout-others"><button class="btn ghost">Sign out of all other devices</button></form></section>`;
}

function message(title, text, link) {
  return `<div class="empty card"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p>${link ? `<a class="btn" href="${esc(link.href)}">${esc(link.label)}</a>` : ''}</div>`;
}

module.exports = { layout, landing, authForm, forgotPage, resetPage, accountPage, templatesPage, dashboard, settingsPage, editorPage, message, APP_NAME };
