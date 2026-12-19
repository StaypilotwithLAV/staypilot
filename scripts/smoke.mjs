// StayPilot API smoke test.
// Starts the real Express server against a throwaway data directory and
// exercises auth, dashboard aggregates, CRUD and validation end to end.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.SMOKE_PORT) || 3917;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'staypilot-smoke-'));

let cookie = '';
let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(pathname, { method = 'GET', body, useCookie = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (useCookie && cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const raw of setCookies) {
    if (raw.startsWith('sp_session=')) cookie = raw.split(';')[0];
  }
  let json = null;
  const text = await res.text();
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON (SPA html) */ }
  return { status: res.status, json, text };
}

const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitForHealth() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`server exited early (${server.exitCode}): ${serverLog}`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server did not become healthy within 15s: ${serverLog}`);
}

function cleanup() {
  if (server.exitCode === null) server.kill();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

try {
  await waitForHealth();
  console.log(`StayPilot smoke test against ${BASE} (temp data dir)`);

  /* ------------------------------- health/auth ------------------------------ */
  const health = await api('/api/health');
  check('health endpoint responds ok', health.status === 200 && health.json?.ok === true);

  const unauth = await api('/api/dashboard', { useCookie: false });
  check('dashboard rejects unauthenticated request with 401', unauth.status === 401, `got ${unauth.status}`);

  const badLogin = await api('/api/auth/login', {
    method: 'POST', useCookie: false,
    body: { email: 'demo@staypilot.io', password: 'definitely-wrong' },
  });
  check('login rejects wrong password with 401', badLogin.status === 401, `got ${badLogin.status}`);

  const login = await api('/api/auth/login', {
    method: 'POST', useCookie: false,
    body: { email: 'demo@staypilot.io', password: 'staypilot2026' },
  });
  check('demo user signs in and receives a session cookie', login.status === 200 && cookie.startsWith('sp_session=') && login.json?.user?.email === 'demo@staypilot.io', `status ${login.status}`);

  const me = await api('/api/auth/me');
  check('session cookie resolves the signed-in user', me.status === 200 && me.json?.user?.email === 'demo@staypilot.io');

  /* --------------------------------- dashboard ------------------------------- */
  const dash = await api('/api/dashboard');
  const stats = dash.json?.stats;
  check('dashboard aggregates stats', dash.status === 200 && typeof stats?.properties === 'number' && stats.properties >= 5
    && typeof stats?.upcomingCheckIns === 'number' && typeof stats?.upcomingCheckOuts === 'number'
    && typeof stats?.openCleaning === 'number' && typeof stats?.openMaintenance === 'number');
  check('dashboard returns check-ins, cleaning, maintenance and activity lists',
    Array.isArray(dash.json?.checkIns) && Array.isArray(dash.json?.cleaningTasks)
    && Array.isArray(dash.json?.maintenanceAlerts) && Array.isArray(dash.json?.activity) && dash.json.activity.length > 0);

  /* ------------------------------ seed listing ------------------------------- */
  for (const [label, pathname] of [
    ['properties', '/api/properties'], ['bookings', '/api/bookings'], ['cleaning', '/api/cleaning'],
    ['maintenance', '/api/maintenance'], ['inventory', '/api/inventory'], ['team', '/api/team'],
  ]) {
    const r = await api(pathname);
    check(`GET ${pathname} returns seeded ${label}`, r.status === 200 && Array.isArray(r.json?.items) && r.json.items.length > 0, `status ${r.status}`);
  }
  const settingsRes = await api('/api/settings');
  check('GET /api/settings returns workspace settings', settingsRes.status === 200 && typeof settingsRes.json?.settings?.orgName === 'string');

  /* ------------------------------- property CRUD ------------------------------ */
  const props = await api('/api/properties');
  const existingCode = props.json.items[0]?.code ?? 'CASA01';

  const invalidProp = await api('/api/properties', {
    method: 'POST',
    body: { name: '', code: '', type: 'loft', status: 'active', city: 'Lisbon', country: 'Portugal', bedrooms: 2, bathrooms: 1, maxGuests: 4, nightlyRate: 120 },
  });
  check('creating a property with missing fields returns 400 with field errors', invalidProp.status === 400 && !!invalidProp.json?.fields?.name);

  const dupProp = await api('/api/properties', {
    method: 'POST',
    body: { name: 'Duplicate Code Loft', code: existingCode, type: 'loft', status: 'active', city: 'Lisbon', country: 'Portugal', bedrooms: 2, bathrooms: 1, maxGuests: 4, nightlyRate: 120 },
  });
  check('duplicate property code is rejected', dupProp.status === 400 && !!dupProp.json?.fields?.code, `status ${dupProp.status}`);

  const created = await api('/api/properties', {
    method: 'POST',
    body: { name: 'Smoke Test Loft', code: 'SMK1', type: 'loft', status: 'active', city: 'Lisbon', country: 'Portugal', bedrooms: 2, bathrooms: 1, maxGuests: 4, nightlyRate: 150, notes: 'created by smoke test' },
  });
  const propId = created.json?.item?.id;
  check('creates a property (201)', created.status === 201 && !!propId && created.json.item.code === 'SMK1', `status ${created.status}`);

  const patched = await api(`/api/properties/${propId}`, { method: 'PATCH', body: { nightlyRate: 175 } });
  check('patches a property', patched.status === 200 && patched.json?.item?.nightlyRate === 175, `status ${patched.status}`);

  /* ------------------------------- booking rules ------------------------------ */
  const badBooking = await api('/api/bookings', {
    method: 'POST',
    body: { propertyId: propId, guestName: 'Test Guest', checkIn: '2026-12-22', checkOut: '2026-12-20', guests: 2, source: 'direct', status: 'confirmed', totalAmount: 300 },
  });
  check('booking with check-out before check-in is rejected', badBooking.status === 400 && !!badBooking.json?.fields?.checkOut);

  const overCap = await api('/api/bookings', {
    method: 'POST',
    body: { propertyId: propId, guestName: 'Test Guest', checkIn: '2026-12-20', checkOut: '2026-12-22', guests: 99, source: 'direct', status: 'confirmed', totalAmount: 300 },
  });
  check('booking above property capacity is rejected', overCap.status === 400 && !!overCap.json?.fields?.guests);

  const goodBooking = await api('/api/bookings', {
    method: 'POST',
    body: { propertyId: propId, guestName: 'Test Guest', checkIn: '2026-12-20', checkOut: '2026-12-23', guests: 2, source: 'direct', status: 'confirmed', totalAmount: 525 },
  });
  const bookingId = goodBooking.json?.item?.id;
  check('creates a booking for the new property (201)', goodBooking.status === 201 && !!bookingId && goodBooking.json.item.propertyName === 'Smoke Test Loft');

  const cancelled = await api(`/api/bookings/${bookingId}`, { method: 'PATCH', body: { status: 'cancelled' } });
  check('patches a booking status', cancelled.status === 200 && cancelled.json?.item?.status === 'cancelled');

  const dashAfter = await api('/api/dashboard');
  check('activity log records the mutation', Array.isArray(dashAfter.json?.activity) && dashAfter.json.activity.some((a) => String(a.message).includes('Smoke Test Loft')));

  /* -------------------------------- settings --------------------------------- */
  const badSettings = await api('/api/settings', { method: 'PATCH', body: { timezone: 'Mars/Olympus_Mons' } });
  check('settings rejects an unsupported timezone', badSettings.status === 400 && !!badSettings.json?.fields?.timezone, `status ${badSettings.status}`);

  const goodSettings = await api('/api/settings', { method: 'PATCH', body: { orgName: 'StayPilot Smoke Ops', notifications: { weeklyDigest: false } } });
  check('settings persists organisation profile changes', goodSettings.status === 200 && goodSettings.json?.settings?.orgName === 'StayPilot Smoke Ops' && goodSettings.json?.settings?.notifications?.weeklyDigest === false);

  /* --------------------------------- cleanup --------------------------------- */
  const delBooking = await api(`/api/bookings/${bookingId}`, { method: 'DELETE' });
  check('deletes the test booking', delBooking.status === 200 && delBooking.json?.ok === true);

  const delProp = await api(`/api/properties/${propId}`, { method: 'DELETE' });
  check('deletes the test property', delProp.status === 200);

  const propsAfter = await api('/api/properties');
  check('deleted property no longer appears in the list', !propsAfter.json.items.some((p) => p.id === propId));

  /* ------------------------------ SPA + logout ------------------------------- */
  if (fs.existsSync(path.join(process.cwd(), 'dist', 'index.html'))) {
    const spa = await fetch(`${BASE}/bookings`);
    const html = await spa.text();
    check('SPA fallback serves index.html for client routes', spa.status === 200 && html.includes('<div id="root">'), `status ${spa.status}`);
  }

  const logout = await api('/api/auth/logout', { method: 'POST' });
  check('logout succeeds', logout.status === 200);
  cookie = '';
  const afterLogout = await api('/api/team');
  check('API rejects requests after logout', afterLogout.status === 401, `got ${afterLogout.status}`);
} catch (err) {
  failures.push(`unexpected error: ${err?.message || err}`);
  console.error(err);
} finally {
  cleanup();
}

const total = passed + failures.length;
console.log(`\n${passed}/${total} checks passed`);
if (failures.length) {
  console.error('Failures:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
process.exit(0);
