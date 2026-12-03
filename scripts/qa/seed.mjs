// Seeds the local QA campus through the public and admin HTTP API only. Never run against production.
// Env: QA_API_BASE, QA_CAMPUS_ID, QA_ADMIN_EMAIL, QA_ADMIN_PASSWORD, NODE_EXTRA_CA_CERTS (QA CA).
// Idempotent: records are looked up by name, code or email before creation.
import { setTimeout as wait } from 'node:timers/promises';

const BASE = process.env.QA_API_BASE;
const CAMPUS = process.env.QA_CAMPUS_ID;
const DRIVER_PASSWORD = process.env.QA_SEED_PASSWORD ?? 'QaSeed-Driver1!';
const STUDENT_PASSWORD = process.env.QA_SEED_PASSWORD ?? 'QaSeed-Student1!';
if (!BASE || !CAMPUS || !process.env.QA_ADMIN_EMAIL || !process.env.QA_ADMIN_PASSWORD) {
  console.error('seed: QA_API_BASE, QA_CAMPUS_ID, QA_ADMIN_EMAIL and QA_ADMIN_PASSWORD are required');
  process.exit(1);
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok) {
    const error = new Error(`${method} ${path} -> ${res.status} ${typeof json === 'object' ? JSON.stringify(json).slice(0, 200) : ''}`);
    error.status = res.status;
    throw error;
  }
  return json;
}

const log = (msg) => console.log(`[seed] ${msg}`);
const accessTokenOf = (login) => login.tokens?.accessToken ?? login.tokens?.access ?? login.tokens;

async function login(email, password) {
  return api('POST', '/api/v1/auth/login', { body: { campusId: CAMPUS, email, password } });
}

const admin = await login(process.env.QA_ADMIN_EMAIL, process.env.QA_ADMIN_PASSWORD);
const adminToken = accessTokenOf(admin);
log(`admin signed in (${admin.user.role}, ${admin.user.status})`);

async function listAll(path) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const sep = path.includes('?') ? '&' : '?';
    const data = await api('GET', `${path}${sep}page=${page}&pageSize=100`, { token: adminToken });
    const items = Array.isArray(data) ? data : (data.items ?? data.buses ?? data.routes ?? data.users ?? data.schedules ?? []);
    out.push(...items);
    if (items.length < 100 || out.length >= (data.total ?? Infinity)) break;
  }
  return out;
}

// Drivers (admin-provisioned only; public registration is student-only).
const existingUsers = await listAll('/api/v1/users');
async function ensureDriver(email, name) {
  const found = existingUsers.find((u) => u.email === email);
  if (found) return found.id;
  const created = await api('POST', '/api/v1/users/drivers', { token: adminToken, body: { email, password: DRIVER_PASSWORD, name, phone: '+910000000000' } });
  log(`driver created: ${email}`);
  return created.user.userId;
}
const driver1Id = await ensureDriver('driver1@qa.campusbus.test', 'QA Driver One');
const driver2Id = await ensureDriver('driver2@qa.campusbus.test', 'QA Driver Two');

// Students use the public registration flow.
async function ensureStudent(email, name) {
  const found = existingUsers.find((u) => u.email === email);
  if (found) return found;
  await api('POST', '/api/v1/auth/register', { body: { campusId: CAMPUS, email, password: STUDENT_PASSWORD, name, role: 'STUDENT' } });
  log(`student registered: ${email}`);
  return (await listAll('/api/v1/users')).find((u) => u.email === email);
}
const students = [];
students.push(await ensureStudent('student1@qa.campusbus.test', 'QA Student One'));
students.push(await ensureStudent('student2@qa.campusbus.test', 'QA Student Two'));
log(`students present: ${students.filter(Boolean).length}`);

// Routes with ordered stops around the QA campus coordinates.
const routeSpecs = [
  { code: 'QA-A', name: 'QA Route A - North Gate', color: '#4338ca', stops: [
    { name: 'Hostel Block', lat: 28.6185, lng: 77.2050, order: 0 },
    { name: 'Library Circle', lat: 28.6160, lng: 77.2080, order: 1 },
    { name: 'Engineering Block', lat: 28.6145, lng: 77.2105, order: 2 },
    { name: 'Main Gate', lat: 28.6120, lng: 77.2130, order: 3 },
  ] },
  { code: 'QA-B', name: 'QA Route B - Metro Link', color: '#0f766e', stops: [
    { name: 'Metro Station', lat: 28.6230, lng: 77.2180, order: 0 },
    { name: 'Sports Complex', lat: 28.6195, lng: 77.2140, order: 1 },
    { name: 'Admin Building', lat: 28.6150, lng: 77.2095, order: 2 },
  ] },
];
const routes = [];
for (const spec of routeSpecs) {
  const existing = (await listAll('/api/v1/routes')).find((r) => r.code === spec.code);
  routes.push(existing ?? (await api('POST', '/api/v1/routes', { token: adminToken, body: spec })));
}
log(`routes present: ${routes.map((r) => r.code).join(', ')}`);

// Buses with varied operational status.
const busSpecs = [
  { number: 'QA-01', capacity: 40, status: 'ACTIVE', model: 'Tata Starbus', plateNumber: 'DL QA 0001' },
  { number: 'QA-02', capacity: 32, status: 'ACTIVE', model: 'Eicher Skyline', plateNumber: 'DL QA 0002' },
  { number: 'QA-03', capacity: 40, status: 'MAINTENANCE', model: 'Tata Starbus', plateNumber: 'DL QA 0003' },
];
let buses = await listAll('/api/v1/buses');
for (const spec of busSpecs) {
  if (!buses.find((b) => b.number === spec.number)) {
    await api('POST', '/api/v1/buses', { token: adminToken, body: spec });
    log(`bus created: ${spec.number}`);
  }
}
buses = await listAll('/api/v1/buses');
const bus = (number) => buses.find((b) => b.number === number);

// Assignments (idempotent: a PUT-like POST with the same target is safe).
await api('POST', `/api/v1/buses/${bus('QA-01').id}/assign-route`, { token: adminToken, body: { routeId: routes[0].id } });
await api('POST', `/api/v1/buses/${bus('QA-02').id}/assign-route`, { token: adminToken, body: { routeId: routes[1].id } });
await api('POST', `/api/v1/buses/${bus('QA-01').id}/assign-driver`, { token: adminToken, body: { driverId: driver1Id } });
await api('POST', `/api/v1/buses/${bus('QA-02').id}/assign-driver`, { token: adminToken, body: { driverId: driver2Id } });
await api('POST', `/api/v1/users/${students[0].id}/assign-transport`, {
  token: adminToken,
  body: { busId: bus('QA-02').id, routeId: routes[1].id },
});
log('routes, drivers and student transport assigned');

// Schedules: morning and afternoon services, one inactive.
const schedules = await listAll('/api/v1/schedules');
const scheduleSpecs = [
  { routeId: routes[0].id, busId: bus('QA-01').id, direction: 'TO_CAMPUS', daysOfWeek: [1, 2, 3, 4, 5], departTime: '08:00', arriveTime: '08:35', active: true },
  { routeId: routes[1].id, busId: bus('QA-02').id, direction: 'FROM_CAMPUS', daysOfWeek: [1, 2, 3, 4, 5], departTime: '17:30', arriveTime: null, active: true },
  { routeId: routes[1].id, busId: bus('QA-02').id, direction: 'TO_CAMPUS', daysOfWeek: [6], departTime: '10:00', arriveTime: '10:40', active: false },
];
for (const spec of scheduleSpecs) {
  const exists = schedules.find((s) => s.routeId === spec.routeId && s.departTime === spec.departTime && s.direction === spec.direction);
  if (!exists) await api('POST', '/api/v1/schedules', { token: adminToken, body: spec });
}
log('schedules present');

// Announcements.
const notices = await listAll('/api/v1/notifications');
const noticeSpecs = [
  { kind: 'ANNOUNCEMENT', priority: 'NORMAL', title: 'QA: Timetable update', body: 'Morning services run on the new timetable from Monday.' },
  { kind: 'DELAY', priority: 'HIGH', title: 'QA: Route A delayed', body: 'Route A is running about ten minutes late near the library.', routeId: routes[0].id },
];
for (const spec of noticeSpecs) {
  if (!notices.find((n) => n.title === spec.title)) await api('POST', '/api/v1/notifications', { token: adminToken, body: spec });
}
log('announcements present');

// Trips and simulated telemetry, driven by the assigned driver account.
const d1Token = accessTokenOf(await login('driver1@qa.campusbus.test', DRIVER_PASSWORD));
const d2Token = accessTokenOf(await login('driver2@qa.campusbus.test', DRIVER_PASSWORD));
const route0Path = routeSpecs[0].stops.map((s) => [s.lat, s.lng]);
const route1Path = routeSpecs[1].stops.map((s) => [s.lat, s.lng]);
// Realistic motion: sample the route every ~20 m, one fix every 3 s (about 6.5 m/s). The server rejects jumps that
// exceed its plausibility limit, so timing must match distance.
const METRES_PER_DEG_LAT = 111_320;
function densify(path, stepM = 20) {
  const out = [path[0]];
  for (let i = 0; i < path.length - 1; i += 1) {
    const [lat1, lng1] = path[i];
    const [lat2, lng2] = path[i + 1];
    const dy = (lat2 - lat1) * METRES_PER_DEG_LAT;
    const dx = (lng2 - lng1) * METRES_PER_DEG_LAT * Math.cos((lat1 * Math.PI) / 180);
    const n = Math.max(1, Math.round(Math.hypot(dx, dy) / stepM));
    for (let s = 1; s <= n; s += 1) out.push([lat1 + ((lat2 - lat1) * s) / n, lng1 + ((lng2 - lng1) * s) / n]);
  }
  return out;
}
async function postPosition(token, tripId, [lat, lng], speedMps) {
  const event = {
    eventId: `qa-${crypto.randomUUID()}`,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    accuracyM: 8,
    speedMps,
    capturedAt: new Date().toISOString(),
  };
  const { results } = await api('POST', '/api/v1/telemetry', { token, body: { tripId, events: [event] } });
  const [result] = results;
  if (result?.status !== 'accepted' || !result.appliedToLive) {
    throw new Error(`QA telemetry did not update the bus: ${result?.reason ?? result?.liveReason ?? result?.status}`);
  }
}

const completedBus = bus('QA-01');
const activeBus = bus('QA-02');
const trips = await listAll('/api/v1/trips');
const hasCompleted = trips.some((trip) => trip.busId === completedBus.id && trip.status === 'COMPLETED');
if (!hasCompleted) {
  let trip = trips.find((trip) => trip.busId === completedBus.id && trip.status === 'ACTIVE');
  if (!trip) ({ trip } = await api('POST', '/api/v1/trips/start', { token: d1Token, body: { busId: completedBus.id } }));

  // Record a short drive in real time so each point is within the trip window.
  const current = await api('GET', `/api/v1/buses/${completedBus.id}/live`, { token: adminToken });
  const start = current.position ? [current.position.lat, current.position.lng] : route0Path[0];
  const points = densify([start, ...route0Path]).slice(0, 3);
  await postPosition(d1Token, trip.id, points[0], 0);
  for (const point of points.slice(1)) {
    await wait(3_000);
    await postPosition(d1Token, trip.id, point, 6.5);
  }
  await api('POST', `/api/v1/trips/${trip.id}/end`, { token: d1Token, body: {} });
}

let liveTrip = trips.find((trip) => trip.busId === activeBus.id && trip.status === 'ACTIVE');
if (!liveTrip) ({ trip: liveTrip } = await api('POST', '/api/v1/trips/start', { token: d2Token, body: { busId: activeBus.id } }));
const current = await api('GET', `/api/v1/buses/${activeBus.id}/live`, { token: adminToken });
const position = current.position ? [current.position.lat, current.position.lng] : route1Path[0];
await postPosition(d2Token, liveTrip.id, position, 0);
log('live telemetry accepted for the active trip');
log('seed complete');
