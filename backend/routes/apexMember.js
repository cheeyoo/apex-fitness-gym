const checkout = require("../utils/checkouts");
const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const auth = require("../middleware/auth");
const atlasStore = require("../utils/atlasStore");
const { expireMemberships, isWalkInPlan, manilaDate } = require("../utils/membershipPolicy");
const { utcDate } = require("../utils/dates");

const router = express.Router();
router.use(auth);

const idOf = (document) => document?.id ?? document?._id;
const publicDocument = (document) => {
  if (!document) return null;
  const { _id, ...result } = document;
  if (result.id == null) result.id = _id;
  return result;
};
const field = (document, ...names) => names.find((name) => document?.[name] !== undefined) || null;
const hasField = (document, name) => Object.prototype.hasOwnProperty.call(document || {}, name);
const sessionOptions = (session) => (session ? { session } : {});
const sortIdDescending = (left, right) => Number(idOf(right)) - Number(idOf(left));
const fieldFromRows = (rows, ...names) =>
  names.find((name) => rows.some((row) => hasField(row, name))) || null;

async function findById(collection, id, options = {}) {
  return (
    (await collection.findOne({ _id: id }, options)) ||
    (await collection.findOne({ id }, options))
  );
}

async function membership(user_id, session) {
  await expireMemberships(user_id, session);
  const memberships = await atlasStore.collection("memberships");
  const plans = await atlasStore.collection("plans");
  const rows = await memberships
    .find({ user_id }, sessionOptions(session))
    .toArray();
  if (!rows.length) return null;

  const memberFields = [
    ...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => key !== "_id"))),
  ];
  const start = fieldFromRows(rows, "start_date", "starts_at", "start_at");
  const end = fieldFromRows(rows, "end_date", "expires_at", "end_at");
  const order = { active: 0, pending: 1, expired: 2, cancelled: 3 };
  rows.sort(
    (left, right) =>
      (order[left.status] ?? 4) - (order[right.status] ?? 4) ||
      sortIdDescending(left, right),
  );
  const current = rows[0];
  const plan = await findById(plans, current.plan_id, sessionOptions(session));
  if (!plan) return null;

  const result = publicDocument(current);
  result.plan_name = plan.name;
  result.price = plan.price;
  for (const [output, candidates] of [
    ["plan_category", ["category"]],
    ["plan_code", ["code"]],
    ["plan_active", ["is_active", "active"]],
    ["duration_days", ["duration_days", "days"]],
    ["benefits", ["benefits", "perks"]],
    ["student_only", ["student_only"]],
  ]) {
    const source = field(plan, ...candidates);
    if (source) result[output] = plan[source];
  }
  if (start) result.start_date = current[start];
  if (end) result.end_date = current[end];
  result.can_renew =
    current.status === "expired" &&
    (!field(plan, "is_active", "active") ||
      Number(plan[field(plan, "is_active", "active")]) === 1) &&
    !isWalkInPlan({ category: plan.category, code: plan.code, name: plan.name });
  for (const key of memberFields) {
    if (result[key] === undefined && current[key] !== undefined) result[key] = current[key];
  }
  return result;
}

async function attendance(user_id) {
  const visitsCollection = await atlasStore.collection("attendance");
  const locations = await atlasStore.collection("locations");
  const visits = await visitsCollection.find({ user_id }).toArray();
  const timeField = fieldFromRows(visits, "check_in_time", "checked_in_at", "checkin_time");
  const locationField = fieldFromRows(visits, "location_id", "branch_id");
  visits.sort((left, right) => {
    const leftTime = timeField ? utcDate(left[timeField])?.getTime() : NaN;
    const rightTime = timeField ? utcDate(right[timeField])?.getTime() : NaN;
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) return rightTime - leftTime;
    return sortIdDescending(left, right);
  });

  const result = [];
  for (const visit of visits) {
    const item = publicDocument(visit);
    if (timeField) item.check_in_time = utcDate(visit[timeField])?.toISOString() || null;
    if (locationField) {
      const location = await findById(locations, visit[locationField]);
      const branch = field(location, "branch_name", "name");
      if (branch) item.branch_name = location[branch];
    }
    result.push(item);
  }
  return result;
}

async function coachRequests(user_id) {
  const requestsCollection = await atlasStore.collection("coach_requests");
  const coaches = await atlasStore.collection("coaches");
  const requests = await requestsCollection
    .find({ user_id })
    .sort({ id: -1 })
    .toArray();
  const result = [];
  for (const request of requests) {
    const item = publicDocument(request);
    const coach = await findById(coaches, request.coach_id);
    const name = field(coach, "full_name", "name");
    if (name) item.coach_name = coach[name];
    if (hasField(coach, "specialization")) item.specialization = coach.specialization;
    result.push(item);
  }
  return result;
}

router.get("/membership", async (req, res) => {
  try {
    const current = await checkout.attachPayment(
      await membership(req.user.id),
      "membership",
    );
    if (current) {
      const memberships = await atlasStore.collection("memberships");
      const payments = await atlasStore.collection("apex_checkouts");
      const pendingRows = await memberships
        .find({ user_id: req.user.id, status: "pending" })
        .sort({ id: -1 })
        .toArray();
      for (const row of pendingRows) {
        const payment = await payments.findOne({
          user_id: req.user.id,
          kind: "membership",
          resource_id: idOf(row),
          renewal_from_id: { $ne: null },
        });
        if (!payment) continue;
        current.pending_renewal = {
          ...publicDocument(row),
          payment_id: payment.id,
          payment_status: payment.status,
          payment_mode: payment.mode,
          payment_method: payment.method,
          checkout_url: payment.checkout_url,
        };
        if (current.pending_renewal.payment_mode === "demo")
          current.pending_renewal.checkout_url =
            "/payment/return?payment_id=" + current.pending_renewal.payment_id;
        break;
      }
      if (!current.pending_renewal) current.pending_renewal = null;
    }
    res.json({ membership: current });
  } catch (e) {
    console.error("membership", e.message);
    res.status(500).json({ message: "Could not retrieve membership." });
  }
});

router.get("/overview", async (req, res) => {
  try {
    const [member, visits, requests] = await Promise.all([
      membership(req.user.id),
      attendance(req.user.id),
      coachRequests(req.user.id),
    ]);
    const ordersCollection = await atlasStore.collection("orders");
    const [orders, totalOrders] = await Promise.all([
      ordersCollection
        .find({ user_id: req.user.id })
        .sort({ id: -1 })
        .limit(3)
        .toArray(),
      ordersCollection.countDocuments({ user_id: req.user.id }),
    ]);
    res.json({
      membership: await checkout.attachPayment(member, "membership"),
      attendance_count: visits.length,
      last_check_in: visits[0]?.check_in_time || null,
      attendance: visits.slice(0, 3),
      coach_request: requests.find((request) => request.status === "pending") || null,
      recent_orders: orders.map(publicDocument),
      total_orders: totalOrders,
    });
  } catch (e) {
    console.error("overview", e.message);
    res.status(500).json({ message: "Member overview unavailable." });
  }
});

router.get("/attendance", async (req, res) => {
  try {
    const visits = await attendance(req.user.id);
    const today = manilaDate();
    const visitDays = visits
      .map((visit) => {
        const time = utcDate(visit.check_in_time)?.getTime();
        return Number.isFinite(time) ? manilaDate(time) : null;
      })
      .filter(Boolean);
    const thisMonth = visitDays.filter((day) => day.slice(0, 7) === today.slice(0, 7)).length;
    const days = new Set(visitDays);
    // Count distinct Manila days and allow yesterday's streak to continue today.
    let cursor = Date.parse(`${today}T00:00:00Z`);
    if (!days.has(today)) cursor -= 86400000;
    let streak = 0;
    while (days.has(new Date(cursor).toISOString().slice(0, 10))) {
      streak += 1;
      cursor -= 86400000;
    }
    res.json({
      attendance: visits,
      total_visits: visits.length,
      this_month: thisMonth,
      streak,
    });
  } catch (e) {
    console.error("attendance", e.message);
    res.status(500).json({ message: "Attendance unavailable." });
  }
});

router.get("/attendance/qr", async (req, res) => {
  const secret = process.env.QR_SIGNING_SECRET;
  if (!secret || secret.length < 32) {
    return res.status(503).json({ message: "Secure check-in QR is not configured." });
  }
  try {
    const current = await membership(req.user.id);
    if (!current || current.status !== "active") {
      return res.status(403).json({ message: "An active membership is required for check-in." });
    }
    const expiresIn = 120;
    const token = jwt.sign(
      {
        userId: req.user.id,
        membershipId: current.id,
        purpose: "membership-check-in",
        jti: crypto.randomUUID(),
      },
      secret,
      {
        expiresIn,
        algorithm: "HS256",
        issuer: "apex-api",
        audience: "apex-attendance",
      },
    );
    return res.json({
      token,
      expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
    });
  } catch (error) {
    console.error("attendance QR", error.message);
    return res.status(500).json({ message: "Could not issue a check-in QR code." });
  }
});

router.get("/coach-requests", async (req, res) => {
  try {
    res.json({ requests: await coachRequests(req.user.id) });
  } catch (e) {
    console.error("coach-requests", e.message);
    res.status(500).json({ message: "Coaching requests unavailable." });
  }
});

router.post("/coach-requests", async (req, res) => {
  try {
    const coach_id = Number(req.body.coach_id);
    const goal = String(req.body.goal || "").trim().slice(0, 500);
    const preferred_schedule = String(req.body.preferred_schedule || "").trim().slice(0, 200);
    if (!Number.isSafeInteger(coach_id) || coach_id < 1 || !preferred_schedule) {
      return res.status(400).json({ message: "Choose a coach and preferred schedule." });
    }

    await atlasStore.withTransaction(async ({ database, session }) => {
      const locks = database.collection("apex_member_locks");
      await locks.updateOne(
        { _id: req.user.id },
        { $inc: { sequence: 1 } },
        { upsert: true, session },
      );
      const requestsCollection = database.collection("coach_requests");
      const existing = await requestsCollection.findOne(
        { user_id: req.user.id, status: "pending" },
        { session },
      );
      if (existing) {
        throw Object.assign(
          new Error("Cancel your pending coach request before submitting another."),
          { status: 409 },
        );
      }

      const coaches = database.collection("coaches");
      const coach = await findById(coaches, coach_id, { session });
      const active = field(coach, "is_active", "active", "is_available");
      if (!coach || (active && Number(coach[active]) !== 1)) {
        throw Object.assign(new Error("Coach not available."), { status: 404 });
      }

      const currentMembership = await membership(req.user.id, session);
      const sample = await requestsCollection.findOne({}, { session });
      const values = {
        user_id: req.user.id,
        coach_id,
      };
      const goalField = hasField(sample, "goal")
        ? "goal"
        : hasField(sample, "notes")
          ? "notes"
          : sample
            ? null
            : "goal";
      if (goalField) values[goalField] = goal;
      if (!sample || hasField(sample, "preferred_schedule"))
        values.preferred_schedule = preferred_schedule;
      if (!sample || hasField(sample, "status")) values.status = "pending";
      if (!sample || hasField(sample, "membership_id"))
        values.membership_id = currentMembership?.id ?? null;
      if (!sample || hasField(sample, "created_at")) values.created_at = new Date();
      const id = await atlasStore.nextId("coach_requests", session);
      await requestsCollection.insertOne({ _id: id, id, ...values }, { session });
    });
    res.status(201).json({ message: "Coach request submitted for review." });
  } catch (e) {
    console.error("coach request insert", e.message);
    res
      .status(e.status || 500)
      .json({ message: e.status ? e.message : "Unable to submit coach request." });
  }
});

router.patch("/coach-requests/:id/cancel", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({ message: "Invalid request id" });
  try {
    const requests = await atlasStore.collection("coach_requests");
    const result = await requests.updateOne(
      { $or: [{ _id: id }, { id }], user_id: req.user.id, status: "pending" },
      { $set: { status: "cancelled" } },
    );
    if (!result.matchedCount)
      return res.status(404).json({ message: "Pending request not found." });
    res.json({ message: "Coach request cancelled." });
  } catch (e) {
    console.error("cancel request", e.message);
    res.status(500).json({ message: "Unable to cancel request." });
  }
});

function submitMembership(renewal = false) {
  return async (req, res) => {
    let payment;
    try {
      payment = await checkout.createMembership(req.user.id, req.body, renewal);
      payment = await checkout.resumePayment(payment.id, req.user.id);
      res.status(201).json({
        ...(await checkout.describePayment(payment)),
        message:
          payment.method === "cash"
            ? "Membership saved. Complete payment at the gym."
            : "Continue to payment to activate your membership.",
      });
    } catch (error) {
      console.error("membership checkout", error.message);
      res.status(error.status || 500).json({
        message: error.status ? error.message : "Unable to start membership checkout.",
        ...(payment ? { payment_id: payment.id, membership_id: payment.resource_id } : {}),
      });
    }
  };
}
router.post("/memberships", submitMembership());
router.post("/renew", submitMembership(true));

router.post("/physical-card-requests", async (req, res) => {
  try {
    const current = await membership(req.user.id);
    if (
      !current ||
      current.status !== "active" ||
      Number(current.id) !== Number(req.body.membership_id)
    ) {
      return res.status(403).json({ message: "An active membership is required." });
    }

    const method = req.body.delivery_method || "pickup";
    const address = String(req.body.address || "").trim();
    const locationId = Number(req.body.location_id);
    if (!["pickup", "delivery"].includes(method))
      return res.status(400).json({ message: "Choose pickup or delivery." });
    if (method === "delivery" && (!address || address.length > 500))
      return res.status(400).json({
        message: "Enter a delivery address of at most 500 characters.",
      });

    const locations = await atlasStore.collection("locations");
    if (method === "pickup") {
      if (!Number.isSafeInteger(locationId) || locationId < 1)
        return res.status(400).json({ message: "Choose a pickup branch." });
      const location = await findById(locations, locationId);
      const active = field(location, "is_active", "active", "is_available");
      if (!location || (active && Number(location[active]) !== 1))
        return res.status(400).json({ message: "Choose an available pickup branch." });
    }

    const cards = await atlasStore.collection("physical_card_requests");
    const sample = await cards.findOne({});
    const supportsDelivery =
      !sample || (hasField(sample, "delivery_method") && hasField(sample, "address"));
    if (method === "delivery" && !supportsDelivery) {
      return res.status(422).json({
        message: "Delivery is not available. Please choose branch pickup.",
      });
    }

    const values = {
      user_id: req.user.id,
      membership_id: current.id,
    };
    if (!sample || hasField(sample, "delivery_method"))
      values.delivery_method = method;
    if (!sample || hasField(sample, "address"))
      values.address = method === "delivery" ? address : null;
    const noteField = hasField(sample, "note")
      ? "note"
      : hasField(sample, "notes")
        ? "notes"
        : sample
          ? null
          : "notes";
    if (noteField) values[noteField] = String(req.body.notes || "").slice(0, 350);
    if (!sample || hasField(sample, "fee")) values.fee = 150;
    if (!sample || hasField(sample, "status"))
      values.status = sample?.status === "requested" ? "requested" : "pending";
    if (!sample || hasField(sample, "created_at")) values.created_at = new Date();
    const branch = field(sample, "location_id", "branch_id") || (!sample ? "location_id" : null);
    if (branch) values[branch] = method === "pickup" ? locationId : null;
    const id = await atlasStore.withTransaction(async ({ database, session }) => {
      await database.collection("users").updateOne(
        { _id: req.user.id },
        { $inc: { _apex_card_revision: 1 } },
        { session },
      );
      const requests = database.collection("physical_card_requests");
      const existing = await requests.findOne({
        user_id: req.user.id,
        membership_id: current.id,
        status: { $in: ["pending", "requested", "processing", "approved"] },
      }, { session });
      if (existing) throw Object.assign(new Error("You already have a physical-card request in progress. Contact the gym to update it."), { status: 409 });
      const requestId = await atlasStore.nextId("physical_card_requests", session);
      await requests.insertOne({ _id: requestId, id: requestId, ...values }, { session });
      return requestId;
    });
    res.status(201).json({
      message: "Physical card requested. Staff will confirm payment and pickup details.",
      request_id: id,
    });
  } catch (e) {
    console.error("card request", e.message);
    res.status(e.status || 500).json({ message: e.status ? e.message : "Unable to request physical card." });
  }
});

module.exports = router;
