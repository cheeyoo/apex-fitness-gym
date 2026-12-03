const test = require("node:test");
const assert = require("node:assert/strict");
const atlasStore = require("../utils/atlasStore");
const { digest, rotateSession } = require("../utils/authSessions");

test("atlas-auth-persistence rotates refresh tokens and revokes reused sessions", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "focused-test-secret-with-at-least-20-characters";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const refreshToken = Buffer.alloc(48, 17).toString("base64url");
  const tokenHash = digest(refreshToken);
  const sessions = new Map([[
    "session-1",
    {
      _id: "session-1",
      user_id: 7,
      remember_me: 0,
      expires_at_ms: Date.now() + 60_000,
      revoked_at_ms: null,
    },
  ]]);
  const tokens = new Map([[
    tokenHash,
    { _id: tokenHash, session_id: "session-1", used_at_ms: null },
  ]]);
  const users = new Map([[
    7,
    { _id: 7, id: 7, full_name: "Member One", email: "member@example.com", role: "member" },
  ]]);
  const database = {
    collection(name) {
      if (name === "apex_auth_sessions") {
        return {
          async findOne(filter) {
            return sessions.get(filter._id) || null;
          },
          async updateOne(filter, update) {
            const row = sessions.get(filter._id);
            if (row && row.revoked_at_ms === filter.revoked_at_ms) {
              Object.assign(row, update.$set);
            }
          },
        };
      }
      if (name === "apex_refresh_tokens") {
        return {
          async findOne(filter) {
            return tokens.get(filter._id) || null;
          },
          async updateOne(filter, update) {
            const row = tokens.get(filter._id);
            if (row && row.used_at_ms === filter.used_at_ms) {
              Object.assign(row, update.$set);
            }
          },
          async insertOne(document) {
            tokens.set(document._id, document);
          },
        };
      }
      if (name === "users") {
        return { async findOne(filter) { return users.get(filter._id) || null; } };
      }
      if (name === "apex_auth_accounts") {
        return { async findOne() { return { username: "member_one" }; } };
      }
      throw new Error(`Unexpected collection: ${name}`);
    },
  };
  t.mock.method(atlasStore, "withTransaction", async (action) =>
    action({ database, session: {} }),
  );

  const rotated = await rotateSession(refreshToken);
  assert.notEqual(rotated.refreshToken, refreshToken);
  assert.equal(rotated.user.id, 7);
  assert.ok(tokens.get(tokenHash).used_at_ms);
  assert.ok(tokens.has(digest(rotated.refreshToken)));

  await assert.rejects(rotateSession(refreshToken), { status: 401 });
  assert.ok(sessions.get("session-1").revoked_at_ms);
});
