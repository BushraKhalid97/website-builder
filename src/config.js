const path = require('path');

const ROOT_DOMAIN = (process.env.ROOT_DOMAIN || 'localhost').toLowerCase();
const PORT = parseInt(process.env.PORT || '3000', 10);
const isLocal = ROOT_DOMAIN === 'localhost' || ROOT_DOMAIN.endsWith('.localhost');

module.exports = {
  PORT,
  // Base domain. Published sites live at <subdomain>.<ROOT_DOMAIN>
  ROOT_DOMAIN,
  // Host that serves the builder dashboard (e.g. app.example.com). Defaults to the root domain.
  APP_HOST: (process.env.APP_HOST || ROOT_DOMAIN).toLowerCase(),
  PROTOCOL: process.env.PROTOCOL || (isLocal ? 'http' : 'https'),
  // Port shown in generated URLs (only needed in local dev).
  PUBLIC_PORT: process.env.PUBLIC_PORT !== undefined ? process.env.PUBLIC_PORT : isLocal ? String(PORT) : '',
  // DNS targets shown to users adding a custom domain.
  CNAME_TARGET: (process.env.CNAME_TARGET || 'sites.' + ROOT_DOMAIN).toLowerCase(),
  SERVER_IP: process.env.SERVER_IP || '',
  // Skip DNS TXT verification (local testing only!).
  SKIP_DOMAIN_VERIFY: process.env.SKIP_DOMAIN_VERIFY === 'true',
  DATA_DIR: path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data')),
  RESERVED_SUBDOMAINS: new Set(['www', 'app', 'api', 'admin', 'mail', 'smtp', 'ftp', 'sites', 'cname', 'static', 'cdn', 'dashboard', 'help', 'support', 'blog', 'status', 'ns1', 'ns2']),
  isLocal,
};
