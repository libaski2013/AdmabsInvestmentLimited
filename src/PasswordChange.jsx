import React, { useState } from 'react';
import { api, setToken } from './api.js';

// Shown when the server says the password must be replaced (default password
// equal to the username, or a temporary one set by the Super Admin). Inline
// styles so it renders the same in the desktop and the mobile app.
export function passwordHint(password, username) {
  if (password.length < 8) return 'At least 8 characters';
  const name = String(username || '').trim().toLowerCase(), lower = password.trim().toLowerCase();
  if (name && lower.includes(name) && lower.length - name.length < 3) return 'Must not be your username';
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Use both letters and numbers';
  return '';
}

export default function PasswordChange({ username, currentPassword, onDone, onCancel, title = 'Set your own password' }) {
  const [current, setCurrent] = useState(currentPassword || '');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const hint = next ? passwordHint(next, username) : '';

  const submit = async e => {
    e?.preventDefault();
    setErr('');
    if (!current) return setErr('Enter your current password');
    if (passwordHint(next, username)) return setErr(passwordHint(next, username));
    if (next !== confirm) return setErr('The two new passwords do not match');
    setBusy(true);
    try {
      const { token } = await api.changePassword(current, next);
      setToken(token);
      onDone?.();
    } catch (error) {
      setErr(error.message || 'Password could not be changed');
    } finally {
      setBusy(false);
    }
  };

  const box = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 12, border: '1.5px solid rgba(148,163,184,.45)', background: 'rgba(255,255,255,.96)', color: '#0f172a', fontSize: 14, outline: 'none' };
  const label = { display: 'block', fontSize: 11, fontWeight: 800, letterSpacing: '.08em', color: '#334155', margin: '0 0 5px' };
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(2,6,23,.72)', display: 'grid', placeItems: 'center', padding: 16, fontFamily: 'Arial, sans-serif' }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 400, background: '#fff', borderRadius: 20, padding: 22, boxShadow: '0 25px 60px rgba(0,0,0,.4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <span aria-hidden style={{ width: 38, height: 38, borderRadius: 12, background: '#fef3c7', display: 'grid', placeItems: 'center', fontSize: 20 }}>🔒</span>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: '#172554' }}>{title}</h2>
        </div>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: '#475569', lineHeight: 1.45 }}>
          {currentPassword
            ? 'For your security, replace the password you were given with one only you know. You will use it from now on.'
            : 'Choose a new password. Any other device signed in with your account will be signed out.'}
        </p>
        {!currentPassword && (
          <div style={{ marginBottom: 12 }}>
            <label style={label} htmlFor="pw-current">CURRENT PASSWORD</label>
            <input id="pw-current" type={show ? 'text' : 'password'} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} style={box} />
          </div>
        )}
        <div style={{ marginBottom: 12 }}>
          <label style={label} htmlFor="pw-new">NEW PASSWORD</label>
          <input id="pw-new" autoFocus type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} style={box} />
          <p style={{ margin: '5px 0 0', fontSize: 11, color: hint ? '#b45309' : next ? '#15803d' : '#64748b' }}>
            {hint || (next ? '✓ Good password' : 'At least 8 characters, letters and numbers, not your username')}
          </p>
        </div>
        <div style={{ marginBottom: 10 }}>
          <label style={label} htmlFor="pw-confirm">CONFIRM NEW PASSWORD</label>
          <input id="pw-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} style={box} />
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475569', marginBottom: 12 }}>
          <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Show passwords
        </label>
        {err && <p role="alert" style={{ margin: '0 0 12px', fontSize: 12, fontWeight: 700, color: '#b91c1c' }}>⚠ {err}</p>}
        <div style={{ display: 'flex', gap: 8 }}>
          {onCancel && <button type="button" onClick={onCancel} style={{ flex: 1, padding: '12px 0', borderRadius: 12, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 800, cursor: 'pointer' }}>Cancel</button>}
          <button type="submit" disabled={busy} style={{ flex: 2, padding: '12px 0', borderRadius: 12, border: 0, background: busy ? '#94a3b8' : '#1e3a8a', color: '#fff', fontWeight: 900, cursor: busy ? 'wait' : 'pointer' }}>
            {busy ? 'Saving…' : 'Save new password'}
          </button>
        </div>
      </form>
    </div>
  );
}
