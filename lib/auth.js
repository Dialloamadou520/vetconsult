'use strict';

const { db, nowIso } = require('./db');
const { generateToken, sha256, hmacSha256, safeEqualHex, verifyPassword } = require('./security');

const SESSION_COOKIE = 'tvt_admin_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours

function getSessionSecret() {
  return process.env.SESSION_SECRET || sha256(`sen-urgences-veto:${process.env.ADMIN_PASSWORD || 'TerangaVet2026!'}`);
}

function signSessionToken(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256(getSessionSecret(), body);
  return `${body}.${sig}`;
}

function verifySessionToken(rawToken) {
  if (!rawToken || !rawToken.includes('.')) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = hmacSha256(getSessionSecret(), body);
  if (!safeEqualHex(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || !payload.exp || payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function createSession(userOrId) {
  const now = new Date();
  const expMs = now.getTime() + SESSION_TTL_MS;
  const expires = new Date(expMs).toISOString();
  const user = typeof userOrId === 'object' && userOrId
    ? userOrId
    : db.prepare('SELECT id, email, full_name, role FROM users WHERE id = ?').get(userOrId);
  const rawToken = user
    ? signSessionToken({
        uid: user.id,
        email: user.email,
        full_name: user.full_name,
        role: user.role || 'vet_admin',
        exp: expMs,
        nonce: generateToken(8)
      })
    : generateToken(32);
  const tokenHash = sha256(rawToken);
  if (user && user.id) {
    try {
      db.prepare(`
        INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
        VALUES (?, ?, ?, ?)
      `).run(tokenHash, user.id, expires, now.toISOString());
    } catch {}
  }
  return { rawToken, expires };
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;

  const signed = verifySessionToken(rawToken);
  if (signed) {
    const dbUser = db.prepare('SELECT id, email, full_name, role FROM users WHERE email = ?').get(String(signed.email || '').toLowerCase());
    return {
      token_hash: sha256(rawToken),
      expires_at: new Date(signed.exp).toISOString(),
      user_id: dbUser ? dbUser.id : signed.uid,
      email: dbUser ? dbUser.email : signed.email,
      full_name: dbUser ? dbUser.full_name : signed.full_name,
      role: dbUser ? dbUser.role : (signed.role || 'vet_admin')
    };
  }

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
