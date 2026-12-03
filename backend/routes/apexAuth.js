const express = require("express");
const bcrypt = require("bcrypt");
const atlasStore = require("../utils/atlasStore");
const requireAuth = require("../middleware/auth");
const emailService = require("../utils/email");
const {
  clearRefreshCookie,
  createSession,
  digest,
  ensureAuthIndexes,
  fail,
  LOCKOUT_MS,
  MAX_FAILURES,
  publicUser,
  readRefreshCookie,
  requireTrustedOrigin,
  revokeSession,
  rotateSession,
  setRefreshCookie,
  transaction,
} = require("../utils/authSessions");

const router = express.Router();
const dummyPasswordHash = bcrypt.hashSync(require("node:crypto").randomBytes(32).toString("base64url"), 12);

function authFailure(res, error, fallback) {
  if (error.status) return res.status(error.status).json({ message: error.message });
  if (error.code === 11000 || error.code === "ER_DUP_ENTRY")
    return res.status(409).json({ message: "Email address or username is already registered." });
  console.error("authentication", error.message);
  return res.status(503).json({ message: fallback });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findUserByIdentifier(database, identifier, session) {
  const users = database.collection("users");
  const emailUser = await users.findOne(
    { email: { $regex: `^${escapeRegex(identifier)}$`, $options: "i" } },
    { session },
  );
  if (emailUser) return emailUser;
  const account = await database.collection("apex_auth_accounts").findOne(
    { username: { $regex: `^${escapeRegex(identifier)}$`, $options: "i" } },
    { session },
  );
  if (!account) return null;
  const user = await users.findOne({ _id: account.user_id }, { session });
  return user ? { ...user, username: account.username } : null;
}

async function userWithUsername(database, user, session) {
  if (!user) return null;
  if (user.username) return user;
  const account = await database.collection("apex_auth_accounts").findOne(
    { user_id: user.id ?? user._id },
    { session, projection: { username: 1 } },
  );
  return { ...user, username: account?.username || null };
}

router.post("/register", requireTrustedOrigin, async (req, res) => {
  if (["full_name", "email", "phone", "password"].some(key => typeof req.body[key] !== "string") ||
      (req.body.username !== undefined && typeof req.body.username !== "string")) {
    return res.status(400).json({ message: "Account fields must contain text." });
  }
  const fullName = String(req.body.full_name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const username = String(req.body.username || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ message: "Password must be at most 72 UTF-8 bytes. Use a shorter password." });
  }
  if (
    !fullName ||
    fullName.length > 150 ||
    !/^\S+@\S+\.\S+$/.test(email) ||
    email.length > 150 ||
    !phone ||
    phone.length > 20 ||
    (username && !/^[a-z0-9_]{3,30}$/.test(username)) ||
    password.length < 8
  ) {
    return res.status(400).json({
      message: "Complete all fields, use a valid username, and choose a password of at least 8 characters.",
    });
  }

  try {
    await ensureAuthIndexes();
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await transaction(async ({ database, session: txSession }) => {
      const users = database.collection("users");
      const accounts = database.collection("apex_auth_accounts");
      const existing = await users.findOne(
        { email: { $regex: `^${escapeRegex(email)}$`, $options: "i" } },
        { session: txSession, projection: { _id: 1 } },
      );
      if (existing) throw fail("Email address is already registered.", 409);
      if (username) {
        const existingUsername = await accounts.findOne(
          { username },
          { session: txSession, projection: { _id: 1 } },
        );
        if (existingUsername) throw fail("Username is already registered.", 409);
      }

      const id = await atlasStore.nextId("users", txSession);
      const user = {
        _id: id,
        id,
        full_name: fullName,
        email,
        phone,
        password_hash: passwordHash,
        role: "member",
      };
      await users.insertOne(user, { session: txSession });
      if (username) {
        await accounts.insertOne(
          { _id: id, id, user_id: id, username },
          { session: txSession },
        );
      }
      return createSession(
        { database, session: txSession },
        { ...user, username: username || null },
      );
    });

    let registrationEmailSent = true;
    let registrationEmailMessage;
    try {
      const safeName = emailService.escapeHtml(fullName);
      const safeEmail = emailService.escapeHtml(email);
      await emailService.sendEmail({
        to: email,
        subject: "Your Apex Fitness Gym account is ready",
        text: `Hi ${fullName},\n\nThanks for registering with Apex Fitness Gym. Your account has been created and is ready to use.\n\nAccount email: ${email}\n\nWelcome,\nApex Fitness Gym`,
        html: `<p>Hi ${safeName},</p><p>Thanks for registering with Apex Fitness Gym. Your account has been created and is ready to use.</p><p>Account email: <strong>${safeEmail}</strong></p><p>Welcome,<br />Apex Fitness Gym</p>`,
        replyTo: process.env.APEX_CONTACT_EMAIL || undefined,
        idempotencyKey: `apex-registration-${result.user.id}`,
      });
    } catch (error) {
      registrationEmailSent = false;
      registrationEmailMessage =
        "Your account was created and you are signed in, but we could not send the confirmation email. Please contact Apex Fitness Gym for help.";
      console.error("registration confirmation email", error.message);
    }

    setRefreshCookie(res, result);
    return res.status(201).json({
      token: result.token,
      user: result.user,
      registration_email_sent: registrationEmailSent,
      ...(registrationEmailMessage
        ? { registration_email_message: registrationEmailMessage }
        : {}),
    });
  } catch (error) {
    return authFailure(res, error, "Could not create account.");
  }
});

router.post("/login", requireTrustedOrigin, async (req, res) => {
  if (typeof (req.body.identifier ?? req.body.email) !== "string" || typeof req.body.password !== "string") {
    return res.status(400).json({ message: "Enter your username or email and password." });
  }
  const identifier = String(req.body.identifier ?? req.body.email ?? "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!identifier || identifier.length > 254 || !password) {
    return res.status(400).json({ message: "Enter your username or email and password." });
  }

  try {
    await ensureAuthIndexes();
    const lockKey = digest(identifier);
    const attempts = await atlasStore.collection("apex_login_attempts");
    try {
      await attempts.updateOne(
        { _id: lockKey },
        { $setOnInsert: { lock_key: lockKey, failures: 0, locked_until_ms: 0 } },
        { upsert: true },
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    const result = await transaction(async ({ database, session }) => {
      const attempt = await database.collection("apex_login_attempts").findOne(
        { _id: lockKey },
        { session },
      );
      if (Number(attempt?.locked_until_ms) > Date.now()) {
        return { error: fail("Too many sign-in attempts. Try again later.", 429) };
      }

      const user = await userWithUsername(
        database,
        await findUserByIdentifier(database, identifier, session),
        session,
      );
      const passwordMatches = await bcrypt.compare(password, user?.password_hash || dummyPasswordHash);
      if (!user || !passwordMatches) {
        const expired = Number(attempt?.locked_until_ms) > 0 ||
          (Number(attempt?.last_failure_ms) > 0 && Date.now() - Number(attempt.last_failure_ms) >= LOCKOUT_MS);
        const failures = (expired ? 0 : Number(attempt?.failures || 0)) + 1;
        const lockedUntil = failures >= MAX_FAILURES ? Date.now() + LOCKOUT_MS : 0;
        await database.collection("apex_login_attempts").updateOne(
          { _id: lockKey },
          {
            $setOnInsert: { lock_key: lockKey },
            $set: { failures, locked_until_ms: lockedUntil, last_failure_ms: Date.now() },
          },
          { session, upsert: true },
        );
        return {
          error: fail(
            lockedUntil ? "Too many sign-in attempts. Try again later." : "Invalid username/email or password.",
            lockedUntil ? 429 : 401,
          ),
        };
      }

      await database.collection("apex_login_attempts").deleteOne(
        { _id: lockKey },
        { session },
      );
      return {
        session: await createSession(
          { database, session },
          user,
          req.body.remember_me === true,
        ),
      };
    });
    if (result.error) {
      if (result.error.status === 401) await new Promise((resolve) => setTimeout(resolve, 250));
      return res.status(result.error.status).json({ message: result.error.message });
    }

    setRefreshCookie(res, result.session);
    return res.json({ token: result.session.token, user: result.session.user });
  } catch (error) {
    return authFailure(res, error, "Could not sign in.");
  }
});

router.post("/refresh", requireTrustedOrigin, async (req, res) => {
  const refreshToken = readRefreshCookie(req);
  if (!refreshToken) {
    clearRefreshCookie(res);
    return res.status(204).end();
  }

  try {
    const session = await rotateSession(refreshToken);
    setRefreshCookie(res, session);
    return res.json({ token: session.token, user: session.user });
  } catch (error) {
    if (error.status === 401) {
      clearRefreshCookie(res);
      return res.status(204).end();
    }
    return authFailure(res, error, "Could not restore your session.");
  }
});

router.post("/logout", requireTrustedOrigin, async (req, res) => {
  try {
    await revokeSession(readRefreshCookie(req));
    clearRefreshCookie(res);
    return res.status(204).end();
  } catch (error) {
    return authFailure(res, error, "Could not sign out.");
  }
});

router.get("/me", requireAuth, async (req, res) => {
  try {
    const database = await atlasStore.collection("users");
    const user = await database.findOne({ _id: req.user.id });
    if (!user) return res.status(401).json({ message: "Account not found." });
    const account = await (await atlasStore.collection("apex_auth_accounts")).findOne(
      { user_id: req.user.id },
      { projection: { username: 1 } },
    );
    return res.json({ user: publicUser({ ...user, username: account?.username || null }) });
  } catch (error) {
    console.error("load account", error.message);
    return res.status(503).json({ message: "Unable to load account." });
  }
});

module.exports = router;
