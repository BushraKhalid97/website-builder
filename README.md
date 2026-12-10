# SiteForge: a multi-tenant website builder

Users sign up, pick a template, edit it in a visual editor, and publish to a free
subdomain (`mysite.example.com`) or their own custom domain (`www.mybusiness.com`)
with automatic HTTPS.

## Features

| Area | What you get |
|---|---|
| **Templates** | 6 built-in templates (Business, SaaS, Restaurant, Portfolio, Resume, Blank). Users can **copy & customize** any template, **create new templates** from scratch, or **save any site as a template**. Templates can be private or shared publicly with all users. |
| **Editor** | Live preview with desktop, tablet and mobile views. Click a block in the preview to edit it, drag to reorder, duplicate or delete. 18 block types, multiple pages, theme colors and presets, Google Fonts, corner radius, custom CSS, SEO title and description, favicon, image uploads. Autosaves. |
| **Publishing** | Draft and live are kept separate: edits stay private until you click **Publish**. Unpublish anytime. |
| **Subdomains** | Every site gets `<name>.ROOT_DOMAIN`, which the user can change. Reserved names (www, app, api…) are blocked. |
| **Custom domains** | The user adds a domain and gets the DNS records to create (a TXT record for ownership, plus a CNAME or A record for routing). One click verifies it, then HTTPS is issued automatically by Caddy. |
| **Accounts** | Sign up and log in, password reset by email (1-hour single-use links), an account page to change name and password, and "sign out of other devices". Failed logins are limited per account (8 per 15 min) and per IP. |
| **Forms** | The Contact block's form posts to the live site. Submissions appear in the site settings, with a honeypot and rate limit against spam. |

## Run locally

Requires **Node 22.13+** and uses the built-in `node:sqlite`, so there are no native modules.

```bash
npm install
npm start
```

- Builder: http://localhost:3000
- Published sites: http://&lt;subdomain&gt;.localhost:3000. Browsers resolve `*.localhost` to your machine automatically.

Password-reset emails are printed in the terminal until you set the `SMTP_*` variables in `.env`.

To test custom domains locally, start with `SKIP_DOMAIN_VERIFY=true npm start`, add a domain,
click Verify, then run `curl -H "Host: www.yourdomain.com" http://localhost:3000/`.

## Deploy to production

1. **Get a server** with ports 80 and 443 open, then install Docker.
2. **DNS for your platform domain** (e.g. `example.com`):

   | Type | Name | Value |
   |---|---|---|
   | A | `example.com` | your server IP |
   | A | `*.example.com` | your server IP (wildcard: all user subdomains + `app.` + `sites.`) |

3. **Configure:** run `cp .env.example .env` and fill in `ROOT_DOMAIN`, `APP_HOST`, `SERVER_IP`, `CNAME_TARGET` and `ACME_EMAIL`.
4. **Start:** `docker compose up -d --build`

Caddy issues certificates on demand, for each host the app approves through `/internal/tls-ask`:
the app host, subdomains of published sites, and verified custom domains.

### How customers connect their own domain

In **Site → Publish & domains → Custom domain**, they add e.g. `www.theirshop.com` and create:

| Type | Name | Value |
|---|---|---|
| TXT | `_siteforge-verify.www.theirshop.com` | `siteforge-verify=<token>` (proves ownership) |
| CNAME | `www.theirshop.com` | `CNAME_TARGET` (e.g. `sites.example.com`) |
| A (root domains only) | `theirshop.com` | `SERVER_IP` |

Then they click **Verify DNS**. The site is served on that host, and HTTPS is ready within seconds of the first visit.

### Scaling notes

- **Many subdomains:** Let's Encrypt allows about 50 new certificates per registered domain per week. Past that, switch to a
  single wildcard certificate for `*.example.com` using a Caddy DNS plugin (e.g. `caddy-dns/cloudflare`), and keep on-demand
  TLS only for custom domains.
- **Database:** SQLite (WAL mode) handles a lot of traffic on one server. Back up the `appdata` volume. To run
  several app servers, move to Postgres and put uploads in S3-compatible storage.
- **Caching:** live pages send `Cache-Control: public, max-age=60`, so a CDN in front works out of the box.

## Project layout

```
src/
  server.js      routes; host-based routing (dashboard vs. published sites vs. custom domains)
  renderer.js    shared renderer, block definitions and schemas (runs on server AND in the editor)
  templates.js   built-in templates (seeded on startup)
  views.js       dashboard/settings HTML
  auth.js        scrypt passwords, cookie sessions
  mailer.js      SMTP email (falls back to the server log)
  ratelimit.js   in-memory rate limiter
  db.js          SQLite schema
  config.js      environment configuration
public/
  editor.js      visual editor (vanilla JS, no build step)
  editor.css, app.css
Caddyfile, Dockerfile, docker-compose.yml
```

### Adding a new block type

Add an entry to `BLOCKS` in `src/renderer.js` with `label`, `icon`, `fields` (the editor builds the
settings form from these automatically), `defaults` and a `render(props, ctx)` function. Always pass
user text through `esc()` / `inline()` and URLs through `link()` / `safeUrl()`.

## Security notes

- User content is always HTML-escaped. There is no raw-HTML block, and custom CSS has `<` stripped.
- The session cookie is host-only on the app domain, so it is never sent to user sites on subdomains.
  It is `HttpOnly` and `SameSite=Lax`, and the app also checks `Origin` on every state-changing request.
- Uploads are limited to PNG, JPEG, GIF and WebP (no SVG), with random filenames and a size limit.
- Passwords are hashed with scrypt. Reset tokens are stored only as SHA-256 hashes, expire after 1 hour,
  work once, and using one signs the account out everywhere.
- Failed logins, sign-ups and reset requests are rate-limited (in memory; use Redis if you run several app servers).
  The "forgot password" page gives the same answer whether or not an account exists.
- Still to add before going public: email verification on sign-up, and per-plan limits on sites and domains.
