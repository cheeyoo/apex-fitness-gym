const nodemailer = require("nodemailer");

function smtpOptions() {
  const host = process.env.SMTP_HOST?.trim();
  const portText = process.env.SMTP_PORT?.trim();
  const port = portText ? Number(portText) : 587;
  const secureText = process.env.SMTP_SECURE?.trim().toLowerCase();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS;

  if (
    !host ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (secureText && !["true", "false"].includes(secureText)) ||
    !user ||
    !pass
  ) {
    return null;
  }

  const secure = secureText ? secureText === "true" : port === 465;
  return {
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
    requireTLS: !secure,
  };
}

function isConfigured() {
  return Boolean(
    smtpOptions() &&
      process.env.SMTP_FROM_EMAIL?.trim() &&
      process.env.APEX_CONTACT_EMAIL?.trim(),
  );
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

async function sendEmail({
  to,
  subject,
  html,
  text,
  replyTo,
  attachments,
  idempotencyKey,
}) {
  const options = smtpOptions();
  const from = process.env.SMTP_FROM_EMAIL?.trim();
  if (!options || !from) {
    throw new Error("Email delivery is not configured.");
  }
  if (!to) throw new Error("Email recipient is not configured.");

  const transport = nodemailer.createTransport(options);
  try {
    return await transport.sendMail({
      from: from.includes("<") ? from : { name: "Apex Fitness Gym", address: from },
      to,
      subject,
      html,
      text,
      ...(replyTo ? { replyTo } : {}),
      ...(idempotencyKey
        ? { headers: { "X-Apex-Idempotency-Key": idempotencyKey } }
        : {}),
      ...(attachments?.length
        ? {
            attachments: attachments.map(({ filename, content, contentType }) => ({
              filename,
              content: Buffer.isBuffer(content)
                ? content
                : Buffer.from(content, "base64"),
              ...(contentType ? { contentType } : {}),
            })),
          }
        : {}),
    });
  } finally {
    transport.close();
  }
}

module.exports = { isConfigured, escapeHtml, sendEmail };
