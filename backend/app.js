const express = require("express");
const cors = require("cors");
const mongo = require("./config/mongo");
const { trustedOrigins } = require("./config/origins");

function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin || trustedOrigins().has(origin)) return callback(null, true);
      return callback(Object.assign(new Error("Origin blocked by CORS"), { status: 403 }));
    },
  }));
  app.use(express.json({ limit: "8mb" }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.is("application/json") &&
        (req.body === null || Array.isArray(req.body) ||
          (req.body !== undefined && typeof req.body !== "object"))) {
      return res.status(400).json({ message: "A JSON object is required." });
    }
    req.body ??= {};
    return next();
  });
  app.get("/api/health", (_req, res) =>
    res.json({ message: "Apex Fitness Gym API is running", status: "success" }),
  );
  app.get("/api/db-test", async (_req, res) => {
    try {
      const result = await mongo.ping();
      res.json({ message: "MongoDB Atlas connection successful", database: result.database, status: "success" });
    } catch (error) {
      console.error("Atlas database test", error.codeName || error.code || error.name);
      res.status(503).json({ message: "MongoDB Atlas is temporarily unavailable.", status: "error" });
    }
  });
  app.use("/api/products", require("./routes/products"));
  app.use("/api/auth", require("./routes/apexAuth"));
  app.use("/api/member", require("./routes/apexMember"));
  app.use("/api/cart", require("./routes/apexCart"));
  app.use("/api/orders", require("./routes/apexOrders"));
  app.use("/api/payments", require("./routes/apexPayments"));
  app.use("/api/admin", require("./routes/apexAdmin"));
  app.use("/api", require("./routes/apexAi"));
  app.use("/api", require("./routes/apexPublic"));
  app.use("/api", (_req, res) => res.status(404).json({ message: "API route not found." }));
  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error("API error", error.message);
    res.status(status).json({
      message: error.type === "entity.too.large"
        ? "Request is too large. Each document must be 5 MB or smaller."
        : status === 400 ? "Invalid request body."
          : status === 403 ? "This request came from an untrusted origin."
            : "An unexpected server error occurred.",
    });
  });
  return app;
}

const app = createApp();
app.createApp = createApp;
module.exports = app;
