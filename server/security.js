import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { query } from './db.js';

const scryptAsync = promisify(crypto.scrypt);

// OWASP-aligned scrypt parameters (32 MiB memory cost).
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash) return false;
  try {
    if (storedHash.startsWith('legacy$')) {
      const [, salt, hash] = storedHash.split('$');
      if (!salt || !hash) return false;
      const derived = await scryptAsync(password, salt, 64);
      const expected = Buffer.from(hash, 'hex');
      return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
    }
    if (storedHash.startsWith('scrypt$')) {
      const [, nStr, rStr, pStr, saltHex, hashHex] = storedHash.split('$');
      const N = Number(nStr);
      const r = Number(rStr);
      const p = Number(pStr);
      const expected = Buffer.from(hashHex || '', 'hex');
      if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || !saltHex || !expected.length) return false;
      const derived = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length, {
        N, r, p, maxmem: SCRYPT_MAXMEM,
      });
      return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
    }
    return false;
  } catch {
    return false;
  }
}

export function needsPasswordRehash(storedHash) {
  return typeof storedHash === 'string' && storedHash.startsWith('legacy$');
}

export function validateNewPassword(password) {
  if (typeof password !== 'string') return 'Password is required';
  if (password.length < 10) return 'Password must be at least 10 characters';
  if (password.length > 128) return 'Password must be at most 128 characters';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number';
  }
  return null;
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashIp(ip) {
  return crypto.createHmac('sha256', config.appSecret).update(String(ip || 'unknown')).digest('hex').slice(0, 32);
}

function encryptionKey() {
  return crypto.createHash('sha256').update(`staypilot-totp:${config.totpEncryptionKey}`).digest();
}

export function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${enc.toString('base64url')}`;
}

export function decryptSecret(payload) {
  try {
    if (typeof payload !== 'string' || !payload.startsWith('v1:')) return '';
    const [, ivB64, tagB64, encB64] = payload.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input) {
  const clean = String(input || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function totpCode(secretBase32, counter) {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secretBase32, code, window = 1) {
  if (!secretBase32 || !/^\d{6}$/.test(String(code || ''))) return false;
  const counter = Math.floor(Date.now() / 30_000);
  const supplied = Buffer.from(String(code));
  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = Buffer.from(totpCode(secretBase32, counter + offset));
    if (supplied.length === candidate.length && crypto.timingSafeEqual(supplied, candidate)) return true;
  }
  return false;
}

export function otpauthUrl(secret, email) {
  const label = encodeURIComponent(`StayPilot:${email}`);
  const params = new URLSearchParams({ secret, issuer: 'StayPilot', algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Fixed-window rate limiter persisted in PostgreSQL so limits survive app
 * restarts and are shared across instances.
 */
export async function checkRateLimit(bucketKey, limit, windowSeconds) {
  const { rows } = await query(
    `INSERT INTO rate_limits (bucket_key, window_start, hit_count, updated_at)
     VALUES ($1, now(), 1, now())
     ON CONFLICT (bucket_key) DO UPDATE SET
       hit_count = CASE WHEN rate_limits.window_start <= now() - ($3::int * interval '1 second') THEN 1 ELSE rate_limits.hit_count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= now() - ($3::int * interval '1 second') THEN now() ELSE rate_limits.window_start END,
       updated_at = now()
     RETURNING hit_count, window_start`,
    [bucketKey, limit, windowSeconds],
  );
  const row = rows[0];
  const effectiveCount = Math.max(row.hit_count, 1);
  if (effectiveCount > limit) {
    const startMs = new Date(row.window_start).getTime();
    const retryAfter = Math.max(1, Math.ceil((startMs + windowSeconds * 1000 - Date.now()) / 1000));
    return { allowed: false, retryAfter, remaining: 0 };
  }
  return { allowed: true, remaining: limit - effectiveCount };
}
