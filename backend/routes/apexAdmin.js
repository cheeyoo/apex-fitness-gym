const express = require("express");
const jwt = require("jsonwebtoken");
const auth = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const atlasStore = require("../utils/atlasStore");
const { manilaDate } = require("../utils/membershipPolicy");

const router = express.Router();
router.use(auth, requireAdmin);
let attendanceGuardIndexPromise;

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
