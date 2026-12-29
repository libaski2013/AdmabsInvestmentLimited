import fp from 'fastify-plugin';

// Content-Security-Policy for the web app. Google Maps (fleet tracking) is the
// only third-party script; images may be data/blob URLs (avatars, logos, charts).
const CSP = [
  "default-src 'self'",
  "script-src 'self' blob: https://maps.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com https://*.googleusercontent.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.google.com data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' https://*.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Returns the first key that could be used for MongoDB operator injection
// ({"$ne": null}, {"$where": ...}) or prototype pollution, or null when clean.
export function findUnsafeKey(value, depth = 0) {
  if (value === null || typeof value !== 'object') return null;
  if (depth > 40) return '(nesting too deep)';
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || FORBIDDEN_KEYS.has(key)) return key;
    const nested = findUnsafeKey(value[key], depth + 1);
    if (nested) return nested;
  }
  return null;
}

// Login throttling: counts failed sign-ins per username+IP and per IP.
const WINDOW_MS = 15 * 60 * 1000;
const PER_ACCOUNT = 5;
const PER_IP = 30;
const failures = new Map();
const bump = (key, now) => {
  const entry = failures.get(key);
  if (!entry || now - entry.first > WINDOW_MS) failures.set(key, { first: now, count: 1 });
  else entry.count += 1;
};
const count = (key, now) => {
  const entry = failures.get(key);
  if (!entry) return 0;
  if (now - entry.first > WINDOW_MS) { failures.delete(key); return 0; }
  return entry;
};
export const loginThrottle = {
  blockedFor(ip, username, now = Date.now()) {
    const account = count(`u:${username}|${ip}`, now);
    const address = count(`ip:${ip}`, now);
    const hit = (account && account.count >= PER_ACCOUNT && account) || (address && address.count >= PER_IP && address);
    return hit ? Math.ceil((hit.first + WINDOW_MS - now) / 60000) : 0;
  },
  fail(ip, username, now = Date.now()) {
    bump(`u:${username}|${ip}`, now);
    bump(`ip:${ip}`, now);
    if (failures.size > 50000) for (const [key, entry] of failures) if (now - entry.first > WINDOW_MS) failures.delete(key);
  },
  succeed(ip, username) { failures.delete(`u:${username}|${ip}`); },
  reset() { failures.clear(); },
};

export default fp(async (fastify) => {
  fastify.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self), payment=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (process.env.NODE_ENV === 'production' || request.headers['x-forwarded-proto'] === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store');
    } else {
      reply.header('Content-Security-Policy', CSP);
    }
    return payload;
  });

  // Block operator/prototype-pollution keys anywhere in the body, query or route params.
  fastify.addHook('preHandler', async (request, reply) => {
    for (const part of [request.body, request.query, request.params]) {
      const key = findUnsafeKey(part);
      if (key) {
        request.log.warn({ key, url: request.url, ip: request.ip }, 'Rejected request with unsafe key');
        return reply.code(400).send({ error: 'The request contains invalid characters in a field name' });
      }
    }
  });

  // Never leak stack traces or database internals; malformed ids are client errors.
  fastify.setErrorHandler((error, request, reply) => {
    let status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    let message = error.message;
    if (error.name === 'CastError') { status = 400; message = `Invalid value for ${error.path || 'a field'}`; }
    else if (error.name === 'ValidationError') { status = 400; }
    else if (error.code === 11000) { status = 409; message = 'This record already exists'; }
    if (status >= 500) {
      request.log.error({ err: error }, 'Request failed');
      message = 'Something went wrong on the server. Please try again.';
    }
    reply.code(status).send({ error: message });
  });
});
