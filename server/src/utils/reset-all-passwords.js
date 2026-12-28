// Reset EVERY user's password to their own username and activate them.
// Saves a backup of the current password hashes first (restorable).
//
//   node src/utils/reset-all-passwords.js            preview only, changes nothing
//   node src/utils/reset-all-passwords.js --apply    backup + reset
//   node src/utils/reset-all-passwords.js --restore <backup.json>
//
// Uses MONGODB_URI from the environment.
import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '../models/User.js';

const uri = process.env.MONGODB_URI?.trim();
if (!uri) {
  console.error('MONGODB_URI is not set.');
  process.exit(1);
}
const apply = process.argv.includes('--apply');
const restoreIdx = process.argv.indexOf('--restore');

await mongoose.connect(uri);
console.log(`Connected to database "${mongoose.connection.name}" on ${mongoose.connection.host}`);

if (restoreIdx > -1) {
  const file = process.argv[restoreIdx + 1];
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const row of rows) {
    await User.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(row._id) },
      { $set: { passwordHash: row.passwordHash, active: row.active, requiresPasswordReset: row.requiresPasswordReset } }
    );
  }
  console.log(`Restored ${rows.length} users from ${file}`);
  await mongoose.disconnect();
  process.exit(0);
}

const users = await User.collection
  .find({}, { projection: { username: 1, role: 1, active: 1, passwordHash: 1, requiresPasswordReset: 1 } })
  .toArray();
const inactive = users.filter((u) => !u.active).length;
const byRole = users.reduce((acc, u) => ((acc[u.role] = (acc[u.role] || 0) + 1), acc), {});
console.log(`Users: ${users.length} (${inactive} currently inactive). By role: ${JSON.stringify(byRole)}`);

if (!apply) {
  console.log('Preview only. Sample usernames (password will equal username):');
  for (const u of users.slice(0, 15)) console.log(`  ${u.username}  [${u.role}${u.active ? '' : ', inactive'}]`);
  console.log('Run again with --apply to back up and reset.');
  await mongoose.disconnect();
  process.exit(0);
}

const backupDir = path.join(os.homedir(), 'Documents', 'Softwares', 'AdmabsInvestment-backups');
fs.mkdirSync(backupDir, { recursive: true });
const backupFile = path.join(backupDir, `users-passwords-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(
  backupFile,
  JSON.stringify(users.map((u) => ({ _id: String(u._id), username: u.username, passwordHash: u.passwordHash, active: u.active, requiresPasswordReset: u.requiresPasswordReset })), null, 2),
  { mode: 0o600 }
);
console.log(`Backup written: ${backupFile}`);

let done = 0;
for (const u of users) {
  const passwordHash = await bcrypt.hash(u.username, 10);
  await User.collection.updateOne({ _id: u._id }, { $set: { passwordHash, active: true, requiresPasswordReset: false } });
  done++;
  if (done % 25 === 0) console.log(`  ${done}/${users.length}`);
}
console.log(`Reset ${done} users: password = username, all active.`);
await mongoose.disconnect();
process.exit(0);
