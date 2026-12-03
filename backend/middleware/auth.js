const { authenticateAccess } = require("../utils/authSessions");

module.exports = async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Sign in to continue." });
  try {
    req.user = await authenticateAccess(token);
    return next();
  } catch (error) {
    const status = error.status || 503;
    return res.status(status).json({ message: error.status ? error.message : "Sign-in is temporarily unavailable. Please try again." });
  }
};
