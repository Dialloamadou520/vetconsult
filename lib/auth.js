'use strict';

const { db, nowIso } = require('./db');
const { generateToken, sha256, verifyPassword } = require('./security');

const SESSION_COOKIE = 'tvt_admin_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function createSession(userId) {
  const rawToken = generateToken(32);
  const tokenHash = sha256(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, expires, now.toISOString());
  return { rawToken, expires };
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;
  const tokenHash = sha256(rawToken);
  const row = db.prepare(`
    SELECT s.token_hash, s.expires_at, u.id as user_id, u.email, u.full_name, u.role
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return row;
}

function deleteSession(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(rawToken));
}

function authenticateUser(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
  if (!user) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role
  };
}

function setSessionCookie(res, rawToken, isSecure = false) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const flags = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ];
  if (isSecure) flags.push('Secure');
  res.setHeader('Set-Cookie', flags.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

module.exports = {
  SESSION_COOKIE,
  createSession,
  getSessionFromRequest,
  deleteSession,
  authenticateUser,
  setSessionCookie,
  clearSessionCookie,
  cleanupExpiredSessions() {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
  }
};
