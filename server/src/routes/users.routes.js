import User from '../models/User.js';
import { FUEL_PERMISSIONS } from '../fuel/domain.js';
import bcrypt from 'bcryptjs';
import '../models/Outlet.js';
import AppSession from '../models/AppSession.js';

export const PERMISSIONS = [
  'pos.sale.create', 'inventory.create', 'inventory.update', 'inventory.transfer', 'customers.manage',
  'procurement.manage', 'expenses.manage', 'accounting.journal.create', 'reports.view',
  'reconciliation.create', 'reconciliation.review', 'website.manage', 'staff.view',
  'staff.manage', 'branches.manage', 'system.settings.manage', 'inventory.search_all',
  'payroll.manage', 'sms.manage', 'data.manage', 'tools.currency.use', 'performance.manage',
  'shifts.manage', 'attendance.view', 'customers.payment.receive', 'inventory.price.adjust',
  'tax.manage', 'fleet.view', 'cashflow.view', 'sales.view', 'restaurant.manage', 'restaurant.order', 'restaurant.kitchen', 'hotel.manage', 'hotel.frontdesk', 'hotel.housekeeping', ...FUEL_PERMISSIONS,
];

export default async function userRoutes(fastify) {
  fastify.patch('/api/users/me/profile', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const avatarUrl = request.body?.avatarUrl;
    if (avatarUrl !== null && typeof avatarUrl !== 'string') return reply.code(400).send({ error: 'Select a valid profile picture' });
    if (avatarUrl) {
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatarUrl)) return reply.code(400).send({ error: 'Profile picture must be a JPEG, PNG or WebP image' });
      const bytes = Math.floor((avatarUrl.length - avatarUrl.indexOf(',') - 1) * 0.75);
      if (bytes > 1.5 * 1024 * 1024) return reply.code(413).send({ error: 'Profile picture must be smaller than 1.5 MB' });
    }
    const update = avatarUrl ? { $set: { avatarUrl } } : { $unset: { avatarUrl: 1 } };
    const user = await User.findByIdAndUpdate(request.user.id, update, { new: true }).select('-passwordHash').populate('branch branches outlets');
    if (!user) return reply.code(404).send({ error: 'User account not found' });
    return { user };
  });

  fastify.get('/api/users/super-admin-status', { preHandler: [fastify.authenticate] }, async () => ({ exists: Boolean(await User.exists({ role: 'super_admin', active: true })) }));
  fastify.get(
    '/api/users',
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const adminExists = await User.exists({ role: 'super_admin', active: true });
      const allowed = request.user.role === 'super_admin' || request.user.role === 'gm' || request.user.permissions?.includes('staff.view') || (request.user.role === 'ceo' && !adminExists);
      if (!allowed) return reply.code(403).send({ error: 'Staff Directory access must be granted by the Super Admin' });
      return User.find().select('-passwordHash').populate('branch', 'name').populate('branches', 'name').populate('outlets', 'name division runs24Hours').sort({ name: 1 });
    }
  );

  fastify.get('/api/permissions', { preHandler: [fastify.authenticate, fastify.requireRole('super_admin')] }, async () => PERMISSIONS);

  fastify.post('/api/users', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const { password } = request.body || {};
    if (typeof password !== 'string' || password.length < 8) return reply.code(400).send({ error: 'Temporary password must contain at least 8 characters' });
    const creatable = ['name','username','role','employeeNumber','phone','email','jobTitle','department','branch','branches','outlets','permissions','active','basicSalary'];
    const body = Object.fromEntries(creatable.filter(key => key in (request.body || {})).map(key => [key, request.body[key]]));
    if (body.permissions) body.permissions = Array.isArray(body.permissions) ? [...new Set(body.permissions)].filter(permission => PERMISSIONS.includes(permission)) : [];
    const adminExists = await User.exists({ role: 'super_admin', active: true });
    const bootstrap = request.user.role === 'ceo' && !adminExists && body.role === 'super_admin';
    if (request.user.role !== 'super_admin' && !bootstrap) return reply.code(403).send({ error: 'Only the Super Admin can create staff accounts' });
    if (body.role === 'super_admin' && adminExists) return reply.code(400).send({ error: 'A Super Admin already exists' });
    try {
      const user = await User.create({ ...body, username: String(body.username || '').toLowerCase().trim(), passwordHash: await bcrypt.hash(password, 10), requiresPasswordReset: true });
      return reply.code(201).send({ ...user.toObject(), passwordHash: undefined });
    } catch (error) { return reply.code(400).send({ error: error.code === 11000 ? 'Username already exists' : error.message }); }
  });

  fastify.patch('/api/users/:id', { preHandler: [fastify.authenticate, fastify.requireRole('super_admin')] }, async (request, reply) => {
    const { password } = request.body || {};
    const editable = ['name','username','role','employeeNumber','phone','jobTitle','department','branch','branches','outlets','permissions','active','avatarUrl'];
    const updates = Object.fromEntries(editable.filter(key => key in (request.body || {})).map(key => [key, request.body[key]]));
    if (updates.username) updates.username=String(updates.username).toLowerCase().trim();
    if (updates.permissions) updates.permissions=Array.isArray(updates.permissions)?[...new Set(updates.permissions)].filter(permission=>PERMISSIONS.includes(permission)):[];
    const target = await User.findById(request.params.id);
    if (!target) return reply.code(404).send({ error: 'Staff account not found' });
    if (target.role === 'super_admin' && String(target._id) !== request.user.id) return reply.code(403).send({ error: 'Another Super Admin account cannot be changed' });
    if (target.role === 'super_admin' && updates.role && updates.role !== 'super_admin') return reply.code(400).send({ error: 'The active Super Admin cannot remove their own system-owner role' });
    if (target.role !== 'super_admin' && updates.role === 'super_admin') return reply.code(400).send({ error: 'The Super Admin role cannot be assigned through staff editing' });
    if (password) {
      if (typeof password !== 'string' || password.length < 8) return reply.code(400).send({ error: 'Password must contain at least 8 characters' });
      updates.passwordHash = await bcrypt.hash(password, 10);
      updates.passwordChangedAt = new Date();
      // A password set by the administrator is temporary: the employee replaces it at next sign-in.
      if (String(target._id) !== request.user.id) updates.requiresPasswordReset = true;
    }
    Object.assign(target, updates); await target.save();
    // A new password or a disabled account ends that employee's open sessions straight away.
    if (updates.passwordHash || updates.active === false) await AppSession.updateMany({ user: target._id, loggedOutAt: null }, { loggedOutAt: new Date() });
    fastify.forgetAccount(target._id);
    return User.findById(target._id).select('-passwordHash').populate('branch branches outlets');
  });
}
