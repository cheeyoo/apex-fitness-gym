const mongo = require("../config/mongo");

const numericIdCollections = [
  "users",
  "plans",
  "coaches",
  "equipment",
  "locations",
  "products",
  "categories",
  "memberships",
  "attendance",
  "cart_items",
  "carts",
  "coach_requests",
  "physical_card_requests",
  "coach_applications",
  "contact_messages",
  "orders",
  "order_items",
  "payments",
];

const indexes = [
  ["users", { email: 1 }, { unique: true, name: "users_email_unique" }],
  ["users", { role: 1, full_name: 1 }, { name: "users_role_name" }],
  ["products", { sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: "string" } }, name: "products_sku_unique" }],
  ["products", { is_active: 1, category_id: 1 }, { name: "products_catalog" }],
  ["categories", { slug: 1 }, { unique: true, partialFilterExpression: { slug: { $type: "string" } }, name: "categories_slug_unique" }],
  ["apex_auth_accounts", { username: 1 }, { unique: true, partialFilterExpression: { username: { $type: "string" } }, name: "auth_username_unique" }],
  ["apex_auth_sessions", { user_id: 1, revoked_at_ms: 1, expires_at_ms: 1 }, { name: "auth_user_sessions" }],
  ["apex_refresh_tokens", { session_id: 1 }, { name: "refresh_session" }],
  ["apex_carts", { user_id: 1, product_id: 1 }, { unique: true, name: "cart_owner_product_unique" }],
  ["apex_checkouts", { user_id: 1, kind: 1, idempotency_key: 1 }, { unique: true, name: "checkout_request_unique" }],
  ["apex_checkouts", { kind: 1, resource_id: 1 }, { unique: true, name: "checkout_resource_unique" }],
  ["apex_checkouts", { provider_session_id: 1 }, { unique: true, partialFilterExpression: { provider_session_id: { $type: "string" } }, name: "checkout_provider_session_unique" }],
  ["apex_student_proofs", { user_id: 1 }, { name: "student_proof_owner" }],
  ["memberships", { user_id: 1, status: 1, end_date: 1 }, { name: "membership_owner_status" }],
  ["attendance", { user_id: 1, check_in_time: -1 }, { name: "attendance_owner_time" }],
  ["coach_requests", { user_id: 1, status: 1 }, { name: "coach_request_owner_status" }],
  ["orders", { user_id: 1, created_at: -1 }, { name: "orders_owner_date" }],
  ["order_items", { order_id: 1 }, { name: "order_items_order" }],
  ["physical_card_requests", { user_id: 1, status: 1 }, { name: "physical_cards_owner_status" }],
];

async function collection(name) {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new TypeError("Invalid collection name.");
  }
  const database = await mongo.connect();
  return database.collection(name);
}

async function withTransaction(action) {
  if (typeof action !== "function") {
    throw new TypeError("A transaction callback is required.");
  }
  const client = await mongo.getClient();
  const session = client.startSession();
  try {
    return await session.withTransaction(
      () => action({ database: client.db(mongo.databaseName()), session }),
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      },
    );
  } finally {
    await session.endSession();
  }
}

async function nextId(name, session) {
  if (!numericIdCollections.includes(name)) {
    throw new TypeError(`Numeric IDs are not configured for "${name}".`);
  }
  const database = await mongo.connect();
  const counters = database.collection("apex_counters");
  const counter = await counters.findOneAndUpdate(
    { _id: name },
    { $inc: { sequence: 1 } },
    { upsert: true, returnDocument: "after", session },
  );
  return counter.sequence;
}

async function ensureIndexes() {
  const database = await mongo.connect();
  for (const [name, keys, options] of indexes) {
    await database.collection(name).createIndex(keys, options);
  }

  const counters = database.collection("apex_counters");
  for (const name of numericIdCollections) {
    const documents = database.collection(name);
    const [[lastMongoId], [lastLegacyId]] = await Promise.all([
      documents.find({ _id: { $type: "number" } }, { projection: { _id: 1 } })
        .sort({ _id: -1 }).limit(1).toArray(),
      documents.find({ id: { $type: "number" } }, { projection: { id: 1 } })
        .sort({ id: -1 }).limit(1).toArray(),
    ]);
    const sequence = Math.max(0, Number(lastMongoId?._id) || 0, Number(lastLegacyId?.id) || 0);
    await counters.updateOne(
      { _id: name },
      { $max: { sequence } },
      { upsert: true },
    );
  }
}

module.exports = { collection, ensureIndexes, nextId, withTransaction };
