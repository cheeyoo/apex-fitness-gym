const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const atlas = require("../utils/atlasStore");
const mongo = require("../config/mongo");
const maya = require("../utils/maya");
const checkout = require("../utils/checkouts");
const emailService = require("../utils/email");
const { digest, LOCKOUT_MS } = require("../utils/authSessions");
const { createMemoryAtlas } = require("../test-support/atlasMemory");
const { createApp } = require("../app");

test("exports an Express app for Vercel while keeping the app factory", () => {
  assert.equal(typeof require("../app"), "function");
  assert.equal(typeof createApp, "function");
});

const secret = "apex-isolated-qa-secret-at-least-32-characters";
const password = "Apex-test-password-123";
const passwordHash = bcrypt.hashSync(password, 4);

async function fixture(t, overrides = {}) {
  for (const [key, value] of Object.entries({
    JWT_SECRET: secret, QR_SIGNING_SECRET: secret, NODE_ENV: "test",
    CLIENT_URL: "https://apex.example.test/", PAYMENT_DEMO_MODE: "true",
  })) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => original === undefined ? delete process.env[key] : process.env[key] = original);
  }
  const state = {
    users: [{ id: 7, full_name: "QA Member", email: "qa@example.test", role: "member", password_hash: passwordHash }, { id: 99, full_name: "QA Admin", email: "admin@example.test", role: "admin", password_hash: passwordHash }],
    plans: [{ id: 1, name: "Monthly", price: 900, duration_days: 30, is_active: 1 }],
    memberships: [{ id: 1, user_id: 7, plan_id: 1, status: "active", start_date: "2020-01-01", end_date: "2099-12-31" }],
    locations: [{ id: 1, branch_name: "Open branch", is_active: 1 }, { id: 2, branch_name: "Closed branch", is_active: 0 }],
    products: [{ id: 1, name: "QA Water", price: 25, stock: 10, is_active: 1 }],
    attendance: [], orders: [], order_items: [], apex_checkouts: [], physical_card_requests: [],
    apex_auth_sessions: [7, 99].map(id => ({ _id: `qa-session-${id}`, user_id: id, expires_at_ms: Date.now() + 3600000, revoked_at_ms: null })),
    ...overrides,
  };
  const memory = createMemoryAtlas(state);
  t.mock.method(atlas, "collection", memory.collection);
  t.mock.method(atlas, "withTransaction", memory.withTransaction);
  t.mock.method(atlas, "nextId", memory.nextId);
  t.mock.method(mongo, "connect", () => { throw Error("QA must never connect to a real database"); });
  const server = await new Promise(resolve => { const server = createApp().listen(0, "127.0.0.1", () => resolve(server)); });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  async function request(path, { method = "GET", user, body, headers = {}, raw } = {}) {
    if (user) headers.Authorization = `Bearer ${jwt.sign({ id: user, sid: `qa-session-${user}` }, secret, { issuer: "apex-api", audience: "apex-client", expiresIn: "5m" })}`;
    if (body !== undefined || raw !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  }
  return { state, request, memory };
}

test("credentialed CORS accepts the configured origin and rejects unrelated origins", async t => {
  const { request } = await fixture(t);
  const response = await request("/health", { headers: { Origin: "https://apex.example.test" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://apex.example.test");
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  assert.equal((await request("/health", { headers: { Origin: "https://untrusted.example.test" } })).status, 403);
  const preflight = await request("/auth/login", { method: "OPTIONS", headers: { Origin: "https://apex.example.test", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  process.env.NODE_ENV = "production";
  assert.equal((await request("/health", { headers: { Origin: "http://localhost:5173" } })).status, 403);
});

test("missing, malformed and non-object request bodies return JSON client errors", async t => {
  const { request } = await fixture(t);
  for (const options of [{}, { raw: "{" }, { body: [] }, { body: null }]) {
    const response = await request("/auth/login", { method: "POST", ...options });
    assert.equal(response.status, 400);
    assert.equal(typeof response.body.message, "string");
  }
  assert.equal((await request("/does-not-exist")).status, 404);
});

test("registration rejects non-string credentials and bcrypt-truncated passwords before persistence", async t => {
  const { request, state } = await fixture(t);
  const body = { full_name: "New Member", email: "new@example.test", phone: "09123456789", password: "valid-password" };
  for (const changes of [{ password: { injected: true } }, { password: "x".repeat(73) }, { password: "😀".repeat(19) }, { full_name: { invalid: true } }, { phone: ["09123456789"] }]) {
    const result = await request("/auth/register", { method: "POST", body: { ...body, ...changes } });
    assert.equal(result.status, 400, JSON.stringify(changes));
  }
  assert.equal(state.users.length, 2);
});

test("registration requires email verification before creating a session", async t => {
  const { request, state } = await fixture(t);
  let sentEmail;
  t.mock.method(emailService, "sendEmail", async message => {
    sentEmail = message;
    return { id: "qa-confirmation-email" };
  });
  const result = await request("/auth/register", {
    method: "POST",
    body: {
      full_name: "New <Member>",
      email: "new@example.test",
      phone: "09123456789",
      password: "valid-password",
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.body.verification_email_sent, true);
  assert.equal(sentEmail.to, "new@example.test");
  assert.equal(sentEmail.subject, "Verify your Apex Fitness Gym email");
  assert.match(sentEmail.html, /New &lt;Member&gt;/);
  assert.doesNotMatch(sentEmail.html, /New <Member>/);
  const tokenMatch = sentEmail.text.match(/\/verify-email#token=([A-Za-z0-9_-]+)/);
  assert.ok(tokenMatch);
  const token = tokenMatch[1];
  const emailLinks = [...sentEmail.html.matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1]));
  assert.equal(emailLinks.length, 2);
  for (const link of emailLinks) {
    assert.equal(link.protocol, "https:");
    assert.equal(link.pathname, "/verify-email");
    assert.equal(new URLSearchParams(link.hash.slice(1)).get("token"), token);
  }
  assert.match(sentEmail.html, /copy the entire link/i);
  assert.equal(sentEmail.replyTo, undefined);
  assert.equal(state.users[2].email_verified, false);
  assert.equal(state.apex_auth_sessions.length, 2);

  const blockedLogin = await request("/auth/login", {
    method: "POST",
    body: { identifier: "new@example.test", password: "valid-password" },
  });
  assert.equal(blockedLogin.status, 403);
  assert.match(blockedLogin.body.message, /verify your email/i);

  const verification = await request("/auth/verify-email", {
    method: "POST",
    body: { token },
  });
  assert.equal(verification.status, 200);
  assert.equal(state.users[2].email_verified, true);
  assert.equal((await request("/auth/verify-email", {
    method: "POST",
    body: { token },
  })).status, 200);

  const login = await request("/auth/login", {
    method: "POST",
    body: { identifier: "new@example.test", password: "valid-password" },
  });
  assert.equal(login.status, 200);
  assert.match(login.headers.get("set-cookie"), /HttpOnly/i);
  assert.equal(state.users.length, 3);
});

test("failed verification mail can be resent without creating another account", async t => {
  const { request, state } = await fixture(t);
  let shouldFail = true;
  let sentEmail;
  t.mock.method(emailService, "sendEmail", async message => {
    if (shouldFail) throw new Error("SMTP unavailable");
    sentEmail = message;
  });
  t.mock.method(console, "error", () => {});
  const result = await request("/auth/register", {
    method: "POST",
    body: {
      full_name: "New Member",
      email: "new@example.test",
      phone: "09123456789",
      password: "valid-password",
    },
  });

  assert.equal(result.status, 502);
  assert.equal(result.body.account_created, true);
  assert.equal(result.body.verification_email_sent, false);
  assert.match(result.body.message, /could not send the verification email/i);
  assert.equal(state.users[2].email_verified, false);
  assert.equal(state.users.length, 3);

  shouldFail = false;
  const resent = await request("/auth/resend-verification", {
    method: "POST",
    body: { email: "new@example.test" },
  });
  assert.equal(resent.status, 200);
  assert.match(sentEmail.text, /\/verify-email#token=/);
  assert.equal(state.apex_email_verifications.length, 1);
  assert.equal((await request("/auth/verify-email", {
    method: "POST",
    body: { token: "invalid-token" },
  })).status, 400);
});

test("verification links expire and resend does not reveal registered addresses", async t => {
  const { request, state } = await fixture(t);
  let sendCount = 0;
  let emailText;
  t.mock.method(emailService, "sendEmail", async message => {
    sendCount++;
    emailText = message.text;
  });
  const unknown = await request("/auth/resend-verification", {
    method: "POST",
    body: { email: "unknown@example.test" },
  });
  assert.equal(unknown.status, 200);
  assert.equal(sendCount, 0);

  const registered = await request("/auth/register", {
    method: "POST",
    body: {
      full_name: "New Member",
      email: "new@example.test",
      phone: "09123456789",
      password: "valid-password",
    },
  });
  assert.equal(registered.status, 201);
  const tokenMatch = emailText.match(/\/verify-email#token=([A-Za-z0-9_-]+)/);
  assert.ok(tokenMatch);
  const token = state.apex_email_verifications[0];
  token.expires_at_ms = Date.now() - 1;
  const expired = await request("/auth/verify-email", {
    method: "POST",
    body: { token: tokenMatch[1] },
  });
  assert.equal(expired.status, 400);
});

test("expired login lockouts give the account a fresh attempt window", async t => {
  const { request, state } = await fixture(t, { apex_login_attempts: [{ _id: digest("qa@example.test"), failures: 5, locked_until_ms: Date.now() - LOCKOUT_MS }] });
  const result = await request("/auth/login", { method: "POST", body: { identifier: "qa@example.test", password: "incorrect" } });
  assert.equal(result.status, 401);
  assert.equal(state.apex_login_attempts[0].failures, 1);
  assert.equal(state.apex_login_attempts[0].locked_until_ms, 0);
});

test("login, cookie refresh, protected account and logout work through the real HTTP app", async t => {
  const { request } = await fixture(t);
  const loggedIn = await request("/auth/login", { method: "POST", body: { identifier: "QA@example.test", password, remember_me: true } });
  assert.equal(loggedIn.status, 200);
  assert.equal(loggedIn.body.user.id, 7);
  assert.equal(loggedIn.body.user.password_hash, undefined);
  assert.match(loggedIn.headers.get("set-cookie"), /HttpOnly/i);
  assert.equal(loggedIn.headers.get("cache-control"), "no-store");
  const cookie = loggedIn.headers.get("set-cookie").split(";")[0];
  const refreshed = await request("/auth/refresh", { method: "POST", headers: { Cookie: cookie } });
  assert.equal(refreshed.status, 200);
  const token = refreshed.body.token;
  assert.equal((await request("/auth/me", { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await request("/auth/logout", { method: "POST", headers: { Cookie: refreshed.headers.get("set-cookie").split(";")[0] } })).status, 204);
  assert.equal((await request("/auth/me", { headers: { Authorization: `Bearer ${token}` } })).status, 401);
});

test("demo payment confirmation requires the owner and explicit confirmation", async t => {
  const paymentId = "qa-demo-payment";
  const { request, state } = await fixture(t, {
    apex_checkouts: [{
      _id: paymentId, id: paymentId, user_id: 7, kind: "order",
      resource_id: 1, method: "gcash", mode: "demo", status: "pending",
      amount_centavos: 2500,
    }],
  });

  const missingConfirmation = await request(`/payments/${paymentId}/confirm`, {
    method: "POST", user: 7, body: {},
  });
  assert.equal(missingConfirmation.status, 403);
  assert.equal(state.apex_checkouts[0].status, "pending");

  const wrongOwner = await request(`/payments/${paymentId}/confirm`, {
    method: "POST", user: 99, body: { confirmed: true },
  });
  assert.equal(wrongOwner.status, 404);
  assert.equal(state.apex_checkouts[0].status, "pending");

  const confirmed = await request(`/payments/${paymentId}/confirm`, {
    method: "POST", user: 7, body: { confirmed: true },
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.status, "paid");
  assert.equal(state.apex_checkouts[0].status, "paid");
});

test("hosted demo checkout activates a plan once for Maya and GCash without a provider call", async t => {
  const { request, state } = await fixture(t, { memberships: [] });
  process.env.NODE_ENV = "production";
  t.mock.method(maya, "createSession", () => { throw Error("Demo must not contact Maya"); });
  const config = await request("/payments/config");
  assert.equal(config.body.online_available, true);
  assert.equal(config.body.mode, "demo");
  assert.deepEqual(config.body.allowed_methods, ["maya", "gcash"]);
  for (const [user, method] of [[7, "maya"], [99, "gcash"]]) {
    const body = { plan_id: 1, payment_method: method, idempotency_key: `hosted-demo-${method}` };
    const created = await request("/member/memberships", { method: "POST", user, body });
    assert.equal(created.status, 201);
    assert.equal(created.body.membership_status, "pending");
    assert.match(created.body.checkout_url, /^\/payment\/return\?payment_id=/);
    const replay = await request("/member/memberships", { method: "POST", user, body });
    assert.equal(replay.body.payment_id, created.body.payment_id);
    const path = `/payments/${created.body.payment_id}/confirm`;
    assert.equal((await request(path, { method: "POST", user, body: {} })).status, 403);
    assert.equal((await request(path, { method: "POST", user: user === 7 ? 99 : 7, body: { confirmed: true } })).status, 404);
    for (let attempt = 0; attempt < 2; attempt++) {
      const paid = await request(path, { method: "POST", user, body: { confirmed: true } });
      assert.equal(paid.status, 200);
      assert.equal(paid.body.mode, "demo");
      assert.equal(paid.body.membership_status, "active");
    }
    assert.equal(state.memberships.filter(m => m.user_id === user).length, 1);
    assert.equal((await request("/member/attendance/qr", { user })).status, 200);
  }
});

test("live payment confirmation relies on Maya instead of the caller assertion", async t => {
  const paymentId = "qa-live-payment";
  const { request, state } = await fixture(t, {
    apex_checkouts: [{
      _id: paymentId, id: paymentId, user_id: 7, kind: "order",
      resource_id: 1, method: "maya", mode: "sandbox", status: "pending",
      amount_centavos: 2500, provider_session_id: "provider-checkout",
    }],
  });
  t.mock.method(maya, "config", () => ({
    mode: "sandbox", demo: false, available: true,
  }));
  t.mock.method(maya, "getSession", async () => ({
    id: "provider-checkout",
    requestReferenceNumber: paymentId,
    amount: 25,
    currency: "PHP",
    paymentStatus: "PAYMENT_PENDING",
  }));

  const response = await request(`/payments/${paymentId}/confirm`, {
    method: "POST", user: 7, body: { confirmed: true },
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.status, "pending");
  assert.equal(state.apex_checkouts[0].status, "pending");
});

test("checkout cannot reserve inventory for a closed branch", async t => {
  const { state } = await fixture(t);
  await assert.rejects(checkout.createOrder(7, { items: [{ product_id: 1, quantity: 2 }], location_id: 2, payment_method: "maya", idempotency_key: "closed-branch-001" }), { status: 400 });
  assert.equal(state.products[0].stock, 10);
  assert.equal(state.orders.length, 0);
});

test("walk-in rates remain informational when online purchase is disabled", async t => {
  const { request } = await fixture(t, { plans: [{ id: 1, name: "Walk-in", is_active: 1 }, { id: 2, name: "Student walk-in", is_active: 0 }] });
  assert.deepEqual((await request("/walk-in-rates")).body.map(row => row.id), [1, 2]);
  assert.deepEqual((await request("/plans")).body, []);
});

test("legacy UTC attendance produces the same Manila totals regardless of server timezone", async t => {
  const priorTZ = process.env.TZ;
  process.env.TZ = "Asia/Manila";
  t.after(() => priorTZ === undefined ? delete process.env.TZ : process.env.TZ = priorTZ);
  t.mock.method(Date, "now", () => Date.parse("2026-03-01T03:00:00Z"));
  const { request } = await fixture(t, { attendance: [{ id: 1, user_id: 7, check_in_time: "2026-02-28 17:15:00" }] });
  const result = await request("/member/attendance", { user: 7 });
  assert.equal(result.status, 200);
  assert.equal(result.body.this_month, 1);
  assert.equal(result.body.streak, 1);
  assert.equal(result.body.attendance[0].check_in_time, "2026-02-28T17:15:00.000Z");
});

test("a physical-card request stays single after retries and concurrent submissions", async t => {
  const { request, state } = await fixture(t);
  const options = { method: "POST", user: 7, body: { membership_id: 1, location_id: 1, delivery_method: "pickup" } };
  const results = await Promise.all([request("/member/physical-card-requests", options), request("/member/physical-card-requests", options)]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  assert.equal(state.physical_card_requests.length, 1);
  assert.equal((await request("/member/physical-card-requests", options)).status, 409);
});

test("mixed legacy membership and attendance records preserve each row's dates and branch", async t => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-03T03:00:00Z"));
  const { request } = await fixture(t, {
    memberships: [
      { id: 1, user_id: 7, plan_id: 1, status: "expired", start_date: "2020-01-01", end_date: "2020-01-31" },
      { id: 2, user_id: 7, plan_id: 1, status: "active", starts_at: "2026-12-01", expires_at: "2026-12-31" },
    ],
    attendance: [
      { id: 1, user_id: 7, check_in_time: "2026-12-01 17:00:00", location_id: 1 },
      { id: 2, user_id: 7, checked_in_at: "2026-12-02T17:00:00Z", branch_id: 1 },
    ],
  });
  const member = (await request("/member/membership", { user: 7 })).body.membership;
  assert.equal(member.start_date, "2026-12-01");
  assert.equal(member.end_date, "2026-12-31");
  const history = (await request("/member/attendance", { user: 7 })).body;
  assert.equal(history.streak, 2);
  assert.equal(history.this_month, 2);
  assert.equal(history.attendance[0].check_in_time, "2026-12-02T17:00:00.000Z");
  assert.ok(history.attendance.every(row => row.branch_name === "Open branch"));
});

test("coach requests preserve schedule and pending status after sparse legacy records", async t => {
  const { state, request } = await fixture(t, {
    coaches: [{ id: 1, full_name: "Coach", is_active: 1 }],
    coach_requests: [{ id: 1, user_id: 99, coach_id: 1, notes: "Legacy goal" }],
  });
  const body = { coach_id: 1, goal: " Build strength ", preferred_schedule: " Friday afternoon " };
  assert.equal((await request("/member/coach-requests", { user: 7, method: "POST", body })).status, 201);
  const saved = state.coach_requests.find(row => row.user_id === 7);
  assert.equal(saved.goal, "Build strength");
  assert.equal(saved.preferred_schedule, "Friday afternoon");
  assert.equal(saved.status, "pending");
  assert.equal(saved.membership_id, 1);
  assert.equal((await request("/member/coach-requests", { user: 7, method: "POST", body })).status, 409);
  assert.equal((await request("/member/coach-requests", { user: 7, method: "POST", body: { ...body, preferred_schedule: {} } })).status, 400);
});

test("physical-card delivery and account-scoped history work alongside legacy pickup records", async t => {
  const { state, request } = await fixture(t, {
    physical_card_requests: [
      { id: 1, user_id: 99, membership_id: 99, branch_id: 1, status: "completed", note: "Other account" },
      { id: 2, user_id: 7, membership_id: 1, branch_id: 1, status: "completed", note: "Legacy pickup" },
    ],
  });
  assert.equal((await request("/member/physical-card-requests")).status, 401);
  const submitted = await request("/member/physical-card-requests", {
    user: 7, method: "POST",
    body: { membership_id: 1, delivery_method: "delivery", address: " 123 Main Street ", notes: " Call on arrival " },
  });
  assert.equal(submitted.status, 201);
  const saved = state.physical_card_requests.find(row => row.id === submitted.body.request_id);
  assert.equal(saved.address, "123 Main Street");
  assert.equal(saved.notes, "Call on arrival");
  assert.equal(saved.status, "pending");
  const history = (await request("/member/physical-card-requests", { user: 7 })).body.requests;
  assert.equal(history.length, 2);
  assert.ok(history.every(row => row.user_id === 7));
  assert.equal(history[0].delivery_method, "delivery");
  assert.equal(history[1].delivery_method, "pickup");
  assert.equal(history[1].branch_name, "Open branch");
  assert.equal(history[1].notes, "Legacy pickup");
});

test("cards ready for collection or already shipped cannot be requested twice", async t => {
  const { state, request } = await fixture(t, {
    physical_card_requests: [{ id: 1, user_id: 7, membership_id: 1, status: "ready" }],
  });
  for (const status of ["ready", "shipped"]) {
    state.physical_card_requests[0].status = status;
    assert.equal((await request("/member/physical-card-requests", {
      user: 7, method: "POST", body: { membership_id: 1, delivery_method: "pickup", location_id: 1 },
    })).status, 409);
  }
  assert.equal(state.physical_card_requests.length, 1);
});

test("orders using only Mongo IDs retain payment status and cancelled orders release stock", async t => {
  const { state, request } = await fixture(t, {
    orders: [{ _id: 2, user_id: 7, total_amount: 50, status: "pending", location_id: 1 }],
    apex_checkouts: [{ _id: "legacy-checkout", id: "legacy-checkout", user_id: 7, kind: "order", resource_id: 2, status: "pending", mode: "demo", method: "maya" }],
  });
  const history = (await request("/orders", { user: 7 })).body.orders;
  assert.equal(history[0].id, 2);
  assert.equal(history[0].payment_id, "legacy-checkout");
  const payment = await checkout.createOrder(7, {
    items: [{ product_id: 1, quantity: 2 }], location_id: 1, payment_method: "maya", idempotency_key: "legacy-order-001",
  });
  const order = state.orders.find(row => row.id === payment.resource_id);
  assert.equal(order.payment_status, "pending");
  await checkout.cancelPayment(payment.id, 7);
  assert.equal(order.payment_status, "cancelled");
  assert.equal(state.products[0].stock, 10);
});

test("legacy membership records do not suppress verification metadata on new subscriptions", async t => {
  const { state } = await fixture(t, {
    memberships: [{ id: 1, user_id: 99, plan_id: 1, status: "active", start_date: "2020-01-01", end_date: "2099-12-31" }],
  });
  const payment = await checkout.createMembership(7, { plan_id: 1, payment_method: "maya", idempotency_key: "legacy-member-001" });
  const member = state.memberships.find(row => row.id === payment.resource_id);
  assert.equal(member.student_verification, "not_required");
  assert.match(member.qr_token, /^[a-f0-9]{64}$/);
});
