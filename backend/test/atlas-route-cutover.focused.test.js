const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const Module = require("node:module");
const path = require("node:path");

const state = {
  plans: [
    { _id: 1, id: 1, name: "Monthly", category: "monthly", price: 100, duration_days: 30, is_active: 1 },
    { _id: 2, id: 2, name: "Walk-in", category: "walk-in", price: 20, days: 1, perks: ["Single-day access"], is_active: 1 },
    { _id: 3, id: 3, name: "Student Walk-in", category: "walk-in", price: 15, days: 1, perks: ["Student access"], is_active: 0 },
  ],
  coaches: [],
  equipment: [],
  locations: [],
  categories: [
    { _id: 1, id: 1, name: "Drinks", slug: "drinks", is_active: 1 },
    { _id: 2, id: 2, name: "Supplements", slug: "supplements", is_active: 1 },
  ],
  products: [
    { _id: 1, id: 1, name: "Water", price: 5, category_id: 1, is_active: 1, created_at: "2026-01-02" },
    { _id: 2, id: 2, name: "Protein", price: 10, category_id: 2, is_active: 1, created_at: "2026-01-01" },
    { _id: 3, id: 3, name: "Retired", price: 1, category_id: 1, is_active: 0 },
  ],
  contact_messages: [],
  coach_applications: [],
};
const sentEmails = [];
const counters = new Map();

function matches(document, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = document[key];
    if (expected instanceof RegExp) return expected.test(String(actual ?? ""));
    if (expected && typeof expected === "object" && "$regex" in expected) {
      return expected.$regex.test(String(actual ?? ""));
    }
    if (expected && typeof expected === "object" && "$in" in expected) {
      return expected.$in.some((value) => String(value) === String(actual));
    }
    return String(actual) === String(expected);
  });
}

function makeCollection(name) {
  return {
    async findOne(filter = {}, options = {}) {
      const document = state[name].find((item) => matches(item, filter));
      if (!document) return null;
      if (!options.projection) return { ...document };
      return Object.fromEntries(
        Object.keys(options.projection)
          .filter((key) => key in document)
          .map((key) => [key, document[key]]),
      );
    },
    async insertOne(document) {
      state[name].push({ ...document });
      return { insertedId: document._id };
    },
    find(filter = {}) {
      let sortOrder = {};
      let limit = Infinity;
      return {
        collation() { return this; },
        sort(order) { sortOrder = order; return this; },
        limit(count) { limit = count; return this; },
        async toArray() {
          const rows = state[name].filter((document) => matches(document, filter));
          const [field, direction] = Object.entries(sortOrder)[0] || [];
          if (field) rows.sort((a, b) => {
            const left = a[field];
            const right = b[field];
            const comparison = typeof left === "string" && typeof right === "string"
              ? left.localeCompare(right, "en", { sensitivity: "base" })
              : left === right ? 0 : left < right ? -1 : 1;
            return comparison * direction;
          });
          return rows.slice(0, limit).map((row) => ({ ...row }));
        },
      };
    },
  };
}

const atlasStore = {
  async collection(name) { return makeCollection(name); },
  async withTransaction(action) {
    return action({ database: { collection: makeCollection }, session: {} });
  },
  async nextId(name) {
    const id = (counters.get(name) || 0) + 1;
    counters.set(name, id);
    return id;
  },
};
const emailService = {
  escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  },
  async sendEmail(message) { sentEmails.push(message); },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "../utils/atlasStore") return atlasStore;
  if (request === "../utils/email") return emailService;
  if (request === "../config/db") return {
    query() { throw new Error("Route unexpectedly accessed MySQL."); },
    execute() { throw new Error("Route unexpectedly accessed MySQL."); },
  };
  return originalLoad.call(this, request, parent, isMain);
};

let products;
let apexPublic;
let apexAi;
try {
  products = require(path.join(__dirname, "..", "routes", "products"));
  apexPublic = require(path.join(__dirname, "..", "routes", "apexPublic"));
  apexAi = require(path.join(__dirname, "..", "routes", "apexAi"));
} finally {
  Module._load = originalLoad;
}

test("Atlas-backed public and product routes preserve query and persistence behavior", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/products", products);
  app.use("/public", apexPublic);
  app.use("/ai", apexAi);
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const request = async (url, options) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${url}`, options);
    return { status: response.status, body: await response.json() };
  };

  const publicPlans = await request("/public/plans");
  assert.deepEqual(publicPlans.body.map((plan) => plan.id), [1]);
  assert.equal("_id" in publicPlans.body[0], false);

  const walkInRates = await request("/public/walk-in-rates");
  assert.deepEqual(walkInRates.body.map((plan) => plan.id), [2, 3]);
  assert.equal(walkInRates.body[0].duration_days, 1);
  assert.deepEqual(walkInRates.body[0].benefits, ["Single-day access"]);
  assert.equal(walkInRates.body[1].is_active, 0);
  assert.deepEqual(walkInRates.body[1].benefits, ["Student access"]);
  assert.equal("_id" in walkInRates.body[0], false);

  const filtered = await request("/products?category=drinks&search=wat&sort=price_asc");
  assert.deepEqual(filtered.body.map((product) => product.id), [1]);
  assert.equal(filtered.body[0].category_name, "Drinks");
  assert.equal(filtered.body[0].category_slug, "drinks");
  assert.equal("_id" in filtered.body[0], false);
  assert.equal((await request("/products/1")).body.category_name, "Drinks");
  assert.equal((await request("/products/invalid")).status, 400);
  assert.equal((await request("/products/3")).status, 404);

  const saved = await request("/public/contact", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      full_name: "Test Member",
      email: "member@example.com",
      subject: " Question ",
      message: " Hello ",
    }),
  });
  assert.equal(saved.status, 201);
  assert.equal(state.contact_messages[0].id, 1);
  assert.equal(state.contact_messages[0]._id, 1);
  assert.equal(state.contact_messages[0].message, "Hello");
  assert.equal(sentEmails.length, 2);

  const previousKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_MODEL;
  const previousFetch = global.fetch;
  let prompt;
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_MODEL = "test-model";
  global.fetch = async (url, options) => {
    if (!String(url).includes("generativelanguage.googleapis.com")) {
      return previousFetch(url, options);
    }
    prompt = JSON.parse(options.body);
    return {
      ok: true,
      async json() {
        return { candidates: [{ content: { parts: [{ text: "Hello." }] } }] };
      },
    };
  };
  try {
    const chat = await request("/ai/faq-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", text: "What plans are available?" }] }),
    });
    assert.equal(chat.status, 200);
    assert.equal(chat.body.answer, "Hello.");
    const instructions = prompt.systemInstruction.parts[0].text;
    assert.match(instructions, /Monthly/);
    assert.match(instructions, /walkInRates/);
    assert.match(instructions, /"name":"Walk-in"/);
    assert.match(instructions, /15/);
    assert.match(instructions, /not online memberships/);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previousModel;
  }
});
