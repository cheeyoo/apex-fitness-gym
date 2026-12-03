const atlasStore = require("../utils/atlasStore");

module.exports = async function requireAdmin(req, res, next) {
  try {
    const user = await (await atlasStore.collection("users")).findOne(
      { _id: req.user.id },
      { projection: { role: 1 } },
    );
    if (user?.role !== "admin") {
      return res.status(403).json({ message: "Administrator access is required." });
    }
    return next();
  } catch (error) {
    console.error("admin authorization", error.message);
    return res.status(503).json({ message: "Could not verify administrator access." });
  }
};
