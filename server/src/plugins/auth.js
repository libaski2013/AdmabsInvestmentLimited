import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import mongoose from 'mongoose';
import User from '../models/User.js';
import AppSession from '../models/AppSession.js';

// Short-lived cache so every request does not hit the database twice; any
// change made through the API invalidates it immediately (see forgetAccount).
const CACHE_MS = 10000;
const accounts = new Map();
const sessions = new Map();
const cached = async (map, key, load) => {
  const hit = map.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await load();
  map.set(key, { at: Date.now(), value });
  if (map.size > 5000) for (const [k, v] of map) if (Date.now() - v.at > CACHE_MS) map.delete(k);
  return value;
};

// Routes a user may still call while they are required to replace a default password.
const PASSWORD_CHANGE_ROUTES = new Set(['/api/auth/me', '/api/auth/change-password', '/api/auth/logout', '/api/sessions/heartbeat', '/api/time']);

export const accountScope = account => ({
  branchIds: [...new Set([account.branch, ...(account.branches || [])].filter(Boolean).map(String))],
  outletIds: (account.outlets || []).map(String),
});

export default fp(async (fastify) => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters');
  }
  fastify.register(jwt, {
    secret: process.env.JWT_SECRET,
    sign: { algorithm: 'HS256' },
    verify: { algorithms: ['HS256'] },
  });

  fastify.decorate('forgetAccount', (userId, sessionId) => {
    if (userId) { accounts.delete(String(userId)); sessions.clear(); }
    if (sessionId) sessions.delete(String(sessionId));
  });

  fastify.decorate('authenticate', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch (err) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    const claims = request.user || {};
    if (!mongoose.isValidObjectId(claims.id)) return reply.code(401).send({ error: 'Unauthorized' });
    const account = await cached(accounts, String(claims.id), () =>
      User.findById(claims.id).select('active role permissions branch branches outlets passwordChangedAt name').lean());
    if (!account || account.active === false) {
      return reply.code(401).send({ error: 'Your account is disabled or no longer exists. Contact the Super Admin.' });
    }
    if (account.passwordChangedAt && claims.iat && claims.iat * 1000 < new Date(account.passwordChangedAt).getTime() - 1000) {
      return reply.code(401).send({ error: 'Your password was changed. Please sign in again.' });
    }
    if (claims.sessionId) {
      const session = await cached(sessions, String(claims.sessionId), () =>
        AppSession.findOne({ sessionId: claims.sessionId }).select('loggedOutAt').lean());
      if (session?.loggedOutAt) return reply.code(401).send({ error: 'You have signed out. Please sign in again.' });
    }
    // Always act on the current role, privileges and assignment, never on what
    // the token carried when it was issued.
    Object.assign(request.user, { role: account.role, permissions: account.permissions || [], name: account.name, ...accountScope(account) });
    if (claims.mustChangePassword && !PASSWORD_CHANGE_ROUTES.has(request.url.split('?')[0])) {
      return reply.code(403).send({ error: 'Set a new password before continuing', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
  });

  fastify.decorate('requireRole', (...roles) => {
    return async (request, reply) => {
      if (!request.user || (request.user.role !== 'super_admin' && !roles.includes(request.user.role))) {
        return reply.code(403).send({ error: 'Forbidden' });
      }
    };
  });

  fastify.decorate('requirePermission', (permission, ...fallbackRoles) => async (request, reply) => {
    const user = request.user;
    if (!user || (user.role !== 'super_admin' && !user.permissions?.includes(permission) && !fallbackRoles.includes(user.role))) {
      return reply.code(403).send({ error: 'You do not have permission for this action' });
    }
  });

  fastify.decorate('scopeFilter', (request, branchField = 'branch', outletField = 'outlet') => {
    if (['super_admin', 'ceo', 'gm'].includes(request.user.role)) return {};
    const filter = {};
    const branchIds = request.user.branchIds || [];
    const outletIds = request.user.outletIds || [];
    if (outletIds.length) filter[outletField] = { $in: outletIds };
    else if (branchIds.length) filter[branchField] = { $in: branchIds };
    else filter._id = null;
    return filter;
  });
});
