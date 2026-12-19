import crypto from 'node:crypto';

/*
 * StayPilot Clean™ — cleaning & quality-control engine.
 * Pure data/logic module: no imports from store.js (store imports this).
 */

export const CHECKOUT_HOUR = 10;
export const CHECK_IN_HOUR = 15;
export const TURNOVER_HORIZON_DAYS = 14;
export const PAST_TURNOVER_DAYS = 30;
export const ARRIVAL_RISK_HOURS = 48;
export const TEMPLATE_VERSION = 1;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS_PER_TASK = 24;

export const READINESS = {
  not_ready: 'Not ready',
  awaiting_inspection: 'Awaiting inspection',
  guest_ready: 'Guest ready',
};

const rid = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
const pad = (n) => String(n).padStart(2, '0');

/* ----------------------------- checklist ----------------------------- */

const KITCHEN_ITEMS = [
  ['Clear and wipe countertops, including the back edge and under any counter appliances', 'Remove crumbs and sticky residue, then sanitise with food-safe cleaner and dry streak-free.'],
  ['Degrease the hob, backsplash and behind the kettle', 'Use degreaser on tiles and splash areas; remove baked-on rings from hot plates.'],
  ['Clean inside the microwave and wipe the door and control panel', 'Remove crumbs and splashes, degrease the turntable tray and inside walls.'],
  ['Wipe appliance fronts, handles and controls (oven, fridge, dishwasher)', 'Stainless steel wipe with the grain; pay attention to fingerprints and sticky handles.'],
  ['Clean inside the fridge, discard leftover food and wipe shelves and drawers', 'Remove anything left by guests and check behind jars for spills.'],
  ['Clean the sink, taps and draining board, then polish the tap', 'Descale the tap base and remove water spots from the draining area.'],
  ['Wipe bar stools and chairs — seats, backs and legs, including under the seats', 'Remove crumbs and sticky marks from every contact surface.'],
  ['Empty the dishwasher / clean the filter and leave dishes stored away', 'Run or hand-clean any dishes guests left and put clean ones away.'],
  ['Restock coffee, tea, sugar, salt, pepper and welcome supplies', 'Check the inventory list for missing staples and top up to par level.'],
  ['Take out kitchen bins and replace liners; wipe the bin lid and inside', 'Rinse the bin if there is any smell, then fit a fresh liner.'],
  ['Mop the kitchen floor, including corners, skirting edges and under stools', 'Sweep first, then mop with a fresh head so floors are not greasy.'],
];

const BATHROOM_ITEMS = [
  ['Deep-clean the toilet — bowl, under the rim and the whole seat and base', 'Use non-scratch cleaner, descale under the rim and sanitise the seat, sides and floor around the base.'],
  ['Clean and descale the shower screen, tray and grout', 'Remove limescale from glass and tray edges; scrub visible grout and dry the screen.'],
  ['Clean the bathtub or shower walls, taps and showerhead', 'Descale taps and showerhead; wipe in the direction of the tile glaze.'],
  ['Wash and sanitise the sink, tap and countertop', 'Wipe the counter, soap dish and any toiletry residue.'],
  ['Clean the mirror and any glass surfaces until streak-free', 'Use glass cleaner and a dry cloth; check edges and corners.'],
  ['Wipe cabinet fronts, drawers, shelves and under the sink', 'Remove fingerprints, hair and dusty residue from every shelf edge.'],
  ['Clean high-touch surfaces — light switches, door handles, locks, rails', 'Sanitise all contact points, including the toilet flush and bidet tap.'],
  ['Dust and clean the extractor vent and ceiling corners', 'Remove dust from vent slats and any cobwebs in high corners.'],
  ['Scrub the bathroom floor including corners and behind the toilet', 'Use disinfectant, paying attention to grout lines and the toilet base.'],
  ['Restock toilet paper, towels, toiletries and replace bath mats with fresh ones', 'Fold towels neatly; place fresh mats and a full set of amenities.'],
];

const BEDROOM_ITEMS = [
  ['Strip used bed linen and place it in the laundry bag', 'Check every bed and strip duvet covers, pillowcases and sheets.'],
  ['Inspect the mattress and mattress protector; spot-clean as needed', 'Report any stains or damage you cannot remove in the task notes.'],
  ['Make the bed with fresh linen and crisp pillowcases', 'Rotate the mattress when practical and tuck corners neatly.'],
  ['Wipe and sanitise bedside tables, lamps and light switches', 'Dust lamps, remove sticky rings and sanitise switches.'],
  ['Dust headboard, skirting boards, wall sockets and corners', 'Include high corners and the space behind the bedside tables.'],
  ['Clean any mirrors and glass surfaces until streak-free', 'Check both sides of full-length and dressing mirrors.'],
  ['Check wardrobe, drawers and under the bed for guest items', 'Place anything forgotten by guests on the lost-property shelf and note it.'],
  ['Vacuum carpet edges and mop hard floors, including under the bed', 'Sweep or vacuum first; include corners and the area under the bed.'],
];

const LIVING_ITEMS = [
  ['Dust and wipe all furniture — tables, TV unit, shelves and chairs', 'Do not forget shelf tops, lamp bases and remote controls.'],
  ['Vacuum and plump sofa cushions; check under and between the seats', 'Remove crumbs and coins, vacuum under cushions and tidy throws.'],
  ['Clean the TV screen, remotes and high-touch electronics', 'Use a dry microfibre cloth on screens and sanitise remotes.'],
  ['Wipe high-touch surfaces — door handles, switches and light pulls', 'Sanitise every switch and handle in the room.'],
  ['Clean mirrors and glass surfaces until streak-free', 'Remove fingerprints and dust from frames as well.'],
  ['Dust skirting boards, corners and ceiling cobwebs', 'Use a high duster around ceiling corners and light fittings.'],
  ['Vacuum rugs and carpets, then mop any hard flooring including corners', 'Move light furniture enough to reach edges and under the coffee table.'],
  ['Empty bins and tidy cables, magazines and welcome materials', 'Return welcome booklets and guides to their stand and replace bin liners.'],
];

const HALLWAY_ITEMS = [
  ['Dust and clean the stairs, banister and railings', 'Wipe every handrail and dust the stair corners and spindles.'],
  ['Wipe high-touch surfaces — entry door, handles, locks, switches', 'Sanitise door plates, keys and entry keypad or lock body.'],
  ['Clean hallway mirrors, pictures and glass surfaces', 'Check frames and glass for fingerprints.'],
  ['Vacuum and mop the hallway and stair floors including corners', 'Work from the top of the stairs down and finish at the entrance mat.'],
];

const OUTDOOR_ITEMS = [
  ['Sweep the terrace, patio and entry path, including corners', 'Clear leaves, sand and cobwebs from the door threshold.'],
  ['Wipe and sanitise outdoor tables, chairs and loungers', 'Remove sticky marks and dust from seats, arms and undersides.'],
  ['Tidy the pool area, skimming surface debris and stacking loungers', 'Only where a pool exists; report water-quality issues to maintenance.'],
  ['Clean the BBQ or outdoor kitchen surfaces and utensils', 'Degrease grills and wipe prep surfaces; restock gas only if listed in inventory.'],
  ['Wipe outdoor cushions, doormats and outdoor light fixtures', 'Rotate or shake mats, dust fixtures and remove cobwebs.'],
  ['Empty outdoor bins, ashtrays and check for cigarette ends', 'Fit fresh liners and sweep the surrounding ground.'],
  ['Clean glass doors and balcony railings facing guest areas', 'Wipe fingerprints and streaks from handles and glass.'],
];

const OUTDOOR_TYPES = new Set(['villa', 'house', 'chalet']);

const ZONES = [
  { id: 'kitchen', label: 'Kitchen', items: KITCHEN_ITEMS },
  { id: 'bathrooms', label: 'Bathrooms', items: BATHROOM_ITEMS },
  { id: 'bedrooms', label: 'Bedrooms', perRoom: BEDROOM_ITEMS },
  { id: 'living', label: 'Living areas', items: LIVING_ITEMS },
  { id: 'hallway', label: 'Hallways and stairs', items: HALLWAY_ITEMS },
  { id: 'outdoor', label: 'Outdoor areas', items: OUTDOOR_ITEMS, outdoorOnly: true },
];

function makeItems(zoneId, zoneLabel, pairs, idPrefix) {
  return pairs.map(([label, instruction], idx) => ({
    id: `${idPrefix}-${pad(idx + 1)}`,
    zone: zoneId,
    zoneLabel,
    label,
    instruction,
    done: false,
    doneAt: null,
    doneBy: '',
    photos: [],
  }));
}

/** Build the room-by-room checklist for a property. Deterministic item IDs. */
export function buildChecklist(property) {
  const p = property || {};
  const rooms = Math.max(1, Math.min(4, Number(p.bedrooms) || 1));
  const bathrooms = Math.max(1, Math.min(4, Math.ceil(Number(p.bathrooms) || 1)));
  const items = [];

  for (const zone of ZONES) {
    if (zone.outdoorOnly && !OUTDOOR_TYPES.has(p.type)) continue;
    if (zone.id === 'bedrooms') {
      for (let r = 1; r <= rooms; r += 1) {
        const roomLabel = rooms === 1 ? 'Bedroom' : `Bedroom ${r}`;
        items.push(...makeItems('bedrooms', roomLabel, BEDROOM_ITEMS, `bedroom${r}`));
      }
    } else if (zone.id === 'bathrooms') {
      for (let b = 1; b <= Math.min(bathrooms, 3); b += 1) {
        const bathLabel = bathrooms === 1 ? 'Bathroom' : `Bathroom ${b}`;
        items.push(...makeItems('bathrooms', bathLabel, BATHROOM_ITEMS, `bathroom${b}`));
      }
    } else {
      items.push(...makeItems(zone.id, zone.label, zone.items, zone.id));
    }
  }
  return items;
}

export function layoutSummary(property) {
  const p = property || {};
  const rooms = Math.max(1, Math.min(4, Number(p.bedrooms) || 1));
  const baths = Math.max(1, Math.min(3, Math.ceil(Number(p.bathrooms) || 1)));
  const parts = [
    'Kitchen',
    `${rooms} bedroom${rooms === 1 ? '' : 's'}`,
    `${baths} bathroom${baths === 1 ? '' : 's'}`,
    'Living areas',
    'Hallways & stairs',
  ];
  if (OUTDOOR_TYPES.has(p.type)) parts.push('Outdoor areas');
  return parts.join(' · ');
}

/* --------------------------- turnover window --------------------------- */

export function localDateStr(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return localDateStr();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function atLocal(dateStr, hour, minute = 0) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hour, minute, 0, 0);
  return dt.toISOString();
}

function shiftDateStr(dateStr, days) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/**
 * Turnover window for a property date:
 * standard checkout 10:00, next check-in 15:00, due at the earlier of
 * checkout + default turnover hours or the next arrival.
 */
export function computeTurnoverWindow(db, propertyId, dateStr, settings) {
  const date = String(dateStr).slice(0, 10);
  const hours = Number(settings?.operations?.defaultTurnoverHours) || 3;
  const checkoutAt = atLocal(date, CHECKOUT_HOUR, 0);

  const nextBooking = [...(db.bookings || [])]
    .filter((b) => b.propertyId === propertyId && !['cancelled', 'checked_out'].includes(b.status) && b.checkIn >= date)
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0];

  const nextCheckInAt = nextBooking ? atLocal(nextBooking.checkIn, CHECK_IN_HOUR, 0) : null;
  const fallbackDue = new Date(Date.parse(checkoutAt) + hours * 3600_000).toISOString();

  let dueAt = fallbackDue;
  if (nextCheckInAt && Date.parse(nextCheckInAt) < Date.parse(fallbackDue)) dueAt = nextCheckInAt;

  return { checkoutAt, nextCheckInAt, dueAt };
}

/* ----------------------------- clean state ----------------------------- */

function makeInspection(status = 'pending', inspectedBy = null, inspectedAt = null, notes = '') {
  return { status, inspectedBy, inspectedAt, notes };
}

export function computeProgress(clean) {
  const checklist = clean?.checklist || [];
  const total = checklist.length;
  const done = checklist.filter((i) => i.done).length;
  const zoneMap = new Map();
  for (const item of checklist) {
    const key = `${item.zone}|${item.zoneLabel}`;
    if (!zoneMap.has(key)) zoneMap.set(key, { id: item.zone, label: item.zoneLabel, total: 0, done: 0 });
    const z = zoneMap.get(key);
    z.total += 1;
    if (item.done) z.done += 1;
  }
  return {
    done,
    total,
    remaining: total - done,
    pct: total === 0 ? 0 : Math.round((done / total) * 100),
    zones: [...zoneMap.values()],
  };
}

function photoCountOf(clean) {
  const extra = clean?.photos?.length || 0;
  return (clean?.checklist || []).reduce((sum, item) => sum + (item.photos?.length || 0), 0) + extra;
}

function timeValue(clean, key, fallback) {
  if (!clean) return fallback ?? null;
  return clean[key] ?? fallback ?? null;
}

export function summarizeClean(clean) {
  if (!clean) return null;
  return {
    readiness: clean.readiness,
    templateVersion: clean.templateVersion,
    checkoutAt: clean.checkoutAt ?? null,
    nextCheckInAt: clean.nextCheckInAt ?? null,
    dueAt: clean.dueAt ?? null,
    dueSource: clean.dueSource ?? null,
    progress: computeProgress(clean),
    inspection: { ...(clean.inspection || makeInspection()) },
    photoCount: photoCountOf(clean),
  };
}

export function fullClean(clean) {
  if (!clean) return null;
  const base = summarizeClean(clean);
  return {
    ...base,
    checklist: clean.checklist || [],
    photos: clean.photos || [],
  };
}

/**
 * Fill in the checklist, turnover window and readiness for any task.
 * Idempotent: an already-populated clean state is only normalised.
 */
export function attachCleanToTask(db, task) {
  const existing = task.clean;
  const valid = existing && existing.templateVersion === TEMPLATE_VERSION && Array.isArray(existing.checklist);

  if (valid) {
    if (!existing.inspection) existing.inspection = makeInspection();
    if (!Array.isArray(existing.photos)) existing.photos = [];
    for (const item of existing.checklist) {
      if (!Array.isArray(item.photos)) item.photos = [];
      if (typeof item.done !== 'boolean') item.done = false;
    }
    if (task.status === 'done') {
      existing.readiness = 'guest_ready';
      if (existing.inspection.status !== 'passed') {
        existing.inspection = makeInspection('passed', existing.inspection.inspectedBy || task.assignee || 'Alex Morgan', existing.inspection.inspectedAt || new Date().toISOString(), existing.inspection.notes || '');
      }
      const stamp = existing.inspection.inspectedAt || new Date().toISOString();
      for (const item of existing.checklist) {
        if (!item.done) {
          item.done = true;
          item.doneAt = stamp;
          item.doneBy = item.doneBy || existing.inspection.inspectedBy || '';
        }
      }
    } else if (existing.readiness === 'guest_ready') {
      existing.readiness = 'not_ready';
      existing.inspection = makeInspection();
    }
    return task;
  }

  const property = (db.properties || []).find((p) => p.id === task.propertyId) || null;
  const isTurnover = task.type === 'turnover';
  let checkoutAt = null;
  let nextCheckInAt = null;
  let dueAt = task.scheduledFor;
  let dueSource = 'scheduled';

  if (isTurnover) {
    const booking = task.bookingId ? (db.bookings || []).find((b) => b.id === task.bookingId) : null;
    const date = booking ? booking.checkOut : localDateStr(task.scheduledFor);
    const win = computeTurnoverWindow(db, task.propertyId, date, db.settings);
    checkoutAt = win.checkoutAt;
    nextCheckInAt = win.nextCheckInAt;
    dueAt = win.dueAt;
    dueSource = nextCheckInAt && Date.parse(nextCheckInAt) <= Date.parse(dueAt) ? 'check_in' : 'turnover_hours';
  }

  task.clean = {
    templateVersion: TEMPLATE_VERSION,
    readiness: 'not_ready',
    checkoutAt,
    nextCheckInAt,
    dueAt,
    dueSource,
    checklist: buildChecklist(property),
    photos: [],
    inspection: makeInspection(),
    generatedAt: new Date().toISOString(),
  };

  if (task.status === 'done') {
    attachCleanToTask(db, task);
  }
  return task;
}

/* ------------------------- auto generation ------------------------- */

export function defaultCleanTeams() {
  return [
    { id: 'tm_1', name: 'Turnover Team A', lead: 'Marina Costa', members: ['Marina Costa', 'Aisha Bello'] },
    { id: 'tm_2', name: 'Turnover Team B', lead: 'Sofia Almeida', members: ['Sofia Almeida', 'Rui Santos'] },
  ];
}

function pickAssignment(db, index) {
  const teams = Array.isArray(db.cleanTeams) ? db.cleanTeams : [];
  const auto = db.settings?.operations?.autoAssignCleaners !== false;
  if (auto && teams.length) {
    const team = teams[index % teams.length];
    return { teamId: team.id, assignee: '' };
  }
  const cleaners = (db.staff || []).filter((s) => /clean|housekeep/i.test(s.role || ''));
  if (auto && cleaners.length) {
    return { teamId: null, assignee: cleaners[index % cleaners.length].name };
  }
  return { teamId: null, assignee: '' };
}

function turnoverNote(db, booking, date) {
  const win = computeTurnoverWindow(db, booking.propertyId, date, db.settings);
  const next = win.nextCheckInAt
    ? `Next check-in ${localDateStr(win.nextCheckInAt)} at ${CHECK_IN_HOUR}:00 — due by ${new Date(win.dueAt).getHours()}:${pad(new Date(win.dueAt).getMinutes())}.`
    : 'No next arrival scheduled yet.';
  return `StayPilot Clean™ turnover after ${booking.guestName} checks out at ${CHECKOUT_HOUR}:00. ${next}`;
}

/**
 * Ensure every non-cancelled guest checkout has a standard turnover task.
 * seedMode: turnovers already in the past are marked completed so fresh
 * portfolios look realistic.
 */
export function ensureTurnoverTasks(db, { seedMode = false, horizonDays = TURNOVER_HORIZON_DAYS, actor = 'Alex Morgan' } = {}) {
  if (!Array.isArray(db.cleaning)) db.cleaning = [];
  const today = localDateStr();
  const from = shiftDateStr(today, -PAST_TURNOVER_DAYS);
  const to = shiftDateStr(today, horizonDays);
  const now = Date.now();
  const created = [];

  const linked = new Set(
    db.cleaning.filter((t) => t.bookingId && t.type === 'turnover').map((t) => `${t.bookingId}|${t.propertyId}`),
  );
  const dayTaken = new Set(
    db.cleaning.filter((t) => t.type === 'turnover').map((t) => `${t.propertyId}|${localDateStr(t.scheduledFor)}`),
  );

  const bookings = [...db.bookings]
    .filter((b) => b.status !== 'cancelled' && b.checkOut >= from && b.checkOut <= to)
    .sort((a, b) => a.checkOut.localeCompare(b.checkOut));

  let index = db.cleaning.filter((t) => t.type === 'turnover').length;

  for (const booking of bookings) {
    const property = db.properties.find((p) => p.id === booking.propertyId);
    if (!property) continue;
    if (linked.has(`${booking.id}|${property.id}`)) continue;
    if (dayTaken.has(`${property.id}|${booking.checkOut}`)) continue;

    const assignment = pickAssignment(db, index);
    index += 1;
    const task = {
      id: rid('cln'),
      propertyId: property.id,
      bookingId: booking.id,
      type: 'turnover',
      scheduledFor: atLocal(booking.checkOut, CHECKOUT_HOUR, 0),
      assignee: assignment.assignee,
      teamId: assignment.teamId,
      status: 'todo',
      notes: turnoverNote(db, booking, booking.checkOut),
      createdAt: new Date().toISOString(),
      autoGenerated: true,
    };
    attachCleanToTask(db, task);

    if (seedMode && Date.parse(task.clean.checkoutAt) < now) {
      const lead = assignment.teamId
        ? (db.cleanTeams || []).find((t) => t.id === assignment.teamId)?.lead || 'Marina Costa'
        : assignment.assignee || 'Marina Costa';
      const stamp = new Date(Math.min(now - 3600_000, Date.parse(task.clean.checkoutAt) + 3600_000)).toISOString();
      task.status = 'done';
      task.clean.readiness = 'guest_ready';
      task.clean.inspection = makeInspection('passed', lead, stamp, 'Standard turnover completed and signed off.');
      for (const item of task.clean.checklist) {
        item.done = true;
        item.doneAt = stamp;
        item.doneBy = lead;
      }
    }

    db.cleaning.push(task);
    linked.add(`${booking.id}|${property.id}`);
    dayTaken.add(`${property.id}|${booking.checkOut}`);
    created.push(task);
  }

  refreshTurnoverWindows(db);
  if (created.length) {
    db.activity.unshift({
      id: rid('act'),
      type: 'cleaning',
      message: `${created.length} turnover task${created.length === 1 ? '' : 's'} generated from guest checkouts`,
      at: new Date().toISOString(),
      actor,
    });
    if (db.activity.length > 80) db.activity.length = 80;
  }
  return created;
}

/** Recompute checkout / next check-in / deadline for every open turnover. */
export function refreshTurnoverWindows(db) {
  for (const task of db.cleaning || []) {
    if (task.type !== 'turnover') continue;
    attachCleanToTask(db, task);
    if (task.status === 'done') continue;
    const booking = task.bookingId ? (db.bookings || []).find((b) => b.id === task.bookingId) : null;
    const date = booking ? booking.checkOut : localDateStr(task.scheduledFor);
    const win = computeTurnoverWindow(db, task.propertyId, date, db.settings);
    task.clean.checkoutAt = win.checkoutAt;
    task.clean.nextCheckInAt = win.nextCheckInAt;
    task.clean.dueAt = win.dueAt;
    task.clean.dueSource = win.nextCheckInAt && Date.parse(win.nextCheckInAt) <= Date.parse(win.dueAt) ? 'check_in' : 'turnover_hours';
  }
  for (const task of db.cleaning || []) {
    if (task.type === 'turnover' && task.clean) continue;
    attachCleanToTask(db, task);
    if (task.clean && task.status !== 'done') task.clean.dueAt = task.scheduledFor;
  }
}

/* ------------------------ inspection & readiness ------------------------ */

export function allItemsDone(clean) {
  return (clean?.checklist || []).every((i) => i.done);
}

export function passInspection(task, actor, notes = '') {
  attachCleanToTask?.length; // no-op guard for linting safety
  const now = new Date().toISOString();
  task.clean.inspection = makeInspection('passed', actor, now, (notes || '').trim());
  for (const item of task.clean.checklist) {
    if (!item.done) {
      item.done = true;
      item.doneAt = now;
      item.doneBy = item.doneBy || actor;
    }
  }
  task.clean.readiness = 'guest_ready';
  task.status = 'done';
}

export function failInspection(task, actor, notes = '') {
  task.clean.inspection = makeInspection('failed', actor, new Date().toISOString(), (notes || '').trim());
  task.clean.readiness = 'not_ready';
  task.status = 'in_progress';
}

export function openForWork(task) {
  const now = new Date().toISOString();
  task.clean.inspection = makeInspection();
  task.clean.readiness = allItemsDone(task.clean) ? 'awaiting_inspection' : 'not_ready';
  if (task.status === 'done') task.status = 'todo';
  if (task.status === 'todo') task.status = 'in_progress';
  return now;
}

/** Recompute readiness after a checklist toggle. Returns true when complete. */
export function syncReadinessFromChecklist(task, actor) {
  const clean = task.clean;
  const done = allItemsDone(clean);
  if (done) {
    if (clean.readiness !== 'guest_ready') clean.readiness = 'awaiting_inspection';
    if (task.status === 'todo') task.status = 'in_progress';
    if (clean.inspection.status === 'passed' && !clean.checklist.every((i) => i.done)) clean.inspection = makeInspection();
  } else {
    if (clean.readiness === 'guest_ready') clean.readiness = 'not_ready';
    else clean.readiness = 'not_ready';
    if (clean.inspection.status === 'passed') clean.inspection = makeInspection();
    if (task.status === 'done') task.status = 'in_progress';
  }
  if (actor && task.status === 'in_progress' && task.assignee) task.clean.lastWorkedBy = actor;
  return done;
}

/* --------------------------- property status --------------------------- */

export function taskOverdue(task, now = Date.now()) {
  if (task.status === 'done') return false;
  const due = task.clean?.dueAt || task.scheduledFor;
  const t = Date.parse(due);
  return !Number.isNaN(t) && t < now;
}

/** Aggregate readiness for a property from its open turnover tasks. */
export function propertyReadiness(db, property) {
  const now = Date.now();
  const today = localDateStr();
  const tasks = (db.cleaning || []).filter(
    (t) => t.propertyId === property.id && t.type === 'turnover' && t.status !== 'done',
  );
  for (const t of tasks) attachCleanToTask(db, t);

  const openTurnovers = tasks.length;
  const overdueTurnovers = tasks.filter((t) => taskOverdue(t, now)).length;

  let readiness = 'guest_ready';
  if (openTurnovers > 0) {
    readiness = tasks.some((t) => t.clean.readiness === 'awaiting_inspection') ? 'awaiting_inspection' : 'not_ready';
  }

  const sortedActive = [...tasks].sort((a, b) => {
    const ad = a.clean?.dueAt || a.scheduledFor;
    const bd = b.clean?.dueAt || b.scheduledFor;
    return ad.localeCompare(bd);
  });
  const active = sortedActive[0] || null;

  const upcoming = (db.bookings || [])
    .filter((b) => b.propertyId === property.id && b.status !== 'cancelled' && b.checkIn >= today)
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0] || null;
  const nextCheckInAt = upcoming ? atLocal(upcoming.checkIn, CHECK_IN_HOUR, 0) : null;
  const arrivalImminent = Boolean(nextCheckInAt && Date.parse(nextCheckInAt) - now <= ARRIVAL_RISK_HOURS * 3600_000);

  const atRisk = readiness !== 'guest_ready' && openTurnovers > 0 && (overdueTurnovers > 0 || arrivalImminent);

  return {
    readiness,
    atRisk,
    overdueTurnovers,
    openTurnovers,
    nextGuest: upcoming ? upcoming.guestName : null,
    nextCheckInAt,
    nextCheckInDate: upcoming ? upcoming.checkIn : null,
    activeTaskId: active ? active.id : null,
    activeDueAt: active ? active.clean?.dueAt || active.scheduledFor : null,
    activeProgress: active ? computeProgress(active.clean) : null,
  };
}

/* ------------------------------- photos ------------------------------- */

export function addPhotoToClean(clean, photo) {
  if (photo.itemId) {
    const item = (clean.checklist || []).find((i) => i.id === photo.itemId);
    if (!item) return null;
    item.photos = item.photos || [];
    item.photos.push(photo);
    return item;
  }
  clean.photos = clean.photos || [];
  clean.photos.push(photo);
  return null;
}

export function removePhotoFromClean(clean, photoId) {
  if (clean.checklist) {
    for (const item of clean.checklist) {
      const idx = (item.photos || []).findIndex((p) => p.id === photoId);
      if (idx >= 0) return item.photos.splice(idx, 1)[0];
    }
  }
  if (Array.isArray(clean.photos)) {
    const idx = clean.photos.findIndex((p) => p.id === photoId);
    if (idx >= 0) return clean.photos.splice(idx, 1)[0];
  }
  return null;
}

export function findPhoto(db, photoId) {
  for (const task of db.cleaning || []) {
    const clean = task.clean;
    if (!clean) continue;
    for (const item of clean.checklist || []) {
      const photo = (item.photos || []).find((p) => p.id === photoId);
      if (photo) return { task, photo, itemId: item.id };
    }
    const photo = (clean.photos || []).find((p) => p.id === photoId);
    if (photo) return { task, photo, itemId: null };
  }
  return null;
}

export function totalPhotos(clean) {
  return photoCountOf(clean);
}

export function validCleanTeam(db, teamId) {
  if (!teamId) return null;
  return (db.cleanTeams || []).find((t) => t.id === teamId) || null;
}
