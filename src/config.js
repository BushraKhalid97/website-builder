const path = require('path');

const ROOT_DOMAIN = (process.env.ROOT_DOMAIN || 'localhost').toLowerCase();
const PORT = parseInt(process.env.PORT || '3000', 10);
const isLocal = ROOT_DOMAIN === 'localhost' || ROOT_DOMAIN.endsWith('.localhost');
const onVercel = !!process.env.VERCEL;
// Without a platform domain on Vercel, the dashboard runs on the project's *.vercel.app address
// and published sites are served at <app>/s/<name> instead of <name>.ROOT_DOMAIN.
const noDomainOnVercel = onVercel && !process.env.ROOT_DOMAIN;

module.exports = {
  PORT,
  // Base domain. Published sites live at <subdomain>.<ROOT_DOMAIN>
  ROOT_DOMAIN,
  // Host that serves the builder dashboard (e.g. app.example.com). Defaults to the root domain.
  APP_HOST: (process.env.APP_HOST || (noDomainOnVercel && process.env.VERCEL_PROJECT_PRODUCTION_URL) || ROOT_DOMAIN).toLowerCase(),
  // Serve published sites at /s/<name> on the app host (always available; the default link when there's no domain).
  PATH_SITES: noDomainOnVercel || process.env.PATH_SITES === 'true',
  PROTOCOL: process.env.PROTOCOL || (isLocal && !onVercel ? 'http' : 'https'),
  // Port shown in generated URLs (only needed in local dev).
  PUBLIC_PORT: process.env.PUBLIC_PORT !== undefined ? process.env.PUBLIC_PORT : isLocal && !onVercel ? String(PORT) : '',
  // DNS targets shown to users adding a custom domain.
  // On Vercel these default to Vercel's documented DNS targets.
  CNAME_TARGET: (process.env.CNAME_TARGET || (onVercel ? 'cname.vercel-dns.com' : 'sites.' + ROOT_DOMAIN)).toLowerCase(),
  SERVER_IP: process.env.SERVER_IP || (onVercel ? '76.76.21.21' : ''),
  // Which proxy hops to trust for the client IP. Vercel overwrites X-Forwarded-For itself, so trust it there.
  TRUST_PROXY: process.env.TRUST_PROXY || (onVercel ? 'true' : 'loopback, linklocal, uniquelocal'),
  // Skip DNS TXT verification (local testing only!).
  SKIP_DOMAIN_VERIFY: process.env.SKIP_DOMAIN_VERIFY === 'true',
  DATA_DIR: path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data')),
  RESERVED_SUBDOMAINS: new Set(['www', 'app', 'api', 'admin', 'mail', 'smtp', 'ftp', 'sites', 'cname', 'static', 'cdn', 'dashboard', 'help', 'support', 'blog', 'status', 'ns1', 'ns2']),
  isLocal,
  onVercel,
};
