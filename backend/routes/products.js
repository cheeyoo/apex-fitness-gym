const express = require("express");
const atlasStore = require("../utils/atlasStore");

const router = express.Router();

function escapedRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sqlLikeContains(value) {
  const pattern = escapedRegex(value)
    .replace(/%/g, "[\\s\\S]*")
    .replace(/_/g, "[\\s\\S]");
  return new RegExp(`[\\s\\S]*${pattern}[\\s\\S]*`, "i");
}

function withoutMongoId(document) {
  const { _id, ...row } = document;
  return row;
}

async function categoryMap() {
  const categories = await atlasStore.collection("categories");
  const rows = await categories.find({}).toArray();
  return new Map(rows
    .filter((category) => category.id != null)
    .map((category) => [String(category.id), category]));
}

router.get("/", async (req, res) => {
  try {
    const {
      category,
      search,
      sort = "newest",
    } = req.query;

    const filter = { is_active: 1 };
    if (search) filter.name = { $regex: sqlLikeContains(search) };

    const categories = await categoryMap();
    if (category) {
      const slug = new RegExp(`^${escapedRegex(category)}$`, "i");
      const categoryIds = [...categories.values()]
        .filter((item) => typeof item.slug === "string" && slug.test(item.slug))
        .flatMap((item) => {
          const variants = [item.id, String(item.id)];
          const numericId = Number(item.id);
          if (Number.isSafeInteger(numericId)) variants.push(numericId);
          return variants;
        });
      filter.category_id = { $in: categoryIds };
    }

    const sortOptions = {
      newest: { created_at: -1, id: -1 },
      price_asc: { price: 1 },
      price_desc: { price: -1 },
      name: { name: 1 },
    };
    const sortOrder = Object.hasOwn(sortOptions, sort)
      ? sortOptions[sort]
      : sortOptions.newest;

    const products = await atlasStore.collection("products");
    const rows = await products
      .find(filter)
      .collation({ locale: "en", strength: 2 })
      .sort(sortOrder)
      .toArray();
    res.json(rows.map((product) => {
      const row = withoutMongoId(product);
      const categoryDoc = product.category_id == null
        ? null
        : categories.get(String(product.category_id));
      row.category_name = categoryDoc?.name ?? null;
      row.category_slug = categoryDoc?.slug ?? null;
      return row;
    }));
  } catch (error) {
    console.error("Product API Error:", error.message);
    res.status(500).json({ message: "Unable to retrieve products" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const products = await atlasStore.collection("products");
    const product = await products.findOne({
      id: { $in: [id, String(id)] },
      is_active: 1,
    });
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    const categories = await categoryMap();
    const row = withoutMongoId(product);
    const categoryDoc = product.category_id == null
      ? null
      : categories.get(String(product.category_id));
    row.category_name = categoryDoc?.name ?? null;
    res.json(row);
  } catch (error) {
    console.error("Product Error:", error.message);
    res.status(500).json({ message: "Unable to retrieve product" });
  }
});

module.exports = router;
