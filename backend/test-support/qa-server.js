// Local browser QA only. This does not load .env or use external services.
if (process.env.NODE_ENV === "production") throw Error("QA server must not run in production.");
process.env.NODE_ENV = "test";
process.env.CLIENT_URL = "http://127.0.0.1:5173";
process.env.JWT_SECRET = "local-qa-only-signing-secret-not-for-production";
process.env.QR_SIGNING_SECRET = "local-qa-only-qr-signing-secret-not-for-production";
process.env.AUTH_COOKIE_SECURE = "false";
process.env.AUTH_COOKIE_SAME_SITE = "lax";
process.env.PAYMENT_DEMO_MODE = "true";
delete process.env.GEMINI_API_KEY;

const bcrypt = require("bcrypt");
const atlas = require("../utils/atlasStore");
const mongo = require("../config/mongo");
const email = require("../utils/email");
const cloudinary = require("../utils/cloudinaryStorage");
const { createMemoryAtlas } = require("./atlasMemory");
const password = "Apex-QA-only-123";
const passwordHash = bcrypt.hashSync(password, 4);
const state = {
  users: [
    { id: 1, full_name: "QA Member", email: "member@apex.test", phone: "09123456789", role: "member", password_hash: passwordHash },
    { id: 2, full_name: "QA Staff", email: "staff@apex.test", phone: "09123456789", role: "admin", password_hash: passwordHash },
    { id: 3, full_name: "QA New Member", email: "new@apex.test", phone: "09123456789", role: "member", password_hash: passwordHash },
  ],
  plans: [
    { id: 1, name: "Basic Monthly", code: "basic-monthly", category: "regular", price: 900, duration_days: 30, is_active: 1, benefits: ["Full gym access", "Digital membership card"] },
    { id: 2, name: "Student Monthly", code: "student-monthly", category: "student", student_only: 1, price: 750, duration_days: 30, is_active: 1, benefits: ["Full gym access", "Student pricing"] },
    { id: 3, name: "Regular Walk-in", code: "walk-in", category: "walk-in", price: 80, duration_days: 1, is_active: 0 },
  ],
  memberships: [{ id: 1, user_id: 1, plan_id: 1, status: "active", start_date: "2026-01-01", end_date: "2099-12-31" }],
  locations: [{ id: 1, branch_name: "QA Central Branch", address: "Test address, Manila", contact_number: "09123456789", operating_hours: "6 AM – 10 PM", is_active: 1 }, { id: 2, branch_name: "Closed branch", is_active: 0 }],
  categories: [{ id: 1, name: "Drinks", slug: "drinks", is_active: 1 }],
  products: [{ id: 1, name: "QA Water", category_id: 1, price: 25, stock: 20, is_active: 1, description: "Sample product for isolated checkout testing." }, { id: 2, name: "QA Sold Out", category_id: 1, price: 50, stock: 0, is_active: 1 }],
  coaches: [{ id: 1, full_name: "QA Coach", slug: "qa-coach", specialization: "Strength training", experience_years: 5, availability: "Available", is_active: 1 }],
  equipment: [{ id: 1, name: "QA Treadmill", category: "Cardio", description: "Isolated QA catalog entry", is_active: 1 }],
  attendance: [], coach_requests: [], physical_card_requests: [], orders: [], order_items: [],
};
const memory = createMemoryAtlas(state);
atlas.collection = memory.collection;
atlas.withTransaction = memory.withTransaction;
atlas.nextId = memory.nextId;
mongo.connect = mongo.getClient = async () => { throw Error("Real database access is disabled in QA."); };
mongo.ping = async () => ({ database: "isolated-memory-qa", status: "success" });
email.isConfigured = () => true;
email.sendEmail = async () => ({ id: "isolated-qa-email-not-sent" });
cloudinary.isConfigured = () => true;
cloudinary.uploadPrivateDocument = async () => ({ public_id: "isolated-qa", secure_url: "https://example.test/qa-private-document" });
cloudinary.deletePrivateDocument = async () => ({ result: "ok" });
require("../app").createApp().listen(5000, "127.0.0.1", () => {
  console.log("Isolated QA API: http://127.0.0.1:5000 (no persistent writes or external messages)");
  console.log(`Local QA accounts: member@apex.test, staff@apex.test, new@apex.test | Password: ${password}`);
});
