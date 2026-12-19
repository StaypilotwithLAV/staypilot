import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { adminTransaction, adminQuery } from './db.js';
import { newId, defaultSettings, titleCase } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_SEED_FILE = path.join(__dirname, 'demo-seed.json');
export const DEMO_WORKSPACE_ID = 'wsp_demo';

async function uniqueId(client, table, desired, prefix) {
  if (!desired) return newId(prefix);
  const exists = await client.query(`SELECT 1 FROM ${table} WHERE id = $1`, [desired]);
  return exists.rowCount ? newId(prefix) : desired;
}

/**
 * Imports the legacy StayPilot JSON shape into a brand-new workspace.
 * The demo dataset keeps its original seeded ids so existing links/tests stay
 * stable; arbitrary JSON imports remap colliding ids and references.
 */
export async function importLegacyData(client, data, opts = {}) {
  const workspaceId = opts.workspaceId || DEMO_WORKSPACE_ID;
  const workspaceName = opts.workspaceName || data?.settings?.orgName || 'Imported StayPilot Workspace';
  const isDemo = Boolean(opts.isDemo);
  const slug = opts.slug || (isDemo ? 'staypilot-demo' : `workspace-${crypto.randomBytes(6).toString('hex')}`);
  const settings = { ...defaultSettings(data?.settings?.contactEmail || ''), ...(data?.settings || {}) };
  const seedTime = data?.seededAt ? new Date(data.seededAt) : new Date();

  await client.query(
    `INSERT INTO workspaces (id, name, slug, is_demo, settings, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
    [workspaceId, workspaceName, slug, isDemo, JSON.stringify(settings), seedTime],
  );

  const userMap = new Map();
  const users = Array.isArray(data?.users) ? data.users : [];
  for (const u of users) {
    const id = await uniqueId(client, 'users', u.id, 'usr');
    userMap.set(u.id, id);
    const email = String(u.email || '').trim().toLowerCase();
    const passwordHash = u.passwordHash || `legacy$${u.salt || ''}$${u.hash || ''}`;
    const membershipRole = u.role && /owner/i.test(u.role)
      ? 'owner'
      : (opts.adminUserIds?.includes(u.id) ? 'admin' : 'owner');
    const ts = u.createdAt || seedTime;
    await client.query(
      `INSERT INTO users (id, email, name, role, password_hash, email_verified_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [id, email, u.name || 'Imported user', membershipRole, passwordHash, ts, ts],
    );
    await client.query(
      'INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES ($1, $2, $3, $4)',
      [workspaceId, id, membershipRole, ts],
    );
  }

  const staffMap = new Map();
  for (const s of data?.staff || []) {
    const id = await uniqueId(client, 'staff', s.id, 'stf');
    staffMap.set(s.id, id);
    await client.query(
      'INSERT INTO staff (id, workspace_id, name, role, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, workspaceId, s.name || 'Staff', s.role || '', s.createdAt || seedTime],
    );
  }

  const propMap = new Map();
  for (const p of data?.properties || []) {
    const id = await uniqueId(client, 'properties', p.id, 'prp');
    propMap.set(p.id, id);
    await client.query(
      `INSERT INTO properties
        (id, workspace_id, name, code, type, status, address, city, country, bedrooms, bathrooms,
         max_guests, nightly_rate, notes, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [id, workspaceId, p.name || 'Property', p.code || id.slice(-6), p.type || 'apartment', p.status || 'active',
        p.address || '', p.city || '', p.country || '', Number(p.bedrooms ?? 1), Number(p.bathrooms ?? 1),
        Number(p.maxGuests ?? 2), Number(p.nightlyRate ?? 0), p.notes || '', p.createdAt || seedTime, p.updatedAt || p.createdAt || seedTime],
    );
  }

  const bookingMap = new Map();
  for (const b of data?.bookings || []) {
    const id = await uniqueId(client, 'bookings', b.id, 'bkg');
    bookingMap.set(b.id, id);
    const propertyId = propMap.get(b.propertyId);
    if (!propertyId) continue;
    await client.query(
      `INSERT INTO bookings
        (id, workspace_id, property_id, guest_name, guest_email, check_in, check_out, guests,
         source, status, total_amount, notes, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, workspaceId, propertyId, b.guestName || 'Guest', b.guestEmail || '', b.checkIn, b.checkOut,
        Number(b.guests ?? 1), b.source || 'direct', b.status || 'pending', Number(b.totalAmount ?? 0),
        b.notes || '', b.createdAt || seedTime],
    );
  }

  let migrated = { users: 0, staff: 0, properties: 0, bookings: 0, cleaning: 0, maintenance: 0, inventory: 0, activity: 0 };
  for (const c of data?.cleaning || []) {
    const propertyId = propMap.get(c.propertyId);
    if (!propertyId) continue;
    const id = await uniqueId(client, 'cleaning_tasks', c.id, 'cln');
    await client.query(
      `INSERT INTO cleaning_tasks
        (id, workspace_id, property_id, booking_id, type, scheduled_for, assignee, status, notes, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, workspaceId, propertyId, bookingMap.get(c.bookingId) || null, c.type || 'turnover',
        c.scheduledFor || seedTime, c.assignee || '', c.status || 'todo', c.notes || '', c.createdAt || seedTime],
    );
    migrated.cleaning += 1;
  }

  for (const m of data?.maintenance || []) {
    const propertyId = propMap.get(m.propertyId);
    if (!propertyId) continue;
    const id = await uniqueId(client, 'maintenance_tickets', m.id, 'mnt');
    await client.query(
      `INSERT INTO maintenance_tickets
        (id, workspace_id, property_id, title, category, priority, status, assignee,
         estimated_cost, reported_at, notes, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [id, workspaceId, propertyId, m.title || 'Issue', m.category || 'other', m.priority || 'medium',
        m.status || 'open', m.assignee || '', Number(m.estimatedCost ?? 0), m.reportedAt || seedTime,
        m.notes || '', m.createdAt || seedTime],
    );
    migrated.maintenance += 1;
  }

  for (const i of data?.inventory || []) {
    const id = await uniqueId(client, 'inventory_items', i.id, 'inv');
    await client.query(
      `INSERT INTO inventory_items
        (id, workspace_id, property_id, name, category, quantity, unit, par_level, unit_cost, supplier, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, workspaceId, propMap.get(i.propertyId) || null, i.name || 'Item', i.category || 'other',
        Number(i.quantity ?? 0), i.unit || 'pcs', Number(i.parLevel ?? 0), Number(i.unitCost ?? 0),
        i.supplier || '', i.updatedAt || seedTime],
    );
    migrated.inventory += 1;
  }

  for (const a of data?.activity || []) {
    const id = await uniqueId(client, 'activity_entries', a.id, 'act');
    await client.query(
      'INSERT INTO activity_entries (id, workspace_id, type, message, actor, at) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, workspaceId, a.type || 'system', a.message || '', a.actor || '', a.at || seedTime],
    );
    migrated.activity += 1;
  }

  migrated.users = userMap.size;
  migrated.staff = staffMap.size;
  migrated.properties = propMap.size;
  migrated.bookings = bookingMap.size;
  return { workspaceId, migrated };
}

export async function seedDemoWorkspace({ force = false, data = null } = {}) {
  const seedData = data || JSON.parse(await fs.readFile(DEMO_SEED_FILE, 'utf8'));
  return adminTransaction(async (client) => {
    if (force) {
      await client.query('DELETE FROM workspaces WHERE id = $1', [DEMO_WORKSPACE_ID]);
      await client.query("DELETE FROM users WHERE email IN ('demo@staypilot.io', 'ops@staypilot.io')");
    }
    const existing = await client.query('SELECT 1 FROM workspaces WHERE id = $1', [DEMO_WORKSPACE_ID]);
    if (existing.rowCount) return { seeded: false, workspaceId: DEMO_WORKSPACE_ID };
    const result = await importLegacyData(client, seedData, {
      workspaceId: DEMO_WORKSPACE_ID,
      workspaceName: seedData.settings?.orgName || 'StayPilot Demo Portfolio',
      slug: 'staypilot-demo',
      isDemo: true,
    });
    return { seeded: true, ...result };
  });
}

export async function seedAuthRolesForDemo() {
  // Demo accounts are pre-verified so the existing demo login continues to work.
  await adminQuery(
    "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE lower(email) IN ('demo@staypilot.io', 'ops@staypilot.io')",
  );
  const ops = await adminQuery("SELECT id FROM users WHERE lower(email) = 'ops@staypilot.io'");
  if (ops.rowCount) {
    await adminQuery("UPDATE memberships SET role = 'admin' WHERE user_id = $1 AND workspace_id = $2", [ops.rows[0].id, DEMO_WORKSPACE_ID]);
    await adminQuery("UPDATE users SET role = 'admin' WHERE id = $1", [ops.rows[0].id]);
  }
}

export async function verifyDemoCounts() {
  return adminTransaction(async (client) => {
    const tables = ['staff', 'properties', 'bookings', 'cleaning_tasks', 'maintenance_tickets', 'inventory_items', 'activity_entries'];
    const counts = {};
    for (const table of tables) {
      const r = await client.query(`SELECT count(*)::int AS count FROM ${table} WHERE workspace_id = $1`, [DEMO_WORKSPACE_ID]);
      counts[table] = r.rows[0].count;
    }
    return counts;
  });
}
