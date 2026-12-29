import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import '../models/Outlet.js';
import AppSession from '../models/AppSession.js';
import { randomUUID } from 'node:crypto';
import { loginThrottle } from '../plugins/security.js';
import { accountScope } from '../plugins/auth.js';
import { isDefaultPassword, passwordProblem } from '../utils/password-policy.js';

// Compared against when the username does not exist, so a wrong username
// takes as long as a wrong password and accounts cannot be discovered by timing.
const DUMMY_HASH = bcrypt.hashSync('admabs-no-such-user', 10);
const SESSION_MS = 12 * 60 * 60 * 1000;
const populateAssignment = [{ path: 'branches', select: 'name code divisions' }, { path: 'outlets', select: 'name code division branch runs24Hours' }, { path: 'branch', select: 'name code divisions' }];

export default async function authRoutes(fastify) {
  const startSession = async (request, user, mustChangePassword) => {
    const { branchIds, outletIds } = accountScope(user);
    const sessionId = randomUUID();
    const now = new Date();
    const token = fastify.jwt.sign(
      { id: user._id.toString(), role: user.role, name: user.name, branchIds, outletIds, permissions: user.permissions || [], sessionId, ...(mustChangePassword ? { mustChangePassword: true } : {}) },
      { expiresIn: '12h' }
    );
    await AppSession.create({ sessionId, user: user._id, branchIds, outletIds, loggedInAt: now, lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_MS), ipAddress: request.ip, userAgent: String(request.headers['user-agent'] || '').slice(0, 500) });
    return { token, now };
  };

  fastify.post('/api/auth/login', async (request, reply) => {
    const { username, password } = request.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return reply.code(400).send({ error: 'Username and password are required' });
    }
    if (username.length > 100 || password.length > 200) return reply.code(400).send({ error: 'Invalid username or password' });
    const login = username.toLowerCase().trim();
    const minutes = loginThrottle.blockedFor(request.ip, login);
    if (minutes) {
      request.log.warn({ username: login, ip: request.ip }, 'Login blocked after repeated failures');
      return reply.code(429).send({ error: `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` });
    }

    const user = await User.findOne({ username: login, active: true });
    const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
    if (!user || !ok) {
      loginThrottle.fail(request.ip, login);
      request.log.warn({ username: login, ip: request.ip }, 'Failed sign-in');
      return reply.code(401).send({ error: 'Invalid username or password' });
    }
    loginThrottle.succeed(request.ip, login);

    const mustChangePassword = Boolean(user.requiresPasswordReset) || isDefaultPassword(password, user.username);
    const { token, now } = await startSession(request, user, mustChangePassword);
    user.lastLoginAt = now;
    await user.save();
    await user.populate(populateAssignment);
    return { token, mustChangePassword, serverTime: now.toISOString(), timeZone: 'Africa/Accra', user: { id: user._id, name: user.name, role: user.role, username: user.username, avatarUrl: user.avatarUrl, branch: user.branch, branches: user.branches, outlets: user.outlets, permissions: user.permissions || [] } };
  });

  fastify.get('/api/auth/me', { preHandler: [fastify.authenticate] }, async (request) => {
    const user = await User.findById(request.user.id).select('-passwordHash').populate(populateAssignment);
    return { user, mustChangePassword: Boolean(request.user.mustChangePassword) };
  });

  // Self-service password change. Ends every other session of the account.
  fastify.post('/api/auth/change-password', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const { currentPassword, newPassword } = request.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return reply.code(400).send({ error: 'Enter your current and new password' });
    const user = await User.findById(request.user.id);
    if (!user || user.active === false) return reply.code(401).send({ error: 'Unauthorized' });
    const minutes = loginThrottle.blockedFor(request.ip, user.username);
    if (minutes) return reply.code(429).send({ error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      loginThrottle.fail(request.ip, user.username);
      return reply.code(400).send({ error: 'Your current password is not correct' });
    }
    const problem = passwordProblem(newPassword, user.username);
    if (problem) return reply.code(400).send({ error: problem });
    if (await bcrypt.compare(newPassword, user.passwordHash)) return reply.code(400).send({ error: 'Choose a password different from the current one' });

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.requiresPasswordReset = false;
    user.passwordChangedAt = new Date();
    await user.save();
    await AppSession.updateMany({ user: user._id, loggedOutAt: null }, { loggedOutAt: new Date() });
    fastify.forgetAccount(user._id);
    const { token } = await startSession(request, user, false);
    return { token };
  });
}
