import crypto from 'node:crypto';

const pad = (n) => String(n).padStart(2, '0');

export function newId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

export function todayStr(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dateOnly(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return todayStr(d);
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function titleCase(value) {
  const s = String(value || '');
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function asIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

export function asDateOnly(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ENUMS = {
  propertyType: ['apartment', 'house', 'villa', 'chalet', 'studio', 'loft'],
  propertyStatus: ['active', 'setup', 'inactive'],
  bookingStatus: ['confirmed', 'pending', 'checked_in', 'checked_out', 'cancelled'],
  bookingSource: ['direct', 'airbnb', 'booking_com', 'vrbo', 'other'],
  cleaningType: ['turnover', 'deep_clean', 'mid_stay', 'inspection'],
  cleaningStatus: ['todo', 'in_progress', 'blocked', 'done'],
  maintenanceCategory: ['plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'other'],
  priority: ['low', 'medium', 'high', 'urgent'],
  maintenanceStatus: ['open', 'scheduled', 'in_progress', 'resolved'],
  inventoryCategory: ['linens', 'toiletries', 'kitchen', 'cleaning', 'safety', 'electronics', 'other'],
};

export const TIMEZONES = [
  'Europe/Lisbon', 'Europe/London', 'Europe/Paris', 'Europe/Madrid', 'Europe/Rome',
  'Europe/Berlin', 'Europe/Oslo', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore', 'UTC',
];
export const CURRENCIES = ['EUR', 'GBP', 'USD', 'CHF', 'NOK', 'SEK'];
export const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };

/** Same validation contract as the original Express API. */
export function validate(body, spec) {
  const input = body && typeof body === 'object' ? body : {};
  const out = {};
  const errors = {};
  let ok = true;

  for (const [field, rule] of Object.entries(spec)) {
    const has = Object.prototype.hasOwnProperty.call(input, field);
    if (!has || input[field] === undefined) {
      if (rule.required) {
        errors[field] = `${rule.label} is required`;
        ok = false;
      }
      continue;
    }
    const value = input[field];

    if (rule.type === 'string') {
      if (typeof value !== 'string') {
        errors[field] = `${rule.label} must be text`;
        continue;
      }
      const trimmed = value.trim();
      if (rule.required && !trimmed) {
        errors[field] = `${rule.label} is required`;
        continue;
      }
      if (!rule.required && !trimmed && rule.optionalNullish) continue;
      if (rule.min && trimmed.length < rule.min) {
        errors[field] = `${rule.label} must be at least ${rule.min} characters`;
        continue;
      }
      if (rule.max && trimmed.length > rule.max) {
        errors[field] = `${rule.label} must be at most ${rule.max} characters`;
        continue;
      }
      if (rule.email && trimmed && !EMAIL_RE.test(trimmed)) {
        errors[field] = 'Enter a valid email address';
        continue;
      }
      out[field] = trimmed;
    } else if (rule.type === 'enum') {
      if (!rule.values.includes(value)) {
        errors[field] = `${rule.label} must be one of: ${rule.values.join(', ')}`;
        continue;
      }
      out[field] = value;
    } else if (rule.type === 'number') {
      const num = Number(value);
      if (value === '' || value === null || !Number.isFinite(num)) {
        errors[field] = `${rule.label} must be a number`;
        continue;
      }
      if (rule.integer && !Number.isInteger(num)) {
        errors[field] = `${rule.label} must be a whole number`;
        continue;
      }
      if (rule.min !== undefined && num < rule.min) {
        errors[field] = `${rule.label} must be at least ${rule.min}`;
        continue;
      }
      if (rule.max !== undefined && num > rule.max) {
        errors[field] = `${rule.label} must be at most ${rule.max}`;
        continue;
      }
      out[field] = num;
    } else if (rule.type === 'date') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        errors[field] = `${rule.label} must be a valid date (YYYY-MM-DD)`;
        continue;
      }
      const d = new Date(`${value}T00:00:00Z`);
      if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
        errors[field] = `${rule.label} must be a valid date (YYYY-MM-DD)`;
        continue;
      }
      out[field] = value;
    } else if (rule.type === 'datetime') {
      const d = new Date(value);
      if (typeof value !== 'string' || Number.isNaN(d.getTime())) {
        errors[field] = `${rule.label} must be a valid date and time`;
        continue;
      }
      out[field] = d.toISOString();
    }
  }
  return { out, errors, ok };
}

export function optional(spec) {
  const next = {};
  for (const [k, v] of Object.entries(spec)) next[k] = { ...v, required: false };
  return next;
}

/** Deterministic HMAC-signed token used for short-lived MFA challenges. */
export function signToken(payload, secret, ttlSeconds = 300) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function defaultSettings(email = '') {
  return {
    orgName: 'My StayPilot Portfolio',
    contactEmail: email,
    timezone: 'Europe/Lisbon',
    currency: 'EUR',
    notifications: {
      bookingEmails: true,
      cleaningReminders: true,
      maintenanceAlerts: true,
      weeklyDigest: false,
    },
    operations: {
      defaultTurnoverHours: 3,
      autoAssignCleaners: true,
      autoAssignMaintenance: false,
      requireInspection: false,
    },
  };
}
