const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'admin123', 'admabs123', 'welcome1', 'changeme', '11111111', '00000000']);

// Returns an error message when the password is not acceptable, otherwise null.
export function passwordProblem(password, username = '') {
  if (typeof password !== 'string') return 'Enter a password';
  if (password.length < 8) return 'Password must contain at least 8 characters';
  if (password.length > 128) return 'Password must be at most 128 characters';
  const lower = password.trim().toLowerCase();
  const name = String(username || '').trim().toLowerCase();
  if (name && (lower === name || lower.includes(name) && lower.length - name.length < 3)) return 'Password must not be your username';
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) return 'This password is too easy to guess';
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Use both letters and numbers in the password';
  return null;
}

// True when a user signs in with a password that must be replaced before work:
// the username itself (the default set by an administrator) or a too-short one.
export function isDefaultPassword(password, username = '') {
  const lower = String(password || '').trim().toLowerCase();
  return lower === String(username || '').trim().toLowerCase() || String(password || '').length < 8;
}
