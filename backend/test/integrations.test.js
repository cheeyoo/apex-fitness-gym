const test = require("node:test");
const assert = require("node:assert/strict");
const email = require("../utils/email");
const cloudinary = require("../utils/cloudinaryStorage");
const nodemailer = require("nodemailer");

function restoreEnvironment(t, names) {
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test("Nodemailer sends authenticated SMTP mail with reply-to and attachments", async (t) => {
  restoreEnvironment(t, [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_SECURE",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM_EMAIL",
    "APEX_CONTACT_EMAIL",
  ]);
  process.env.SMTP_HOST = "smtp.example.com";
  process.env.SMTP_PORT = "587";
  delete process.env.SMTP_SECURE;
  process.env.SMTP_USER = "smtp-user@example.com";
  process.env.SMTP_PASS = "test-smtp-password";
  process.env.SMTP_FROM_EMAIL = "Apex <verified@example.com>";
  process.env.APEX_CONTACT_EMAIL = "team@example.com";
  let transportOptions;
  let outbound;
  const delivery = { messageId: "email-id", accepted: ["team@example.com"], rejected: [] };
  t.mock.method(nodemailer, "createTransport", (options) => {
    transportOptions = options;
    return {
      sendMail: async (message) => {
        outbound = message;
        return delivery;
      },
      close() {},
    };
  });

  const result = await email.sendEmail({
    to: "team@example.com",
    replyTo: "applicant@example.net",
    subject: "New application",
    text: "Application details",
    html: "<p>Application details</p>",
    attachments: [{ filename: "cv.pdf", content: "JVBERi0=" }],
    idempotencyKey: "coach-application-42",
  });
  assert.equal(result, delivery);
  assert.deepEqual(transportOptions, {
    host: "smtp.example.com",
    port: 587,
    secure: false,
    auth: { user: "smtp-user@example.com", pass: "test-smtp-password" },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
    requireTLS: true,
  });
  assert.equal(outbound.from, "Apex <verified@example.com>");
  assert.equal(outbound.to, "team@example.com");
  assert.equal(outbound.replyTo, "applicant@example.net");
  assert.equal(outbound.headers["X-Apex-Idempotency-Key"], "coach-application-42");
  assert.equal(outbound.attachments[0].filename, "cv.pdf");
  assert.deepEqual(outbound.attachments[0].content, Buffer.from("JVBERi0=", "base64"));
});

test("SMTP adapter requires complete settings and reports delivery failures", async (t) => {
  restoreEnvironment(t, [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_SECURE",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM_EMAIL",
    "APEX_CONTACT_EMAIL",
  ]);
  for (const name of [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_SECURE",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM_EMAIL",
    "APEX_CONTACT_EMAIL",
  ]) {
    delete process.env[name];
  }
  assert.equal(email.isConfigured(), false);
  await assert.rejects(email.sendEmail({ to: "team@example.com", subject: "Test" }), /not configured/);

  process.env.SMTP_HOST = "smtp.example.com";
  process.env.SMTP_PORT = "465";
  process.env.SMTP_SECURE = "true";
  process.env.SMTP_USER = "smtp-user@example.com";
  process.env.SMTP_PASS = "test-smtp-password";
  process.env.SMTP_FROM_EMAIL = "Apex <verified@example.com>";
  process.env.APEX_CONTACT_EMAIL = "team@example.com";
  assert.equal(email.isConfigured(), true);
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async () => {
      throw new Error("SMTP connection refused.");
    },
    close() {},
  }));
  await assert.rejects(
    email.sendEmail({ to: "team@example.com", subject: "Test" }),
    /SMTP connection refused/,
  );
});

test("Cloudinary is disabled unless all server-side credentials exist", (t) => {
  restoreEnvironment(t, [
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
  ]);
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  assert.equal(cloudinary.isConfigured(), false);
});
