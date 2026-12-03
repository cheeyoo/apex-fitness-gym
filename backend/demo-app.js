// Entry point for the explicitly simulated class-demo deployment in vercel.json.
// Real payment deployments must use app.js instead and disable PAYMENT_DEMO_MODE.
process.env.PAYMENT_DEMO_MODE = "true";
module.exports = require("./app");
