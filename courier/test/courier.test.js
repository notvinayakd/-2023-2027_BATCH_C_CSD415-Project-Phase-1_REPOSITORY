const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { start, BOOKING, PASSWORDS } = require('./helpers');

let site; let anyone; let sender; let staff; let staff2;

before(async () => {
  site = await start();
  anyone = site.visitor();
  sender = await site.signedIn('sender-01');
  staff = await site.signedIn('staff-01');
  staff2 = await site.signedIn('staff-02');
});
after(() => site.stop());

const book = async (changes = {}) => (await sender.post('/api/shipments', { ...BOOKING, ...changes })).json.trackingNo;
const move = (who, no, status) => who.post(`/api/work/${no}/status`, { status });
async function bookAndMove(...statuses) {
  const no = await book();
  for (const s of statuses) assert.equal((await move(staff, no, s)).status, 200, s);
  return no;
}

// --- The public record ---

test('the record has exactly the agreed fields, in the agreed order', async () => {
  const { json } = await anyone.get('/api/track/TRK-10001');
  assert.deepEqual(Object.keys(json), ['trackingNo', 'status', 'statusCode', 'transportDocNo', 'origin',
    'destination', 'packages', 'weightKg', 'statusSetBy', 'statusSetAt', 'recordHash']);
  assert.deepEqual({ ...json, recordHash: undefined }, {
    trackingNo: 'TRK-10001', status: 'Delivered', statusCode: 5, transportDocNo: 'AWB-DEMO-4471',
    origin: 'Kochi, India', destination: 'Rotterdam, Netherlands', packages: 12, weightKg: 184.5,
    statusSetBy: 'staff-02', statusSetAt: '2026-12-22T11:48:00Z', recordHash: undefined
  });
});

test('the hash can be recomputed from the other fields', async () => {
  const { recordHash, ...rest } = (await anyone.get('/api/track/TRK-10001')).json;
  assert.equal(recordHash, crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex'));
});

test('the record is byte for byte the same on every reading, whoever reads it', async () => {
  const no = await book();
  const first = (await anyone.get(`/api/track/${no}`)).text;
  await new Promise((r) => { setTimeout(r, 1100); });
  assert.equal((await anyone.get(`/api/track/${no}`)).text, first);
  assert.equal((await staff.get(`/api/track/${no}`)).text, first);
  await move(staff, no, 'Picked up');
  assert.notEqual((await anyone.get(`/api/track/${no}`)).text, first);
});

test('nothing public contains the name, street or contents', async () => {
  const no = await book();
  for (const path of [`/api/track/${no}`, `/api/track/${no}/history`]) {
    const { text } = await anyone.get(path);
    for (const secret of [BOOKING.recipientName, BOOKING.street, BOOKING.contents]) {
      assert.ok(!text.includes(secret), `${path} shows ${secret}`);
    }
  }
});

test('any website may read the record, but not use a session', async () => {
  const track = await anyone.get('/api/track/TRK-10001');
  assert.equal(track.headers.get('access-control-allow-origin'), '*');
  assert.equal(track.headers.get('cache-control'), 'no-store');
  assert.equal((await anyone.get('/api/session')).headers.get('access-control-allow-origin'), null);
});

test('tracking numbers may be typed loosely; unknown ones are not found', async () => {
  for (const typed of ['trk-10001', ' 10001 ', 'TRK 10001']) {
    assert.equal((await anyone.get(`/api/track/${encodeURIComponent(typed)}`)).json.trackingNo, 'TRK-10001');
  }
  for (const typed of ['TRK-99999', 'hello', "' OR 1=1 --"]) {
    assert.equal((await anyone.get(`/api/track/${encodeURIComponent(typed)}`)).status, 404);
  }
});

test('the history lists every step, newest first', async () => {
  const { history } = (await anyone.get('/api/track/TRK-10001/history')).json;
  assert.deepEqual(history.map((h) => h.status),
    ['Delivered', 'Out for delivery', 'In transit', 'Picked up', 'Booked']);
  assert.deepEqual(history.at(-1), { status: 'Booked', statusSetBy: 'sender-01', statusSetAt: '2026-12-14T09:12:00Z' });
});

test('a city that is also the country is written once', async () => {
  assert.equal((await anyone.get('/api/track/TRK-10007')).json.destination, 'Singapore');
});

// --- Signing in ---

test('a wrong password and an unknown account get the same answer', async () => {
  const v = site.visitor();
  const wrong = await v.post('/api/session', { accountId: 'staff-01', password: 'nope' });
  const unknown = await v.post('/api/session', { accountId: 'staff-99', password: 'nope' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.text, unknown.text);
  await v.post('/api/session', { accountId: 'staff-01', password: PASSWORDS['staff-01'] }); // clears the count
});

test('empty sign-in fields are named', async () => {
  const res = await anyone.post('/api/session', {});
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.json.fields), ['accountId', 'password']);
});

test('the session cookie cannot be read by scripts or sent from other sites', async () => {
  const res = await site.visitor().post('/api/session', { accountId: 'staff-01', password: PASSWORDS['staff-01'] });
  assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  assert.match(res.headers.get('set-cookie'), /SameSite=Strict/);
  assert.ok(!res.text.includes(PASSWORDS['staff-01']));
});

test('signing out ends the session on the server', async () => {
  const v = site.visitor();
  const res = await v.post('/api/session', { accountId: 'sender-01', password: PASSWORDS['sender-01'] });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  await v.delete('/api/session');
  const replay = await fetch(`${site.base}/api/shipments`, { headers: { cookie } });
  assert.equal(replay.status, 401);
});

test('too many wrong passwords are refused, even with the right one', async () => {
  const v = site.visitor();
  const tries = await Promise.all(Array.from({ length: 5 },
    () => v.post('/api/session', { accountId: 'staff-01', password: 'guess' })));
  assert.ok(tries.every((r) => r.status === 401));
  const res = await v.post('/api/session', { accountId: 'staff-01', password: PASSWORDS['staff-01'] });
  assert.equal(res.status, 429);
  await require('../lib/db').query('DELETE FROM sign_in_attempts');
});

// --- Who may do what ---

test('visitors must sign in, and each role stays in its own area', async () => {
  const no = await book();
  assert.equal((await anyone.get('/api/shipments')).status, 401);
  assert.equal((await anyone.post('/api/shipments', BOOKING)).status, 401);
  assert.equal((await anyone.get('/api/work')).status, 401);
  assert.equal((await move(anyone, no, 'Picked up')).status, 401);
  assert.equal((await move(sender, no, 'Picked up')).status, 403);
  assert.equal((await staff.post('/api/shipments', BOOKING)).status, 403);
  assert.equal((await staff.post(`/api/shipments/${no}/cancel`)).status, 403);
  assert.equal((await staff.get(`/api/shipments/${no}`)).status, 403);
});

// --- Booking ---

test('booking gives a random tracking number and a Booked record', async () => {
  const res = await sender.post('/api/shipments', BOOKING);
  assert.equal(res.status, 201);
  assert.match(res.json.trackingNo, /^TRK-\d{8}$/);
  assert.equal(res.json.status, 'Booked');
  assert.equal(res.json.statusSetBy, 'sender-01');
  assert.equal(res.json.origin, 'Kochi, India');
  assert.equal(res.json.weightKg, 10.5);
  assert.deepEqual(res.json.label, {
    from: 'Malabar Demo Exports, Kochi, India', recipientName: BOOKING.recipientName, street: BOOKING.street
  });
  const numbers = [await book(), await book(), await book()].map((n) => Number(n.slice(4)));
  assert.ok(Math.abs(numbers[1] - numbers[0]) > 1 || Math.abs(numbers[2] - numbers[1]) > 1);
});

test('every problem in a booking is reported at once', async () => {
  const res = await sender.post('/api/shipments', {});
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.json.fields).sort(), Object.keys(BOOKING).sort());
});

test('bad packages, weights and long text are refused', async () => {
  const bad = [['packages', 0], ['packages', 1.5], ['packages', 'three'], ['packages', 10000], ['weightKg', 0],
    ['weightKg', -4], ['weightKg', 1.23456], ['weightKg', 1e9], ['city', 'x'.repeat(51)], ['street', '   '], ['city', 'a\u0000b']];
  for (const [field, value] of bad) {
    const res = await sender.post('/api/shipments', { ...BOOKING, [field]: value });
    assert.equal(res.status, 400, `${field}=${value}`);
    assert.deepEqual(Object.keys(res.json.fields), [field]);
  }
});

test('a sender may cancel only while the shipment is Booked', async () => {
  const no = await book();
  const res = await sender.post(`/api/shipments/${no}/cancel`);
  assert.equal(res.json.status, 'Cancelled');
  assert.equal(res.json.statusCode, 98);
  assert.equal((await sender.post(`/api/shipments/${no}/cancel`)).status, 409);
  assert.equal((await move(staff, no, 'Picked up')).status, 409);
  assert.equal((await sender.post(`/api/shipments/${await bookAndMove('Picked up')}/cancel`)).status, 409);
});

// --- Status rules ---

test('every pair of statuses follows the rules', async () => {
  const paths = {
    'Booked': [],
    'Picked up': ['Picked up'],
    'In transit': ['Picked up', 'In transit'],
    'Out for delivery': ['Picked up', 'In transit', 'Out for delivery'],
    'Delivered': ['Picked up', 'In transit', 'Out for delivery', 'Delivered'],
    'Delivery failed': ['Picked up', 'In transit', 'Out for delivery', 'Delivery failed'],
    'Returned': ['Picked up', 'In transit', 'Out for delivery', 'Delivery failed', 'Returned']
  };
  const allowed = {
    'Booked': ['Picked up'], 'Picked up': ['In transit'], 'In transit': ['Out for delivery'],
    'Out for delivery': ['Delivered', 'Delivery failed'], 'Delivered': [],
    'Delivery failed': ['Out for delivery', 'Returned'], 'Returned': []
  };
  for (const [from, path] of Object.entries(paths)) {
    const no = await bookAndMove(...path);
    assert.deepEqual((await staff.get(`/api/work/${no}`)).json.next, allowed[from]);
    for (const to of [...Object.keys(paths), 'Cancelled']) {
      if (!allowed[from].includes(to)) assert.equal((await move(staff, no, to)).status, 409, `${from} to ${to}`);
    }
  }
});

test('unknown statuses are refused', async () => {
  const no = await book();
  for (const status of ['Lost', '', undefined, 'constructor', 7, 'picked up']) {
    assert.equal((await move(staff, no, status)).status, 400, String(status));
  }
});

test('when two staff press at the same moment, only one succeeds and one step is recorded', async () => {
  const no = await bookAndMove('Picked up', 'In transit', 'Out for delivery');
  const results = await Promise.all([move(staff, no, 'Delivered'), move(staff2, no, 'Delivery failed')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await anyone.get(`/api/track/${no}/history`)).json.history.length, 5);
});

test('the work list holds only unfinished shipments, closest to delivery first', async () => {
  const { shipments } = (await staff.get('/api/work')).json;
  const order = ['Out for delivery', 'Delivery failed', 'In transit', 'Picked up', 'Booked'];
  const places = shipments.map((s) => order.indexOf(s.status));
  assert.ok(!places.includes(-1));
  assert.deepEqual(places, [...places].sort((a, b) => a - b));
  assert.ok(shipments.every((s) => s.label === undefined));
});

// --- The server itself ---

test('addresses that do not exist, and requests that cannot be read, fail cleanly', async () => {
  assert.equal((await anyone.get('/api/nothing')).status, 404);
  const broken = await fetch(`${site.base}/api/session`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(broken.status, 400);
  assert.deepEqual(Object.keys(await broken.json()), ['error', 'message']);
});

test('a hosted site refuses to run with default settings, and names no password', async () => {
  const { spawnSync } = require('node:child_process');
  const check = (env) => JSON.parse(spawnSync(process.execPath,
    ['-e', 'console.log(JSON.stringify(require("./config").problems()))'],
    { cwd: `${__dirname}/..`, env: { ...process.env, NODE_ENV: 'production', ...env } }).stdout);
  const found = check({});
  assert.equal(found.length, 5);
  assert.ok(!found.join().includes('1234'));
  assert.deepEqual(check({ DATABASE_URL: 'postgres://x', SENDER_01_PASSWORD: 'long-enough-one',
    STAFF_01_PASSWORD: 'long-enough-two', STAFF_02_PASSWORD: 'long-enough-three' }), []);
});
