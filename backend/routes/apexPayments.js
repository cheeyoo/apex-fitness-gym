const express = require("express");
const atlas = require("../utils/atlasStore");
const auth = require("../middleware/auth");
const maya = require("../utils/maya");
const checkout = require("../utils/checkouts");
const router = express.Router();

router.get("/config", (_req, res) => {
  const config = maya.config();
  res.json({
    provider: config.demo ? "demo" : "maya",
    mode: config.mode,
    online_available: config.available,
    allowed_methods: config.demo ? ["maya", "gcash"] : ["maya"],
  });
});

router.post("/webhook/maya/:token", async (req, res) => {
  if (!maya.verifyWebhookToken(req.params.token))
    return res.status(401).json({ message: "Invalid webhook token." });
  try {
    const id = req.body?.id;
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      return res.status(400).json({ message: "Invalid payment notification." });
    const payments = await (
      await atlas.collection("apex_checkouts")
    )
      .find(
        {
          $or: [
            { provider_session_id: id },
            { id: String(req.body.requestReferenceNumber || "") },
            { _id: String(req.body.requestReferenceNumber || "") },
          ],
        },
        { projection: { id: 1, user_id: 1, mode: 1 } },
      )
      .toArray();
    for (const payment of payments) {
      // Never trust a caller-supplied paymentStatus, amount, or success redirect.
      if (payment.mode !== "demo")
        await checkout.syncPayment(payment.id, payment.user_id);
    }
    res.json({ received: true });
  } catch (error) {
    console.error("Maya notification failed", error.message);
    res
      .status(error.status || 500)
      .json({ message: "Payment notification could not be verified." });
  }
});

router.use(auth);
function route(action) {
  return async (req, res) => {
    try {
      res.json(await checkout.describePayment(await action(req)));
    } catch (error) {
      console.error("payment request", error.message);
      res
        .status(error.status || 500)
        .json({
          message: error.status
            ? error.message
            : "Payment is temporarily unavailable. Please try again.",
        });
    }
  };
}
router.get(
  "/:id",
  route((req) => checkout.syncPayment(req.params.id, req.user.id)),
);
router.post(
  "/:id/retry",
  route(async (req) => {
    const current = await checkout.syncPayment(req.params.id, req.user.id);
    return current.status === "pending"
      ? checkout.resumePayment(req.params.id, req.user.id)
      : current;
  }),
);
router.post(
  "/:id/cancel",
  route((req) => checkout.cancelPayment(req.params.id, req.user.id)),
);
router.post(
  "/:id/demo-complete",
  route(async (req) => {
    if (!maya.config().demo || req.body?.confirmed !== true)
      throw checkout.fail(
        "Confirm your payment before continuing.",
        403,
      );
    const payment = await checkout.paymentById(req.params.id, req.user.id);
    if (payment.mode !== "demo" || payment.method === "cash")
      throw checkout.fail("This checkout cannot be confirmed here. Continue through its payment method.", 403);
    return checkout.fulfillPaid(payment.id, `demo-${payment.id}`, "demo");
  }),
);

module.exports = router;
