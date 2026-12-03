const test = require("node:test");
const assert = require("node:assert/strict");
const mongo = require("../config/mongo");
const atlas = require("../utils/atlasStore");

test("counter initialization preserves both numeric Mongo IDs and legacy IDs", async t => {
  const counters = new Map();
  t.mock.method(mongo, "connect", async () => ({
    collection(name) {
      return {
        async createIndex() {},
        find(query, options) {
          const field = Object.keys(query)[0];
          assert.deepEqual(query[field], { $type: "number" });
          assert.equal(options.projection[field], 1);
          return {
            sort(sort) { assert.equal(sort[field], -1); return this; },
            limit(limit) { assert.equal(limit, 1); return this; },
            async toArray() {
              if (name === "users") return [{ [field]: field === "_id" ? 12 : 150 }];
              if (name === "orders") return [{ [field]: field === "_id" ? 80 : 20 }];
              return [];
            },
          };
        },
        async updateOne(query, update, options) {
          assert.equal(name, "apex_counters");
          assert.equal(options.upsert, true);
          counters.set(query._id, update.$max.sequence);
        },
      };
    },
  }));
  await atlas.ensureIndexes();
  assert.equal(counters.get("users"), 150);
  assert.equal(counters.get("orders"), 80);
  assert.equal(counters.get("memberships"), 0);
});
