const express = require("express");
const jwt = require("jsonwebtoken");
const auth = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const atlasStore = require("../utils/atlasStore");
const checkout = require("../utils/checkouts");
const { manilaDate } = require("../utils/membershipPolicy");

const router = express.Router();
router.use(auth, requireAdmin);
let attendanceGuardIndexPromise;

const workflowRules = {
  "coach-requests": {
    collection: "coach_requests",
    transitions: { pending: ["approved", "rejected"], approved: ["completed", "cancelled"] },
  },
  "physical-card-requests": {
    collection: "physical_card_requests",
    transitions: {
      pending: ["processing", "cancelled"], requested: ["processing", "cancelled"],
      approved: ["processing", "ready", "shipped", "cancelled"],
      processing: ["ready", "shipped", "cancelled"], ready: ["completed"], shipped: ["completed"],
    },
  },
  "contact-messages": {
    collection: "contact_messages",
    defaultStatus: "new",
    transitions: { new: ["resolved"], resolved: ["new"] },
  },
  "coach-applications": {
    collection: "coach_applications",
    transitions: { pending: ["approved", "rejected"] },
  },
};

function recordId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function idFilter(id) {
  return { $or: [{ _id: id }, { id }] };
}

function fail(message, status = 409) {
  return Object.assign(new Error(message), { status });
}

function respondError(res, error, message) {
  if (!error.status) console.error(message, error.message);
  return res.status(error.status || 500).json({ message: error.status ? error.message : message });
}

function cleanRow(row) {
  const { _id, ...result } = row;
  return { ...result, id: row.id ?? _id };
}

router.get("/workspace", async (_req, res) => {
  try {
    const names = ["orders", "coach_requests", "physical_card_requests", "contact_messages", "coach_applications", "attendance"];
    const entries = await Promise.all(names.map(async (name) => {
      const rows = await (await atlasStore.collection(name)).find({}).sort({ id: -1, _id: -1 }).limit(100).toArray();
      return [name, rows.map(cleanRow)];
    }));
    const result = Object.fromEntries(entries);
    result.pending_payments = (await (await atlasStore.collection("apex_checkouts"))
      .find({ kind: "membership", method: "cash", status: "pending" }, {
        projection: { id: 1, _id: 1, user_id: 1, resource_id: 1, amount_centavos: 1, method: 1, mode: 1, status: 1, created_at: 1 },
      }).sort({ created_at: -1 }).limit(100).toArray()).map(cleanRow);
    const allRows = [...Object.values(result).flat()];
    const userIds = [...new Set(allRows.map((row) => row.user_id).filter((id) => id != null))];
    const orderIds = result.orders.map((row) => row.id);
    const [users, locations, coaches, items, payments, memberships, plans] = await Promise.all([
      (await atlasStore.collection("users")).find({ $or: [{ _id: { $in: userIds } }, { id: { $in: userIds } }] }, { projection: { _id: 1, id: 1, full_name: 1, email: 1 } }).toArray(),
      (await atlasStore.collection("locations")).find({}).toArray(),
      (await atlasStore.collection("coaches")).find({}).toArray(),
      (await atlasStore.collection("order_items")).find({ order_id: { $in: orderIds } }).toArray(),
      (await atlasStore.collection("apex_checkouts")).find({ kind: "order", resource_id: { $in: orderIds } }, { projection: { resource_id: 1, status: 1, method: 1, mode: 1 } }).toArray(),
      (await atlasStore.collection("memberships")).find({ $or: [{ _id: { $in: result.pending_payments.map((row) => row.resource_id) } }, { id: { $in: result.pending_payments.map((row) => row.resource_id) } }] }).toArray(),
      (await atlasStore.collection("plans")).find({}).toArray(),
    ]);
    const lookup = (rows, id) => rows.find((row) => String(row.id ?? row._id) === String(id));
    for (const row of allRows) {
      const user = lookup(users, row.user_id);
      const location = lookup(locations, row.location_id ?? row.branch_id);
      const coach = lookup(coaches, row.coach_id);
      row.full_name ??= row.name ?? user?.full_name;
      row.email ??= user?.email;
      row.branch_name = location?.branch_name ?? location?.name;
      row.coach_name = coach?.full_name ?? coach?.name;
    }
    for (const order of result.orders) {
      const payment = payments.find((row) => row.resource_id === order.id);
      order.payment_status = payment?.status ?? order.payment_status ?? (order.status === "paid" ? "paid" : "pending");
      order.payment_method = payment?.method ?? order.payment_method;
      order.payment_mode = payment?.mode ?? order.payment_mode;
      order.fulfillment_status ??= order.status === "paid" ? "pending" : order.status;
      order.total_amount ??= order.total;
      order.items = items.filter((item) => item.order_id === order.id).map(cleanRow);
    }
    for (const payment of result.pending_payments) {
      const membership = lookup(memberships, payment.resource_id);
      payment.plan_name = lookup(plans, membership?.plan_id)?.name;
    }
    for (const inquiry of result.contact_messages) inquiry.status ??= "new";
    return res.json(result);
  } catch (error) {
    return respondError(res, error, "Could not load the staff workspace.");
  }
});

router.post("/payments/:id/confirm-cash", async (req, res) => {
  const id = req.params.id;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || req.body?.confirmed !== true)
    return res.status(400).json({ message: "Confirm that the full cash payment was received." });
  try {
    const payment = await checkout.paymentById(id, null);
    if (payment.method !== "cash" || payment.kind !== "membership")
      throw fail("Only cash membership payments can be confirmed by staff.");
    const paid = await checkout.fulfillPaid(payment.id, `cash-staff-${req.user.id}-${payment.id}`, payment.mode);
    return res.json({ message: "Cash payment confirmed and membership activated.", payment: { id: paid.id, status: paid.status, resource_id: paid.resource_id } });
  } catch (error) {
    return respondError(res, error, "Could not confirm the cash payment.");
  }
});

router.patch("/orders/:id/status", async (req, res) => {
  const id = recordId(req.params.id);
  const status = req.body?.status;
  if (!id || !["ready", "picked_up"].includes(status))
    return res.status(400).json({ message: "Choose a valid order and pickup status." });
  try {
    const updated = await atlasStore.withTransaction(async ({ database, session }) => {
      const orders = database.collection("orders");
      const order = await orders.findOne(idFilter(id), { session });
      if (!order) throw fail("Order not found.", 404);
      const payment = await database.collection("apex_checkouts").findOne({ kind: "order", resource_id: id }, { session });
      const paymentStatus = payment?.status ?? order.payment_status ?? (order.status === "paid" ? "paid" : "pending");
      if (paymentStatus !== "paid") throw fail("The order must be paid before staff can prepare or release it.");
      const field = Object.hasOwn(order, "fulfillment_status") ? "fulfillment_status" : "status";
      const current = order[field] === "paid" ? "pending" : order[field];
      if (current === status) return cleanRow(order);
      const allowed = { pending: ["ready"], processing: ["ready"], ready: ["picked_up"], ready_for_pickup: ["picked_up"] };
      if (!allowed[current]?.includes(status)) throw fail("This order cannot move to that pickup status. Refresh the workspace.");
      const values = { [field]: status, updated_at: new Date(), updated_by: req.user.id };
      if (status === "picked_up") values.picked_up_at = new Date();
      const result = await orders.updateOne({ _id: order._id, [field]: order[field] }, { $set: values }, { session });
      if (!result.matchedCount) throw fail("The order changed. Refresh the workspace.");
      return cleanRow({ ...order, ...values });
    });
    return res.json({ message: "Order pickup status updated.", order: updated });
  } catch (error) {
    return respondError(res, error, "Could not update the order.");
  }
});

for (const [path, rule] of Object.entries(workflowRules)) {
  router.patch(`/${path}/:id/status`, async (req, res) => {
    const id = recordId(req.params.id);
    const status = req.body?.status;
    const notes = req.body?.staff_notes;
    if (!id || typeof status !== "string" || !Object.values(rule.transitions).flat().includes(status) ||
        (notes !== undefined && (typeof notes !== "string" || notes.length > 2000)))
      return res.status(400).json({ message: "Choose a valid status and keep staff notes under 2000 characters." });
    try {
      const record = await atlasStore.withTransaction(async ({ database, session }) => {
        const collection = database.collection(rule.collection);
        const row = await collection.findOne(idFilter(id), { session });
        if (!row) throw fail("Request not found.", 404);
        const current = row.status ?? rule.defaultStatus ?? "pending";
        if (current === status) return cleanRow(row);
        if (!rule.transitions[current]?.includes(status)) throw fail("This request cannot move to that status. Refresh the workspace.");
        if (path === "physical-card-requests" &&
            ((status === "shipped" && row.delivery_method !== "delivery") || (status === "ready" && row.delivery_method === "delivery")))
          throw fail("Choose a status that matches the card's pickup or delivery method.");
        const values = { status, updated_at: new Date(), updated_by: req.user.id };
        if (notes !== undefined) values.staff_notes = notes.trim();
        const result = await collection.updateOne({ _id: row._id, status: row.status ?? null }, { $set: values }, { session });
        if (!result.matchedCount) throw fail("The request changed. Refresh the workspace.");
        return cleanRow({ ...row, ...values });
      });
      return res.json({ message: "Request status updated.", request: record });
    } catch (error) {
      return respondError(res, error, "Could not update the request.");
    }
  });
}

function qrSecret() {
  const secret = process.env.QR_SIGNING_SECRET;
  if (!secret || secret.length < 32) {
    throw Object.assign(new Error("QR_SIGNING_SECRET must be at least 32 characters."), {
      status: 503,
    });
  }
  return secret;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function dateKey(value) {
  if (value instanceof Date) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  if (typeof value !== "string") return "";
  const dateOnly = value.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnly) return dateOnly[1];
  const timestamp = value.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:Z|([+-]\d{2}:\d{2}))?$/);
  if (timestamp) {
    const time = timestamp[2].length === 5 ? `${timestamp[2]}:00` : timestamp[2];
    const parsed = new Date(`${timestamp[1]}T${time}${timestamp[3] || "Z"}`);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(parsed);
    }
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

function membershipEndField(membership) {
  return ["end_date", "expires_at", "end_at"].find((field) =>
    Object.prototype.hasOwnProperty.call(membership, field),
  );
}

async function activeMembership(database, userId, session) {
  const memberships = database.collection("memberships");
  const records = await memberships.find(
    { user_id: userId, status: "active" },
    { session },
  ).toArray();
  const today = manilaDate();
  const valid = [];
  for (const membership of records) {
    const endField = membershipEndField(membership);
    if (!endField) throw new Error("Membership expiration field is not available.");
    const endDate = dateKey(membership[endField]);
    if (endDate && endDate < today) {
      await memberships.updateOne(
        { _id: membership._id, status: "active" },
        { $set: { status: "expired" } },
        { session },
      );
    } else if (endDate && endDate >= today) {
      valid.push(membership);
    }
  }
  valid.sort((left, right) => Number(right.id ?? right._id) - Number(left.id ?? left._id));
  return valid[0] || null;
}

function todayAttendanceFilter(userId, today) {
  const start = new Date(`${today}T00:00:00+08:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const sqlDate = (date) => date.toISOString().slice(0, 19).replace("T", " ");
  const fields = ["check_in_time", "checked_in_at", "checkin_time"];
  return {
    user_id: userId,
    $or: fields.flatMap((field) => [
      { [field]: { $gte: start, $lt: end } },
      { [field]: { $gte: sqlDate(start), $lt: sqlDate(end) } },
    ]),
  };
}

async function createAttendance({ database, session }, { userId, locationId, method, expectedMembershipId }) {
  const user = await database.collection("users").findOne(
    { _id: userId },
    { session, projection: { _id: 1, id: 1, full_name: 1, email: 1 } },
  );
  if (!user) {
    throw Object.assign(new Error("Member account not found."), { status: 404 });
  }

  const membership = await activeMembership(database, userId, session);
  if (!membership) {
    throw Object.assign(new Error("Member does not have an active membership."), { status: 409 });
  }
  const membershipId = membership.id ?? membership._id;
  if (expectedMembershipId && Number(membershipId) !== expectedMembershipId) {
    throw Object.assign(new Error("The QR code is no longer linked to the active membership."), { status: 409 });
  }

  if (locationId) {
    const location = await database.collection("locations").findOne(
      { _id: locationId },
      { session },
    );
    const activeField = location && ["is_active", "active", "is_available"].find((field) =>
      Object.prototype.hasOwnProperty.call(location, field),
    );
    if (!location || (activeField && Number(location[activeField]) !== 1)) {
      throw Object.assign(new Error("Choose an active gym location."), { status: 400 });
    }
  }

  const today = manilaDate();
  const priorAttendance = await database.collection("attendance").findOne(
    todayAttendanceFilter(userId, today),
    { session, projection: { _id: 1 } },
  );
  if (priorAttendance) {
    throw Object.assign(new Error("This member already checked in today."), { status: 409 });
  }

  const guardId = `${userId}:${today}`;
  try {
    await database.collection("apex_attendance_guards").insertOne(
      { _id: guardId, user_id: userId, attendance_day: today },
      { session },
    );
  } catch (error) {
    if (error.code === 11000) {
      throw Object.assign(new Error("This member already checked in today."), { status: 409 });
    }
    throw error;
  }

  const id = await atlasStore.nextId("attendance", session);
  const checkInTime = new Date().toISOString().slice(0, 19).replace("T", " ");
  const attendance = {
    _id: id,
    id,
    user_id: userId,
    membership_id: membershipId,
    check_in_time: checkInTime,
    location_id: locationId || null,
    check_in_method: method,
  };
  await database.collection("attendance").insertOne(attendance, { session });
  await database.collection("apex_attendance_guards").updateOne(
    { _id: guardId },
    { $set: { attendance_id: id } },
    { session },
  );
  return {
    id,
    user_id: userId,
    full_name: user.full_name,
    check_in_time: checkInTime,
    location_id: locationId || null,
    membership_id: membershipId,
    method,
  };
}

async function recordAttendance(options) {
  try {
    if (!attendanceGuardIndexPromise) {
      attendanceGuardIndexPromise = (async () => {
        const guards = await atlasStore.collection("apex_attendance_guards");
        await guards.createIndex(
          { user_id: 1, attendance_day: 1 },
          { unique: true, name: "attendance_member_day_unique" },
        );
      })();
    }
    try {
      await attendanceGuardIndexPromise;
    } catch (error) {
      attendanceGuardIndexPromise = null;
      throw error;
    }
    return await atlasStore.withTransaction(async (context) =>
      createAttendance(context, options),
    );
  } catch (error) {
    if (error.code === 11000 && !error.status) {
      throw Object.assign(new Error("This member already checked in today."), { status: 409 });
    }
    throw error;
  }
}

router.get("/members", async (req, res) => {
  const search = String(req.query.search || "").trim();
  if (search.length < 2 || search.length > 100) {
    return res.status(400).json({ message: "Enter at least two characters to search members." });
  }
  try {
    const expression = new RegExp(escapeRegex(search), "i");
    const members = await (await atlasStore.collection("users"))
      .find(
        { role: "member", $or: [{ full_name: expression }, { email: expression }] },
        { projection: { _id: 1, id: 1, full_name: 1, email: 1 } },
      )
      .sort({ full_name: 1 })
      .limit(20)
      .toArray();
    return res.json({
      members: members.map((member) => ({
        id: member.id ?? member._id,
        full_name: member.full_name,
        email: member.email,
      })),
    });
  } catch (error) {
    console.error("admin member search", error.message);
    return res.status(500).json({ message: "Member search is unavailable." });
  }
});

router.post("/attendance", async (req, res) => {
  const userId = Number(req.body?.user_id);
  const locationId = req.body?.location_id ? Number(req.body.location_id) : null;
  if (!Number.isSafeInteger(userId) || userId < 1 ||
      (locationId !== null && (!Number.isSafeInteger(locationId) || locationId < 1))) {
    return res.status(400).json({ message: "Choose a valid member and location." });
  }

  try {
    const record = await recordAttendance({
      userId,
      locationId,
      method: "staff",
    });
    return res.status(201).json({ attendance: record });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error("admin attendance", error.message);
    return res.status(500).json({ message: "Could not record attendance." });
  }
});

router.post("/attendance/scan", async (req, res) => {
  const token = String(req.body?.token || "");
  const locationId = req.body?.location_id ? Number(req.body.location_id) : null;
  if (!token || token.length > 2048 ||
      (locationId !== null && (!Number.isSafeInteger(locationId) || locationId < 1))) {
    return res.status(400).json({ message: "Scan a valid member QR code." });
  }

  let credential;
  try {
    credential = jwt.verify(token, qrSecret(), {
      algorithms: ["HS256"],
      issuer: "apex-api",
      audience: "apex-attendance",
    });
  } catch (error) {
    return res.status(error.status || 400).json({
      message: error.status ? error.message : "This QR code is invalid or expired. Ask the member to refresh it.",
    });
  }
  if (
    credential.purpose !== "membership-check-in" ||
    !Number.isSafeInteger(credential.userId) ||
    !Number.isSafeInteger(credential.membershipId)
  ) {
    return res.status(400).json({ message: "This QR code is not valid for attendance." });
  }

  try {
    const record = await recordAttendance({
      userId: credential.userId,
      locationId,
      method: "qr",
      expectedMembershipId: credential.membershipId,
    });
    return res.status(201).json({ attendance: record });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error("admin attendance scan", error.message);
    return res.status(500).json({ message: "Could not record the scanned attendance." });
  }
});

module.exports = router;
