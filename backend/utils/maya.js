const crypto = require("crypto");

function config() {
  // Demo is an explicit business mode, independent of optimized production builds.
  // Every simulated checkout is stored with mode=demo and never calls a wallet.
  const demo = process.env.PAYMENT_DEMO_MODE === "true";
  const mode = process.env.MAYA_ENVIRONMENT || "sandbox";
  let origin;
  try {
    const url = new URL(process.env.CLIENT_URL);
    if (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
      origin = url.origin;
  } catch {
    /* Keep unconfigured payments unavailable. */
  }
  return {
    mode: demo ? "demo" : mode,
    origin,
    demo,
    base:
      mode === "production"
        ? "https://pg.maya.ph"
        : "https://pg-sandbox.paymaya.com",
    available:
      demo ||
      (["sandbox", "production"].includes(mode) &&
        !!origin &&
        !!process.env.MAYA_PUBLIC_KEY &&
        !!process.env.MAYA_SECRET_KEY &&
        (process.env.MAYA_WEBHOOK_TOKEN || "").length >= 32),
  };
}

function requireConfigured() {
  if (!config().available)
    throw Object.assign(
      new Error(
        "Maya online payments are not connected yet. Please contact the gym.",
      ),
      { status: 503 },
    );
}

async function request(
  path,
  { method = "GET", body, publicKey = false, allowNotFound = false } = {},
) {
  requireConfigured();
  try {
    const key = publicKey
      ? process.env.MAYA_PUBLIC_KEY
      : process.env.MAYA_SECRET_KEY;
    const response = await fetch(`${config().base}/${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404 && allowNotFound) return null;
    if (!response.ok)
      throw Object.assign(
        new Error("Maya could not complete this request. Please try again."),
        {
          status: 502,
          definitive: response.status >= 400 && response.status < 500,
        },
      );
    return await response.json();
  } catch (error) {
    if (error.status) throw error;
    throw Object.assign(
      new Error(
        "Maya is temporarily unavailable. Your checkout is saved; check its status before trying again.",
      ),
      { status: 502 },
    );
  }
}

function validCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (config().mode === "production"
        ? url.hostname === "payments.maya.ph"
        : url.hostname === "payments-web-sandbox.paymaya.com")
    );
  } catch {
    return false;
  }
}

async function createSession(payment) {
  const base = `${config().origin}/payment/return?payment_id=${encodeURIComponent(payment.id)}`;
  const lines =
    typeof payment.line_items === "string"
      ? JSON.parse(payment.line_items)
      : payment.line_items;
  const session = await request("checkout/v1/checkouts", {
    method: "POST",
    publicKey: true,
    body: {
      totalAmount: {
        value: Number(payment.amount_centavos) / 100,
        currency: "PHP",
      },
      items: lines.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        amount: { value: item.amount / 100 },
        totalAmount: { value: (item.amount * item.quantity) / 100 },
      })),
      requestReferenceNumber: payment.id,
      redirectUrl: {
        success: `${base}&result=success`,
        failure: `${base}&result=failure`,
        cancel: `${base}&result=cancel`,
      },
    },
  });
  if (
    !/^[0-9a-f-]{36}$/i.test(session.checkoutId || "") ||
    !validCheckoutUrl(session.redirectUrl)
  )
    throw Object.assign(new Error("Maya returned an invalid checkout."), {
      status: 502,
    });
  return session;
}

function getSession(id) {
  return request(`payments/v1/payments/${encodeURIComponent(id)}`);
}
function findSession(rrn) {
  return request(`payments/v1/payment-rrns/${encodeURIComponent(rrn)}`, {
    allowNotFound: true,
  });
}
function expireSession(id) {
  return request(`payments/v1/payments/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  });
}

function verifyWebhookToken(token) {
  const expected = process.env.MAYA_WEBHOOK_TOKEN || "";
  return (
    expected.length >= 32 &&
    typeof token === "string" &&
    Buffer.byteLength(token) === Buffer.byteLength(expected) &&
    crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  );
}

function verifiedPayment(session, payment) {
  if (
    session.id !== payment.provider_session_id ||
    session.requestReferenceNumber !== payment.id
  )
    throw Object.assign(
      new Error("Payment verification did not match this checkout."),
      { status: 409 },
    );
  // Maya GET Payment uses amount/currency. Some Checkout responses use totalAmount.
  const value = session.totalAmount?.value ?? session.amount;
  const currency = session.totalAmount?.currency ?? session.currency;
  if (
    currency !== "PHP" ||
    !Number.isFinite(Number(value)) ||
    Math.round(Number(value) * 100) !== Number(payment.amount_centavos)
  )
    throw Object.assign(
      new Error("Payment amount or currency did not match this checkout."),
      { status: 409 },
    );
  return session.paymentStatus === "PAYMENT_SUCCESS";
}

module.exports = {
  config,
  requireConfigured,
  createSession,
  getSession,
  findSession,
  expireSession,
  validCheckoutUrl,
  verifyWebhookToken,
  verifiedPayment,
};
