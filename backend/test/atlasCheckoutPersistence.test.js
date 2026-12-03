const assert = require("node:assert/strict");
const { test } = require("node:test");
const atlas = require("../utils/atlasStore");
const maya = require("../utils/maya");
const checkout = require("../utils/checkouts");

function matches(document, query) {
  for (const [key, condition] of Object.entries(query || {})) {
    if (key === "$or") {
      if (!condition.some((branch) => matches(document, branch))) return false;
      continue;
    }
    if (key === "$and") {
      if (!condition.every((branch) => matches(document, branch))) return false;
      continue;
    }
    const value = document[key];
    if (
      condition &&
      typeof condition === "object" &&
      !(condition instanceof Date) &&
      !Array.isArray(condition)
    ) {
      for (const [operator, expected] of Object.entries(condition)) {
        if (operator === "$in" && !expected.includes(value)) return false;
        if (operator === "$nin" && expected.includes(value)) return false;
        if (operator === "$gte" && !(value >= expected)) return false;
        if (operator === "$ne" && value === expected) return false;
        if (operator === "$exists" && (value !== undefined) !== expected)
          return false;
      }
    } else if (value !== condition) return false;
  }
  return true;
}

function makeDatabase() {
  const state = {
    users: [{ _id: 7, id: 7 }],
    locations: [{ _id: 1, id: 1, name: "Central" }],
    products: [
      {
        _id: 1,
        id: 1,
        name: "Protein Bar",
        price: 12.5,
        stock: 5,
        is_active: 1,
      },
    ],
    orders: [],
    order_items: [],
    apex_checkouts: [],
  };
  const database = {
    collection(name) {
      if (!state[name]) state[name] = [];
      const documents = state[name];
      return {
        async findOne(query, options = {}) {
          let found = documents.find((document) => matches(document, query));
          if (found && options.sort) {
            const [[key, direction]] = Object.entries(options.sort);
            found = documents
              .filter((document) => matches(document, query))
              .sort((a, b) => direction * ((a[key] || 0) - (b[key] || 0)))[0];
          }
          if (!found || !options.projection) return found || null;
          return Object.fromEntries(
            Object.keys(options.projection)
              .filter((key) => found[key] !== undefined)
              .map((key) => [key, found[key]]),
          );
        },
        find(query) {
          return {
            async toArray() {
              return documents.filter((document) => matches(document, query));
            },
          };
        },
        async insertOne(document) {
          documents.push(structuredClone(document));
          return { insertedId: document._id };
        },
        async updateOne(query, update) {
          const document = documents.find((entry) => matches(entry, query));
          if (!document) return { matchedCount: 0, modifiedCount: 0 };
          for (const [key, value] of Object.entries(update.$set || {}))
            document[key] = value;
          for (const [key, value] of Object.entries(update.$inc || {}))
            document[key] = (document[key] || 0) + value;
          return { matchedCount: 1, modifiedCount: 1 };
        },
      };
    },
  };
  return { database, state };
}

test("Atlas order checkout snapshots items, is idempotent, and restocks once", async (t) => {
  const { database, state } = makeDatabase();
  let orderId = 0;
  let itemId = 0;
  t.mock.method(atlas, "collection", async (name) => database.collection(name));
  t.mock.method(atlas, "withTransaction", (action) =>
    action({ database, session: {} }),
  );
  t.mock.method(atlas, "nextId", async (name) =>
    name === "orders" ? ++orderId : ++itemId,
  );
  t.mock.method(maya, "config", () => ({ demo: true, mode: "demo" }));
  t.mock.method(maya, "requireConfigured", () => {});

  const body = {
    items: [{ product_id: 1, quantity: 2 }],
    location_id: 1,
    payment_method: "maya",
    idempotency_key: "atlas-order-test-001",
  };
  const first = await checkout.createOrder(7, body);
  const duplicate = await checkout.createOrder(7, body);
  assert.equal(first.id, duplicate.id);
  assert.equal(state.products[0].stock, 3);
  assert.equal(state.orders[0].total_amount, 25);
  assert.equal(state.order_items[0].product_name, "Protein Bar");
  assert.equal(state.order_items[0].unit_price, 12.5);

  await checkout.cancelPayment(first.id, 7);
  await checkout.cancelPayment(first.id, 7);
  assert.equal(state.products[0].stock, 5);
  assert.equal(state.apex_checkouts[0].status, "cancelled");
});
