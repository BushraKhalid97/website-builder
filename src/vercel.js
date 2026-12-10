// Connects customer custom domains to the Vercel project through the Vercel REST API,
// so Vercel routes them to this app and issues HTTPS certificates.
// Enabled when VERCEL_API_TOKEN and VERCEL_PROJECT_ID are set (VERCEL_TEAM_ID for team projects).
const TOKEN = process.env.VERCEL_API_TOKEN || '';
const PROJECT = process.env.VERCEL_PROJECT_ID || '';
const TEAM = process.env.VERCEL_TEAM_ID || '';

const enabled = !!(TOKEN && PROJECT);

async function api(method, path, body) {
  const url = 'https://api.vercel.com' + path + (TEAM ? (path.includes('?') ? '&' : '?') + 'teamId=' + encodeURIComponent(TEAM) : '');
  const res = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try { json = await res.json(); } catch (e) { /* empty body */ }
  if (!res.ok) {
    const err = new Error((json.error && json.error.message) || 'Vercel API error ' + res.status);
    err.code = json.error && json.error.code;
    err.status = res.status;
    throw err;
  }
  return json;
}

const P = () => '/projects/' + encodeURIComponent(PROJECT);
const D = (d) => '/domains/' + encodeURIComponent(d);

// Returns { verified, verification: [{ type, domain, value, reason }] }
async function addDomain(hostname) {
  try {
    return await api('POST', '/v10' + P() + '/domains', { name: hostname });
  } catch (e) {
    // Already attached to this project (e.g. re-added after a failed attempt): fetch it instead.
    if (e.code === 'domain_already_in_use' || e.status === 409) {
      try { return await api('GET', '/v9' + P() + D(hostname)); } catch (e2) { /* fall through */ }
    }
    throw e;
  }
}

async function verifyDomain(hostname) {
  return api('POST', '/v9' + P() + D(hostname) + '/verify');
}

async function removeDomain(hostname) {
  try { await api('DELETE', '/v9' + P() + D(hostname)); } catch (e) { if (e.status !== 404) throw e; }
}

// { misconfigured: boolean } — whether DNS points at Vercel.
async function domainConfig(hostname) {
  return api('GET', '/v6' + D(hostname) + '/config');
}

module.exports = { enabled, addDomain, verifyDomain, removeDomain, domainConfig };
