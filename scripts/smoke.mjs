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

  /* ----------------------------- StayPilot Clean™ ---------------------------- */
  const dayStr = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const cleanTeams = await api('/api/clean-teams');
  check('lists cleaning teams', cleanTeams.status === 200 && Array.isArray(cleanTeams.json?.items) && cleanTeams.json.items.length >= 2);

  const newTeam = await api('/api/clean-teams', {
    method: 'POST',
    body: { name: 'Smoke Turnover Crew', lead: 'Smoke Lead', members: 'Smoke Lead, Smoke Mate' },
  });
  const teamId = newTeam.json?.item?.id;
  check('creates a cleaning team with members', newTeam.status === 201 && !!teamId && Array.isArray(newTeam.json.item.members) && newTeam.json.item.members.includes('Smoke Mate'));

  const autoBooking = await api('/api/bookings', {
    method: 'POST',
    body: { propertyId: propId, guestName: 'Clean Checkout Guest', checkIn: dayStr(3), checkOut: dayStr(5), guests: 2, source: 'direct', status: 'confirmed', totalAmount: 350 },
  });
  const autoBookingId = autoBooking.json?.item?.id;
  check('creates the checkout test booking', autoBooking.status === 201 && !!autoBookingId, `status ${autoBooking.status}`);

  const nextStay = await api('/api/bookings', {
    method: 'POST',
    body: { propertyId: propId, guestName: 'Next Arrival Guest', checkIn: dayStr(6), checkOut: dayStr(8), guests: 2, source: 'direct', status: 'confirmed', totalAmount: 350 },
  });
  const nextBookingId = nextStay.json?.item?.id;

  const checkout = await api(`/api/bookings/${autoBookingId}`, { method: 'PATCH', body: { status: 'checked_out' } });
  check('guest checkout is recorded', checkout.status === 200 && checkout.json?.item?.status === 'checked_out', `status ${checkout.status}`);

  const cleanList = await api('/api/cleaning');
  const autoTask = (cleanList.json?.items || []).find((t) => t.bookingId === autoBookingId && t.type === 'turnover');
  const taskId = autoTask?.id;
  check('every guest checkout generates a standard turnover task', cleanList.status === 200 && !!taskId && autoTask.propertyId === propId && autoTask.clean?.readiness === 'not_ready', `task ${taskId || 'missing'}`);

  if (taskId) {
    const assignedTeam = await api(`/api/cleaning/${taskId}`, { method: 'PATCH', body: { teamId } });
    check('assigns a cleaning team to a turnover task', assignedTeam.status === 200 && assignedTeam.json?.item?.teamName === 'Smoke Turnover Crew' && assignedTeam.json?.item?.teamMembers?.includes('Smoke Mate'), `status ${assignedTeam.status}`);

    const detail = await api(`/api/cleaning/${taskId}`);
    const clean = detail.json?.item?.clean;
    const checklist = clean?.checklist || [];
    check('clean task detail includes a detailed room-by-room checklist', detail.status === 200 && checklist.length >= 25 && checklist.every((i) => typeof i.label === 'string' && typeof i.instruction === 'string'));
    const zones = new Set(checklist.map((i) => i.zone));
    check('checklist covers required room zones', ['kitchen', 'bathrooms', 'bedrooms', 'living', 'hallway'].every((z) => zones.has(z)), `zones: ${[...zones].join(', ')}`);
    check('checklist includes detailed instructions for countertops, mirrors, floors and high-touch surfaces',
      checklist.some((i) => /countertop/i.test(i.label + i.instruction))
      && checklist.some((i) => /mirror/i.test(i.label + i.instruction))
      && checklist.some((i) => /floor/i.test(i.label + i.instruction))
      && checklist.some((i) => /high-touch|light switches|door handles/i.test(i.label + i.instruction)));
    check('turnover window shows checkout and next check-in times', !!clean?.checkoutAt && !!clean?.nextCheckInAt && !!clean?.dueAt, `checkout=${clean?.checkoutAt} next=${clean?.nextCheckInAt}`);

    const firstItem = checklist.find((i) => !i.done);
    const toggled = firstItem
      ? await api(`/api/cleaning/${taskId}/items/${firstItem.id}`, { method: 'POST', body: { done: true } })
      : { status: 0 };
    const toggledItem = toggled.json?.item?.clean?.checklist?.find((i) => i.id === firstItem?.id);
    check('cleaners can complete individual checklist items and progress is tracked', toggled.status === 200 && toggledItem?.done === true && !!toggledItem?.doneAt && !!toggledItem?.doneBy);

    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    let photoId = '';
    let uploadCheck = { status: 0, json: null };
    if (firstItem) {
      const uploadRes = await fetch(`${BASE}/api/cleaning/${taskId}/photos?itemId=${firstItem.id}&caption=Smoke%20evidence`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'image/png' },
        body: pngBytes,
      });
      const uploadJson = await uploadRes.json().catch(() => null);
      uploadCheck = { status: uploadRes.status, json: uploadJson };
      photoId = uploadJson?.item?.id || '';
      const uploadedItem = uploadJson?.clean?.checklist?.find((i) => i.id === firstItem.id);
      check('optional photo evidence uploads against a checklist item', uploadRes.status === 201 && !!photoId && uploadedItem?.photos?.length === 1 && uploadedItem.photos[0]?.id === photoId, `status ${uploadRes.status}`);
    } else {
      check('optional photo evidence uploads against a checklist item', false, 'no checklist item');
    }

    if (photoId) {
      const unauthPhoto = await fetch(`${BASE}/api/clean-photos/${photoId}`);
      const photoRes = await fetch(`${BASE}/api/clean-photos/${photoId}`, { headers: { Cookie: cookie } });
      const photoBuf = Buffer.from(await photoRes.arrayBuffer());
      check('photo evidence is served only to signed-in users', unauthPhoto.status === 401 && photoRes.status === 200 && photoRes.headers.get('content-type') === 'image/png' && photoBuf.length === pngBytes.length, `unauth=${unauthPhoto.status} auth=${photoRes.status}`);

      const delPhoto = await api(`/api/cleaning/${taskId}/photos/${photoId}`, { method: 'DELETE' });
      const itemAfterDelete = delPhoto.json?.clean?.checklist?.find((i) => i.id === firstItem?.id);
      check('photo evidence can be removed', delPhoto.status === 200 && itemAfterDelete?.photos?.length === 0, `status ${delPhoto.status}`);
    }

    const failNoNote = await api(`/api/cleaning/${taskId}/inspection`, { method: 'POST', body: { result: 'fail' } });
    check('failed inspection requires corrective notes', failNoNote.status === 400 && !!failNoNote.json?.fields?.notes, `status ${failNoNote.status}`);

    const failedInspection = await api(`/api/cleaning/${taskId}/inspection`, { method: 'POST', body: { result: 'fail', notes: 'Re-clean the bathroom mirror and floor edges.' } });
    check('failed inspection returns the property to Not ready', failedInspection.status === 200 && failedInspection.json?.item?.clean?.readiness === 'not_ready' && failedInspection.json?.item?.clean?.inspection?.status === 'failed', `status ${failedInspection.status}`);

    for (const item of checklist) {
      if (item.id === firstItem?.id || item.done) continue;
      await api(`/api/cleaning/${taskId}/items/${item.id}`, { method: 'POST', body: { done: true } });
    }
    const afterChecklist = await api(`/api/cleaning/${taskId}`);
    const completedClean = afterChecklist.json?.item?.clean;
    check('completing the full checklist moves readiness to Awaiting inspection', afterChecklist.status === 200 && completedClean?.readiness === 'awaiting_inspection' && completedClean.checklist.every((i) => i.done), `readiness=${completedClean?.readiness}`);

    const passedInspection = await api(`/api/cleaning/${taskId}/inspection`, { method: 'POST', body: { result: 'pass', notes: 'Smoke inspection passed.' } });
    check('final quality inspection marks the property Guest ready', passedInspection.status === 200 && passedInspection.json?.item?.clean?.readiness === 'guest_ready' && passedInspection.json?.item?.clean?.inspection?.status === 'passed' && passedInspection.json?.item?.status === 'done', `status ${passedInspection.status}`);

    const otherTasksBefore = await api('/api/cleaning');
    const otherOpen = (otherTasksBefore.json?.items || []).filter((t) => t.propertyId === propId && t.id !== taskId);
    const propsBlocked = await api('/api/properties');
    const blockedProp = (propsBlocked.json?.items || []).find((p) => p.id === propId);
    check('property stays Not ready while another turnover is still open', otherOpen.length > 0 && blockedProp?.readiness?.readiness === 'not_ready' && blockedProp.readiness.openTurnovers >= 1, `open=${blockedProp?.readiness?.openTurnovers}`);
    for (const t of otherOpen) await api(`/api/cleaning/${t.id}`, { method: 'DELETE' });
    const propsReady = await api('/api/properties');
    const readyProp = (propsReady.json?.items || []).find((p) => p.id === propId);
    check('property readiness reflects Guest ready after inspection', propsReady.status === 200 && readyProp?.readiness?.readiness === 'guest_ready' && readyProp.readiness.openTurnovers === 0, `readiness=${readyProp?.readiness?.readiness}`);

    const lockedToggle = await api(`/api/cleaning/${taskId}/items/${checklist[0].id}`, { method: 'POST', body: { done: false } });
    check('guest ready tasks are locked until reopened', lockedToggle.status === 409, `status ${lockedToggle.status}`);

    const reopened = await api(`/api/cleaning/${taskId}`, { method: 'PATCH', body: { status: 'todo' } });
    check('reopening a task clears inspection and returns it to work', reopened.status === 200 && reopened.json?.item?.status === 'todo' && reopened.json?.item?.clean?.inspection?.status === 'pending', `status ${reopened.status}`);
  }

  const cleanupTasks = await api('/api/cleaning');
  for (const t of (cleanupTasks.json?.items || []).filter((item) => item.propertyId === propId)) {
    await api(`/api/cleaning/${t.id}`, { method: 'DELETE' });
  }
  if (nextBookingId) await api(`/api/bookings/${nextBookingId}`, { method: 'DELETE' });
  if (autoBookingId) await api(`/api/bookings/${autoBookingId}`, { method: 'DELETE' });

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
