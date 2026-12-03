const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../config/db');
const maya = require('../utils/maya');
const checkout = require('../utils/checkouts');
const { manilaDate, isWalkInPlan } = require('../utils/membershipPolicy');
const { validateStudentProof, MAX_PROOF_BYTES } = require('../utils/studentProof');
const atlas = require('../utils/atlasStore');
const { createMemoryAtlas } = require('../test-support/atlasMemory');

const proof = { name: 'enrollment.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.7\nStudent enrollment demo').toString('base64') };
const memberBody = { plan_id: 4, payment_method: 'maya', idempotency_key: 'member-request-001' };
const orderBody = { items: [{ product_id: 1, quantity: 2 }], location_id: 1, payment_method: 'maya', idempotency_key: 'order-request-001' };

// In-memory database boundary: tests never connect to the user's database.
function fixture(t, { student = false, stock = 10, price = 25, plan = {} } = {}) {
  t.mock.method(maya, 'config', () => ({ mode: 'demo', demo: true, available: true }));
  t.mock.method(maya, 'requireConfigured', () => {});
  const state = { members: [], orders: [], items: [], payments: [], proofs: [], stock, activations: 0, stockDebits: 0, stockCredits: 0, plan: { id: 4, name: 'Test plan', price: 110, duration_days: 30, student_only: student ? 1 : 0, ...plan } };
  state.memberships = state.members;
  state.order_items = state.items;
  state.apex_checkouts = state.payments;
  state.apex_student_proofs = state.proofs;
  state.products = [{ id: 1, _id: 1, name: 'Sting Energy Drink', price, stock, is_active: 1 }];
  state.plans = [state.plan];
  state.users = [{ id: 7, _id: 7 }];
  state.locations = [{ id: 1, _id: 1 }];
  const memory = createMemoryAtlas(state);
  t.mock.method(atlas, 'collection', memory.collection);
  t.mock.method(atlas, 'withTransaction', memory.withTransaction);
  t.mock.method(atlas, 'nextId', memory.nextId);
  const tableColumns = {
    memberships: ['id', 'user_id', 'plan_id', 'status', 'student_verification', 'start_date', 'end_date'],
    products: ['id', 'price', 'stock', 'is_active'],
    orders: ['id', 'user_id', 'total_amount', 'location_id', 'status', 'payment_status'],
    order_items: ['order_id', 'product_id', 'product_name', 'unit_price', 'quantity'],
  };
  let snapshot;
  const conn = {
    async beginTransaction() { snapshot = structuredClone(state); },
    async commit() { snapshot = null; },
    async rollback() { if (snapshot) Object.assign(state, snapshot); },
    release() {},
    async query(sql) {
      const table = sql.match(/SHOW COLUMNS FROM `([^`]+)`/)?.[1];
      if (!tableColumns[table]) throw Error(`Unexpected query: ${sql}`);
      return [tableColumns[table].map(Field => ({ Field, Type: 'varchar(255)' }))];
    },
    async execute(sql, args = []) {
      if (sql.startsWith('SELECT id FROM users')) return [[{ id: args[0] }]];
      if (sql.startsWith('SELECT * FROM apex_checkouts WHERE user_id')) {
        return [state.payments.filter(row => row.user_id === args[0] && row.kind === args[1] && row.idempotency_key === args[2])];
      }
      if (sql.startsWith('SELECT * FROM apex_checkouts WHERE id')) {
        return [state.payments.filter(row => row.id === args[0] && (!sql.includes('AND user_id=?') || row.user_id === args[1]))];
      }
      if (sql.startsWith('SELECT * FROM plans')) return [[state.plan]];
      if (sql.startsWith('SELECT id,status FROM memberships')) {
        return [state.members.filter(row => row.user_id === args[0] && row.id !== args[1] && (row.status === 'active' || (sql.includes("'pending'") && row.status === 'pending'))).sort((a, b) => Number(a.status === 'pending') - Number(b.status === 'pending')).slice(0, 1)];
      }
      if (sql.startsWith('SELECT * FROM memberships WHERE user_id')) return [state.members.filter(row => row.user_id === args[0] && row.status === 'expired').sort((a, b) => b.id - a.id).slice(0, 1)];
      if (sql.startsWith('SELECT * FROM memberships WHERE id')) return [state.members.filter(row => row.id === args[0] && row.user_id === args[1])];
      if (sql.startsWith('SELECT id FROM locations')) return [[{ id: 1 }]];
      if (sql.startsWith('SELECT * FROM products')) return [[{ id: args[0], name: 'Sting Energy Drink', price, stock: state.stock, is_active: 1 }]];
      if (sql.startsWith('SELECT product_id,quantity FROM order_items')) return [state.items.filter(row => row.order_id === args[0])];
      if (sql.startsWith('INSERT INTO apex_student_proofs')) { state.proofs.push(args); return [{ insertId: state.proofs.length }]; }
      if (sql.startsWith('INSERT INTO')) {
        const target = sql.match(/^INSERT INTO `?([a-z_]+)`?/)?.[1];
        const keys = [...sql.slice(0, sql.indexOf(') VALUES')).matchAll(/`([^`]+)`/g)].map(match => match[1]).filter(key => key !== target);
        const row = Object.fromEntries(keys.map((key, i) => [key, args[i]]));
        const list = { memberships: state.members, orders: state.orders, order_items: state.items, apex_checkouts: state.payments }[target];
        if (!list) throw Error(`Unexpected insert: ${sql}`);
        row.id ??= list.length + 1;
        list.push(row);
        return [{ insertId: row.id }];
      }
      if (sql.startsWith('UPDATE products SET stock=stock-')) {
        if (state.stock < args[0]) return [{ affectedRows: 0 }];
        state.stock -= args[0]; state.stockDebits++; return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('UPDATE products SET stock=stock+')) { state.stock += args[0]; state.stockCredits++; return [{ affectedRows: 1 }]; }
      if (sql.startsWith("UPDATE memberships SET status='expired'")) {
        const expired = state.members.filter(row => row.user_id === args[0] && row.status === 'active' && row.end_date && row.end_date < args[1]);
        expired.forEach(row => { row.status = 'expired'; });
        return [{ affectedRows: expired.length }];
      }
      if (sql.startsWith("UPDATE memberships SET status='active'")) {
        const row = state.members.find(member => member.id === args.at(-1));
        row.status = 'active'; row.start_date = args[0]; row.end_date = args[1]; state.activations++;
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith("UPDATE memberships SET status='cancelled'")) { state.members.find(row => row.id === args[0]).status = 'cancelled'; return [{ affectedRows: 1 }]; }
      if (sql.startsWith('UPDATE orders SET payment_status=')) { state.orders.find(row => row.id === args[1]).payment_status = args[0]; return [{ affectedRows: 1 }]; }
      if (sql.startsWith('UPDATE orders SET `status`=')) { state.orders.find(row => row.id === args[1]).status = args[0]; return [{ affectedRows: 1 }]; }
      if (sql.startsWith("UPDATE apex_checkouts SET status='paid'")) { const row = state.payments.find(row => row.id === args[1]); row.status = 'paid'; row.provider_payment_id = args[0]; return [{ affectedRows: 1 }]; }
      if (sql.startsWith("UPDATE apex_checkouts SET status='cancelled'")) { state.payments.find(row => row.id === args[0]).status = 'cancelled'; return [{ affectedRows: 1 }]; }
      throw Error(`Unexpected execute: ${sql}`);
    },
  };
  t.mock.method(db, 'getConnection', async () => conn);
  t.mock.method(db, 'execute', (...args) => conn.execute(...args));
  t.mock.method(db, 'query', (...args) => conn.query(...args));
  return state;
}

test('creating a regular membership never activates it before payment', async t => {
  const state = fixture(t);
  const payment = await checkout.createMembership(7, { ...memberBody, status: 'active', payment_status: 'paid', price: 1 });
  assert.equal(payment.status, 'pending');
  assert.equal(payment.amount_centavos, 11000);
  assert.equal(state.members[0].status, 'pending');
  assert.equal(state.members[0].student_verification, 'not_required');
  assert.equal(state.members[0].start_date, null);
  assert.equal(state.members[0].end_date, null);
});

test('student membership rejects a forged verification claim without a document', async t => {
  const state = fixture(t, { student: true });
  await assert.rejects(checkout.createMembership(7, { ...memberBody, student_verification: 'verified' }), { status: 400 });
  assert.equal(state.members.length, 0);
  assert.equal(state.payments.length, 0);
});

test('student document is saved privately and payment activates the membership without admin approval', async t => {
  const state = fixture(t, { student: true });
  const payment = await checkout.createMembership(7, { ...memberBody, student_proof: proof });
  assert.equal(state.proofs.length, 1);
  assert.ok(Buffer.isBuffer(state.proofs[0].document));
  assert.equal(state.members[0].status, 'pending');
  await checkout.fulfillPaid(payment.id, 'demo-reference', 'demo');
  assert.equal(state.members[0].status, 'active');
  assert.match(state.members[0].start_date, /^\d{4}-\d{2}-\d{2}$/);
});

test('replaying membership creation and payment completion creates one term', async t => {
  const state = fixture(t);
  const first = await checkout.createMembership(7, memberBody);
  const repeated = await checkout.createMembership(7, memberBody);
  assert.equal(first.id, repeated.id);
  await checkout.fulfillPaid(first.id, 'demo-reference', 'demo');
  await checkout.fulfillPaid(first.id, 'demo-reference', 'demo');
  assert.equal(state.members.length, 1);
  assert.equal(state.activations, 1);
});

test('one idempotency key cannot be reused for changed checkout details', async t => {
  const state = fixture(t);
  await checkout.createMembership(7, memberBody);
  await assert.rejects(checkout.createMembership(7, { ...memberBody, plan_id: 5 }), { status: 409 });
  assert.equal(state.members.length, 1);
});

test('renewal is blocked while any membership remains active, including its final day', async t => {
  const state = fixture(t);
  for (const end_date of [manilaDate(), '2099-12-31', null]) {
    state.members = [
      { id: 1, user_id: 7, plan_id: 4, status: 'active', end_date },
      { id: 2, user_id: 7, plan_id: 4, status: 'expired', end_date: '2020-01-01' },
    ];
    state.memberships = state.members;
    await assert.rejects(checkout.createMembership(7, { ...memberBody, duration_days: 30 }, true), { status: 409, message: /still active/ });
    assert.equal(state.members.length, 2);
    assert.equal(state.payments.length, 0);
  }
});

test('elapsed active membership expires automatically and can renew exactly one term', async t => {
  const state = fixture(t);
  state.members.push({ id: 1, user_id: 7, plan_id: 4, status: 'active', end_date: '2020-01-01' });
  const body = { ...memberBody, duration_days: 30 };
  const payment = await checkout.createMembership(7, body, true);
  assert.equal(state.members[0].status, 'expired');
  assert.equal(payment.renewal_from_id, 1);
  assert.equal(payment.status, 'pending');
  assert.equal((await checkout.createMembership(7, body, true)).id, payment.id);
  await checkout.fulfillPaid(payment.id, 'renewal-reference', 'demo');
  const renewed = state.members[1];
  assert.equal(renewed.status, 'active');
  assert.equal(renewed.start_date, manilaDate());
  assert.equal((Date.parse(renewed.end_date) - Date.parse(renewed.start_date)) / 86400000 + 1, 30);
  await assert.rejects(checkout.createMembership(7, { ...body, idempotency_key: 'another-renewal-key' }, true), { status: 409 });
  assert.equal(state.members.length, 2);
});

test('pending renewal prevents a second request with a new key', async t => {
  const state = fixture(t);
  state.members.push({ id: 1, user_id: 7, plan_id: 4, status: 'expired', end_date: '2020-01-01' });
  await checkout.createMembership(7, { ...memberBody, duration_days: 30 }, true);
  await assert.rejects(checkout.createMembership(7, { ...memberBody, duration_days: 30, idempotency_key: 'another-renewal-key' }, true), { status: 409, message: /pending membership/ });
  assert.equal(state.payments.length, 1);
});

test('a stale pending renewal cannot resume or activate while another term is active', async t => {
  const state = fixture(t);
  state.members.push({ id: 1, user_id: 7, plan_id: 4, status: 'expired', end_date: '2020-01-01' });
  const body = { ...memberBody, duration_days: 30 };
  const payment = await checkout.createMembership(7, body, true);
  state.members[0].status = 'active';
  state.members[0].end_date = manilaDate();
  await assert.rejects(checkout.resumePayment(payment.id, 7), { status: 409 });
  await assert.rejects(checkout.fulfillPaid(payment.id, 'stale-renewal-reference', 'demo'), { status: 409 });
  await assert.rejects(checkout.createMembership(7, body, true), { status: 409 });
  assert.equal(state.members[1].status, 'pending');
  assert.equal(state.payments[0].status, 'pending');
  assert.equal(state.activations, 0);
});

test('walk-in plans reject new checkout and renewal regardless of payment method', async t => {
  const state = fixture(t, { plan: { category: 'walk-in' } });
  for (const payment_method of ['maya', 'cash']) {
    await assert.rejects(checkout.createMembership(7, { ...memberBody, payment_method }), { status: 422, message: /Walk-in/ });
    state.members = [{ id: 1, user_id: 7, plan_id: 4, status: 'expired', end_date: '2020-01-01' }];
    state.memberships = state.members;
    await assert.rejects(checkout.createMembership(7, { ...memberBody, payment_method, duration_days: 30 }, true), { status: 422 });
  }
  assert.equal(state.payments.length, 0);
});

test('a legacy pending walk-in checkout cannot resume or complete but remains cancellable', async t => {
  const state = fixture(t);
  const payment = await checkout.createMembership(7, memberBody);
  state.plan.category = 'walk-in';
  state.plan.is_active = 0;
  await assert.rejects(checkout.resumePayment(payment.id, 7), { status: 422 });
  await assert.rejects(checkout.fulfillPaid(payment.id, 'walkin-reference', 'demo'), { status: 422 });
  assert.equal(state.members[0].status, 'pending');
  await checkout.cancelPayment(payment.id, 7);
  assert.equal(state.members[0].status, 'cancelled');
});

test('walk-in detection accepts existing category, code, and name formats', () => {
  for (const plan of [{ category: 'walk-in' }, { code: 'STUDENT_WALKIN' }, { name: 'Regular Walk In' }]) assert.equal(isWalkInPlan(plan), true);
  assert.equal(isWalkInPlan({ category: 'monthly', name: 'Basic Monthly' }), false);
});

test('membership dates follow Manila midnight', () => {
  assert.equal(manilaDate(Date.parse('2026-11-09T15:59:59Z')), '2026-11-09');
  assert.equal(manilaDate(Date.parse('2026-11-09T16:00:00Z')), '2026-11-10');
});

test('shop rejects counter payment before creating or reserving anything', async t => {
  const state = fixture(t);
  await assert.rejects(checkout.createOrder(7, { ...orderBody, payment_method: 'cash' }), { status: 400 });
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock, 10);
});

test('shop totals come from database prices and duplicate checkout reserves stock once', async t => {
  const state = fixture(t);
  const payment = await checkout.createOrder(7, { ...orderBody, total_amount: 1, items: [{ product_id: 1, quantity: 2, price: 0.01 }] });
  const repeated = await checkout.createOrder(7, orderBody);
  assert.equal(payment.id, repeated.id);
  assert.equal(payment.amount_centavos, 5000);
  assert.equal(state.stock, 8);
  assert.equal(state.stockDebits, 1);
  assert.equal(state.orders[0].payment_status, 'pending');
  await checkout.fulfillPaid(payment.id, 'demo-reference', 'demo');
  await checkout.fulfillPaid(payment.id, 'demo-reference', 'demo');
  assert.equal(state.stock, 8);
  assert.equal(state.orders[0].payment_status, 'paid');
});

test('insufficient inventory rolls back without creating an order', async t => {
  const state = fixture(t, { stock: 1 });
  await assert.rejects(checkout.createOrder(7, orderBody), { status: 409 });
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock, 1);
});

test('cancelling unpaid checkout restores inventory exactly once and blocks late completion', async t => {
  const state = fixture(t);
  const payment = await checkout.createOrder(7, orderBody);
  await checkout.cancelPayment(payment.id, 7);
  await checkout.cancelPayment(payment.id, 7);
  assert.equal(state.stock, 10);
  assert.equal(state.stockCredits, 1);
  assert.equal(state.orders[0].status, 'cancelled');
  await assert.rejects(checkout.fulfillPaid(payment.id, 'late-payment', 'demo'), { status: 409 });
});

test('another account cannot inspect, resume, or cancel a checkout', async t => {
  fixture(t);
  const payment = await checkout.createOrder(7, orderBody);
  for (const action of [checkout.paymentById, checkout.resumePayment, checkout.cancelPayment]) await assert.rejects(action(payment.id, 8), { status: 404 });
});

test('paid checkout cannot be cancelled or credited back into inventory', async t => {
  const state = fixture(t);
  const payment = await checkout.createOrder(7, orderBody);
  await checkout.fulfillPaid(payment.id, 'demo-reference', 'demo');
  await assert.rejects(checkout.cancelPayment(payment.id, 7), { status: 409 });
  assert.equal(state.stock, 8);
  assert.equal(state.stockCredits, 0);
});

test('payment environment mismatch never activates a membership', async t => {
  const state = fixture(t);
  const payment = await checkout.createMembership(7, memberBody);
  await assert.rejects(checkout.fulfillPaid(payment.id, 'live-reference', 'production'), { status: 409 });
  assert.equal(state.members[0].status, 'pending');
});

test('proof validation rejects unsupported, spoofed, oversized, and malformed files', () => {
  assert.equal(validateStudentProof(proof).type, 'application/pdf');
  for (const input of [null, { ...proof, type: 'image/svg+xml' }, { ...proof, type: 'image/png' }, { ...proof, data: '%%%bad' }, { ...proof, data: Buffer.alloc(MAX_PROOF_BYTES + 1).toString('base64') }]) assert.throws(() => validateStudentProof(input), { status: 400 });
});

test('Maya verification requires exact checkout ID, reference, amount, currency, and successful status', () => {
  const payment = { id: 'local-checkout', provider_session_id: 'provider-checkout', amount_centavos: 2500 };
  const session = { id: 'provider-checkout', requestReferenceNumber: 'local-checkout', amount: 25, currency: 'PHP', paymentStatus: 'PAYMENT_SUCCESS' };
  assert.equal(maya.verifiedPayment(session, payment), true);
  assert.equal(maya.verifiedPayment({ ...session, paymentStatus: 'PENDING_PAYMENT' }, payment), false);
  for (const change of [{ amount: 1 }, { currency: 'USD' }, { id: 'another-id' }, { requestReferenceNumber: 'another-checkout' }]) assert.throws(() => maya.verifiedPayment({ ...session, ...change }, payment), { status: 409 });
});

test('hosted demonstrations explicitly enable simulation; disabling the flag restores provider mode', t => {
  const previous = { node: process.env.NODE_ENV, demo: process.env.PAYMENT_DEMO_MODE };
  t.after(() => { if (previous.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.node; if (previous.demo === undefined) delete process.env.PAYMENT_DEMO_MODE; else process.env.PAYMENT_DEMO_MODE = previous.demo; });
  process.env.PAYMENT_DEMO_MODE = 'true';
  process.env.NODE_ENV = 'production';
  assert.equal(maya.config().demo, true);
  assert.equal(maya.config().mode, 'demo');
  assert.equal(maya.config().available, true);
  process.env.PAYMENT_DEMO_MODE = 'false';
  assert.equal(maya.config().demo, false);
  assert.notEqual(maya.config().mode, 'demo');
  delete process.env.PAYMENT_DEMO_MODE;
  assert.equal(maya.config().demo, false);
});
