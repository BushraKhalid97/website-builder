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
| **Custom domains** | The user adds a domain and gets the DNS records to create (a TXT record for ownership, plus a CNAME or A record for routing). One click verifies it, then HTTPS is issued automatically (by Vercel, or by Caddy when self-hosting). |
| **Accounts** | Sign up and log in, password reset by email (1-hour single-use links), an account page to change name and password, and "sign out of other devices". Failed logins are limited per account (8 per 15 min) and per IP. |
| **Forms** | The Contact block's form posts to the live site. Submissions appear in the site settings, with a honeypot and rate limit against spam. |

## Run locally

Requires **Node 20+**. With no `DATABASE_URL` set, it uses an embedded Postgres (PGlite) stored in `./data`,
so you don't need to install a database.

```bash
npm install
npm start
```

- Builder: http://localhost:3000
- Published sites: http://&lt;subdomain&gt;.localhost:3000. Browsers resolve `*.localhost` to your machine automatically.

Password-reset emails are printed in the terminal until you set the `SMTP_*` variables in `.env`.

To test custom domains locally, start with `SKIP_DOMAIN_VERIFY=true npm start`, add a domain,
click Verify, then run `curl -H "Host: www.yourdomain.com" http://localhost:3000/`.

## Deploy to Vercel

The app runs on Vercel as one serverless function (`api/index.js`, routed by `vercel.json`).
Vercel's disk isn't permanent, so it uses **Postgres (Neon)** for data and **Vercel Blob** for images.

1. **Import the repo:** go to [vercel.com/new](https://vercel.com/new), import `website-builder`,
   leave the framework preset as **Other**, and click **Deploy**. The first deploy shows an error page until the database is added.
2. **Add storage** (project → **Storage**):
   - **Create Database → Neon (Postgres)** and connect it to the project. This sets `DATABASE_URL`.
   - **Create → Blob** and connect it. This sets `BLOB_READ_WRITE_TOKEN`.
3. **Environment variables** (project → **Settings → Environment Variables**):

   | Name | Value |
   |---|---|
   | `ROOT_DOMAIN` | your platform domain, e.g. `example.com` |
   | `APP_HOST` | the dashboard host, e.g. `app.example.com` |
   | `VERCEL_API_TOKEN` | a token from [vercel.com/account/tokens](https://vercel.com/account/tokens) (lets the app add customers' domains) |
   | `VERCEL_PROJECT_ID` | project → **Settings → General → Project ID** |
   | `VERCEL_TEAM_ID` | only if the project belongs to a team |
   | `SMTP_*`, `MAIL_FROM`, `APP_NAME` | optional, see `.env.example` |

4. **Domains** (project → **Settings → Domains**): add `example.com`, `app.example.com` and `*.example.com`.
   The wildcard is what makes every `<name>.example.com` site work. Vercel only allows wildcards when the domain
   uses **Vercel's nameservers** (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`), which you set at your domain registrar.
5. **Redeploy** (Deployments → ⋯ → **Redeploy**) so the new variables take effect.

Until your domain is connected, you can open the dashboard at the project's `*.vercel.app` URL.

On Vercel, customers' custom domains are added to your Vercel project automatically through the API.
Their DNS instructions show Vercel's targets (`CNAME cname.vercel-dns.com`, or `A 76.76.21.21` for root domains), and
Vercel issues the HTTPS certificates. Image uploads are limited to 4 MB, because Vercel caps request bodies at 4.5 MB.

## Plans, subscriptions and admin

| Plan | Price | Websites | Custom domains | "Made with" badge |
|---|---|---|---|---|
| Starter | $0 | 1 | – | yes |
| Pro | $12/mo | 5 | 3 | no |
| Business | $29/mo | 25 | 25 | no |

Prices and limits live in `src/plans.js`.

**Stripe setup**
1. In Stripe → Products, create a "Pro" and a "Business" product, each with a monthly recurring price. Copy the two `price_...` IDs into `STRIPE_PRICE_PRO` / `STRIPE_PRICE_BUSINESS`.
2. Developers → API keys: put the secret key in `STRIPE_SECRET_KEY`.
3. Developers → Webhooks: add endpoint `https://<your app>/stripe/webhook` with events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Settings → Billing → Customer portal: enable it so customers can switch plans, update cards and cancel.

**Admin panel** – set `ADMIN_EMAILS=you@example.com` (comma separated), sign up with that email and open `/admin`. You'll see revenue (MRR), customers by plan, every registered customer with their package, sites and payments, and you can assign plans for free, suspend accounts (their sites go offline) or promote other admins.

## Self-host instead (Docker + Caddy)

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
- **Database:** set `DATABASE_URL` to use a managed Postgres; otherwise the embedded Postgres in the `appdata`
  volume is used (back it up). Rate limits and sessions live in the database, so several app servers can share it.
- **Caching:** live pages send `Cache-Control: public, max-age=60`, so a CDN in front works out of the box.

## Project layout

```
src/
  app.js         routes; host-based routing (dashboard vs. published sites vs. custom domains)
  server.js      starts app.js as a normal server (local / Docker)
  renderer.js    shared renderer, block definitions and schemas (runs on server AND in the editor)
  templates.js   built-in templates (seeded on startup)
  views.js       dashboard/settings HTML
  auth.js        scrypt passwords, cookie sessions
  mailer.js      SMTP email (falls back to the server log)
  ratelimit.js   rate limiter stored in Postgres
  storage.js     image uploads (Vercel Blob or local disk)
  vercel.js      Vercel Domains API (customer custom domains)
  db.js          Postgres schema & queries (pg driver, or embedded PGlite locally)
  config.js      environment configuration
public/
  editor.js      visual editor (vanilla JS, no build step)
  editor.css, app.css
api/index.js     Vercel entry point
vercel.json      Vercel routing & function settings
Caddyfile, Dockerfile, docker-compose.yml   self-hosting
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
- Failed logins, sign-ups and reset requests are rate-limited (stored in Postgres, so limits hold across serverless instances).
  The "forgot password" page gives the same answer whether or not an account exists.
- Still to add before going public: email verification on sign-up, and per-plan limits on sites and domains.
