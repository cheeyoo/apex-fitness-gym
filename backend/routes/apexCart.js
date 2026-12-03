const express = require("express");
const atlas = require("../utils/atlasStore");
const auth = require("../middleware/auth");

const router = express.Router();
router.use(auth);

function normalizeItems(items) {
  if (!Array.isArray(items) || items.length > 50)
    throw Object.assign(new Error("Invalid cart items."), { status: 400 });
  const result = new Map();
  for (const item of items) {
    const productId = Number(item?.product_id);
    const quantity = Number(item?.quantity);
    if (
      !Number.isSafeInteger(productId) ||
      productId < 1 ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 100
    )
      throw Object.assign(new Error("Invalid cart item."), { status: 400 });
    result.set(productId, (result.get(productId) || 0) + quantity);
  }
  for (const quantity of result.values()) {
    if (quantity > 100)
      throw Object.assign(new Error("Cart quantity limit exceeded."), {
        status: 400,
      });
  }
  return [...result]
    .sort(([left], [right]) => left - right)
    .map(([product_id, quantity]) => ({ product_id, quantity }));
}

async function loadCart(userId) {
  const [carts, products] = await Promise.all([
    atlas.collection("apex_carts"),
    atlas.collection("products"),
  ]);
  const cartItems = await carts
    .find({ user_id: userId })
    .sort({ updated_at: -1, product_id: -1 })
    .toArray();
  if (!cartItems.length) return [];
  const ids = cartItems.map((item) => item.product_id);
  const catalog = await products
    .find({ $or: [{ id: { $in: ids } }, { _id: { $in: ids } }] })
    .toArray();
  const byId = new Map(
    catalog.map((product) => [Number(product.id ?? product._id), product]),
  );
  return cartItems.flatMap((item) => {
    const product = byId.get(Number(item.product_id));
    if (!product || Number(product.is_active ?? product.active) !== 1)
      return [];
    return [
      {
        id: item.product_id,
        quantity: item.quantity,
        name: product.name,
        description: product.description,
        brand: product.brand,
        price: product.price,
        stock: product.stock,
        image_url: product.image_url,
        is_active: product.is_active ?? product.active,
      },
    ];
  });
}

router.get("/", async (req, res) => {
  try {
    res.json({ items: await loadCart(req.user.id) });
  } catch (error) {
    console.error("cart load", error.message);
    res.status(503).json({ message: "Your cart is temporarily unavailable. Please try again." });
  }
});

router.put("/", async (req, res) => {
  try {
    const items = normalizeItems(req.body.items);
    await atlas.withTransaction(async ({ database, session }) => {
      // The revision write serializes replacements even when the cart starts empty.
      await database.collection("users").updateOne(
        { _id: Number(req.user.id) },
        { $inc: { _apex_cart_revision: 1 } },
        { session },
      );
      const carts = database.collection("apex_carts");
      const products = database.collection("products");
      await carts.deleteMany({ user_id: req.user.id }, { session });
      for (const item of items) {
        const product = await products.findOne(
          {
            $or: [
              { _id: item.product_id },
              { id: item.product_id },
            ],
          },
          { session },
        );
        if (
          !product ||
          Number(product.is_active ?? product.active) !== 1
        )
          throw Object.assign(
            new Error("A cart product is no longer available."),
            { status: 409 },
          );
        if (item.quantity > Number(product.stock))
          throw Object.assign(
            new Error("Cart quantity exceeds available stock."),
            { status: 409 },
          );
        const id = `${req.user.id}:${item.product_id}`;
        await carts.insertOne(
          {
            _id: id,
            user_id: req.user.id,
            product_id: item.product_id,
            quantity: item.quantity,
            updated_at: new Date(),
          },
          { session },
        );
      }
    });
    res.json({ items: await loadCart(req.user.id) });
  } catch (error) {
    console.error("cart save", error.message);
    res
      .status(error.status || 500)
      .json({ message: error.status ? error.message : "Unable to save your cart." });
  }
});

module.exports = router;
