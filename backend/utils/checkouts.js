const crypto = require("crypto");
const atlas = require("./atlasStore");
const maya = require("./maya");
const { isStudent, validateStudentProof } = require("./studentProof");
const { membershipDate } = require("./dates");

const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
const hash = (value) =>
  crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const money = (value) => {
  const cents = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw fail("Invalid checkout price.", 422);
  return cents;
};
const idFilter = (id) => ({ $or: [{ _id: id }, { id }] });
const manilaDate = () =>
  new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
const isWalkInPlan = (plan) =>
  [plan?.category, plan?.code, plan?.name].some((value) =>
    /walk[\s_-]*in/i.test(String(value || "")),
  );
function isActive(value) {
  return value === undefined || Number(value) === 1;
}
function enumValue(_columns, _field, value) {
  return value;
}
function paymentMethod(input, shop = false) {
  const method = input || "maya";
  const online =
    method === "maya" || (method === "gcash" && maya.config().demo);
  if (online) {
    maya.requireConfigured();
    return method;
  }
  if (!shop && ["cash", "pay-at-branch"].includes(method)) return "cash";
  throw fail(
    shop
      ? "Shop orders require online payment."
      : "Choose Maya online payment or payment at the gym.",
  );
}
function requestKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(value))
    throw fail(
      "A valid checkout request key is required. Please refresh and try again.",
    );
  return value;
}
async function transaction(action) {
  return atlas.withTransaction(({ database, session }) =>
    action({ database, session }),
  );
}
async function getById(collection, id, session) {
  return collection.findOne(idFilter(id), { session });
}
async function paymentById(id, userId, session) {
  const query = idFilter(id);
  if (userId != null) query.user_id = userId;
  const payment = await (await atlas.collection("apex_checkouts")).findOne(
    query,
    { session },
  );
  if (!payment) throw fail("Payment not found.", 404);
  return payment;
}
async function existingRequest(database, userId, kind, key, requestHash, session) {
  const payment = await database.collection("apex_checkouts").findOne(
    { user_id: userId, kind, idempotency_key: key },
    { session },
  );
  if (payment && payment.request_hash !== requestHash)
    throw fail(
      "This checkout request was already used for different details. Start a new checkout.",
      409,
    );
  return payment;
}
async function nextRow(database, collectionName, values, session) {
  const id = await atlas.nextId(collectionName, session);
  const row = { _id: id, id, ...values };
  await database.collection(collectionName).insertOne(row, { session });
  return row;
}
async function addPayment(database, values, session) {
  const row = {
    _id: crypto.randomUUID(),
    id: null,
    currency: "PHP",
    status: "pending",
    mode: maya.config().mode,
    created_at: new Date(),
    updated_at: new Date(),
    ...values,
  };
  row.id = row._id;
  await database.collection("apex_checkouts").insertOne(row, { session });
  return row;
}
async function bumpUserRevision(database, userId, field, session) {
  await database.collection("users").updateOne(
    { _id: Number(userId) },
    { $inc: { [field]: 1 } },
    { session },
  );
}
function dateOnly(value) {
  return membershipDate(value);
}
async function expireMemberships(database, userId, session) {
  const today = manilaDate();
  const memberships = await database
    .collection("memberships")
    .find({ user_id: userId, status: "active" }, { session })
    .toArray();
  for (const member of memberships) {
    const end = member.end_date ?? member.expires_at ?? member.end_at;
    if (dateOnly(end) && dateOnly(end) < today)
      await database.collection("memberships").updateOne(
        { _id: member._id, status: "active" },
        { $set: { status: "expired" } },
        { session },
      );
  }
}
async function createMembership(userId, body, renewal = false) {
  const method = paymentMethod(body.payment_method);
  const key = requestKey(body.idempotency_key);
  const requestHash = hash({
    renewal,
    plan_id: body.plan_id,
    duration_days: body.duration_days,
    method,
    student_proof: body.student_proof,
  });
  return transaction(async ({ database, session }) => {
    await bumpUserRevision(database, userId, "_apex_membership_revision", session);
    await expireMemberships(database, userId, session);
    const duplicate = await existingRequest(
      database,
      userId,
      "membership",
      key,
      requestHash,
      session,
    );
    if (duplicate) {
      if (duplicate.status === "pending")
        await assertMembershipCheckoutEligible(duplicate, database, session);
      return duplicate;
    }

    const existing = await database
      .collection("memberships")
      .findOne(
        { user_id: userId, status: { $in: ["active", "pending"] } },
        { sort: { _id: -1 }, session },
      );
    if (existing)
      throw fail(
        existing.status === "active"
          ? "Your membership is still active. You can renew after it expires."
          : "You already have a pending membership. Resume its payment from My Membership.",
        409,
      );

    let current;
    if (renewal) {
      current = await database.collection("memberships").findOne(
        { user_id: userId, status: "expired" },
        { sort: { _id: -1 }, session },
      );
      if (!current) throw fail("No membership to renew.", 404);
    }
    const planId = Number(current?.plan_id || body.plan_id);
    if (!Number.isSafeInteger(planId) || planId < 1)
      throw fail("Invalid membership plan.");
    const plan = await getById(
      database.collection("plans"),
      planId,
      session,
    );
    if (isWalkInPlan(plan))
      throw fail(
        "Walk-in access is paid at the gym and cannot be purchased or renewed online.",
        422,
      );
    if (!plan || !isActive(plan.is_active ?? plan.active))
      throw fail("Plan not found.", 404);
    const days = Number(plan.duration_days || plan.days || 30);
    if (!Number.isInteger(days) || days < 1 || days > 3660)
      throw fail("Plan duration is invalid.", 422);
    if (renewal && Number(body.duration_days) !== days)
      throw fail("Choose the duration of your current membership plan.", 422);

    const proof = isStudent(plan)
      ? validateStudentProof(body.student_proof)
      : null;
    const amount = money(plan.price);
    const membershipShape = await database
      .collection("memberships")
      .findOne(
        {},
        {
          projection: {
            start_date: 1,
            starts_at: 1,
            start_at: 1,
            end_date: 1,
            expires_at: 1,
            end_at: 1,
            student_verification: 1,
            qr_token: 1,
          },
          session,
        },
      );
    const startField =
      membershipShape && "start_date" in membershipShape
        ? "start_date"
        : membershipShape && "starts_at" in membershipShape
          ? "starts_at"
          : membershipShape && "start_at" in membershipShape
            ? "start_at"
            : "start_date";
    const endField =
      membershipShape && "end_date" in membershipShape
        ? "end_date"
        : membershipShape && "expires_at" in membershipShape
          ? "expires_at"
          : membershipShape && "end_at" in membershipShape
            ? "end_at"
            : "end_date";
    const memberValues = {
      user_id: userId,
      plan_id: planId,
      status: "pending",
      [startField]: null,
      [endField]: null,
      created_at: new Date(),
      updated_at: new Date(),
      student_verification: proof ? "verified" : "not_required",
      qr_token: crypto.randomBytes(32).toString("hex"),
    };
    const member = await nextRow(
      database,
      "memberships",
      memberValues,
      session,
    );
    if (proof) {
      await database.collection("apex_student_proofs").insertOne(
        {
          _id: member.id,
          membership_id: member.id,
          user_id: userId,
          filename: proof.name,
          mime_type: proof.type,
          document: proof.data,
          review_status: "submitted",
          created_at: new Date(),
        },
        { session },
      );
    }
    return addPayment(
      database,
      {
        user_id: userId,
        kind: "membership",
        resource_id: member.id,
        method,
        amount_centavos: amount,
        idempotency_key: key,
        request_hash: requestHash,
        duration_days: days,
        renewal_from_id: current?.id ?? current?._id ?? null,
        line_items: [{ name: plan.name, amount, currency: "PHP", quantity: 1 }],
      },
      session,
    );
  });
}
async function assertMembershipCheckoutEligible(
  payment,
  database,
  session,
) {
  if (payment.kind !== "membership" || payment.status !== "pending") return;
  await expireMemberships(database, payment.user_id, session);
  const member = await database.collection("memberships").findOne(
    {
      ...idFilter(payment.resource_id),
      user_id: payment.user_id,
    },
    { session },
  );
  if (!member || member.status !== "pending")
    throw fail("Membership is no longer pending.", 409);
  const plan = await getById(
    database.collection("plans"),
    member.plan_id,
    session,
  );
  if (!plan || isWalkInPlan(plan))
    throw fail(
      "Walk-in access is paid at the gym. Cancel this checkout and visit reception.",
      422,
    );
  const active = await database.collection("memberships").findOne(
    {
      user_id: payment.user_id,
      status: "active",
      _id: { $ne: member._id },
    },
    { session, projection: { _id: 1 } },
  );
  if (active)
    throw fail("Your membership is still active. You can renew after it expires.", 409);
}
function normalizeItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 50)
    throw fail("Add between 1 and 50 items to your cart.");
  const result = new Map();
  for (const item of items) {
    const id = Number(item?.product_id),
      quantity = Number(item?.quantity);
    if (
      !Number.isSafeInteger(id) ||
      id < 1 ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 100
    )
      throw fail("Invalid product or quantity.");
    result.set(id, (result.get(id) || 0) + quantity);
    if (result.get(id) > 100) throw fail("Quantity limit exceeded.");
  }
  return [...result]
    .sort(([a], [b]) => a - b)
    .map(([product_id, quantity]) => ({ product_id, quantity }));
}
async function createOrder(userId, body) {
  const method = paymentMethod(body.payment_method, true);
  const key = requestKey(body.idempotency_key);
  const items = normalizeItems(body.items);
  const location = Number(body.location_id);
  if (!Number.isSafeInteger(location) || location < 1)
    throw fail("Choose a pickup branch.");
  const requestHash = hash({ items, location, method });
  return transaction(async ({ database, session }) => {
    await bumpUserRevision(database, userId, "_apex_order_revision", session);
    const duplicate = await existingRequest(
      database,
      userId,
      "order",
      key,
      requestHash,
      session,
    );
    if (duplicate) return duplicate;

    const branch = await getById(
      database.collection("locations"),
      location,
      session,
    );
    if (!branch || !isActive(branch.is_active ?? branch.active ?? branch.is_available))
      throw fail("Choose an available pickup branch.");
    const products = [];
    for (const item of items) {
      const product = await getById(
        database.collection("products"),
        item.product_id,
        session,
      );
      if (
        !product ||
        Number(product.stock) < item.quantity ||
        !isActive(product.is_active ?? product.active)
      )
        throw fail(
          `Product unavailable or insufficient stock: ${product?.name || item.product_id}`,
          409,
        );
      products.push({
        ...item,
        activeField: product.is_active !== undefined ? "is_active" : "active",
        name: product.name,
        amount: money(product.price),
        currency: "PHP",
      });
    }
    const amount = products.reduce(
      (sum, product) => sum + product.amount * product.quantity,
      0,
    );
    if (!Number.isSafeInteger(amount)) throw fail("Invalid checkout price.", 422);

    const orders = database.collection("orders");
    const orderShape = await orders.findOne(
      {},
      {
        projection: {
          status: 1,
          fulfillment_status: 1,
          location_id: 1,
          branch_id: 1,
          payment_status: 1,
        },
        session,
      },
    );
    const statusField =
      orderShape && "fulfillment_status" in orderShape
        ? "fulfillment_status"
        : "status";
    const locationField =
      orderShape &&
      "branch_id" in orderShape &&
      !("location_id" in orderShape)
        ? "branch_id"
        : "location_id";
    const orderId = await atlas.nextId("orders", session);
    const order = {
      _id: orderId,
      id: orderId,
      user_id: userId,
      total_amount: amount / 100,
      [locationField]: location,
      [statusField]: "pending",
      payment_status: "pending",
      created_at: new Date(),
      updated_at: new Date(),
    };
    await database.collection("orders").insertOne(order, { session });
    for (const product of products) {
      const itemId = await atlas.nextId("order_items", session);
      await database.collection("order_items").insertOne(
        {
          _id: itemId,
          id: itemId,
          order_id: orderId,
          product_id: product.product_id,
          product_name: product.name,
          unit_price: product.amount / 100,
          quantity: product.quantity,
        },
        { session },
      );
      const updated = await database.collection("products").updateOne(
        {
          $and: [
            {
              $or: [
                { _id: product.product_id },
                { id: product.product_id },
              ],
            },
            { stock: { $gte: product.quantity } },
            {
              [product.activeField]: {
                $nin: [0, "0", false],
              },
            },
          ],
        },
        { $inc: { stock: -product.quantity } },
        { session },
      );
      if (updated.matchedCount !== 1) {
        const activeProduct = await getById(
          database.collection("products"),
          product.product_id,
          session,
        );
        if (
          !activeProduct ||
          Number(activeProduct.stock) < product.quantity ||
          !isActive(activeProduct.is_active ?? activeProduct.active)
        )
          throw fail(
            `Product unavailable or insufficient stock: ${product.name}`,
            409,
          );
        throw fail("Stock changed during checkout.", 409);
      }
    }
    return addPayment(
      database,
      {
        user_id: userId,
        kind: "order",
        resource_id: orderId,
        method,
        amount_centavos: amount,
        idempotency_key: key,
        request_hash: requestHash,
        line_items: products.map(
          ({ name, amount: price, currency, quantity }) => ({
            name,
            amount: price,
            currency,
            quantity,
          }),
        ),
      },
      session,
    );
  });
}
function assertMode(payment) {
  if (payment.mode !== maya.config().mode)
    throw fail(
      "This payment belongs to another payment environment. Contact the gym.",
      409,
    );
}
async function resumePayment(id, userId) {
  let payment = await paymentById(id, userId);
  if (payment.status !== "pending" || payment.method === "cash") return payment;
  await transaction(async ({ database, session }) =>
    assertMembershipCheckoutEligible(payment, database, session),
  );
  assertMode(payment);
  maya.requireConfigured();
  if (payment.mode === "demo")
    return {
      ...payment,
      checkout_url: `/payment/return?payment_id=${payment.id}`,
    };
  if (payment.provider_session_id && payment.checkout_url) return payment;
  const create = await transaction(async ({ database, session }) => {
    const collection = database.collection("apex_checkouts");
    const locked = await paymentById(id, userId, session);
    if (locked.provider_session_id) return false;
    if ((locked.session_state || "new") !== "new")
      throw fail(
        "Maya checkout is still being reconciled. Check payment status or contact the gym before starting another payment.",
        409,
      );
    const result = await collection.updateOne(
      { _id: locked._id, status: "pending", session_state: { $in: ["new", null] } },
      { $set: { session_state: "creating", updated_at: new Date() } },
      { session },
    );
    if (result.modifiedCount !== 1) return false;
    return true;
  });
  if (create) {
    try {
      const created = await maya.createSession(payment);
      await transaction(async ({ database, session }) => {
        await database.collection("apex_checkouts").updateOne(
          { _id: payment._id, status: "pending", session_state: "creating" },
          {
            $set: {
              provider_session_id: created.checkoutId,
              checkout_url: created.redirectUrl,
              session_state: "ready",
              updated_at: new Date(),
            },
          },
          { session },
        );
      });
    } catch (error) {
      // An ambiguous timeout must not create another potentially chargeable session.
      if (error.definitive)
        await transaction(async ({ database, session }) => {
          await database.collection("apex_checkouts").updateOne(
            { _id: payment._id, status: "pending", session_state: "creating" },
            { $set: { session_state: "new", updated_at: new Date() } },
            { session },
          );
        });
      error.payment_id = id;
      throw error;
    }
  }
  return paymentById(id, userId);
}
async function fulfillPaid(id, providerPaymentId, mode) {
  const owner = await paymentById(id, null);
  return transaction(async ({ database, session }) => {
    if (owner.kind === "membership")
      await bumpUserRevision(
        database,
        owner.user_id,
        "_apex_membership_revision",
        session,
      );
    const payments = database.collection("apex_checkouts");
    const payment = await paymentById(id, null, session);
    if (payment.mode !== mode) throw fail("Payment environment mismatch.", 409);
    if (payment.status === "paid") return payment;
    if (payment.status !== "pending")
      throw fail("This checkout is no longer payable.", 409);

    if (payment.kind === "membership") {
      await assertMembershipCheckoutEligible(payment, database, session);
      const member = await database.collection("memberships").findOne(
        {
          ...idFilter(payment.resource_id),
          user_id: payment.user_id,
          status: "pending",
        },
        { session },
      );
      if (!member) throw fail("Membership is no longer pending.", 409);
      const start = manilaDate();
      const end = new Date(
        new Date(`${start}T00:00:00Z`).getTime() +
          (Number(payment.duration_days) - 1) * 86400000,
      )
        .toISOString()
        .slice(0, 10);
      const fields = { status: "active", updated_at: new Date() };
      if ("start_date" in member) fields.start_date = start;
      else if ("starts_at" in member) fields.starts_at = start;
      else if ("start_at" in member) fields.start_at = start;
      if ("end_date" in member) fields.end_date = end;
      else if ("expires_at" in member) fields.expires_at = end;
      else if ("end_at" in member) fields.end_at = end;
      const result = await database.collection("memberships").updateOne(
        { _id: member._id, status: "pending" },
        { $set: fields },
        { session },
      );
      if (result.modifiedCount !== 1)
        throw fail("Membership is no longer pending.", 409);
    } else {
      const orders = database.collection("orders");
      const order = await orders.findOne(
        {
          ...idFilter(payment.resource_id),
          user_id: payment.user_id,
        },
        { session },
      );
      if (order && "payment_status" in order)
        await orders.updateOne(
          { _id: order._id },
          { $set: { payment_status: "paid", updated_at: new Date() } },
          { session },
        );
    }

    const result = await payments.updateOne(
      { _id: payment._id, status: "pending" },
      {
        $set: {
          status: "paid",
          provider_payment_id: providerPaymentId,
          updated_at: new Date(),
        },
      },
      { session },
    );
    if (result.modifiedCount !== 1)
      throw fail("This checkout is no longer payable.", 409);
    return {
      ...payment,
      status: "paid",
      provider_payment_id: providerPaymentId,
    };
  });
}
async function cancelLocal(payment) {
  return transaction(async ({ database, session }) => {
    const payments = database.collection("apex_checkouts");
    const locked = await paymentById(payment.id, payment.user_id, session);
    if (locked.status !== "pending") return locked;
    const transitioned = await payments.updateOne(
      { _id: locked._id, status: "pending" },
      { $set: { status: "cancelled", updated_at: new Date() } },
      { session },
    );
    if (transitioned.modifiedCount !== 1)
      return paymentById(payment.id, payment.user_id, session);

    if (locked.kind === "membership") {
      await database.collection("memberships").updateOne(
        {
          ...idFilter(locked.resource_id),
          user_id: locked.user_id,
          status: "pending",
        },
        { $set: { status: "cancelled", updated_at: new Date() } },
        { session },
      );
    } else {
      const items = await database
        .collection("order_items")
        .find({ order_id: locked.resource_id }, { session })
        .toArray();
      for (const item of items)
        await database.collection("products").updateOne(
          idFilter(item.product_id),
          { $inc: { stock: Number(item.quantity) } },
          { session },
        );
      const orders = database.collection("orders");
      const order = await orders.findOne(idFilter(locked.resource_id), {
        session,
      });
      if (order) {
        const statusField =
          "fulfillment_status" in order ? "fulfillment_status" : "status";
        await orders.updateOne(
          { _id: order._id },
        { $set: { [statusField]: "cancelled", payment_status: "cancelled", updated_at: new Date() } },
          { session },
        );
      }
    }
    return { ...locked, status: "cancelled" };
  });
}
async function syncPayment(id, userId) {
  let payment = await paymentById(id, userId);
  if (
    payment.status !== "pending" ||
    payment.mode === "demo" ||
    payment.method === "cash"
  )
    return payment;
  assertMode(payment);
  let session;
  if (!payment.provider_session_id) {
    if (payment.session_state === "new" || !payment.session_state) return payment;
    const sessions = await maya.findSession(payment.id);
    if (!Array.isArray(sessions) || sessions.length !== 1) return payment;
    session = sessions[0];
    if (session.requestReferenceNumber !== payment.id)
      throw fail("Maya payment reference mismatch.", 409);
    await transaction(async ({ database, session: mongoSession }) => {
      await database.collection("apex_checkouts").updateOne(
        { _id: payment._id, status: "pending", provider_session_id: null },
        {
          $set: {
            provider_session_id: session.id,
            session_state: "ready",
            updated_at: new Date(),
          },
        },
        { session: mongoSession },
      );
    });
    payment = await paymentById(id, userId);
  } else session = await maya.getSession(payment.provider_session_id);
  if (maya.verifiedPayment(session, payment))
    return fulfillPaid(id, session.id, payment.mode);
  if (
    [
      "PAYMENT_CANCELLED",
      "PAYMENT_EXPIRED",
      "PAYMENT_FAILED",
      "AUTH_FAILED",
    ].includes(session.paymentStatus)
  )
    return cancelLocal(payment);
  return payment;
}
async function cancelPayment(id, userId) {
  let payment = await syncPayment(id, userId);
  if (payment.status === "paid")
    throw fail("This payment is already complete.", 409);
  if (payment.status === "cancelled") return payment;
  if (payment.mode !== "demo" && payment.method !== "cash") {
    if (payment.provider_session_id) {
      await maya.expireSession(payment.provider_session_id);
      payment = await syncPayment(id, userId);
      if (payment.status !== "cancelled")
        throw fail(
          "Maya has not confirmed cancellation. Check payment status again.",
          409,
        );
      return payment;
    }
    if (payment.session_state !== "new" && payment.session_state)
      throw fail(
        "Wait for Maya payment reconciliation before cancelling.",
        409,
      );
  }
  return cancelLocal(payment);
}
async function confirmPayment(id, userId, confirmed) {
  let payment = await paymentById(id, userId);
  if (payment.status !== "pending") return payment;
  if (payment.method === "cash")
    throw fail("Pay at the gym to complete this membership.", 409);

  if (payment.mode === "demo") {
    if (!maya.config().demo || confirmed !== true)
      throw fail("Confirm your payment before continuing.", 403);
    return fulfillPaid(id, `demo-${id}`, "demo");
  }

  payment = await syncPayment(id, userId);
  if (payment.status !== "pending" || payment.provider_session_id) return payment;
  return resumePayment(id, userId);
}
async function describePayment(payment) {
  const result = {
    payment_id: payment.id,
    id: payment.id,
    kind: payment.kind,
    resource_id: payment.resource_id,
    status: payment.status,
    payment_status: payment.status,
    payment_method: payment.method,
    mode: payment.mode,
    amount_centavos: Number(payment.amount_centavos),
    total_amount: Number(payment.amount_centavos) / 100,
    checkout_url:
      payment.status === "pending" && payment.method !== "cash"
        ? payment.mode === "demo"
          ? `/payment/return?payment_id=${payment.id}`
          : payment.checkout_url
        : null,
  };
  result[payment.kind === "membership" ? "membership_id" : "order_id"] =
    payment.resource_id;
  if (payment.kind === "membership") {
    const member = await (await atlas.collection("memberships")).findOne(
      {
        ...idFilter(payment.resource_id),
        user_id: payment.user_id,
      },
      { projection: { status: 1, student_verification: 1 } },
    );
    result.membership_status = member?.status;
    result.student_verification = member?.student_verification;
  }
  return result;
}
async function attachPayment(resource, kind, session) {
  if (!resource) return resource;
  const payment = await (await atlas.collection("apex_checkouts")).findOne(
    { kind, resource_id: resource.id ?? resource._id, user_id: resource.user_id },
    {
      session,
      projection: {
        id: 1,
        status: 1,
        method: 1,
        mode: 1,
        checkout_url: 1,
      },
    },
  );
  return payment
    ? {
        ...resource,
        payment_id: payment.id,
        payment_status: payment.status,
        payment_method: payment.method,
        payment_mode: payment.mode,
        checkout_url:
          payment.mode === "demo"
            ? `/payment/return?payment_id=${payment.id}`
            : payment.checkout_url,
      }
    : resource;
}

module.exports = {
  fail,
  money,
  enumValue,
  paymentMethod,
  normalizeItems,
  createMembership,
  createOrder,
  paymentById,
  resumePayment,
  fulfillPaid,
  syncPayment,
  confirmPayment,
  cancelPayment,
  describePayment,
  attachPayment,
  transaction,
};
