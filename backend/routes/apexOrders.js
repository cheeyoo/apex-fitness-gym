const checkout = require("../utils/checkouts");
const express = require("express");
const atlas = require("../utils/atlasStore");
const auth = require("../middleware/auth");
const router = express.Router();
router.use(auth);
router.get("/", async (req, res) => {
  try {
    const ordersCollection = await atlas.collection("orders");
    const orders = await ordersCollection
      .find({ user_id: req.user.id })
      .sort({ _id: -1 })
      .toArray();
    if (!orders.length) return res.json({ orders: [] });
    const ids = orders.map((order) => order.id ?? order._id);
    const [items, locations] = await Promise.all([
      (await atlas.collection("order_items"))
        .find({ order_id: { $in: ids } })
        .toArray(),
      atlas.collection("locations"),
    ]);
    res.json({
      orders: await Promise.all(
        orders.map(async (order) => {
          order.id ??= order._id;
          const branchId = order.location_id ?? order.branch_id;
          if (branchId != null) {
            const branch = await locations.findOne({
              $or: [{ _id: branchId }, { id: branchId }],
            });
            order.branch_name = branch?.branch_name ?? branch?.name;
          }
          order.total_amount ??= order.total;
          order.fulfillment_status ??= order.status;
          return {
            ...(await checkout.attachPayment(order, "order")),
            items: items.filter(
              (item) =>
                Number(item.order_id) === Number(order.id ?? order._id),
            ),
          };
        }),
      ),
    });
  } catch (e) {
    console.error("orders list", e.message);
    res.status(500).json({ message: "Unable to load orders." });
  }
});
router.post("/", async (req, res) => {
  let payment;
  try {
    payment = await checkout.createOrder(req.user.id, req.body);
    payment = await checkout.resumePayment(payment.id, req.user.id);
    res
      .status(201)
      .json({
        ...(await checkout.describePayment(payment)),
        message: "Order saved. Complete online payment before pickup.",
      });
  } catch (error) {
    console.error("order checkout", error.message);
    res
      .status(error.status || 500)
      .json({
        message: error.status
          ? error.message
          : "Checkout failed. Please try again.",
        ...(payment
          ? { payment_id: payment.id, order_id: payment.resource_id }
          : {}),
      });
  }
});
router.patch("/:id/picked-up", (_req, res) =>
  res
    .status(403)
    .json({
      message: "Only gym staff can confirm that an order was picked up.",
    }),
);
module.exports = router;
