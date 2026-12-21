'use strict';

const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(prefix = 'TVT', length = 6) {
  const year = new Date().getFullYear();
  let rand = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    rand += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `${prefix}-${year}-${rand}`;
}

function generateToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hmacSha256(secret, payload) {
  return crypto.createHmac('sha256', String(secret)).update(payload).digest('hex');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return safeEqualHex(derived, keyHex);
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('221') && digits.length >= 12) return digits.slice(3, 12);
  if (digits.startsWith('00221') && digits.length >= 14) return digits.slice(5, 14);
  return digits.slice(-9);
}

function isValidSenegalPhone(phone) {
  const n = normalizePhone(phone);
  return n.length === 9 && /^(70|75|76|77|78|33|30)/.test(n);
}

function formatFcfa(amount) {
  const num = Number(amount) || 0;
  return `${Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
}

function formatDateFr(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Dakar'
  });
}

function cleanString(value, maxLen = 500) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeUrl(url) {
  const s = cleanString(url, 500);
  if (!s) return '';
  if (s.startsWith('/')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

function createRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 5000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      return { allowed: true, remaining: max - 1 };
    }
    entry.count += 1;
    if (entry.count > max) {
      return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
    }
    return { allowed: true, remaining: max - entry.count };
  };
}

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif']
]);

const ALLOWED_VIDEO_TYPES = new Map([
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
  ['video/quicktime', '.mov'],
  ['video/3gpp', '.3gp']
]);

function detectMediaExtension(mimeType, buffer) {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_IMAGE_TYPES.has(cleanMime)) {
    if (cleanMime === 'image/jpeg' && buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { ext: '.jpg', type: 'image', mime: 'image/jpeg' };
    }
    if (cleanMime === 'image/png' && buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return { ext: '.png', type: 'image', mime: 'image/png' };
    }
    if (cleanMime === 'image/webp' && buffer.length >= 12 && buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') {
      return { ext: '.webp', type: 'image', mime: 'image/webp' };
    }
    if (cleanMime === 'image/gif' && buffer.length >= 6 && buffer.slice(0, 4).toString('ascii') === 'GIF8') {
      return { ext: '.gif', type: 'image', mime: 'image/gif' };
    }
    return null;
  }
  if (ALLOWED_VIDEO_TYPES.has(cleanMime)) {
    if (cleanMime === 'video/mp4' || cleanMime === 'video/quicktime' || cleanMime === 'video/3gpp') {
      if (buffer.length >= 12 && buffer.slice(4, 8).toString('ascii') === 'ftyp') {
        return { ext: ALLOWED_VIDEO_TYPES.get(cleanMime), type: 'video', mime: cleanMime };
      }
      return null;
    }
    if (cleanMime === 'video/webm') {
      if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
        return { ext: '.webm', type: 'video', mime: 'video/webm' };
      }
      return null;
    }
  }
  return null;
}

module.exports = {
  generateCode,
  generateToken,
  sha256,
  hmacSha256,
  safeEqualHex,
  hashPassword,
  verifyPassword,
  normalizePhone,
  isValidSenegalPhone,
  formatFcfa,
  formatDateFr,
  cleanString,
  sanitizeUrl,
  createRateLimiter,
  detectMediaExtension
};
