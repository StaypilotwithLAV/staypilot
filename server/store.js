import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  attachCleanToTask, ensureTurnoverTasks, refreshTurnoverWindows, defaultCleanTeams,
  atLocal, CHECKOUT_HOUR,
} from './clean.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'staypilot.json');
export const uploadsDir = path.join(DATA_DIR, 'uploads', 'clean-photos');

const pad = (n) => String(n).padStart(2, '0');

export function dateOnly(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function at(offsetDays, hour = 12, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function ago(minutes) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, 'hex');
  if (candidate.length !== known.length) return false;
  return crypto.timingSafeEqual(candidate, known);
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

/* ------------------------------------------------------------------ */
/* Seed data — fictional portfolio, dates relative to first boot       */
/* ------------------------------------------------------------------ */

function seed() {
  const now = new Date().toISOString();
  const demoPw = hashPassword('staypilot2026');

  const users = [
    { id: 'usr_demo', name: 'Alex Morgan', email: 'demo@staypilot.io', role: 'Owner', salt: demoPw.salt, hash: demoPw.hash, createdAt: now },
    { id: 'usr_ops', name: 'Priya Nair', email: 'ops@staypilot.io', role: 'Operations manager', ...hashPassword('staypilot2026'), createdAt: now },
  ];

  const staff = [
    { id: 'stf_1', name: 'Marina Costa', role: 'Cleaning lead' },
    { id: 'stf_2', name: 'Aisha Bello', role: 'Housekeeper' },
    { id: 'stf_6', name: 'Sofia Almeida', role: 'Cleaning lead' },
    { id: 'stf_7', name: 'Rui Santos', role: 'Housekeeper' },
    { id: 'stf_3', name: 'Dev Patel', role: 'Maintenance technician' },
    { id: 'stf_4', name: 'Tom Fischer', role: 'Maintenance technician' },
    { id: 'stf_5', name: 'Alex Morgan', role: 'Portfolio owner' },
  ];

  const properties = [
    {
      id: 'prp_1', name: 'Harbour View Loft', code: 'LIS-01', type: 'loft', status: 'active',
      address: '12 Rua do Penedo, Alfama', city: 'Lisbon', country: 'Portugal',
      bedrooms: 2, bathrooms: 1, maxGuests: 4, nightlyRate: 185,
      notes: 'Top floor with steep stairs — flag for guests with heavy luggage.',
      createdAt: ago(60 * 24 * 46), updatedAt: ago(60 * 24 * 12),
    },
    {
      id: 'prp_2', name: 'Casa Marbella', code: 'MAR-02', type: 'villa', status: 'active',
      address: '8 Calle del Mar', city: 'Marbella', country: 'Spain',
      bedrooms: 4, bathrooms: 3, maxGuests: 8, nightlyRate: 420,
      notes: 'Pool and garden maintained every Tuesday. Pool key sits in the kitchen drawer.',
      createdAt: ago(60 * 24 * 90), updatedAt: ago(60 * 24 * 20),
    },
    {
      id: 'prp_3', name: 'The Nordic Nook', code: 'TOS-03', type: 'apartment', status: 'active',
      address: '21 Fjord Lane', city: 'Tromsø', country: 'Norway',
      bedrooms: 1, bathrooms: 1, maxGuests: 2, nightlyRate: 140,
      notes: 'Northern-lights wake-up calls available on request.',
      createdAt: ago(60 * 24 * 32), updatedAt: ago(60 * 24 * 8),
    },
    {
      id: 'prp_4', name: 'Camden Garden Flat', code: 'LON-04', type: 'apartment', status: 'active',
      address: '44 Camden Road', city: 'London', country: 'United Kingdom',
      bedrooms: 2, bathrooms: 2, maxGuests: 4, nightlyRate: 210,
      notes: 'Quiet hours 22:00–07:00. Boiler service due in spring.',
      createdAt: ago(60 * 24 * 58), updatedAt: ago(60 * 24 * 5),
    },
    {
      id: 'prp_5', name: 'Terracotta House', code: 'PUG-05', type: 'house', status: 'active',
      address: '5 Via dei Fiori', city: 'Puglia', country: 'Italy',
      bedrooms: 3, bathrooms: 2, maxGuests: 6, nightlyRate: 260,
      notes: 'Welcome basket with local olive oil and taralli for every stay.',
      createdAt: ago(60 * 24 * 40), updatedAt: ago(60 * 24 * 3),
    },
    {
      id: 'prp_6', name: 'Alpine Crest Chalet', code: 'CHX-06', type: 'chalet', status: 'setup',
      address: '3 Bergweg', city: 'Chamonix', country: 'France',
      bedrooms: 5, bathrooms: 4, maxGuests: 10, nightlyRate: 680,
      notes: 'New acquisition — listing goes live once the safety inspection is signed off.',
      createdAt: ago(60 * 24 * 3), updatedAt: ago(60 * 24 * 1),
    },
  ];

  const bookingRows = [
    ['bkg_101', 'prp_1', 'Erik Sørensen', 'erik.sorensen@example.com', -9, -5, 2, 'airbnb', 'checked_out', 740, -40, 'Late check-out approved (12:00).'],
    ['bkg_102', 'prp_1', 'Laura Mitchell', 'laura.mitchell@example.com', -1, 3, 2, 'airbnb', 'checked_in', 740, -18, 'Arrived on the 18:40 flight — self check-in used.'],
    ['bkg_103', 'prp_2', 'Daniel Okafor', 'daniel.okafor@example.com', 1, 6, 6, 'direct', 'confirmed', 2100, -12, 'Family trip — baby cot requested.'],
    ['bkg_104', 'prp_3', 'Sofia Lindqvist', 'sofia.lindqvist@example.com', 2, 5, 2, 'airbnb', 'confirmed', 420, -9, ''],
    ['bkg_105', 'prp_3', 'Jonas Weber', 'jonas.weber@example.com', -3, 2, 2, 'direct', 'checked_in', 700, -25, 'Asked for an aurora forecast link — sent.'],
    ['bkg_106', 'prp_4', 'James & Priya Whitfield', 'whitfield.family@example.com', 4, 9, 4, 'booking_com', 'pending', 1050, -4, 'Awaiting card verification through the booking channel (no payment collected in-app).'],
    ['bkg_107', 'prp_4', 'Chloe Dubois', 'chloe.dubois@example.com', -2, 1, 2, 'airbnb', 'checked_in', 630, -22, ''],
    ['bkg_108', 'prp_1', 'Nina Kovač', 'nina.kovac@example.com', 4, 7, 2, 'direct', 'confirmed', 555, -7, 'Anniversary stay — champagne on arrival.'],
    ['bkg_109', 'prp_2', 'Oliver Bennett', 'oliver.bennett@example.com', -10, -4, 8, 'booking_com', 'checked_out', 2520, -45, ''],
    ['bkg_110', 'prp_4', 'Aisha Rahman', 'aisha.rahman@example.com', -20, -15, 3, 'airbnb', 'cancelled', 1050, -30, 'Cancelled by guest — travel dates changed.'],
    ['bkg_111', 'prp_5', 'Marco Rossi', 'marco.rossi@example.com', 0, 5, 5, 'direct', 'confirmed', 1300, -14, 'Arriving this afternoon — welcome basket needed.'],
    ['bkg_112', 'prp_5', 'Grace Thompson', 'grace.thompson@example.com', 8, 15, 6, 'direct', 'confirmed', 1820, -6, ''],
    ['bkg_113', 'prp_5', 'Lucas Meyer', 'lucas.meyer@example.com', -16, -11, 4, 'airbnb', 'checked_out', 1300, -50, ''],
    ['bkg_114', 'prp_1', 'Yuki Tanaka', 'yuki.tanaka@example.com', 11, 14, 2, 'airbnb', 'pending', 600, -2, ''],
    ['bkg_115', 'prp_2', 'Hannah Berger', 'hannah.berger@example.com', -18, -12, 6, 'booking_com', 'checked_out', 2520, -55, 'Left a 5-star review.'],
  ];

  const bookings = bookingRows.map(
    ([id, propertyId, guestName, guestEmail, inOff, outOff, guests, source, status, totalAmount, booked, notes]) => ({
      id, propertyId, guestName, guestEmail,
      checkIn: dateOnly(inOff), checkOut: dateOnly(outOff),
      guests, source, status, totalAmount, notes,
      createdAt: ago(Math.max(60, Math.abs(booked) * 1440)),
    }),
  );

  const cleaningRows = [
    ['cln_201', 'prp_1', 'bkg_102', 'turnover', 3, 11, 0, 'Aisha Bello', 'todo', 'Full turnover after Laura — linen change, restock coffee and welcome card for Nina.'],
    ['cln_202', 'prp_2', 'bkg_103', 'turnover', 1, 10, 0, 'Marina Costa', 'todo', 'Pool area tidy, baby cot made up in the blue room.'],
    ['cln_203', 'prp_3', 'bkg_104', 'turnover', 2, 11, 0, 'Aisha Bello', 'todo', 'Back-to-back with Jonas — checkout 10:00, guest arrives 15:00.'],
    ['cln_204', 'prp_4', 'bkg_107', 'turnover', 1, 11, 30, 'Marina Costa', 'todo', 'Change beds, deep-clean both bathrooms.'],
    ['cln_205', 'prp_5', null, 'deep_clean', 0, 14, 0, 'Marina Costa', 'in_progress', 'Quarterly deep clean: oven, extractor hood and mattress rotation.'],
    ['cln_206', 'prp_3', 'bkg_104', 'mid_stay', 3, 10, 0, 'Aisha Bello', 'todo', 'Mid-stay refresh and towel change.'],
    ['cln_207', 'prp_1', 'bkg_108', 'turnover', 4, 11, 0, 'Marina Costa', 'todo', 'Anniversary setup — champagne bucket on arrival.'],
    ['cln_208', 'prp_2', null, 'inspection', -1, 15, 0, 'Marina Costa', 'done', 'Post-refurbishment inspection — all rooms signed off.'],
    ['cln_209', 'prp_5', null, 'turnover', -1, 11, 0, 'Aisha Bello', 'blocked', 'Blocked: replacement key handover is pending from the owner.'],
    ['cln_210', 'prp_4', 'bkg_106', 'turnover', 4, 12, 0, 'Aisha Bello', 'todo', 'Prepare garden flat for the Whitfield family.'],
    ['cln_211', 'prp_2', 'bkg_103', 'mid_stay', 3, 10, 0, 'Marina Costa', 'todo', 'Mid-stay refresh: towels, pool towels and bin run.'],
    ['cln_212', 'prp_1', null, 'inspection', -6, 16, 0, 'Marina Costa', 'done', 'Quarterly safety walkthrough — extinguisher checks passed.'],
  ];

  const cleaning = cleaningRows.map(
    ([id, propertyId, bookingId, type, dayOff, hour, minute, assignee, status, notes]) => ({
      id, propertyId, bookingId, type, scheduledFor: at(dayOff, hour, minute),
      assignee, status, notes, createdAt: ago(60 * 24 * 6),
    }),
  );

  const maintenanceRows = [
    ['mnt_301', 'prp_1', 'Kitchen tap dripping constantly', 'plumbing', 'medium', 'open', 'Dev Patel', 120, -1, 9, 'Washer needs replacing — part ordered.'],
    ['mnt_302', 'prp_4', 'Boiler pressure dropping — no hot water upstairs', 'hvac', 'urgent', 'in_progress', 'Tom Fischer', 480, 0, 7, 'Engineer booked for this afternoon; guest informed.'],
    ['mnt_303', 'prp_2', 'Pool pump making grinding noise', 'appliance', 'high', 'scheduled', 'Dev Patel', 350, -2, 16, 'Pool specialist visiting Thursday morning.'],
    ['mnt_304', 'prp_3', 'Keypad entry lock intermittently failing', 'electrical', 'low', 'open', '', 90, -3, 11, 'Batteries replaced once; consider full lock swap.'],
    ['mnt_305', 'prp_5', 'Washing machine drain blocked', 'appliance', 'medium', 'scheduled', 'Tom Fischer', 180, 0, 8, 'Scheduled before next arrival.'],
    ['mnt_306', 'prp_1', 'Wi-Fi router replaced after guest report', 'electrical', 'medium', 'resolved', 'Dev Patel', 95, -8, 10, 'New mesh router installed and speed tested.'],
    ['mnt_307', 'prp_2', 'Broken sun lounger by the pool', 'other', 'low', 'open', '', 60, -4, 13, 'Guest reported via checkout message.'],
    ['mnt_308', 'prp_6', 'Final safety inspection before listing goes live', 'structural', 'high', 'open', 'Tom Fischer', 250, -1, 14, 'Required before the chalet can accept bookings.'],
    ['mnt_309', 'prp_4', 'Loose balcony rail bracket', 'structural', 'medium', 'resolved', 'Dev Patel', 140, -12, 9, 'Bracket re-anchored and load-tested.'],
  ];

  const maintenance = maintenanceRows.map(
    ([id, propertyId, title, category, priority, status, assignee, estimatedCost, dayOff, hour, notes]) => ({
      id, propertyId, title, category, priority, status, assignee, estimatedCost,
      reportedAt: at(dayOff, hour, 0), notes, createdAt: at(dayOff, hour, 0),
    }),
  );

  const inventoryRows = [
    ['inv_401', 'prp_1', 'Bath towels', 'linens', 16, 'pcs', 12, 14, 'Linen & Co.'],
    ['inv_402', 'prp_1', 'Bed linen sets', 'linens', 8, 'sets', 8, 45, 'Linen & Co.'],
    ['inv_403', 'prp_1', 'Guest toiletries kit', 'toiletries', 20, 'kits', 15, 6.5, 'Bay Essentials'],
    ['inv_404', 'prp_1', 'Coffee capsules', 'kitchen', 40, 'pcs', 60, 0.45, 'Roast Supply'],
    ['inv_405', 'prp_1', 'Dishwasher tablets', 'cleaning', 12, 'pcs', 24, 0.35, 'CleanStock'],
    ['inv_406', null, 'Microfibre cloths', 'cleaning', 30, 'pcs', 20, 2.2, 'CleanStock'],
    ['inv_407', null, 'Multi-surface cleaner', 'cleaning', 6, 'bottles', 8, 5.5, 'CleanStock'],
    ['inv_408', null, 'First-aid kits', 'safety', 4, 'kits', 3, 22, 'SafeStay Supplies'],
    ['inv_409', 'prp_2', 'Pool towels', 'linens', 24, 'pcs', 16, 18, 'Linen & Co.'],
    ['inv_410', 'prp_2', 'BBQ gas canister', 'kitchen', 1, 'pcs', 2, 35, 'Grill House'],
    ['inv_411', 'prp_2', 'Wine glasses', 'kitchen', 24, 'pcs', 18, 3, 'Tabletop Trade'],
    ['inv_412', 'prp_4', 'Hair dryers', 'electronics', 2, 'pcs', 2, 28, 'GuestTech'],
    ['inv_413', 'prp_4', 'Smoke alarm batteries', 'safety', 6, 'pcs', 6, 4, 'SafeStay Supplies'],
    ['inv_414', 'prp_5', 'Welcome basket kits', 'other', 4, 'kits', 6, 18, 'Puglia Local'],
    ['inv_415', 'prp_5', 'Dish towels', 'linens', 10, 'pcs', 8, 4, 'Linen & Co.'],
    ['inv_416', 'prp_3', 'Thermal blankets', 'linens', 4, 'pcs', 4, 32, 'Nordic Home'],
    ['inv_417', 'prp_6', 'Smart lock + spare fobs', 'electronics', 2, 'pcs', 2, 64, 'GuestTech'],
  ];

  const inventory = inventoryRows.map(
    ([id, propertyId, name, category, quantity, unit, parLevel, unitCost, supplier]) => ({
      id, propertyId, name, category, quantity, unit, parLevel, unitCost, supplier,
      updatedAt: ago(60 * 24 * 4),
    }),
  );

  const activity = [
    { id: 'act_901', type: 'cleaning', message: 'Turnover completed at Harbour View Loft', at: ago(45), actor: 'Marina Costa' },
    { id: 'act_902', type: 'booking', message: 'New booking — Daniel Okafor at Casa Marbella (5 nights)', at: ago(72), actor: 'Online booking' },
    { id: 'act_903', type: 'maintenance', message: 'Ticket raised — Boiler pressure dropping at Camden Garden Flat', at: ago(96), actor: 'Alex Morgan' },
    { id: 'act_904', type: 'inventory', message: 'Low stock — Coffee capsules at Harbour View Loft (40 of 60)', at: ago(150), actor: 'System' },
    { id: 'act_905', type: 'cleaning', message: 'Deep clean scheduled at Terracotta House', at: ago(200), actor: 'Marina Costa' },
    { id: 'act_906', type: 'booking', message: 'Booking cancelled — Aisha Rahman at Camden Garden Flat', at: ago(1440), actor: 'Booking channel' },
    { id: 'act_907', type: 'cleaning', message: 'Inspection signed off at Casa Marbella', at: ago(1500), actor: 'Marina Costa' },
    { id: 'act_908', type: 'booking', message: 'Nina Kovač confirmed for Harbour View Loft', at: ago(2100), actor: 'Alex Morgan' },
    { id: 'act_909', type: 'maintenance', message: 'Ticket resolved — Wi-Fi router replaced at Harbour View Loft', at: ago(2880), actor: 'Dev Patel' },
    { id: 'act_910', type: 'maintenance', message: 'Ticket scheduled — Pool pump service at Casa Marbella', at: ago(3300), actor: 'Dev Patel' },
    { id: 'act_911', type: 'property', message: 'Property added — Alpine Crest Chalet (setup)', at: ago(4320), actor: 'Alex Morgan' },
  ];

  const settings = {
    orgName: 'StayPilot Demo Portfolio',
    contactEmail: 'ops@staypilot.io',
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

  return {
    version: 1,
    seededAt: now,
    users, staff, properties, bookings, cleaning, maintenance, inventory, activity, settings,
    cleanTeams: defaultCleanTeams(),
    sessions: [],
  };
}

/* ------------------------------------------------------------------ */

function load() {
  try {
    if (!fs.existsSync(DATA_FILE)) return null;
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.users)) return null;
    if (!Array.isArray(parsed.sessions)) parsed.sessions = [];
    return parsed;
  } catch (err) {
    console.warn('[staypilot] could not read data file, starting fresh:', err.message);
    return null;
  }
}

let db = load();
let seededNow = false;
let canPersist = true;

if (!db) {
  db = seed();
  seededNow = true;
  persist();
}

/* StayPilot Clean™ migration: teams, checklists, turnover windows and auto turnovers. */
function migrateClean() {
  if (!Array.isArray(db.cleanTeams) || db.cleanTeams.length === 0) db.cleanTeams = defaultCleanTeams();
  const staffNames = new Set((db.staff || []).map((s) => s.name));
  for (const [name, role] of [['Sofia Almeida', 'Cleaning lead'], ['Rui Santos', 'Housekeeper']]) {
    if (!staffNames.has(name)) db.staff.push({ id: newId('stf'), name, role });
  }
  if (!db.settings) db.settings = {};
  if (!db.settings.operations) db.settings.operations = {};
  if (db.settings.operations.defaultTurnoverHours === undefined) db.settings.operations.defaultTurnoverHours = 3;
  if (!Array.isArray(db.cleaning)) db.cleaning = [];

  for (const task of db.cleaning) {
    if (task.type === 'turnover' && task.bookingId) {
      const b = db.bookings.find((x) => x.id === task.bookingId);
      if (b) task.scheduledFor = atLocal(b.checkOut, CHECKOUT_HOUR, 0);
    }
    attachCleanToTask(db, task);
  }

  ensureTurnoverTasks(db, { seedMode: seededNow });

  if (seededNow) {
    const awaiting = db.cleaning.find((t) => t.id === 'cln_202' && t.clean && t.status !== 'done');
    if (awaiting) {
      const stamp = new Date(Date.now() - 45 * 60_000).toISOString();
      for (const item of awaiting.clean.checklist) {
        item.done = true;
        item.doneAt = stamp;
        item.doneBy = 'Marina Costa';
      }
      awaiting.status = 'in_progress';
      awaiting.clean.readiness = 'awaiting_inspection';
    }
    const partial = db.cleaning.find((t) => t.id === 'cln_204' && t.clean && t.status !== 'done');
    if (partial) {
      const stamp = new Date(Date.now() - 30 * 60_000).toISOString();
      const target = Math.max(1, Math.floor(partial.clean.checklist.length * 0.4));
      partial.clean.checklist.slice(0, target).forEach((item) => {
        item.done = true;
        item.doneAt = stamp;
        item.doneBy = 'Marina Costa';
      });
      partial.status = 'in_progress';
      partial.clean.readiness = 'not_ready';
    }
  }

  refreshTurnoverWindows(db);
  db.cleanMigrated = 1;
}

if (db.cleanMigrated !== 1) {
  migrateClean();
  persist();
}

function persist() {
  if (!canPersist) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(db));
  } catch (err) {
    canPersist = false;
    console.warn('[staypilot] persistence disabled (read-only data directory):', err.message);
  }
}

export function getDb() {
  return db;
}

export function save() {
  persist();
}

export function resetForTests() {
  db = seed();
  seededNow = true;
  migrateClean();
  persist();
}

export { seededNow };
