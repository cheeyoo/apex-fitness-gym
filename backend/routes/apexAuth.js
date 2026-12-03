const express = require("express");
const bcrypt = require("bcrypt");
const crypto = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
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
const EMAIL_VERIFICATION_MS = 24 * 60 * 60 * 1000;
const dummyPasswordHash = bcrypt.hashSync(require("node:crypto").randomBytes(32).toString("base64url"), 12);
const verificationResendLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many verification requests. Please try again later." },
});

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

async function createEmailVerification(database, userId, session) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + EMAIL_VERIFICATION_MS;
  const verifications = database.collection("apex_email_verifications");
  await verifications.deleteOne({ user_id: userId }, { session });
  await verifications.insertOne(
    {
      _id: digest(token),
      token_hash: digest(token),
      user_id: userId,
      expires_at_ms: expiresAt,
      expires_at: new Date(expiresAt),
      created_at_ms: Date.now(),
      used_at_ms: null,
    },
    { session },
  );
  return token;
}

function emailVerificationUrl(token) {
  let url;
  try {
    url = new URL("/verify-email", process.env.CLIENT_URL);
  } catch {
    throw fail("Email verification URL is not configured.", 503);
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw fail("Email verification URL is not configured.", 503);
  }
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

async function sendVerificationEmail(user, token) {
  const url = emailVerificationUrl(token);
  const safeName = emailService.escapeHtml(user.full_name);
  const safeUrl = emailService.escapeHtml(url);
  await emailService.sendEmail({
    to: user.email,
    subject: "Verify your Apex Fitness Gym email",
    text: `Hi ${user.full_name},\n\nYou requested an Apex Fitness Gym account. Verify your email address using this link:\n\n${url}\n\nIf the link cannot be tapped, copy the entire URL into Safari or Chrome. This link expires in 24 hours.\n\nIf you did not create this account, you can ignore this email.\n\nApex Fitness Gym`,
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:20px 12px;background:#f5f5f5;color:#202124;font-family:Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;">
    <tr><td style="padding:24px;font-size:16px;line-height:1.6;">
      <p style="margin:0 0 20px;font-weight:bold;">APEX FITNESS GYM</p>
      <p>Hi ${safeName},</p>
      <p>You requested an Apex Fitness Gym account. Confirm your email address to finish setting it up.</p>
      <p style="margin:24px 0;">
        <a href="${safeUrl}" target="_blank" style="display:inline-block;background:#ab1f24;border:1px solid #ab1f24;border-radius:8px;padding:14px 20px;color:#ffffff;font-size:16px;font-weight:bold;line-height:1.5;text-align:center;text-decoration:none;">Verify email address</a>
      </p>
      <p>This link expires in 24 hours.</p>
      <p style="font-size:14px;">If the button does not open, copy the entire link below into Safari or Chrome:</p>
      <p style="font-size:13px;word-break:break-all;overflow-wrap:anywhere;"><a href="${safeUrl}" target="_blank" style="color:#9c1c21;text-decoration:underline;word-break:break-all;">${safeUrl}</a></p>
      <p style="font-size:14px;color:#5f6368;">If you did not create this account, you can ignore this email.</p>
    </td></tr>
  </table>
</body></html>`,
    // Use the authenticated sender for replies, not the general contact inbox.
    idempotencyKey: `apex-email-verification-${user.id}-${digest(token)}`,
  });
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
        email_verified: false,
      };
      await users.insertOne(user, { session: txSession });
      if (username) {
        await accounts.insertOne(
          { _id: id, id, user_id: id, username },
          { session: txSession },
        );
      }
      const verificationToken = await createEmailVerification(database, id, txSession);
      return {
        user: { id, full_name: fullName, email },
        verificationToken,
      };
    });

    try {
      await sendVerificationEmail(result.user, result.verificationToken);
    } catch (error) {
      console.error("registration verification email", error.message);
      return res.status(502).json({
        account_created: true,
        verification_email_sent: false,
        message: "Your account was created, but we could not send the verification email. Please request a new link.",
      });
    }

    return res.status(201).json({
      verification_email_sent: true,
      message: "Account created. Check your email and verify your address before signing in.",
    });
  } catch (error) {
    return authFailure(res, error, "Could not create account.");
  }
});

router.post("/resend-verification", requireTrustedOrigin, verificationResendLimit, async (req, res) => {
  if (typeof req.body.email !== "string") {
    return res.status(400).json({ message: "Enter the email address used for your account." });
  }
  const email = req.body.email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 150) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }

  try {
    await ensureAuthIndexes();
    const result = await transaction(async ({ database, session }) => {
      const user = await database.collection("users").findOne(
        { email: { $regex: `^${escapeRegex(email)}$`, $options: "i" } },
        { session },
      );
      if (!user || user.email_verified !== false) return null;
      const verificationToken = await createEmailVerification(
        database,
        user.id ?? user._id,
        session,
      );
      return {
        user: {
          id: user.id ?? user._id,
          full_name: user.full_name,
          email: user.email,
        },
        verificationToken,
      };
    });

    if (!result) {
      return res.json({
        message: "If an unverified account exists for that email, a verification link has been sent.",
      });
    }

    try {
      await sendVerificationEmail(result.user, result.verificationToken);
    } catch (error) {
      console.error("resend verification email", error.message);
      return res.status(502).json({
        message: "We could not send the verification email. Please try again later.",
      });
    }
    return res.json({
      message: "If an unverified account exists for that email, a verification link has been sent.",
    });
  } catch (error) {
    return authFailure(res, error, "Could not send a verification email.");
  }
});

router.post("/verify-email", requireTrustedOrigin, async (req, res) => {
  const token = req.body.token;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(400).json({ message: "This verification link is invalid or expired." });
  }

  try {
    await ensureAuthIndexes();
    const verified = await transaction(async ({ database, session }) => {
      const tokenHash = digest(token);
      const verifications = database.collection("apex_email_verifications");
      const verification = await verifications.findOne({ _id: tokenHash }, { session });
      if (!verification) return false;
      if (Number(verification.expires_at_ms) <= Date.now()) {
        await verifications.deleteOne({ _id: tokenHash }, { session });
        return false;
      }

      const users = database.collection("users");
      const user = await users.findOne({ _id: verification.user_id }, { session });
      if (!user) {
        await verifications.deleteOne({ _id: tokenHash }, { session });
        return false;
      }
      if (verification.used_at_ms) return user.email_verified === true;

      const updated = await users.updateOne(
        { _id: verification.user_id },
        { $set: { email_verified: true, email_verified_at: new Date() } },
        { session },
      );
      if (!updated.matchedCount) return false;
      await verifications.updateOne(
        { _id: tokenHash },
        { $set: { used_at_ms: Date.now() } },
        { session },
      );
      return true;
    });

    if (!verified) {
      return res.status(400).json({ message: "This verification link is invalid or expired." });
    }
    return res.json({ message: "Email verified. You can now sign in." });
  } catch (error) {
    return authFailure(res, error, "Could not verify your email.");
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
      if (user.email_verified === false) {
        return { error: fail("Verify your email address before signing in.", 403) };
      }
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
