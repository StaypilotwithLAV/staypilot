import { newId, asIso, asDateOnly } from './util.js';

export const mapProperty = (r) => ({
  id: r.id,
  name: r.name,
  code: r.code,
  type: r.type,
  status: r.status,
  address: r.address,
  city: r.city,
  country: r.country,
  bedrooms: r.bedrooms,
  bathrooms: Number(r.bathrooms),
  maxGuests: r.max_guests,
  nightlyRate: Number(r.nightly_rate),
  notes: r.notes,
  createdAt: asIso(r.created_at),
  updatedAt: asIso(r.updated_at),
});

export const mapBooking = (r) => ({
  id: r.id,
  propertyId: r.property_id,
  propertyName: r.property_name || '',
  guestName: r.guest_name,
  guestEmail: r.guest_email,
  checkIn: asDateOnly(r.check_in),
  checkOut: asDateOnly(r.check_out),
  guests: r.guests,
  source: r.source,
  status: r.status,
  totalAmount: Number(r.total_amount),
  notes: r.notes,
  createdAt: asIso(r.created_at),
});

export const mapCleaning = (r) => ({
  id: r.id,
  propertyId: r.property_id,
  propertyName: r.property_name || '',
  bookingId: r.booking_id || null,
  type: r.type,
  scheduledFor: asIso(r.scheduled_for),
  assignee: r.assignee,
  status: r.status,
  notes: r.notes,
  createdAt: asIso(r.created_at),
});

export const mapMaintenance = (r) => ({
  id: r.id,
  propertyId: r.property_id,
  propertyName: r.property_name || '',
  title: r.title,
  category: r.category,
  priority: r.priority,
  status: r.status,
  assignee: r.assignee,
  estimatedCost: Number(r.estimated_cost),
  reportedAt: asIso(r.reported_at),
  notes: r.notes,
  createdAt: asIso(r.created_at),
});

export const mapInventory = (r) => ({
  id: r.id,
  propertyId: r.property_id || null,
  propertyName: r.property_name || null,
  name: r.name,
  category: r.category,
  quantity: r.quantity,
  unit: r.unit,
  parLevel: r.par_level,
  unitCost: Number(r.unit_cost),
  supplier: r.supplier,
  updatedAt: asIso(r.updated_at),
});

export const mapActivity = (r) => ({
  id: r.id,
  type: r.type,
  message: r.message,
  actor: r.actor,
  at: asIso(r.at),
});

export function fail(res, status, error, fields) {
  const payload = { error };
  if (fields && Object.keys(fields).length) payload.fields = fields;
  return res.status(status).json(payload);
}

export async function findProperty(client, workspaceId, id) {
  const { rows } = await client.query('SELECT * FROM properties WHERE workspace_id = $1 AND id = $2', [workspaceId, id]);
  return rows[0] || null;
}

export async function propertyName(client, workspaceId, id) {
  const p = await findProperty(client, workspaceId, id);
  return p?.name || 'Unknown property';
}

export async function logActivity(client, workspaceId, type, message, actor) {
  await client.query(
    'INSERT INTO activity_entries (id, workspace_id, type, message, actor) VALUES ($1,$2,$3,$4,$5)',
    [newId('act'), workspaceId, type, message, actor || 'System'],
  );
}

export async function dashboardData(client, workspaceId) {
  const [propsRes, bookingsRes, cleaningRes, maintRes, activityRes] = await Promise.all([
    client.query('SELECT * FROM properties WHERE workspace_id = $1 ORDER BY created_at DESC', [workspaceId]),
    client.query(
      `SELECT b.*, p.name AS property_name FROM bookings b
       JOIN properties p ON p.id = b.property_id AND p.workspace_id = b.workspace_id
       WHERE b.workspace_id = $1 ORDER BY b.check_in ASC`,
      [workspaceId],
    ),
    client.query(
      `UPDATE cleaning_tasks SET notes = notes WHERE 1 = 0; SELECT t.*, p.name AS property_name FROM cleaning_tasks t
       JOIN properties p ON p.id = t.property_id AND p.workspace_id = t.workspace_id
       WHERE t.workspace_id = $1 ORDER BY t.scheduled_for ASC`,
      [workspaceId],
    ),
    client.query(
      `SELECT m.*, p.name AS property_name FROM maintenance_tickets m
       JOIN properties p ON p.id = m.property_id AND p.workspace_id = m.workspace_id
       WHERE m.workspace_id = $1`,
      [workspaceId],
    ),
    client.query('SELECT * FROM activity_entries WHERE workspace_id = $1 ORDER BY at DESC LIMIT 8', [workspaceId]),
  ]);

  void cleaningRes;
  const properties = propsRes.rows.map(mapProperty);
  const bookings = bookingsRes.rows.map(mapBooking);
  const cleaning = cleaningRes.rows.map(mapCleaning);
  const maintenance = maintRes.rows.map(mapMaintenance);
  const activity = activityRes.rows.map(mapActivity);

  const today = new Date().toISOString().slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  const shift = (days) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const now = Date.now();
  const month = today.slice(0, 7);
  const weekAhead = shift(7);
  const threeDays = shift(3);

  const notCancelled = bookings.filter((b) => b.status !== 'cancelled');
  const checkIns = notCancelled
    .filter((b) => (b.status === 'confirmed' || b.status === 'pending') && b.checkIn >= today)
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const checkOuts = notCancelled
    .filter((b) => (b.status === 'checked_in' || b.status === 'confirmed') && b.checkOut >= today)
    .sort((a, b) => a.checkOut.localeCompare(b.checkOut) || (a.status === 'checked_in' ? -1 : 1));

  const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3 };
  const cleaningOpen = cleaning
    .filter((t) => t.status !== 'done')
    .sort((a, b) => {
      const aOver = Date.parse(a.scheduledFor) < now ? 0 : 1;
      const bOver = Date.parse(b.scheduledFor) < now ? 0 : 1;
      return aOver - bOver || a.scheduledFor.localeCompare(b.scheduledFor);
    });
  const overdueCleaning = cleaningOpen.filter((t) => Date.parse(t.scheduledFor) < now);
  const maintenanceOpen = maintenance
    .filter((t) => t.status !== 'resolved')
    .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || b.reportedAt.localeCompare(a.reportedAt));
  const monthBookings = notCancelled.filter((b) => b.checkIn.slice(0, 7) === month);

  return {
    stats: {
      properties: properties.length,
      activeProperties: properties.filter((p) => p.status === 'active').length,
      setupProperties: properties.filter((p) => p.status === 'setup').length,
      upcomingCheckIns: checkIns.filter((b) => b.checkIn <= weekAhead).length,
      upcomingCheckOuts: checkOuts.filter((b) => b.checkOut <= threeDays).length,
      openCleaning: cleaningOpen.length,
      overdueCleaning: overdueCleaning.length,
      openMaintenance: maintenanceOpen.length,
      urgentMaintenance: maintenanceOpen.filter((t) => t.priority === 'urgent' || t.priority === 'high').length,
      revenueThisMonth: monthBookings.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0),
      bookingsThisMonth: monthBookings.length,
    },
    checkIns: checkIns.slice(0, 6),
    checkOuts: checkOuts.slice(0, 6),
    cleaningTasks: cleaningOpen.slice(0, 6),
    maintenanceAlerts: maintenanceOpen.slice(0, 5),
    activity,
    generatedAt: new Date().toISOString(),
  };
}

void pad;
