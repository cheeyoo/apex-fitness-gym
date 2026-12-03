const test = require("node:test");
const assert = require("node:assert/strict");
const email = require("../utils/email");
const cloudinary = require("../utils/cloudinaryStorage");

function restoreEnvironment(t, names) {
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test("Resend email adapter uses server credentials, reply-to, and attachments", async (t) => {
  restoreEnvironment(t, ["RESEND_API_KEY", "RESEND_FROM_EMAIL"]);
  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.RESEND_FROM_EMAIL = "Apex <verified@example.com>";
  let outbound;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    outbound = { url, options };
    return new Response(JSON.stringify({ id: "email-id" }), { status: 200 });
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
  assert.equal(result.id, "email-id");
  assert.equal(outbound.url, "https://api.resend.com/emails");
  assert.equal(outbound.options.headers.Authorization, "Bearer test-resend-key");
  assert.equal(outbound.options.headers["Idempotency-Key"], "coach-application-42");
  const body = JSON.parse(outbound.options.body);
  assert.equal(body.from, "Apex <verified@example.com>");
  assert.deepEqual(body.to, ["team@example.com"]);
  assert.equal(body.reply_to, "applicant@example.net");
  assert.equal(body.attachments[0].filename, "cv.pdf");
});

test("email adapter surfaces missing configuration and provider rejection", async (t) => {
  restoreEnvironment(t, ["RESEND_API_KEY", "RESEND_FROM_EMAIL"]);
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  await assert.rejects(email.sendEmail({ to: "team@example.com", subject: "Test" }), /not configured/);

  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.RESEND_FROM_EMAIL = "Apex <verified@example.com>";
  t.mock.method(globalThis, "fetch", async () =>
    new Response("sender domain not verified", { status: 403 }),
  );
  await assert.rejects(
    email.sendEmail({ to: "team@example.com", subject: "Test" }),
    /provider rejected the message \(403\)/,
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
