const test = require("node:test");
const assert = require("node:assert/strict");
const atlasStore = require("../utils/atlasStore");
const { expireMemberships, manilaDate } = require("../utils/membershipPolicy");

test("atlas-member-persistence expires only memberships past their Manila end date", async (t) => {
  const now = Date.parse("2026-11-30T16:30:00Z");
  t.mock.method(Date, "now", () => now);
  const rows = [
    { _id: 11, id: 11, user_id: 7, status: "active", end_date: "2026-11-30" },
    { _id: 12, id: 12, user_id: 7, status: "active", end_date: "2026-12-01" },
    { _id: 13, id: 13, user_id: 8, status: "active", end_date: "2026-11-29" },
  ];
  const updates = [];
  const session = { inTransaction() { return true; } };
  t.mock.method(atlasStore, "collection", async (name) => {
    assert.equal(name, "memberships");
    return {
      find(filter, options) {
        assert.deepEqual(filter, { user_id: 7, status: "active" });
        assert.equal(options.session, session);
        return {
          async toArray() {
            return rows.filter(
              (row) => row.user_id === filter.user_id && row.status === filter.status,
            );
          },
        };
      },
      async updateOne(filter, update, options) {
        assert.equal(options.session, session);
        updates.push(filter);
        const row = rows.find((item) => item._id === filter._id);
        row.status = update.$set.status;
        return { matchedCount: 1 };
      },
      async findOne() {
        return rows[0];
      },
    };
  });

  assert.equal(manilaDate(), "2026-12-01");
  const fields = await expireMemberships(7, session);
  assert.deepEqual(updates, [
    { _id: 11, user_id: 7, status: "active" },
  ]);
  assert.equal(rows[0].status, "expired");
  assert.equal(rows[1].status, "active");
  assert.equal(rows[2].status, "active");
  assert.ok(fields.some((column) => column.Field === "end_date"));
});
