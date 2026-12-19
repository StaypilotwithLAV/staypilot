import crypto from 'node:crypto';

/*
 * StayPilot Clean™ — cleaning & quality-control engine.
 * Pure data/logic module (no imports from store.js to avoid cycles).
 */

export const CHECKOUT_HOUR = 10;
export const CHECK_IN_HOUR = 15;
export const TURNOVER_HORIZON_DAYS = 14;
export const ARRIVAL_RISK_HOURS = 48;

export const READINESS = {
  not_ready: 'Not ready',
  awaiting_inspection: 'Awaiting inspection',
  guest_ready: 'Guest ready',
};

export const ZONES = [
  { id: 'kitchen', code: 'kit', label: 'Kitchen' },
  { id: 'bathrooms', code: 'bth', label: 'Bathrooms' },
  { id: 'bedrooms', code: 'bed', label: 'Bedrooms' },
  { id: 'living', code: 'liv', label: 'Living areas' },
  { id: 'hallway', code: 'hal', label: 'Hallways & stairs' },
  { id: 'outdoor', code: 'out', label: 'Outdoor areas' },
];

const OUTDOOR_TYPES = new Set(['villa', 'house', 'chalet']);

export function outdoorApplicable(property) {
  if (!property) return false;
  if (typeof property.hasOutdoor === 'boolean') return property.hasOutdoor;
  return OUTDOOR_TYPES.has(String(property.type || '').toLowerCase());
}

export const CHECKLIST_TEMPLATE = [
  /* Kitchen */
  {
    zone: 'kitchen',
    label: 'Countertops',
    instruction:
      'Clear countertops completely, spray with food-safe sanitiser and wipe edges, corners and the area behind appliances until streak-free.',
  },
  {
    zone: 'kitchen',
    label: 'Stools & chairs',
    instruction:
      'Wipe all kitchen stools and chairs — seats, backs and legs — removing spills, crumbs and fingerprints; check under seat pads.',
  },
  {
    zone: 'kitchen',
    label: 'Sink & taps',
    instruction:
      'Descale the sink, scrub taps, drain and overflow, dry with a microfibre cloth and polish the chrome.',
  },
  {
    zone: 'kitchen',
    label: 'Appliances',
    instruction:
      'Clean hob, oven interior and door, microwave inside and out, extractor hood, fridge shelves, dishwasher filter, kettle and toaster.',
  },
  {
    zone: 'kitchen',
    label: 'Furniture & cabinetry',
    instruction:
      'Wipe cabinet fronts, handles, drawer pulls and any open shelving; check inside cupboards and fridge for leftover food.',
  },
  {
    zone: 'kitchen',
    label: 'High-touch surfaces',
    instruction:
      'Disinfect door handles, light switches, plug sockets, bin lid, fridge handles, oven knobs and drawer pulls.',
  },
  {
    zone: 'kitchen',
    label: 'Floors & corners',
    instruction:
      'Sweep and mop kitchen floors including under stools, corners, skirting boards and behind bins — mop grout lines too.',
  },
  {
    zone: 'kitchen',
    label: 'Bins & restock',
    instruction:
      'Empty the bin, fit a fresh liner and restock dish soap, dishwasher tablets, sponges, cloths and tea/coffee supplies.',
  },
  {
    zone: 'kitchen',
    label: 'Inventory & breakages',
    instruction:
      'Count glassware, cutlery and crockery against the inventory list; report missing or damaged items with a photo.',
  },

  /* Bathrooms */
  {
    zone: 'bathrooms',
    label: 'Toilet & bidet',
    instruction:
      'Clean and disinfect the toilet inside and out — bowl, rim, seat, lid, hinges and base — leaving it streak-free.',
  },
  {
    zone: 'bathrooms',
    label: 'Sink & vanity',
    instruction:
      'Remove limescale, polish taps, clear and wipe the vanity surface and mirror-free areas; check the plughole for hair.',
  },
  {
    zone: 'bathrooms',
    label: 'Shower & bath',
    instruction:
      'Descale showerhead and glass screens, scrub the bath, lift hair from the drain and squeegee surfaces dry.',
  },
  {
    zone: 'bathrooms',
    label: 'Mirrors',
    instruction:
      'Clean all bathroom mirrors and mirrored cabinets streak-free, including frames, shelves and edges.',
  },
  {
    zone: 'bathrooms',
    label: 'High-touch surfaces',
    instruction:
      'Disinfect light switches, door handles, towel rails, flush plate, taps, soap pumps and hairdryer handles.',
  },
  {
    zone: 'bathrooms',
    label: 'Towels & linens',
    instruction:
      'Replace used towels with fresh folded sets per guest count, swap bath mats and washcloths for fresh ones.',
  },
  {
    zone: 'bathrooms',
    label: 'Floors & corners',
    instruction:
      'Mop bathroom floors, grout lines, corners behind the toilet, skirting boards and under the vanity.',
  },
  {
    zone: 'bathrooms',
    label: 'Toiletries restock',
    instruction:
      'Restock toilet paper (with two spare rolls), mini toiletries, hand soap and a fresh bin liner.',
  },
  {
    zone: 'bathrooms',
    label: 'Report damage',
    instruction:
      'Check grout, silicone seals and under-sink plumbing for leaks; report any issue with a photo.',
  },

  /* Bedrooms */
  {
    zone: 'bedrooms',
    label: 'Bedding & beds',
    instruction:
      'Strip and remake every bed with a fresh linen set, pillowcases and duvet cover; smooth wrinkles and tuck corners neatly.',
  },
  {
    zone: 'bedrooms',
    label: 'Under-bed & headboard',
    instruction:
      'Check under beds, behind headboards and between mattress and frame; vacuum hidden dust and remove forgotten items.',
  },
  {
    zone: 'bedrooms',
    label: 'Furniture & mirrors',
    instruction:
      'Dust and wipe bedside tables, wardrobe fronts, dresser tops, mirrors and lamp bases; remove fingerprints.',
  },
  {
    zone: 'bedrooms',
    label: 'High-touch surfaces',
    instruction:
      'Disinfect light switches, door handles, lamp switches, remote controls, wardrobe pulls and hangers.',
  },
  {
    zone: 'bedrooms',
    label: 'Wardrobe & storage',
    instruction:
      'Wipe wardrobe shelves and drawers, check for left-behind guest items and fold an extra blanket in the cupboard.',
  },
  {
    zone: 'bedrooms',
    label: 'Floors & corners',
    instruction:
      'Vacuum and mop bedroom floors including under the bed, corners, edges and skirting boards.',
  },
  {
    zone: 'bedrooms',
    label: 'Curtains & blinds',
    instruction:
      'Dust blinds and windowsills, check curtains hang evenly and windows are closed and locked.',
  },
  {
    zone: 'bedrooms',
    label: 'Report issues',
    instruction:
      'Report stained linen, broken lamps or bed-frame damage with a photo in the app.',
  },

  /* Living areas */
  {
    zone: 'living',
    label: 'Sofas & furniture',
    instruction:
      'Vacuum sofa cushions and under cushions, wipe sofa legs and armrests, dust coffee table, shelves and TV unit.',
  },
  {
    zone: 'living',
    label: 'High-touch surfaces',
    instruction:
      'Disinfect remote controls, light switches, door handles, table tops, lamp pulls and game controllers.',
  },
  {
    zone: 'living',
    label: 'Entertainment & electronics',
    instruction:
      'Dust the TV screen, tidy cables, check remote batteries and wipe speakers and consoles.',
  },
  {
    zone: 'living',
    label: 'Dining table & chairs',
    instruction:
      'Wipe dining table, stools and chair seats, backs and legs; remove crumbs and sticky marks.',
  },
  {
    zone: 'living',
    label: 'Floors, rugs & corners',
    instruction:
      'Vacuum rugs and under furniture, mop hard floors, then check corners, edges and skirting for dust and cobwebs.',
  },
  {
    zone: 'living',
    label: 'Cushions & decor',
    instruction:
      'Plump cushions, fold throws, align decor and dust ornaments and picture frames.',
  },
  {
    zone: 'living',
    label: 'Mirrors & glass',
    instruction:
      'Clean mirrors, glass tables and windowsills streak-free, wiping frames and edges.',
  },
  {
    zone: 'living',
    label: 'Lighting & windows',
    instruction:
      'Check all bulbs work, close and lock windows, and tidy curtains and blinds.',
  },

  /* Hallways & stairs */
  {
    zone: 'hallway',
    label: 'Floors & stairs',
    instruction:
      'Sweep, vacuum and mop steps, landings and hallway floors — including risers, edges and stair corners.',
  },
  {
    zone: 'hallway',
    label: 'Corners & skirting',
    instruction:
      'Wipe skirting boards and corners, and remove cobwebs around ceiling lights and stairwells.',
  },
  {
    zone: 'hallway',
    label: 'High-touch surfaces',
    instruction:
      'Disinfect banister rails, handrails, light switches, door handles and the intercom or entry phone.',
  },
  {
    zone: 'hallway',
    label: 'Doors & mirrors',
    instruction:
      'Wipe doors, frames and hallway mirrors streak-free, including glass panels and edges.',
  },
  {
    zone: 'hallway',
    label: 'Clutter & shoes',
    instruction:
      'Tidy shoes and umbrellas, clear any guest belongings left behind and straighten the entry mat.',
  },
  {
    zone: 'hallway',
    label: 'Lighting & entry',
    instruction:
      'Test hallway bulbs and night-lights, vacuum the doormat and return keys or fobs to the lockbox.',
  },

  /* Outdoor areas */
  {
    zone: 'outdoor',
    label: 'Patio & terrace floors',
    instruction:
      'Sweep and wash terrace, balcony or patio floors — including corners, drains and leaf build-up.',
  },
  {
    zone: 'outdoor',
    label: 'Outdoor furniture',
    instruction:
      'Wipe outdoor tables and chairs, check sun loungers and clean stained cushions.',
  },
  {
    zone: 'outdoor',
    label: 'Pool & surrounds',
    instruction:
      'Skim the pool where applicable, check water level and gate lock, and tidy pool toys and towels.',
  },
  {
    zone: 'outdoor',
    label: 'BBQ & outdoor kitchen',
    instruction:
      'Clean BBQ grill grates, wipe side tables and check gas canister levels.',
  },
  {
    zone: 'outdoor',
    label: 'Garden, paths & corners',
    instruction:
      'Sweep paths, pick up leaves and litter, remove cobwebs from pergolas, eaves and corners, and return bins.',
  },
  {
    zone: 'outdoor',
    label: 'Outdoor lights & safety',
    instruction:
      'Test outdoor lights, check railings and gates are secure and remove any glass hazards.',
  },
];

function rid(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

const pad = (n) => String(n).padStart(2, '0');

export function localDateStr(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function atLocal(dateStr, hour, minute = 0) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

export function buildChecklist(property) {
  const includeOutdoor = outdoorApplicable(property);
  const items = [];
  for (const item of CHECKLIST_TEMPLATE) {
    if (item.zone === 'outdoor' && !includeOutdoor) continue;
    const zone = ZONES.find((z) => z.id === item.zone);
    const index = items.filter((i) => i.zone === item.zone).length + 1;
    items.push({
      id: `${zone.code}-${pad(index)}`,
      zone: item.zone,
      zoneLabel: zone.label,
      label: item.label,
      instruction: item.instruction,
      done: false,
      doneAt: null,
      doneBy: null,
      photos: [],
    });
  }
  return items;
}

/**
 * Turnover window for a property on a checkout date:
 * checkout is at 10:00, next check-in at 15:00 (when an arrival exists),
 * due no later than checkout + defaultTurnoverHours.
 */
export function computeTurnoverWindow(db, propertyId, dateStr, settings) {
  const date = String(dateStr).slice(0, 10);
  const hours = Number(settings?.operations?.defaultTurnoverHours) || 3;
  const checkoutAt = atLocal(date, CHECKOUT_HOUR, 0);
  const nextBooking = (db.bookings || [])
    .filter(
      (b) =>
        b &&
        b.propertyId === propertyId &&
        b.status !== 'cancelled' &&
        (b.status === 'confirmed' || b.status === 'pending' || b.status === 'checked_in') &&
        b.checkIn >= date,
    )
    .sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)))[0];
  const nextCheckInAt = nextBooking ? atLocal(nextBooking.checkIn, CHECK_IN_HOUR, 0) : null;
  const fallbackDue = new Date(Date.parse(checkoutAt) + hours * 3600_000).toISOString();
  let dueAt = fallbackDue;
  if (nextCheckInAt && Date.parse(nextCheckInAt) < Date.parse(fallbackDue)) dueAt = nextCheckInAt;
  const morningOfArrival = nextBooking ? atLocal(nextBooking.checkIn, CHECKOUT_HOUR, 0) : null;
  // Same-day turnarounds are capped at 20:00 so the property must be ready that day.
  const sameDayCap = atLocal(date, 20, 0);
  if (!nextCheckInAt || Date.parse(nextCheckInAt) > Date.parse(sameDayCap) + 24 * 3600_000) {
    // next arrival is a different day: deadline stays the same-day fallback (or next arrival if sooner)
    if (!nextCheckInAt) dueAt = fallbackDue;
  }
  if (morningOfArrival && Date.parse(morningOfArrival) <= Date.parse(sameDayCap) && nextCheckInAt) {
    // arrival is same day as checkout
    dueAt = Date.parse(nextCheckInAt) < Date.parse(sameDayCap) ? nextCheckInAt : dueAt;
  }
  return { checkoutAt, nextCheckInAt, dueAt };
}

export function createInspection() {
  return { status: 'pending', inspectedBy: null, inspectedAt: null, notes: '' };
}

export function createCleanState(property, window, _settings) {
  return {
    readiness: 'not_ready',
    templateVersion: 1,
    checkoutAt: window.checkoutAt || null,
    nextCheckInAt: window.nextCheckInAt || null,
    dueAt: window.dueAt || null,
    checklist: buildChecklist(property),
    inspection: createInspection(),
  };
}

export function computeProgress(items) {
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  const done = list.filter((i) => i.done).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const zones = ZONES.map((zone) => {
    const zoneItems = list.filter((i) => i.zone === zone.id);
    if (zoneItems.length === 0) return null;
    return {
      id: zone.id,
      label: zone.label,
      total: zoneItems.length,
      done: zoneItems.filter((i) => i.done).length,
    };
  }).filter(Boolean);
  return { done, total, pct, zones };
}

export function summarizeClean(clean) {
  if (!clean) return null;
  const progress = computeProgress(clean.checklist);
  return {
    readiness: clean.readiness || 'not_ready',
    templateVersion: clean.templateVersion || 1,
    checkoutAt: clean.checkoutAt || null,
    nextCheckInAt: clean.nextCheckInAt || null,
    dueAt: clean.dueAt || null,
    progress: { done: progress.done, total: progress.total, pct: progress.pct, zones: progress.zones },
    inspection: clean.inspection || createInspection(),
    photoCount: (clean.checklist || []).reduce((sum, i) => sum + (i.photos?.length || 0), 0),
  };
}

export function fullClean(clean) {
  const summary = summarizeClean(clean);
  return { ...summary, checklist: clean.checklist || [] };
}

/**
 * Attach a StayPilot Clean™ checklist to a task that doesn't have one yet
 * (migration for existing tasks, manual task creation).
 */
export function attachCleanToTask(db, task) {
  const property = (db.properties || []).find((p) => p.id === task.propertyId);
  if (!task.clean || !Array.isArray(task.clean.checklist)) {
    let window;
    if (task.type === 'turnover') {
      window = computeTurnoverWindow(db, task.propertyId, localDateStr(task.scheduledFor), db.settings);
    } else {
      window = { checkoutAt: null, nextCheckInAt: null, dueAt: task.scheduledFor };
    }
    task.clean = createCleanState(property, window, db.settings);
    if (task.status === 'done') {
      const stamp = task.scheduledFor || new Date().toISOString();
      task.clean.checklist.forEach((item) => {
        item.done = true;
        item.doneAt = stamp;
        item.doneBy = task.assignee || 'StayPilot Clean';
      });
      task.clean.inspection = {
        status: 'passed',
        inspectedBy: task.assignee || 'Marina Costa',
        inspectedAt: stamp,
        notes: 'Completed before StayPilot Clean™ checklists were enabled.',
      };
      task.clean.readiness = 'guest_ready';
    }
  } else {
    task.clean.inspection ||= createInspection();
    task.clean.readiness ||= task.status === 'done' ? 'guest_ready' : 'not_ready';
  }
  if (typeof task.teamId !== 'string' && task.teamId !== null) task.teamId = null;
  return task.clean;
}

function markGeneratedPastTurnover(task, db, checkoutAt) {
  const team = (db.cleanTeams || []).find((t) => t.id === task.teamId);
  const cleanerName = team?.members?.[0] || task.assignee || 'Marina Costa';
  const doneAt = new Date(Date.parse(checkoutAt) + 2 * 3600_000).toISOString();
  const inspectedAt = new Date(Date.parse(checkoutAt) + 2.5 * 3600_000).toISOString();
  task.status = 'done';
  task.clean.readiness = 'guest_ready';
  task.clean.checklist.forEach((item) => {
    item.done = true;
    item.doneAt = doneAt;
    item.doneBy = cleanerName;
  });
  task.clean.inspection = {
    status: 'passed',
    inspectedBy: 'Marina Costa',
    inspectedAt,
    notes: 'Turnover and quality inspection signed off.',
  };
}

/**
 * Ensure every eligible guest checkout has a standard turnover cleaning task.
 * Eligible: non-cancelled, non-pending bookings checking out within the horizon
 * or already checked out. One turnover per property per checkout day.
 */
export function ensureTurnoverTasks(db, { seedMode = false, now = new Date() } = {}) {
  if (!Array.isArray(db.cleaning)) db.cleaning = [];
  if (!Array.isArray(db.cleanTeams)) db.cleanTeams = [];
  const today = localDateStr(now.toISOString());
  const nowIso = now.toISOString();
  const horizon = addDays(today, TURNOVER_HORIZON_DAYS);
  const cleaners = (db.staff || []).filter((s) => /clean|housekeep/i.test(String(s.role || ''))).map((s) => s.name);
  const teams = db.cleanTeams || [];
  const created = [];
  let rotate = 0;

  for (const booking of db.bookings || []) {
    if (!booking || !booking.checkOut) continue;
    if (booking.status === 'cancelled' || booking.status === 'pending') continue;
    const checkOut = String(booking.checkOut).slice(0, 10);
    const isPast = checkOut < today || booking.status === 'checked_out';
    if (!isPast && checkOut > horizon) continue;
    const property = (db.properties || []).find((p) => p.id === booking.propertyId);
    if (!property) continue;
    const alreadyLinked = db.cleaning.some((t) => t.type === 'turnover' && t.bookingId === booking.id);
    if (alreadyLinked) continue;
    const sameDayTurnover = db.cleaning.some(
      (t) => t.propertyId === property.id && t.type === 'turnover' && localDateStr(t.scheduledFor) === checkOut,
    );
    if (sameDayTurnover) continue;

    const window = computeTurnoverWindow(db, property.id, checkOut, db.settings);
    const autoAssign = db.settings?.operations?.autoAssignCleaners !== false;
    let assignee = '';
    let teamId = null;
    if (autoAssign) {
      if (Number(property.bedrooms) >= 3 && teams.length > 0) {
        teamId = teams[rotate % teams.length].id;
      } else if (cleaners.length > 0) {
        assignee = cleaners[rotate % cleaners.length];
      }
      rotate += 1;
    }
    const task = {
      id: rid('cln'),
      propertyId: property.id,
      bookingId: booking.id,
      type: 'turnover',
      scheduledFor: window.checkoutAt,
      assignee,
      teamId,
      status: 'todo',
      notes: `Auto-generated turnover for ${booking.guestName}'s checkout — standard StayPilot Clean™ checklist.`,
      createdAt: nowIso,
    };
    task.clean = createCleanState(property, window, db.settings);
    if (seedMode && checkOut < today) markGeneratedPastTurnover(task, db, window.checkoutAt);
    db.cleaning.push(task);
    created.push(task);
  }
  return created;
}

/**
 * Derive property-level readiness + arrival risk from its turnover tasks.
 */
export function propertyReadiness(db, property, now = new Date()) {
  const nowMs = now.getTime();
  const today = localDateStr(now.toISOString());
  const turnovers = (db.cleaning || [])
    .filter((t) => t.propertyId === property.id && t.type === 'turnover' && t.status !== 'cancelled')
    .map((t) => ({ task: t, dueAt: t.clean?.dueAt || t.scheduledFor }))
    .sort((a, b) => String(a.dueAt).localeCompare(String(b.dueAt)));
  const open = turnovers.filter((x) => x.task.status !== 'done');
  const primary = open[0] || null;
  const readiness = primary ? primary.task.clean?.readiness || 'not_ready' : 'guest_ready';
  const overdueCount = open.filter((x) => Date.parse(x.dueAt) < nowMs).length;

  const arrivals = (db.bookings || [])
    .filter(
      (b) =>
        b &&
        b.propertyId === property.id &&
        b.status !== 'cancelled' &&
        b.status !== 'checked_out' &&
        !(b.status === 'checked_in' && b.checkIn < today),
    )
    .map((b) => ({ booking: b, arrivalAt: atLocal(b.checkIn, CHECK_IN_HOUR, 0) }))
    .filter((x) => Date.parse(x.arrivalAt) >= nowMs - 24 * 3600_000)
    .sort((a, b) => String(a.arrivalAt).localeCompare(String(b.arrivalAt)));
  const nextArrival = arrivals[0] || null;
  const nextCheckInAt = nextArrival ? nextArrival.arrivalAt : null;

  const arrivalImminent =
    nextCheckInAt !== null && Date.parse(nextCheckInAt) - nowMs <= ARRIVAL_RISK_HOURS * 3600_000;
  const atRisk = open.length > 0 && readiness !== 'guest_ready' && (arrivalImminent || overdueCount > 0);

  if (overdueCount > 0 && !primary?.task.clean?.overdue) {
    // flag recorded on summary only; task-level overdue is computed by routes
  }

  return {
    ready: readiness,
    readiness,
    atRisk,
    overdueTurnovers: overdueCount,
    openTurnovers: open.length,
    nextCheckInAt,
    nextGuest: nextArrival?.booking?.guestName || null,
    activeTaskId: primary?.task?.id || null,
    activeDueAt: primary?.dueAt || null,
    activeProgress: primary ? summarizeClean(primary.task.clean)?.progress : null,
  };
}
