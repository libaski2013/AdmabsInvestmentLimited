import bcrypt from 'bcryptjs';
import User from '../models/User.js';

// Guarantees a working administrator login on a fresh or locked-out deployment.
//
// Set on the host (e.g. Railway → Variables):
//   ADMIN_USERNAME   login name, default "admin"
//   ADMIN_PASSWORD   required to enable this; at least 8 characters
//   ADMIN_NAME       display name, default "System Administrator"
//
// On every start, if ADMIN_PASSWORD is set, the account is created (role
// super_admin) or, if it already exists, re-activated with that password.
// Remove ADMIN_PASSWORD afterwards if you want passwords changed in the app to stick.
export default async function ensureAdmin(log = console) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return { skipped: true };
  if (password.length < 8) {
    log.error('ADMIN_PASSWORD is shorter than 8 characters; admin account not updated');
    return { skipped: true };
  }

  const username = String(process.env.ADMIN_USERNAME || 'admin').toLowerCase().trim();
  const name = process.env.ADMIN_NAME?.trim() || 'System Administrator';
  const passwordHash = await bcrypt.hash(password, 10);

  const existing = await User.findOne({ username });
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.active = true;
    existing.requiresPasswordReset = false;
    if (existing.role !== 'super_admin') existing.role = 'super_admin';
    await existing.save();
    log.info(`Admin account "${username}" re-activated with ADMIN_PASSWORD`);
    return { updated: username };
  }

  await User.create({ name, username, passwordHash, role: 'super_admin', active: true });
  log.info(`Admin account "${username}" created from ADMIN_PASSWORD`);
  return { created: username };
}
