const atlasStore = require("./atlasStore");
const { membershipDate: dateKey } = require("./dates");

function isWalkInPlan(plan) {
  return [plan?.category, plan?.code, plan?.name].some((value) =>
    /walk[\s_-]*in/i.test(String(value || "")),
  );
}

function manilaDate(now = Date.now()) {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Keep the legacy arguments accepted by other route modules; Atlas sessions
// are recognized by their inTransaction method, while SQL connections are not used.
async function expireMemberships(userId, connection, memberColumns) {
  const memberships = await atlasStore.collection("memberships");
  const session = typeof connection?.inTransaction === "function" ? connection : undefined;
  const rows = await memberships
    .find({ user_id: userId, status: "active" }, session ? { session } : {})
    .toArray();
  const today = manilaDate();

  for (const row of rows) {
    const endDate = row.end_date ?? row.expires_at ?? row.end_at;
    const end = dateKey(endDate);
    if (end && end < today) {
      await memberships.updateOne(
        { _id: row._id ?? row.id, user_id: userId, status: "active" },
        { $set: { status: "expired" } },
        session ? { session } : {},
      );
    }
  }

  if (memberColumns) return memberColumns;
  const sample = rows[0] || (await memberships.findOne({ user_id: userId }, session ? { session } : {}));
  return sample
    ? Object.keys(sample)
        .filter((key) => key !== "_id")
        .map((Field) => ({ Field }))
    : [];
}

module.exports = { isWalkInPlan, manilaDate, expireMemberships };
