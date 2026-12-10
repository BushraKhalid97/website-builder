// Subscription plans. Prices here are what the site displays; the amount actually charged
// comes from the Stripe Price IDs in STRIPE_PRICE_PRO / STRIPE_PRICE_BUSINESS.
const PLANS = {
  free: {
    id: 'free',
    name: 'Starter',
    price: 0,
    tagline: 'Everything you need to launch your first site.',
    limits: { sites: 1, domains: 0, badge: true },
    features: ['1 website', 'Free web address', 'All templates & blocks', 'Contact form inbox', '“Made with” badge on your site'],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    price: 12,
    tagline: 'For freelancers and growing businesses.',
    limits: { sites: 5, domains: 3, badge: false },
    features: ['5 websites', '3 custom domains with free HTTPS', 'No “Made with” badge', 'Image uploads', 'Priority email support'],
    highlight: true,
    stripePriceEnv: 'STRIPE_PRICE_PRO',
  },
  business: {
    id: 'business',
    name: 'Business',
    price: 29,
    tagline: 'For agencies running sites for clients.',
    limits: { sites: 25, domains: 25, badge: false },
    features: ['25 websites', '25 custom domains', 'No “Made with” badge', 'Share templates with your team', 'Priority support'],
    stripePriceEnv: 'STRIPE_PRICE_BUSINESS',
  },
};

const ORDER = ['free', 'pro', 'business'];

// Statuses that keep a paid plan's features switched on. "manual" = set by an admin.
const ACTIVE_STATUSES = new Set(['active', 'trialing', 'past_due', 'manual']);

function effectivePlan(u) {
  if (!u) return PLANS.free;
  return (ACTIVE_STATUSES.has(u.plan_status) && PLANS[u.plan]) || PLANS.free;
}

const stripePriceFor = (planId) => (PLANS[planId] && PLANS[planId].stripePriceEnv ? process.env[PLANS[planId].stripePriceEnv] || '' : '');

function planForStripePrice(priceId) {
  return ORDER.find((id) => priceId && stripePriceFor(id) === priceId) || null;
}

module.exports = { PLANS, ORDER, ACTIVE_STATUSES, effectivePlan, stripePriceFor, planForStripePrice };
