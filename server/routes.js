import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, save, newId, verifyPassword, hashPassword, uploadsDir } from './store.js';
import {
  attachCleanToTask, ensureTurnoverTasks, refreshTurnoverWindows, propertyReadiness,
  fullClean, summarizeClean, computeProgress, passInspection, failInspection,
  syncReadinessFromChecklist, openForWork, addPhotoToClean, removePhotoFromClean,
  findPhoto, totalPhotos, validCleanTeam, taskOverdue, allItemsDone,
  MAX_PHOTO_BYTES, MAX_PHOTOS_PER_TASK,
} from './clean.js';
import {
  createSession, destroySession, requireAuth, getSessionUser, readCookie,
  setSessionCookie, clearSessionCookie, publicUser, SESSION_COOKIE,
} from './auth.js';

const router = Router();

const ENUMS = {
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ------------------------------- helpers ------------------------------- */

const pad = (n) => String(n).padStart(2, '0');

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function validate(input, spec) {
  const out = {};
  const errors = {};
  const source = input && typeof input === 'object' ? input : {};

  for (const [key, rule] of Object.entries(spec)) {
    const raw = source[key];
    const missing = raw === undefined || raw === null || raw === '';
    if (missing) {
      if (rule.required) errors[key] = `${rule.label} is required`;
      continue;
    }
    switch (rule.type) {
      case 'string': {
        if (typeof raw !== 'string' && typeof raw !== 'number') {
          errors[key] = `${rule.label} must be text`;
          break;
        }
        const v = String(raw).trim();
        if (rule.min && v.length < rule.min) errors[key] = `${rule.label} must be at least ${rule.min} characters`;
        else if (rule.max && v.length > rule.max) errors[key] = `${rule.label} must be under ${rule.max} characters`;
        else if (rule.email && !EMAIL_RE.test(v)) errors[key] = `${rule.label} must be a valid email address`;
        else out[key] = v;
        break;
      }
      case 'number': {
        const v = typeof raw === 'number' ? raw : Number(raw);
        if (typeof raw === 'boolean' || Number.isNaN(v) || !Number.isFinite(v)) {
          errors[key] = `${rule.label} must be a number`;
          break;
        }
        if (rule.min !== undefined && v < rule.min) errors[key] = `${rule.label} must be at least ${rule.min}`;
        else if (rule.max !== undefined && v > rule.max) errors[key] = `${rule.label} must be at most ${rule.max}`;
        else out[key] = rule.integer ? Math.round(v) : v;
        break;
      }
      case 'enum': {
        if (!rule.values.includes(raw)) errors[key] = `${rule.label} is not a valid option`;
        else out[key] = raw;
        break;
      }
      case 'bool': {
        if (typeof raw !== 'boolean') errors[key] = `${rule.label} must be true or false`;
        else out[key] = raw;
        break;
      }
      case 'date': {
        const v = String(raw);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
          errors[key] = `${rule.label} must be a valid date`;
        } else out[key] = v;
        break;
      }
      case 'datetime': {
        const t = Date.parse(String(raw));
        if (Number.isNaN(t)) errors[key] = `${rule.label} must be a valid date and time`;
        else out[key] = new Date(t).toISOString();
        break;
      }
      default:
        break;
    }
  }
  return { out, errors, ok: Object.keys(errors).length === 0 };
}

function optional(spec) {
  const next = {};
  for (const [k, rule] of Object.entries(spec)) next[k] = { ...rule, required: false };
  return next;
}

function fail(res, status, error, fields) {
  return res.status(status).json(fields ? { error, fields } : { error });
}

function logActivity(type, message, actor = 'Alex Morgan') {
  const db = getDb();
  db.activity.unshift({ id: newId('act'), type, message, at: new Date().toISOString(), actor });
  if (db.activity.length > 80) db.activity.length = 80;
}

const findById = (list, id) => list.find((x) => x.id === id) || null;

function propertyName(db, propertyId) {
  const p = findById(db.properties, propertyId);
  return p ? p.name : 'Unassigned property';
}

const enrich = (db, item) => ({ ...item, propertyName: item.propertyId ? propertyName(db, item.propertyId) : null });

/* --------------------------- StayPilot Clean™ helpers --------------------------- */

function cleanTaskView(db, task, { full = false } = {}) {
  attachCleanToTask(db, task);
  let team = task.teamId ? validCleanTeam(db, task.teamId) : null;
  if (task.teamId && !team) {
    task.teamId = null;
    team = null;
  }
  return {
    ...enrich(db, task),
    teamId: task.teamId || null,
    teamName: team ? team.name : null,
    teamMembers: team ? team.members || [] : [],
    dueAt: task.clean?.dueAt || task.scheduledFor,
    overdue: taskOverdue(task),
    clean: full ? fullClean(task.clean) : summarizeClean(task.clean),
  };
}

function runTurnoverSync(db, actor) {
  refreshTurnoverWindows(db);
  return ensureTurnoverTasks(db, { actor });
}

function detectImageMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const mimeExt = (mime) => (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };

/* ------------------------------- auth ------------------------------- */

const loginAttempts = new Map();

router.post('/auth/login', (req, res) => {
  const key = req.ip || 'local';
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (rec && rec.resetAt > now && rec.count >= 8) {
    return fail(res, 429, 'Too many sign-in attempts. Please wait a few minutes and try again.');
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const fields = {};
  if (!email) fields.email = 'Email is required';
  else if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email address';
  if (!password) fields.password = 'Password is required';
  if (Object.keys(fields).length) return fail(res, 400, 'Please check the form and try again.', fields);

  const db = getDb();
  const user = db.users.find((u) => u.email.toLowerCase() === email);
  if (!user || !verifyPassword(password, user.salt, user.hash)) {
    loginAttempts.set(key, {
      count: (rec && rec.resetAt > now ? rec.count : 0) + 1,
      resetAt: now + 10 * 60 * 1000,
    });
    return fail(res, 401, 'Incorrect email or password.');
  }

  loginAttempts.delete(key);
  const token = createSession(user.id);
  setSessionCookie(res, req, token);
  return res.json({ user: publicUser(user) });
});

router.post('/auth/logout', (req, res) => {
  destroySession(readCookie(req, SESSION_COOKIE));
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  const user = getSessionUser(req);
  res.json({ user: user ? publicUser(user) : null });
});

router.patch('/auth/profile', requireAuth, (req, res) => {
  const { out, errors, ok } = validate(req.body, {
    name: { label: 'Name', type: 'string', required: true, min: 2, max: 80 },
    email: { label: 'Email', type: 'string', required: true, max: 120, email: true },
  });
  if (!ok) return fail(res, 400, 'Please check the form and try again.', errors);

  const db = getDb();
  const emailTaken = db.users.some((u) => u.id !== req.user.id && u.email.toLowerCase() === out.email.toLowerCase());
  if (emailTaken) return fail(res, 409, 'That email is already in use.', { email: 'That email is already in use.' });

  req.user.name = out.name;
  req.user.email = out.email.toLowerCase();
  logActivity('settings', 'Account profile updated', req.user.name);
  save();
  return res.json({ user: publicUser(req.user) });
});

router.post('/auth/password', requireAuth, (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const fields = {};
  if (!currentPassword) fields.currentPassword = 'Current password is required';
  if (!newPassword) fields.newPassword = 'New password is required';
  else if (newPassword.length < 8) fields.newPassword = 'New password must be at least 8 characters';
  if (Object.keys(fields).length) return fail(res, 400, 'Please check the form and try again.', fields);

  if (!verifyPassword(currentPassword, req.user.salt, req.user.hash)) {
    return fail(res, 400, 'Your current password is incorrect.', { currentPassword: 'Your current password is incorrect.' });
  }

  const { salt, hash } = hashPassword(newPassword);
  req.user.salt = salt;
  req.user.hash = hash;
  logActivity('settings', 'Account password changed', req.user.name);
  save();
  return res.json({ ok: true });
});

router.get('/team', requireAuth, (req, res) => {
  const db = getDb();
  res.json({ items: db.staff });
});

/* ------------------------------- dashboard ------------------------------- */

router.get('/dashboard', requireAuth, (req, res) => {
  const db = getDb();
  const today = todayStr();
  const now = Date.now();
  const month = today.slice(0, 7);
  const weekAhead = shiftDate(today, 7);
  const threeDays = shiftDate(today, 3);

  const notCancelled = db.bookings.filter((b) => b.status !== 'cancelled');

  const checkIns = notCancelled
    .filter((b) => (b.status === 'confirmed' || b.status === 'pending') && b.checkIn >= today)
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
    .map((b) => enrich(db, b));

  const checkOuts = notCancelled
    .filter((b) => (b.status === 'checked_in' || b.status === 'confirmed') && b.checkOut >= today)
    .sort((a, b) => a.checkOut.localeCompare(b.checkOut) || (a.status === 'checked_in' ? -1 : 1))
    .map((b) => enrich(db, b));

  const cleaningOpen = db.cleaning
    .filter((t) => t.status !== 'done')
    .map((t) => cleanTaskView(db, t))
    .sort((a, b) => {
      const aOver = a.overdue ? 0 : 1;
      const bOver = b.overdue ? 0 : 1;
      return aOver - bOver || String(a.dueAt).localeCompare(String(b.dueAt));
    });
  const overdueCleaning = cleaningOpen.filter((t) => t.overdue);
  const readinessList = db.properties.map((p) => propertyReadiness(db, p));

  const maintenanceOpen = db.maintenance
    .filter((t) => t.status !== 'resolved')
    .map((t) => enrich(db, t))
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.reportedAt.localeCompare(a.reportedAt));

  const monthBookings = notCancelled.filter((b) => b.checkIn.slice(0, 7) === month);

  res.json({
    stats: {
      properties: db.properties.length,
      activeProperties: db.properties.filter((p) => p.status === 'active').length,
      setupProperties: db.properties.filter((p) => p.status === 'setup').length,
      upcomingCheckIns: checkIns.filter((b) => b.checkIn <= weekAhead).length,
      upcomingCheckOuts: checkOuts.filter((b) => b.checkOut <= threeDays).length,
      openCleaning: cleaningOpen.length,
      overdueCleaning: overdueCleaning.length,
      awaitingInspection: cleaningOpen.filter((t) => t.clean?.readiness === 'awaiting_inspection').length,
      guestReadyProperties: readinessList.filter((r) => r.readiness === 'guest_ready').length,
      notReadyProperties: readinessList.filter((r) => r.readiness === 'not_ready').length,
      awaitingInspectionProperties: readinessList.filter((r) => r.readiness === 'awaiting_inspection').length,
      atRiskProperties: readinessList.filter((r) => r.atRisk).length,
      openMaintenance: maintenanceOpen.length,
      urgentMaintenance: maintenanceOpen.filter((t) => t.priority === 'urgent' || t.priority === 'high').length,
      revenueThisMonth: monthBookings.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0),
      bookingsThisMonth: monthBookings.length,
    },
    checkIns: checkIns.slice(0, 6),
    checkOuts: checkOuts.slice(0, 6),
    cleaningTasks: cleaningOpen.slice(0, 6),
    maintenanceAlerts: maintenanceOpen.slice(0, 5),
    activity: db.activity.slice(0, 8),
    generatedAt: new Date().toISOString(),
  });
});

/* ------------------------------- properties ------------------------------- */

const propertySpec = {
  name: { label: 'Property name', type: 'string', required: true, min: 2, max: 80 },
  code: { label: 'Property code', type: 'string', required: true, min: 2, max: 12 },
  type: { label: 'Property type', type: 'enum', required: true, values: ENUMS.propertyType },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.propertyStatus },
  address: { label: 'Address', type: 'string', max: 160 },
  city: { label: 'City', type: 'string', required: true, min: 2, max: 60 },
  country: { label: 'Country', type: 'string', required: true, min: 2, max: 60 },
  bedrooms: { label: 'Bedrooms', type: 'number', required: true, integer: true, min: 0, max: 30 },
  bathrooms: { label: 'Bathrooms', type: 'number', required: true, min: 0, max: 20 },
  maxGuests: { label: 'Max guests', type: 'number', required: true, integer: true, min: 1, max: 60 },
  nightlyRate: { label: 'Nightly rate', type: 'number', required: true, min: 1, max: 100000 },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

router.get('/properties', requireAuth, (req, res) => {
  const db = getDb();
  const today = todayStr();
  const items = db.properties.map((p) => ({
    ...p,
    readiness: propertyReadiness(db, p),
    stats: {
      upcomingStays: db.bookings.filter(
        (b) => b.propertyId === p.id && !['cancelled', 'checked_out'].includes(b.status) && b.checkOut >= today,
      ).length,
      openTasks:
        db.cleaning.filter((t) => t.propertyId === p.id && t.status !== 'done').length +
        db.maintenance.filter((t) => t.propertyId === p.id && t.status !== 'resolved').length,
    },
  }));
  res.json({ items });
});

router.post('/properties', requireAuth, (req, res) => {
  const { out, errors, ok } = validate(req.body, propertySpec);
  const db = getDb();
  if (out.code && db.properties.some((p) => p.code.toLowerCase() === out.code.toLowerCase())) {
    errors.code = 'That property code is already in use';
  }
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  const now = new Date().toISOString();
  const property = { id: newId('prp'), ...out, address: out.address || '', notes: out.notes || '', createdAt: now, updatedAt: now };
  db.properties.push(property);
  logActivity('property', `Property added — ${property.name} (${property.status})`, req.user.name);
  save();
  return res.status(201).json({ item: property });
});

router.patch('/properties/:id', requireAuth, (req, res) => {
  const db = getDb();
  const property = findById(db.properties, req.params.id);
  if (!property) return fail(res, 404, 'Property not found.');

  const { out, errors, ok } = validate(req.body, optional(propertySpec));
  if (out.code && db.properties.some((p) => p.id !== property.id && p.code.toLowerCase() === out.code.toLowerCase())) {
    errors.code = 'That property code is already in use';
  }
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  Object.assign(property, out, { updatedAt: new Date().toISOString() });
  logActivity('property', `Property updated — ${property.name}`, req.user.name);
  save();
  return res.json({ item: property });
});

router.delete('/properties/:id', requireAuth, (req, res) => {
  const db = getDb();
  const property = findById(db.properties, req.params.id);
  if (!property) return fail(res, 404, 'Property not found.');

  db.properties = db.properties.filter((p) => p.id !== property.id);
  db.bookings = db.bookings.filter((b) => b.propertyId !== property.id);
  db.cleaning = db.cleaning.filter((t) => t.propertyId !== property.id);
  db.maintenance = db.maintenance.filter((t) => t.propertyId !== property.id);
  db.inventory = db.inventory.filter((i) => i.propertyId !== property.id);
  logActivity('property', `Property removed — ${property.name} and related records`, req.user.name);
  save();
  return res.json({ ok: true });
});

/* ------------------------------- bookings ------------------------------- */

const bookingSpec = {
  propertyId: { label: 'Property', type: 'string', required: true, max: 60 },
  guestName: { label: 'Guest name', type: 'string', required: true, min: 2, max: 80 },
  guestEmail: { label: 'Guest email', type: 'string', max: 120, email: true },
  checkIn: { label: 'Check-in date', type: 'date', required: true },
  checkOut: { label: 'Check-out date', type: 'date', required: true },
  guests: { label: 'Guests', type: 'number', required: true, integer: true, min: 1, max: 40 },
  source: { label: 'Source', type: 'enum', required: true, values: ENUMS.bookingSource },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.bookingStatus },
  totalAmount: { label: 'Total amount', type: 'number', required: true, min: 0, max: 500000 },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

function checkBookingCross(db, merged, errors) {
  const property = findById(db.properties, merged.propertyId);
  if (!property) {
    errors.propertyId = 'Select an existing property';
    return;
  }
  if (merged.checkIn && merged.checkOut && merged.checkOut <= merged.checkIn) {
    errors.checkOut = 'Check-out must be after check-in';
  }
  if (merged.guests && merged.guests > property.maxGuests) {
    errors.guests = `${property.name} sleeps a maximum of ${property.maxGuests} guests`;
  }
}

router.get('/bookings', requireAuth, (req, res) => {
  const db = getDb();
  const items = db.bookings.map((b) => enrich(db, b)).sort((a, b) => b.checkIn.localeCompare(a.checkIn));
  res.json({ items });
});

router.post('/bookings', requireAuth, (req, res) => {
  const db = getDb();
  const { out, errors, ok } = validate(req.body, bookingSpec);
  checkBookingCross(db, out, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  const booking = { id: newId('bkg'), ...out, guestEmail: out.guestEmail || '', notes: out.notes || '', createdAt: new Date().toISOString() };
  db.bookings.push(booking);
  logActivity('booking', `New booking — ${booking.guestName} at ${propertyName(db, booking.propertyId)}`, req.user.name);
  runTurnoverSync(db, req.user.name);
  save();
  return res.status(201).json({ item: enrich(db, booking) });
});

router.patch('/bookings/:id', requireAuth, (req, res) => {
  const db = getDb();
  const booking = findById(db.bookings, req.params.id);
  if (!booking) return fail(res, 404, 'Booking not found.');

  const { out, errors, ok } = validate(req.body, optional(bookingSpec));
  const merged = { ...booking, ...out };
  checkBookingCross(db, merged, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  const statusChanged = out.status && out.status !== booking.status;
  Object.assign(booking, out);
  if (booking.status === 'cancelled') {
    const removable = db.cleaning.filter(
      (t) => t.bookingId === booking.id && t.type === 'turnover' && t.status === 'todo' && computeProgress(t.clean).done === 0,
    );
    if (removable.length) {
      db.cleaning = db.cleaning.filter((t) => !removable.includes(t));
      logActivity('cleaning', `Turnover cancelled — ${booking.guestName} booking cancelled`, req.user.name);
    }
  }
  if (statusChanged) logActivity('booking', `Booking ${out.status.replace('_', ' ')} — ${booking.guestName} at ${propertyName(db, booking.propertyId)}`, req.user.name);
  else logActivity('booking', `Booking updated — ${booking.guestName}`, req.user.name);
  runTurnoverSync(db, req.user.name);
  save();
  return res.json({ item: enrich(db, booking) });
});

router.delete('/bookings/:id', requireAuth, (req, res) => {
  const db = getDb();
  const booking = findById(db.bookings, req.params.id);
  if (!booking) return fail(res, 404, 'Booking not found.');
  db.bookings = db.bookings.filter((b) => b.id !== booking.id);
  for (const t of db.cleaning) {
    if (t.bookingId === booking.id) t.bookingId = null;
  }
  refreshTurnoverWindows(db);
  logActivity('booking', `Booking removed — ${booking.guestName}`, req.user.name);
  save();
  return res.json({ ok: true });
});

/* ------------------------------- cleaning ------------------------------- */

const cleaningSpec = {
  propertyId: { label: 'Property', type: 'string', required: true, max: 60 },
  bookingId: { label: 'Linked booking', type: 'string', max: 60 },
  type: { label: 'Task type', type: 'enum', required: true, values: ENUMS.cleaningType },
  scheduledFor: { label: 'Scheduled time', type: 'datetime', required: true },
  assignee: { label: 'Assignee', type: 'string', max: 80 },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.cleaningStatus },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

function checkPropertyRef(db, propertyId, errors, field = 'propertyId') {
  if (propertyId && !findById(db.properties, propertyId)) errors[field] = 'Select an existing property';
}

router.get('/cleaning', requireAuth, (req, res) => {
  const db = getDb();
  const items = db.cleaning
    .map((t) => enrich(db, t))
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  res.json({ items });
});

router.post('/cleaning', requireAuth, (req, res) => {
  const db = getDb();
  const { out, errors, ok } = validate(req.body, cleaningSpec);
  checkPropertyRef(db, out.propertyId, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  const task = {
    id: newId('cln'), ...out,
    bookingId: out.bookingId || null, assignee: out.assignee || '', notes: out.notes || '',
    createdAt: new Date().toISOString(),
  };
  db.cleaning.push(task);
  logActivity('cleaning', `Cleaning task created — ${propertyName(db, task.propertyId)}`, req.user.name);
  save();
  return res.status(201).json({ item: enrich(db, task) });
});

router.patch('/cleaning/:id', requireAuth, (req, res) => {
  const db = getDb();
  const task = findById(db.cleaning, req.params.id);
  if (!task) return fail(res, 404, 'Cleaning task not found.');

  const { out, errors, ok } = validate(req.body, optional(cleaningSpec));
  checkPropertyRef(db, out.propertyId, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  Object.assign(task, out);
  if (out.status === 'done') logActivity('cleaning', `Cleaning completed — ${propertyName(db, task.propertyId)}`, out.assignee || req.user.name);
  else if (out.status) logActivity('cleaning', `Cleaning task marked ${out.status.replace('_', ' ')} — ${propertyName(db, task.propertyId)}`, req.user.name);
  else logActivity('cleaning', `Cleaning task updated — ${propertyName(db, task.propertyId)}`, req.user.name);
  save();
  return res.json({ item: enrich(db, task) });
});

router.delete('/cleaning/:id', requireAuth, (req, res) => {
  const db = getDb();
  const task = findById(db.cleaning, req.params.id);
  if (!task) return fail(res, 404, 'Cleaning task not found.');
  db.cleaning = db.cleaning.filter((t) => t.id !== task.id);
  logActivity('cleaning', `Cleaning task removed — ${propertyName(db, task.propertyId)}`, req.user.name);
  save();
  return res.json({ ok: true });
});

/* ------------------------------- maintenance ------------------------------- */

const maintenanceSpec = {
  propertyId: { label: 'Property', type: 'string', required: true, max: 60 },
  title: { label: 'Issue title', type: 'string', required: true, min: 3, max: 120 },
  category: { label: 'Category', type: 'enum', required: true, values: ENUMS.maintenanceCategory },
  priority: { label: 'Priority', type: 'enum', required: true, values: ENUMS.priority },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.maintenanceStatus },
  assignee: { label: 'Assignee', type: 'string', max: 80 },
  estimatedCost: { label: 'Estimated cost', type: 'number', min: 0, max: 100000 },
  reportedAt: { label: 'Reported date', type: 'date' },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

router.get('/maintenance', requireAuth, (req, res) => {
  const db = getDb();
  const items = db.maintenance
    .map((t) => enrich(db, t))
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.reportedAt.localeCompare(a.reportedAt));
  res.json({ items });
});

router.post('/maintenance', requireAuth, (req, res) => {
  const db = getDb();
  const { out, errors, ok } = validate(req.body, maintenanceSpec);
  checkPropertyRef(db, out.propertyId, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  const now = new Date().toISOString();
  const ticket = {
    id: newId('mnt'), ...out,
    assignee: out.assignee || '', notes: out.notes || '',
    estimatedCost: out.estimatedCost ?? 0,
    reportedAt: out.reportedAt ? new Date(`${out.reportedAt}T09:00:00`).toISOString() : now,
    createdAt: now,
  };
  db.maintenance.push(ticket);
  logActivity('maintenance', `Ticket raised — ${ticket.title} at ${propertyName(db, ticket.propertyId)}`, req.user.name);
  save();
  return res.status(201).json({ item: enrich(db, ticket) });
});

router.patch('/maintenance/:id', requireAuth, (req, res) => {
  const db = getDb();
  const ticket = findById(db.maintenance, req.params.id);
  if (!ticket) return fail(res, 404, 'Maintenance ticket not found.');

  const { out, errors, ok } = validate(req.body, optional(maintenanceSpec));
  checkPropertyRef(db, out.propertyId, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  if (out.reportedAt) out.reportedAt = new Date(`${out.reportedAt}T09:00:00`).toISOString();
  Object.assign(ticket, out);
  if (out.status === 'resolved') logActivity('maintenance', `Ticket resolved — ${ticket.title} at ${propertyName(db, ticket.propertyId)}`, req.user.name);
  else logActivity('maintenance', `Ticket updated — ${ticket.title}`, req.user.name);
  save();
  return res.json({ item: enrich(db, ticket) });
});

router.delete('/maintenance/:id', requireAuth, (req, res) => {
  const db = getDb();
  const ticket = findById(db.maintenance, req.params.id);
  if (!ticket) return fail(res, 404, 'Maintenance ticket not found.');
  db.maintenance = db.maintenance.filter((t) => t.id !== ticket.id);
  logActivity('maintenance', `Ticket removed — ${ticket.title}`, req.user.name);
  save();
  return res.json({ ok: true });
});

/* ------------------------------- inventory ------------------------------- */

const inventorySpec = {
  propertyId: { label: 'Property', type: 'string', max: 60 },
  name: { label: 'Item name', type: 'string', required: true, min: 2, max: 80 },
  category: { label: 'Category', type: 'enum', required: true, values: ENUMS.inventoryCategory },
  quantity: { label: 'Quantity', type: 'number', required: true, integer: true, min: 0, max: 100000 },
  unit: { label: 'Unit', type: 'string', required: true, min: 1, max: 16 },
  parLevel: { label: 'Par level', type: 'number', required: true, integer: true, min: 0, max: 100000 },
  unitCost: { label: 'Unit cost', type: 'number', required: true, min: 0, max: 100000 },
  supplier: { label: 'Supplier', type: 'string', max: 80 },
};

router.get('/inventory', requireAuth, (req, res) => {
  const db = getDb();
  const items = db.inventory
    .map((i) => enrich(db, i))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({ items });
});

router.post('/inventory', requireAuth, (req, res) => {
  const db = getDb();
  const { out, errors, ok } = validate(req.body, inventorySpec);
  checkPropertyRef(db, out.propertyId, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  const item = {
    id: newId('inv'), ...out,
    propertyId: out.propertyId || null, supplier: out.supplier || '',
    updatedAt: new Date().toISOString(),
  };
  db.inventory.push(item);
  logActivity('inventory', `Stock item added — ${item.name}`, req.user.name);
  save();
  return res.status(201).json({ item: enrich(db, item) });
});

router.patch('/inventory/:id', requireAuth, (req, res) => {
  const db = getDb();
  const item = findById(db.inventory, req.params.id);
  if (!item) return fail(res, 404, 'Inventory item not found.');

  const { out, errors, ok } = validate(req.body, optional(inventorySpec));
  checkPropertyRef(db, out.propertyId, errors);
  if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  Object.assign(item, out, { updatedAt: new Date().toISOString() });
  if (Object.keys(out).length > 1 || (Object.keys(out).length === 1 && !('updatedAt' in out))) {
    logActivity('inventory', `Stock updated — ${item.name} (${item.quantity} ${item.unit})`, req.user.name);
  }
  save();
  return res.json({ item: enrich(db, item) });
});

router.delete('/inventory/:id', requireAuth, (req, res) => {
  const db = getDb();
  const item = findById(db.inventory, req.params.id);
  if (!item) return fail(res, 404, 'Inventory item not found.');
  db.inventory = db.inventory.filter((i) => i.id !== item.id);
  logActivity('inventory', `Stock item removed — ${item.name}`, req.user.name);
  save();
  return res.json({ ok: true });
});

/* ------------------------------- settings ------------------------------- */

const TIMEZONES = [
  'Europe/Lisbon', 'Europe/London', 'Europe/Paris', 'Europe/Madrid', 'Europe/Rome',
  'Europe/Berlin', 'Europe/Oslo', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore', 'UTC',
];
const CURRENCIES = ['EUR', 'GBP', 'USD', 'CHF', 'NOK', 'SEK'];

router.get('/settings', requireAuth, (req, res) => {
  res.json({ settings: getDb().settings });
});

router.patch('/settings', requireAuth, (req, res) => {
  const db = getDb();
  const s = db.settings;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const errors = {};

  if (body.orgName !== undefined) {
    const v = String(body.orgName).trim();
    if (v.length < 2 || v.length > 80) errors.orgName = 'Organisation name must be 2–80 characters';
    else s.orgName = v;
  }
  if (body.contactEmail !== undefined) {
    const v = String(body.contactEmail).trim();
    if (!EMAIL_RE.test(v)) errors.contactEmail = 'Enter a valid email address';
    else s.contactEmail = v;
  }
  if (body.timezone !== undefined) {
    if (!TIMEZONES.includes(body.timezone)) errors.timezone = 'Choose a supported timezone';
    else s.timezone = body.timezone;
  }
  if (body.currency !== undefined) {
    if (!CURRENCIES.includes(body.currency)) errors.currency = 'Choose a supported currency';
    else s.currency = body.currency;
  }
  if (body.notifications !== undefined) {
    if (typeof body.notifications !== 'object' || body.notifications === null) errors.notifications = 'Invalid notification settings';
    else {
      for (const key of Object.keys(s.notifications)) {
        if (body.notifications[key] !== undefined) {
          if (typeof body.notifications[key] !== 'boolean') errors[`notifications.${key}`] = 'Must be true or false';
          else s.notifications[key] = body.notifications[key];
        }
      }
    }
  }
  if (body.operations !== undefined) {
    if (typeof body.operations !== 'object' || body.operations === null) errors.operations = 'Invalid operations settings';
    else {
      const ops = body.operations;
      if (ops.defaultTurnoverHours !== undefined) {
        const v = Number(ops.defaultTurnoverHours);
        if (!Number.isFinite(v) || v < 1 || v > 24) errors['operations.defaultTurnoverHours'] = 'Turnover window must be between 1 and 24 hours';
        else s.operations.defaultTurnoverHours = Math.round(v);
      }
      for (const key of ['autoAssignCleaners', 'autoAssignMaintenance', 'requireInspection']) {
        if (ops[key] !== undefined) {
          if (typeof ops[key] !== 'boolean') errors[`operations.${key}`] = 'Must be true or false';
          else s.operations[key] = ops[key];
        }
      }
    }
  }

  if (Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);

  logActivity('settings', 'Workspace settings updated', req.user.name);
  save();
  return res.json({ settings: s });
});

/* ------------------------------- 404 ------------------------------- */

router.use((req, res) => fail(res, 404, 'Not found.'));

export const apiRouter = router;
