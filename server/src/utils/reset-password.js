// Reset a user's password without touching any other data.
// Usage: npm run reset-password -- <username> <newPassword>
// Example: npm run reset-password -- ceo MyNewPass123
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectDB, disconnectDB } from '../config/db.js';
import User from '../models/User.js';

const [username, newPassword] = process.argv.slice(2);

if (!username || !newPassword) {
  console.error('Usage: npm run reset-password -- <username> <newPassword>');
  process.exit(1);
}

async function run() {
  await connectDB(console);
  const user = await User.findOne({ username: username.toLowerCase().trim() });
  if (!user) {
    const all = await User.find().select('username role');
    console.error(`No user "${username}". Existing users: ${all.map((u) => `${u.username} (${u.role})`).join(', ') || 'none'}`);
    await disconnectDB();
    process.exit(1);
  }
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.active = true;
  user.requiresPasswordReset = false;
  await user.save();
  console.log(`Password reset for ${user.username} (${user.role}).`);
  await disconnectDB();
  process.exit(0);
}

run().catch(async (err) => {
  console.error(err);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
