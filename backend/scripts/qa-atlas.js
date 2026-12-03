// Explicit QA command: reads production summaries, writes only to unique QA collections.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongo = require('../config/mongo');
const atlas = require('../utils/atlasStore');
const email = require('../utils/email');
const productionName = mongo.databaseName();
const qaName = `apex_qa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}_`;
const qaCollections = new Set();
const originalConnect = mongo.connect;
const originalGetClient = mongo.getClient;
function isolated(database) {
  return { collection(name) {
    const scoped = qaName + name;
    qaCollections.add(scoped);
    return database.collection(scoped);
  } };
}
let server;
let qaCreated = false;
const results = { checkedAt: new Date().toISOString(), live: {}, persistence: [] };
const check = (name) => { results.persistence.push(name); console.log(`PASS ${name}`); };

async function main() {
  const live = await mongo.connect();
  for (const name of ['users', 'memberships', 'apex_carts', 'orders', 'order_items', 'attendance', 'coach_requests', 'physical_card_requests', 'contact_messages', 'coach_applications', 'apex_checkouts', 'apex_auth_sessions', 'apex_email_verifications']) {
    results.live[name] = await live.collection(name).countDocuments();
  }
  const users = await live.collection('users').find({}, { projection: { _id: 1, id: 1, password_hash: 1, email_verified: 1 } }).toArray();
  const ids = new Set(users.map(u => u.id ?? u._id));
  results.live.verifiedUsers = users.filter(u => u.email_verified === true).length;
  results.live.usersWithBcryptPassword = users.filter(u => /^\$2[aby]\$/.test(u.password_hash || '')).length;
  results.live.orphanedRecords = {};
  for (const name of ['memberships', 'apex_carts', 'orders', 'attendance', 'coach_requests', 'physical_card_requests']) {
    const rows = await live.collection(name).find({}, { projection: { user_id: 1 } }).toArray();
    results.live.orphanedRecords[name] = rows.filter(r => !ids.has(r.user_id)).length;
  }
  console.log('LIVE SUMMARY ' + JSON.stringify(results.live));
  await mongo.close();
  mongo.connect = async () => isolated(await originalConnect());
  mongo.getClient = async () => {
    const client = await originalGetClient();
    return { startSession: () => client.startSession(), db: () => isolated(client.db(productionName)) };
  };
  process.env.NODE_ENV = process.argv.includes('--production') ? 'production' : 'test';
  process.env.PAYMENT_DEMO_MODE = 'true';
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
  process.env.QR_SIGNING_SECRET = crypto.randomBytes(48).toString('hex');
  process.env.CLIENT_URL = 'https://apex.example.test';
  process.env.AUTH_COOKIE_SECURE = 'false';
  process.env.AUTH_COOKIE_SAME_SITE = 'lax';
  let verification;
  email.isConfigured = () => true;
  email.sendEmail = async message => {
    verification = message.text?.match(/#token=([A-Za-z0-9_-]+)/)?.[1] || verification;
    return { messageId: 'isolated-qa-no-mail-sent' };
  };
  qaCreated = true;
  await atlas.ensureIndexes();
  const db = await mongo.connect();
  for (const [name, row] of Object.entries({
    plans: { name: 'QA Monthly', price: 100, duration_days: 30, category: 'regular' },
    locations: { branch_name: 'QA Branch' },
    coaches: { full_name: 'QA Coach', availability: 'Available' },
    products: { name: 'QA Water', price: 25, stock: 10 },
  })) await db.collection(name).insertOne({ _id: 1, id: 1, is_active: 1, ...row });
  const { createApp } = require('../app');
  server = await new Promise(resolve => { const s = createApp().listen(0, '127.0.0.1', () => resolve(s)); });
  let token;
  let cookie;
  async function request(path, method = 'GET', body, expected = 200) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    assert.equal(response.status, expected, `${method} ${path}: ${data?.message}`);
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return data;
  }
  const credentials = { full_name: 'Isolated QA Member', email: 'member@example.test', phone: '09123456789', password: crypto.randomBytes(20).toString('hex') };
  await request('/auth/register', 'POST', credentials, 201);
  assert.equal(await db.collection('users').countDocuments({ email: credentials.email }), 1);
  check('registration writes account to real Atlas');
  assert.ok(verification);
  await request('/auth/verify-email', 'POST', { token: verification });
  let login = await request('/auth/login', 'POST', { email: credentials.email, password: credentials.password });
  token = login.token;
  assert.ok(token);
  const userId = login.user.id;
  assert.equal((await db.collection('users').findOne({ _id: userId })).email_verified, true);
  check('email verification and login persist');
  await request('/cart', 'PUT', { items: [{ product_id: 1, quantity: 2 }] });
  assert.equal(await db.collection('apex_carts').countDocuments({ user_id: userId }), 1);
  check('cart persists per account');
  const membership = await request('/member/memberships', 'POST', { plan_id: 1, payment_method: 'maya', idempotency_key: crypto.randomUUID() }, 201);
  await request(`/payments/${membership.payment_id || membership.id}/confirm`, 'POST', { confirmed: true });
  assert.equal(await db.collection('memberships').countDocuments({ user_id: userId, status: 'active' }), 1);
  check('simulated membership payment activates exactly one saved membership');
  await request('/member/coach-requests', 'POST', { coach_id: 1, goal: 'QA strength', preferred_schedule: 'Monday 10am' }, 201);
  await request('/member/physical-card-requests', 'POST', { membership_id: membership.membership_id, delivery_method: 'pickup', location_id: 1 }, 201);
  check('coaching and physical-card requests save successfully');
  const order = await request('/orders', 'POST', { items: [{ product_id: 1, quantity: 2 }], location_id: 1, payment_method: 'maya', idempotency_key: crypto.randomUUID() }, 201);
  await request(`/payments/${order.payment_id || order.id}/confirm`, 'POST', { confirmed: true });
  assert.equal((await db.collection('products').findOne({ _id: 1 })).stock, 8);
  check('order, line items, payment and inventory persist');
  await request('/admin/workspace', 'GET', undefined, 403);
  await request('/auth/logout', 'POST', {}, 204);
  token = null;
  await mongo.close();
  const reopened = await mongo.connect();
  for (const name of ['users', 'memberships', 'orders', 'coach_requests', 'physical_card_requests']) assert.ok(await reopened.collection(name).countDocuments());
  login = await request('/auth/login', 'POST', { email: credentials.email, password: credentials.password });
  token = login.token;
  for (const path of ['/auth/me', '/member/overview', '/member/membership', '/member/attendance', '/member/attendance/qr', '/member/coach-requests', '/member/physical-card-requests', '/orders', '/cart']) await request(path);
  check('saved data survives database reconnect and fresh login');
  const qr = await request('/member/attendance/qr');
  await reopened.collection('users').updateOne({ _id: userId }, { $set: { role: 'admin' } });
  await request('/admin/workspace');
  await request('/admin/attendance/scan', 'POST', { token: qr.token, location_id: 1 }, 201);
  await request('/admin/attendance/scan', 'POST', { token: qr.token, location_id: 1 }, 409);
  assert.equal(await reopened.collection('attendance').countDocuments({ user_id: userId }), 1);
  for (const status of ['ready', 'picked_up']) await request(`/admin/orders/${order.order_id}/status`, 'PATCH', { status });
  const card = await reopened.collection('physical_card_requests').findOne({ user_id: userId });
  for (const status of ['processing', 'ready', 'completed']) await request(`/admin/physical-card-requests/${card.id}/status`, 'PATCH', { status });
  const coach = await reopened.collection('coach_requests').findOne({ user_id: userId });
  for (const status of ['approved', 'completed']) await request(`/admin/coach-requests/${coach.id}/status`, 'PATCH', { status });
  check('staff QR attendance, duplicate prevention, order pickup, coaching and card completion persist');
  await request('/auth/logout', 'POST', {}, 204);
  await request('/auth/me', 'GET', undefined, 401);
  check('logout invalidates access and member cannot access admin data');
}

main().catch(error => {
  console.error('QA FAILED:', error.codeName || error.code || error.name, error instanceof assert.AssertionError ? error.message : 'Check the failed step; credentials omitted.');
  process.exitCode = 1;
}).finally(async () => {
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  try {
    if (qaCreated) {
      assert.match(qaName, /^apex_qa_\d+_[a-f0-9]{8}_$/);
      assert.equal(mongo.databaseName(), productionName);
      const database = await originalConnect();
      for (const name of qaCollections) {
        assert.ok(name.startsWith(qaName));
        try { await database.collection(name).drop(); }
        catch (error) { if (error.code !== 26) throw error; }
      }
      console.log('Removed only the isolated QA collections.');
    }
  } catch (error) { console.error('QA cleanup failed:', error.codeName || error.name); process.exitCode = 1; }
  finally { await mongo.close(); }
  console.log('QA RESULT ' + JSON.stringify(results));
});
