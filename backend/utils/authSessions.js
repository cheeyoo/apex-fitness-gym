const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const atlasStore = require("./atlasStore");
const { trustedOrigins } = require("../config/origins");

const COOKIE_NAME = "apex_refresh";
const ACCESS_SECONDS = 15 * 60;
const SESSION_MS = 12 * 60 * 60 * 1000;
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const fail = (message, status) => Object.assign(new Error(message), { status });
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");

function signingSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 20) throw fail("Authentication is not configured.", 503);
  return secret;
}

function publicUser(user) {
  return {
    id: user.id ?? user._id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    role: user.role || "customer",
    username: user.username || null,
  };
}

function signAccess(userId, sessionId) {
  return jwt.sign({ id: userId, sid: sessionId }, signingSecret(), {
    expiresIn: ACCESS_SECONDS,
    algorithm: "HS256",
    issuer: "apex-api",
    audience: "apex-client",
  });
}

function cookieOptions(remember = false, remainingMs = REMEMBER_MS) {
  const sameSite = (process.env.AUTH_COOKIE_SAME_SITE || "lax").toLowerCase();
  if (!["lax", "strict", "none"].includes(sameSite))
    throw fail("Authentication cookie configuration is invalid.", 503);
  const secure = process.env.NODE_ENV === "production" || process.env.AUTH_COOKIE_SECURE === "true";
  if (sameSite === "none" && !secure)
    throw fail("Cross-site authentication cookies require HTTPS.", 503);
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/api/auth",
    ...(remember ? { maxAge: Math.max(0, remainingMs) } : {}),
  };
}

function setRefreshCookie(res, session) {
  res.cookie(COOKIE_NAME, session.refreshToken, cookieOptions(session.remember, session.expiresAt - Date.now()));
}

function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

function readRefreshCookie(req) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== COOKIE_NAME) continue;
    const value = part.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{64}$/.test(value) ? value : null;
  }
  return null;
}

function requireTrustedOrigin(req, res, next) {
  const allowed = trustedOrigins();
  const origin = req.get("origin");
  if ((origin && !allowed.has(origin)) || (!origin && req.get("sec-fetch-site") === "cross-site"))
    return res.status(403).json({ message: "This sign-in request came from an untrusted origin." });
  return next();
}

function transaction(action) {
  return atlasStore.withTransaction(action);
}

async function ensureAuthIndexes() {
  const users = await atlasStore.collection("users");
  const accounts = await atlasStore.collection("apex_auth_accounts");
  const sessions = await atlasStore.collection("apex_auth_sessions");
  const refreshTokens = await atlasStore.collection("apex_refresh_tokens");
  const emailVerifications = await atlasStore.collection("apex_email_verifications");
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true, name: "users_email_unique" }),
    accounts.createIndex(
      { username: 1 },
      {
        unique: true,
        partialFilterExpression: { username: { $type: "string" } },
        name: "auth_username_unique",
      },
    ),
    sessions.createIndex(
      { user_id: 1, revoked_at_ms: 1, expires_at_ms: 1 },
      { name: "auth_user_sessions" },
    ),
    refreshTokens.createIndex({ session_id: 1 }, { name: "refresh_session" }),
    emailVerifications.createIndex(
      { user_id: 1 },
      { unique: true, name: "email_verification_user_unique" },
    ),
    emailVerifications.createIndex(
      { expires_at: 1 },
      { expireAfterSeconds: 0, name: "email_verification_expiry" },
    ),
  ]);
}

async function createSession(context, user, remember = false) {
  signingSecret();
  cookieOptions(remember);
  const { database, session } = context;
  const id = crypto.randomUUID();
  const refreshToken = crypto.randomBytes(48).toString("base64url");
  const expiresAt = Date.now() + (remember ? REMEMBER_MS : SESSION_MS);
  await database.collection("apex_auth_sessions").insertOne(
    {
      _id: id,
      id,
      user_id: user.id ?? user._id,
      remember_me: remember ? 1 : 0,
      expires_at_ms: expiresAt,
      revoked_at_ms: null,
    },
    { session },
  );
  await database.collection("apex_refresh_tokens").insertOne(
    {
      _id: digest(refreshToken),
      token_hash: digest(refreshToken),
      session_id: id,
      used_at_ms: null,
    },
    { session },
  );
  return {
    token: signAccess(user.id ?? user._id, id),
    user: publicUser(user),
    refreshToken,
    remember,
    expiresAt,
  };
}

async function userWithUsername(database, userId, session) {
  const user = await database.collection("users").findOne(
    { _id: userId },
    { session },
  );
  if (!user) return null;
  const account = await database.collection("apex_auth_accounts").findOne(
    { user_id: userId },
    { session, projection: { username: 1 } },
  );
  return { ...user, username: account?.username || null };
}

async function rotateSession(refreshToken) {
  if (!refreshToken) throw fail("Sign in to continue.", 401);
  signingSecret();
  cookieOptions();
  const tokenHash = digest(refreshToken);
  const result = await transaction(async ({ database, session }) => {
    const tokens = database.collection("apex_refresh_tokens");
    const sessions = database.collection("apex_auth_sessions");
    const row = await tokens.findOne({ _id: tokenHash }, { session });
    const authSession = row && await sessions.findOne({ _id: row.session_id }, { session });
    if (
      !row ||
      !authSession ||
      authSession.revoked_at_ms ||
      Number(authSession.expires_at_ms) <= Date.now()
    ) return null;
    if (row.used_at_ms) {
      await sessions.updateOne(
        { _id: authSession._id, revoked_at_ms: null },
        { $set: { revoked_at_ms: Date.now() } },
        { session },
      );
      return null;
    }

    const user = await userWithUsername(database, authSession.user_id, session);
    if (!user) {
      await sessions.updateOne(
        { _id: authSession._id, revoked_at_ms: null },
        { $set: { revoked_at_ms: Date.now() } },
        { session },
      );
      return null;
    }

    const nextToken = crypto.randomBytes(48).toString("base64url");
    await tokens.updateOne(
      { _id: tokenHash, used_at_ms: null },
      { $set: { used_at_ms: Date.now() } },
      { session },
    );
    await tokens.insertOne(
      {
        _id: digest(nextToken),
        token_hash: digest(nextToken),
        session_id: authSession._id,
        used_at_ms: null,
      },
      { session },
    );
    return {
      token: signAccess(user.id ?? user._id, authSession._id),
      user: publicUser(user),
      refreshToken: nextToken,
      remember: Boolean(Number(authSession.remember_me)),
      expiresAt: Number(authSession.expires_at_ms),
    };
  });
  if (!result) throw fail("Your session has expired. Sign in again.", 401);
  return result;
}

async function revokeSession(refreshToken) {
  if (!refreshToken) return;
  const hash = digest(refreshToken);
  await transaction(async ({ database, session }) => {
    const token = await database.collection("apex_refresh_tokens").findOne(
      { _id: hash },
      { session, projection: { session_id: 1 } },
    );
    if (!token) return;
    await database.collection("apex_auth_sessions").updateOne(
      { _id: token.session_id, revoked_at_ms: null },
      { $set: { revoked_at_ms: Date.now() } },
      { session },
    );
  });
}

async function revokeUserSessions(userId, context) {
  const database = context?.database;
  const session = context?.session;
  if (database) {
    await database.collection("apex_auth_sessions").updateMany(
      { user_id: userId, revoked_at_ms: null },
      { $set: { revoked_at_ms: Date.now() } },
      { session },
    );
    return;
  }
  await transaction(async (tx) => revokeUserSessions(userId, tx));
}

async function authenticateAccess(token) {
  let value;
  try {
    value = jwt.verify(token, signingSecret(), {
      algorithms: ["HS256"],
      issuer: "apex-api",
      audience: "apex-client",
    });
  } catch (error) {
    if (error.status === 503) throw error;
    throw fail("Your session has expired. Sign in again.", 401);
  }
  if (!Number.isSafeInteger(value.id) || value.id < 1 || typeof value.sid !== "string")
    throw fail("Invalid session. Sign in again.", 401);
  const session = await (await atlasStore.collection("apex_auth_sessions")).findOne(
    {
      _id: value.sid,
      user_id: value.id,
      revoked_at_ms: null,
      expires_at_ms: { $gt: Date.now() },
    },
    { projection: { _id: 1 } },
  );
  if (!session) throw fail("Your session has expired. Sign in again.", 401);
  return { id: value.id, sessionId: value.sid };
}

module.exports = {
  ACCESS_SECONDS, LOCKOUT_MS, MAX_FAILURES, fail, digest, signingSecret, publicUser,
  cookieOptions, setRefreshCookie, clearRefreshCookie, readRefreshCookie, requireTrustedOrigin,
  transaction, ensureAuthIndexes, createSession, rotateSession, revokeSession, revokeUserSessions,
  authenticateAccess,
};
