const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const atlasStore = require("../utils/atlasStore");
const emailService = require("../utils/email");
const storage = require("../utils/cloudinaryStorage");
const { createMemoryAtlas } = require("../test-support/atlasMemory");

const secret = "isolated-admin-workflow-tests-no-real-credentials";
process.env.JWT_SECRET = secret;

async function fixture(t, overrides = {}) {
  const state = {
    users: [
      { id: 1, role: "admin", full_name: "Staff", email: "staff@example.test", password: "never expose this" },
      { id: 2, role: "member", full_name: "Member", email: "member@example.test", password: "never expose this" },
    ],
    apex_auth_sessions: [1, 2].map((id) => ({ _id: `admin-test-${id}`, user_id: id, revoked_at_ms: null, expires_at_ms: Date.now() + 60000 })),
    plans: [{ id: 1, name: "Monthly", category: "monthly", price: 100, duration_days: 30, is_active: 1 }],
    locations: [{ id: 1, branch_name: "Main gym", is_active: 1 }],
    coaches: [{ id: 1, full_name: "Coach", is_active: 1 }],
    memberships: [{ id: 10, user_id: 2, plan_id: 1, status: "pending", start_date: null, end_date: null }],
    orders: [{ id: 20, user_id: 2, location_id: 1, status: "pending", total_amount: 25 }],
    order_items: [{ id: 1, order_id: 20, product_id: 1, product_name: "Water", quantity: 1 }],
    apex_checkouts: [
      { id: "cash-membership", user_id: 2, kind: "membership", resource_id: 10, method: "cash", mode: "sandbox", status: "pending", duration_days: 30, amount_centavos: 10000 },
      { id: "shop-payment", user_id: 2, kind: "order", resource_id: 20, method: "maya", mode: "sandbox", status: "paid", amount_centavos: 2500 },
    ],
    coach_requests: [{ id: 1, user_id: 2, coach_id: 1, status: "pending", preferred_schedule: "Monday" }],
    physical_card_requests: [
      { id: 1, user_id: 2, status: "pending", delivery_method: "pickup", location_id: 1 },
      { id: 2, user_id: 2, status: "pending", delivery_method: "delivery", address: "Test address" },
    ],
    coach_applications: [{ id: 1, full_name: "Applicant", status: "pending" }],
    contact_messages: [{ id: 1, name: "Legacy name", email: "inquiry@example.test", message: "Help" }],
    attendance: [], equipment: [], products: [], categories: [],
    ...overrides,
  };
  const atlas = createMemoryAtlas(state);
  t.mock.method(atlasStore, "collection", atlas.collection);
  t.mock.method(atlasStore, "withTransaction", atlas.withTransaction);
  t.mock.method(atlasStore, "nextId", atlas.nextId);
  t.mock.method(emailService, "sendEmail", async () => ({ id: "test-delivery" }));
  const app = express();
  app.use(express.json());
  app.use("/api/admin", require("../routes/apexAdmin"));
  app.use("/api", require("../routes/apexPublic"));
  app.use("/api", require("../routes/apexAi"));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  async function request(path, { method = "GET", body, user = 1 } = {}) {
    const form = body instanceof FormData;
    const headers = body !== undefined && !form ? { "Content-Type": "application/json" } : {};
    if (user) headers.Authorization = `Bearer ${jwt.sign({ id: user, sid: `admin-test-${user}` }, secret, { expiresIn: "5m", algorithm: "HS256", issuer: "apex-api", audience: "apex-client" })}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  return { state, request };
}

test("staff workspace is authorized on the server and exposes useful joins without account credentials", async (t) => {
  const { request } = await fixture(t);
  assert.equal((await request("/admin/workspace", { user: null })).status, 401);
  assert.equal((await request("/admin/workspace", { user: 2 })).status, 403);
  const response = await request("/admin/workspace");
  assert.equal(response.status, 200);
  assert.equal(response.body.orders[0].full_name, "Member");
  assert.equal(response.body.orders[0].payment_status, "paid");
  assert.equal(response.body.orders[0].branch_name, "Main gym");
  assert.equal(response.body.orders[0].items[0].product_name, "Water");
  assert.equal(response.body.pending_payments[0].plan_name, "Monthly");
  assert.equal(response.body.pending_payments[0].method, "cash");
  assert.equal(response.body.contact_messages[0].status, "new");
  assert.equal(response.body.contact_messages[0].full_name, "Legacy name");
  assert.doesNotMatch(JSON.stringify(response.body), /never expose|password|provider_payment_id/);
});

test("cash confirmation activates the membership once and refuses provider payments", async (t) => {
  const { request, state } = await fixture(t);
  const path = "/admin/payments/cash-membership/confirm-cash";
  assert.equal((await request(path, { method: "POST", body: { confirmed: true }, user: 2 })).status, 403);
  assert.equal((await request(path, { method: "POST", body: {} })).status, 400);
  assert.equal((await request("/admin/payments/shop-payment/confirm-cash", { method: "POST", body: { confirmed: true } })).status, 409);
  const results = await Promise.all([1, 2].map(() => request(path, { method: "POST", body: { confirmed: true } })));
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(state.apex_checkouts[0].status, "paid");
  assert.equal(state.memberships[0].status, "active");
  assert.match(state.memberships[0].start_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(state.apex_checkouts[0].provider_payment_id, /^cash-staff-1-/);
  assert.equal((await request("/admin/workspace")).body.pending_payments.length, 0);
});

test("order fulfillment requires verified payment and ready-before-pickup transitions", async (t) => {
  const { request, state } = await fixture(t);
  const change = (status) => request("/admin/orders/20/status", { method: "PATCH", body: { status } });
  assert.equal((await change("picked_up")).status, 409);
  state.apex_checkouts[1].status = "pending";
  state.orders[0].payment_status = "paid";
  assert.equal((await change("ready")).status, 409, "checkout ledger overrides stale order flags");
  state.apex_checkouts[1].status = "paid";
  assert.equal((await change("ready")).status, 200);
  assert.equal((await change("picked_up")).status, 200);
  assert.equal(state.orders[0].status, "picked_up");
  assert.equal(state.orders[0].updated_by, 1);
  assert.ok(state.orders[0].picked_up_at instanceof Date);
  assert.equal((await change("ready")).status, 409);
  assert.equal((await change("cancelled")).status, 400);
});

test("request workflows preserve state on invalid transitions and support review and completion", async (t) => {
  const { request, state } = await fixture(t);
  const change = (path, status, extra = {}) => request(`/admin/${path}/1/status`, { method: "PATCH", body: { status, ...extra } });
  assert.equal((await change("coach-requests", "completed")).status, 409);
  assert.equal((await change("coach-requests", "approved", { staff_notes: " Monday at 9 AM " })).status, 200);
  assert.equal(state.coach_requests[0].staff_notes, "Monday at 9 AM");
  assert.equal((await change("coach-requests", "completed")).status, 200);
  assert.equal((await change("coach-applications", "approved")).status, 200);
  assert.equal((await change("coach-applications", "rejected")).status, 409);
  assert.equal((await change("contact-messages", "resolved")).status, 200);
  assert.equal((await change("contact-messages", "new")).status, 200);
  assert.equal((await change("contact-messages", "resolved", { staff_notes: "x".repeat(2001) })).status, 400);
});

test("physical card fulfillment distinguishes pickup from delivery and reaches completion", async (t) => {
  const { request, state } = await fixture(t);
  const change = (id, status) => request(`/admin/physical-card-requests/${id}/status`, { method: "PATCH", body: { status } });
  assert.equal((await change(1, "processing")).status, 200);
  assert.equal((await change(1, "shipped")).status, 409);
  assert.equal((await change(1, "ready")).status, 200);
  assert.equal((await change(1, "completed")).status, 200);
  assert.equal((await change(2, "processing")).status, 200);
  assert.equal((await change(2, "ready")).status, 409);
  assert.equal((await change(2, "shipped")).status, 200);
  assert.equal((await change(2, "completed")).status, 200);
  assert.deepEqual(state.physical_card_requests.map((row) => row.status), ["completed", "completed"]);
});

test("mixed-schema public catalogs honor each document's active flag and fallback id", async (t) => {
  const { request } = await fixture(t, { coaches: [
    { id: 1, full_name: "Numeric active", is_active: 1 },
    { id: 2, name: "Boolean active", active: true },
    { id: 3, name: "Hidden", active: false },
    { _id: 4, name: "String active", is_available: "1" },
    { id: 5, name: "Hidden string", is_active: "0" },
  ] });
  const response = await request("/coaches", { user: null });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.map((row) => row.id).sort(), [1, 2, 4]);
  assert.equal(response.body.find((row) => row.id === 4).slug, "4");
});

test("new contact messages keep subjects and timestamps alongside legacy documents", async (t) => {
  const { request, state } = await fixture(t);
  const response = await request("/contact", { method: "POST", user: null, body: { full_name: "New sender", email: "sender@example.test", subject: "Important subject", message: "Question" } });
  assert.equal(response.status, 201);
  const row = state.contact_messages.at(-1);
  assert.equal(row.subject, "Important subject");
  assert.equal(row.full_name, "New sender");
  assert.equal(row.status, "new");
  assert.ok(row.created_at instanceof Date);
});

test("coach applications keep certifications and file metadata alongside legacy documents", async (t) => {
  const { request, state } = await fixture(t);
  t.mock.method(storage, "isConfigured", () => true);
  t.mock.method(emailService, "isConfigured", () => true);
  t.mock.method(storage, "uploadPrivateDocument", async () => ({ public_id: "private/resume", secure_url: "https://example.test/private", format: "pdf" }));
  const form = new FormData();
  for (const [key, value] of Object.entries({ full_name: "Applicant", email: "applicant@example.test", phone: "09000000000", specialization: "Strength", experience_years: "2", certifications: "Certified trainer", introduction: "Experienced trainer" })) form.append(key, value);
  form.append("cv", new Blob(["%PDF-1.7 test"], { type: "application/pdf" }), "resume.pdf");
  const response = await request("/coach-applications", { method: "POST", user: null, body: form });
  assert.equal(response.status, 201);
  const row = state.coach_applications.at(-1);
  assert.equal(row.certifications, "Certified trainer");
  assert.equal(row.cv_public_id, "private/resume");
  assert.equal(row.cv_format, "pdf");
  assert.equal(row.cv_url, "https://example.test/private");
  assert.ok(row.created_at instanceof Date);
});

test("FAQ context uses row-level aliases and excludes inactive mixed-schema data", async (t) => {
  const { request } = await fixture(t, { coaches: [{ id: 1, full_name: "Old format", is_active: 1 }, { id: 2, name: "New format", active: true }, { id: 3, name: "Hidden format", active: false }] });
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_MODEL = "test-model";
  t.after(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.GEMINI_MODEL; else process.env.GEMINI_MODEL = originalModel;
  });
  const originalFetch = global.fetch;
  let context;
  t.mock.method(global, "fetch", async (url, options) => {
    if (!String(url).startsWith("https://generativelanguage.googleapis.com/")) return originalFetch(url, options);
    context = JSON.parse(options.body).systemInstruction.parts[0].text;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Current coaches are listed on our Coaches page." }] } }] }));
  });
  const response = await request("/faq-chat", { method: "POST", user: null, body: { messages: [{ role: "user", text: "Who are the coaches?" }] } });
  assert.equal(response.status, 200);
  assert.match(context, /Old format/);
  assert.match(context, /New format/);
  assert.doesNotMatch(context, /Hidden format/);
});
