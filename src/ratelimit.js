// Small in-memory fixed-window rate limiter (per process). For several app
// servers, move this to Redis.
const buckets = new Map();

// Records one hit for `key`; returns false once more than `limit` hits happened within `windowMs`.
function hit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n++;
  return b.n <= limit;
}

// Checks without recording a hit.
function blocked(key, limit) {
  const b = buckets.get(key);
  return !!b && b.reset > Date.now() && b.n >= limit;
}

function clear(key) { buckets.delete(key); }

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
}, 60e3).unref();

module.exports = { hit, blocked, clear };
