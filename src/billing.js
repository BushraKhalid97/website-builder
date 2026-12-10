// Stripe billing over the REST API (no SDK). Enabled when STRIPE_SECRET_KEY is set.
// - Checkout Sessions start a subscription.
// - The Billing Portal lets customers change card, switch plan or cancel.
// - Webhooks (STRIPE_WEBHOOK_SECRET) keep users.plan in sync with Stripe.
const crypto = require('crypto');
const db = require('./db');
const { planForStripePrice } = require('./plans');

const KEY = process.env.STRIPE_SECRET_KEY || '';
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const enabled = !!KEY;
const testMode = KEY.startsWith('sk_test_');

// Stripe expects form encoding with bracket notation: line_items[0][price]=...
function encode(obj, prefix, out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') encode(v, key, out);
    else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(v)));
  }
  return out.join('&');
}

async function stripe(method, path, params) {
  const res = await fetch((process.env.STRIPE_API_BASE || 'https://api.stripe.com') + '/v1' + path, {
    method,
    headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: params && method !== 'GET' ? encode(params) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json.error && json.error.message) || 'Stripe error ' + res.status);
  return json;
}

// Verifies the Stripe-Signature header: HMAC-SHA256 of "<timestamp>.<raw body>", 5-minute tolerance.
function verifyWebhook(rawBody, header, secret = WEBHOOK_SECRET, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = {};
  String(header).split(',').forEach((p) => {
    const i = p.indexOf('=');
    const k = p.slice(0, i), v = p.slice(i + 1);
    (parts[k] = parts[k] || []).push(v);
  });
  const t = parts.t && parts.t[0];
  if (!t || !parts.v1 || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(t + '.' + rawBody.toString('utf8')).digest();
  return parts.v1.some((sig) => {
    const b = Buffer.from(sig, 'hex');
    return b.length === expected.length && crypto.timingSafeEqual(b, expected);
  });
}

async function ensureCustomer(user) {
  const row = await db.get('SELECT stripe_customer_id FROM users WHERE id = ?', user.id);
  if (row && row.stripe_customer_id) return row.stripe_customer_id;
  const c = await stripe('POST', '/customers', { email: user.email, name: user.name, metadata: { user_id: user.id } });
  await db.run('UPDATE users SET stripe_customer_id = ? WHERE id = ?', c.id, user.id);
  return c.id;
}

async function createCheckout(user, planId, priceId, urls) {
  const customer = await ensureCustomer(user);
  return stripe('POST', '/checkout/sessions', {
    mode: 'subscription',
    customer,
    client_reference_id: String(user.id),
    line_items: [{ price: priceId, quantity: 1 }],
    allow_promotion_codes: true,
    success_url: urls.success,
    cancel_url: urls.cancel,
    metadata: { user_id: user.id, plan: planId },
    subscription_data: { metadata: { user_id: user.id, plan: planId } },
  });
}

async function createPortal(customerId, returnUrl) {
  return stripe('POST', '/billing_portal/sessions', { customer: customerId, return_url: returnUrl });
}

// Writes a Stripe subscription's state onto the matching user.
async function applySubscription(sub) {
  let user = null;
  const metaId = sub.metadata && Number(sub.metadata.user_id);
  if (metaId) user = await db.get('SELECT id, stripe_subscription_id FROM users WHERE id = ?', metaId);
  if (!user && sub.customer) user = await db.get('SELECT id, stripe_subscription_id FROM users WHERE stripe_customer_id = ?', sub.customer);
  if (!user) return null;

  const ended = ['canceled', 'incomplete_expired', 'unpaid'].includes(sub.status);
  // An old subscription ending must not downgrade a user who has since started a new one.
  if (ended && user.stripe_subscription_id && user.stripe_subscription_id !== sub.id) return user.id;

  const item = sub.items && sub.items.data && sub.items.data[0];
  const plan = planForStripePrice(item && item.price && item.price.id) || (sub.metadata && sub.metadata.plan) || null;
  const periodEnd = sub.current_period_end || (item && item.current_period_end);
  if (ended || !plan) {
    await db.run("UPDATE users SET plan = 'free', plan_status = ?, stripe_subscription_id = NULL, plan_renews_at = NULL WHERE id = ?",
      ended ? 'canceled' : 'active', user.id);
  } else {
    await db.run('UPDATE users SET plan = ?, plan_status = ?, stripe_subscription_id = ?, stripe_customer_id = COALESCE(stripe_customer_id, ?), plan_renews_at = ?, cancel_at_period_end = ? WHERE id = ?',
      plan, sub.status, sub.id, sub.customer, periodEnd ? new Date(periodEnd * 1000) : null, !!sub.cancel_at_period_end, user.id);
  }
  return user.id;
}

async function recordInvoice(inv) {
  const user = await db.get('SELECT id FROM users WHERE stripe_customer_id = ?', inv.customer);
  await db.run('INSERT INTO billing_events (user_id, type, amount, currency, stripe_id, description) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (stripe_id) DO NOTHING',
    user ? user.id : null, 'payment', inv.amount_paid || 0, inv.currency || 'usd', inv.id,
    (inv.lines && inv.lines.data && inv.lines.data[0] && inv.lines.data[0].description) || 'Subscription payment');
}

async function handleEvent(event) {
  const o = event.data && event.data.object;
  switch (event.type) {
    case 'checkout.session.completed':
      if (o.mode === 'subscription' && o.subscription) {
        if (o.client_reference_id && o.customer) {
          await db.run('UPDATE users SET stripe_customer_id = COALESCE(stripe_customer_id, ?) WHERE id = ?', o.customer, Number(o.client_reference_id) || 0);
        }
        await applySubscription(await stripe('GET', '/subscriptions/' + encodeURIComponent(o.subscription)));
      }
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await applySubscription(o);
      break;
    case 'invoice.paid':
      await recordInvoice(o);
      break;
    default:
      break;
  }
}

// Used right after checkout returns, so the new plan shows even if the webhook is slow.
async function syncCheckoutSession(sessionId, userId) {
  const s = await stripe('GET', '/checkout/sessions/' + encodeURIComponent(sessionId) + '?expand[]=subscription');
  if (String(s.client_reference_id) !== String(userId) || !s.subscription || typeof s.subscription !== 'object') return false;
  await applySubscription(s.subscription);
  return true;
}

module.exports = { enabled, testMode, verifyWebhook, createCheckout, createPortal, handleEvent, syncCheckoutSession, encode };
