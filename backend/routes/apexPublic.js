const express = require("express");
const multer = require("multer");
const { rateLimit } = require("express-rate-limit");
const atlasStore = require("../utils/atlasStore");
const emailService = require("../utils/email");
const cloudinaryStorage = require("../utils/cloudinaryStorage");
const {
  MAX_FILE_BYTES,
  MAX_APPLICATION_FILES,
  hasAllowedFileSignature,
  safeFilename,
} = require("../utils/coachApplicationFiles");

const router = express.Router();

function isWalkInPlan(plan) {
  return [plan?.category, plan?.code, plan?.name].some((value) =>
    /walk[\s_-]*in/i.test(String(value || "")),
  );
}

async function activeRows(name, sort = { id: 1 }) {
  const documents = await atlasStore.collection(name);
  const sample = await documents.findOne({}, {
    projection: { is_active: 1, active: 1, is_available: 1 },
  });
  const activeField = ["is_active", "active", "is_available"]
    .find((field) => sample && Object.hasOwn(sample, field));
  const filter = activeField ? { [activeField]: 1 } : {};
  return documents.find(filter).sort(sort).toArray();
}

async function insertDocument(name, values) {
  return atlasStore.withTransaction(async ({ database, session }) => {
    const id = await atlasStore.nextId(name, session);
    await database.collection(name).insertOne(
      { _id: id, id, ...values },
      { session },
    );
    return { insertId: id };
  });
}

async function existingFields(name, fields) {
  const documents = await atlasStore.collection(name);
  const sample = await documents.findOne({}, {
    projection: Object.fromEntries(fields.map((field) => [field, 1])),
  });
  return sample ? new Set(Object.keys(sample)) : null;
}

function withoutMongoId(document) {
  const { _id, ...row } = document;
  return row;
}

function normalizePlan(row) {
  if (row.benefits == null && row.perks != null) {
    row.benefits = row.perks;
  }
  if (row.duration_days == null && row.days != null) {
    row.duration_days = row.days;
  }
  return row;
}

function createFormRateLimit() {
  return rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 8,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many submissions. Please try again later." },
  });
}
const contactRateLimit = createFormRateLimit();
const applicationRateLimit = createFormRateLimit();
const coachUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: MAX_APPLICATION_FILES,
    fields: 8,
    fieldNameSize: 100,
    fieldSize: 6000,
    parts: 10,
  },
}).fields([
  { name: "cv", maxCount: 1 },
  { name: "certificate", maxCount: 1 },
]);

function parseCoachUpload(req, res, next) {
  coachUpload(req, res, (error) => {
    if (!error) return next();
    const message = error.code === "LIMIT_FILE_SIZE"
      ? "Each application document must be 5 MB or smaller."
      : error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE"
        ? "Upload one CV and one certificate at most."
        : error.code === "LIMIT_FIELD_COUNT" || error.code === "LIMIT_FIELD_VALUE"
          ? "The application has too many or oversized fields."
        : "Unable to process the uploaded documents.";
    return res.status(400).json({ message });
  });
}

for (const [url, table] of [
  ["/plans", "plans"],
  ["/coaches", "coaches"],
  ["/equipment", "equipment"],
  ["/locations", "locations"],
  ["/categories", "categories"],
]) {
  router.get(url, async (req, res) => {
    try {
      const rows = (await activeRows(table)).map(withoutMongoId);
      const out = rows
        .filter((row) => table !== "plans" || !isWalkInPlan(row))
        .map((row) => {
          if (table === "plans") {
            normalizePlan(row);
          }

          if (table === "coaches") {
            if (!row.full_name && row.name) {
              row.full_name = row.name;
            }
            if (!row.experience_years && row.years_experience) {
              row.experience_years = row.years_experience;
            }
            if (!row.image_url && row.photo_url) {
              row.image_url = row.photo_url;
            }
            if (!row.slug) {
              row.slug = String(row.id);
            }
          }

          if (table === "locations") {
            if (!row.branch_name && row.name) {
              row.branch_name = row.name;
            }
            if (!row.contact_number && row.phone) {
              row.contact_number = row.phone;
            }
            if (!row.operating_hours && row.hours) {
              row.operating_hours = row.hours;
            }
          }

          return row;
        });

      res.json(out);
    } catch (e) {
      console.error(url, e.message);
      res.status(500).json({ message: `Unable to load ${table}` });
    }
  });
}

router.get("/walk-in-rates", async (_req, res) => {
  try {
    // Migration 003 disables online purchase, but these remain reception rates.
    const plans = await atlasStore.collection("plans");
    const rows = await plans.find({}).sort({ id: 1 }).toArray();
    res.json(
      rows
        .filter(isWalkInPlan)
        .map(withoutMongoId)
        .map(normalizePlan),
    );
  } catch (error) {
    console.error("/walk-in-rates", error.message);
    res.status(500).json({ message: "Unable to load walk-in rates" });
  }
});

router.post("/contact", contactRateLimit, async (req, res) => {
  try {
    const full_name = String(req.body.full_name || req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const subject = String(req.body.subject || "General inquiry")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 150);
    const message = String(req.body.message || "").trim();

    if (
      !full_name ||
      full_name.length > 150 ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      email.length > 254 ||
      !subject ||
      !message ||
      message.length > 2000
    ) {
      return res.status(400).json({
        message: "Enter your name, email, and a message under 2000 characters.",
      });
    }

    const storedFields = await existingFields("contact_messages", ["full_name", "name", "subject"]);
    const nameField = storedFields?.has("name") && !storedFields.has("full_name")
      ? "name"
      : "full_name";
    const values = {
      [nameField]: full_name,
      email,
      message,
    };
    if (!storedFields || storedFields.has("subject")) values.subject = subject;
    const savedMessage = await insertDocument("contact_messages", values);
    const safeName = emailService.escapeHtml(full_name);
    const safeEmail = emailService.escapeHtml(email);
    const safeSubject = emailService.escapeHtml(subject);
    const safeMessage = emailService.escapeHtml(message).replace(/\r?\n/g, "<br>");
    try {
      await emailService.sendEmail({
        to: process.env.APEX_CONTACT_EMAIL,
        replyTo: email,
        subject: `Website inquiry: ${subject}`,
        text: `From: ${full_name} <${email}>\nSubject: ${subject}\n\n${message}`,
        html: `<p><strong>From:</strong> ${safeName} &lt;${safeEmail}&gt;</p><p><strong>Subject:</strong> ${safeSubject}</p><p>${safeMessage}</p>`,
        idempotencyKey: `contact-${savedMessage.insertId}-inbox`,
      });
    } catch (error) {
      console.error("contact inbox email", error.message);
      return res.status(502).json({
        message: "Your inquiry was saved, but we could not email the gym. Please contact the gym directly.",
        saved: true,
        delivered: 0,
      });
    }

    try {
      await emailService.sendEmail({
        to: email,
        subject: "We received your message - Apex Fitness Gym",
        text: `Hi ${full_name},\n\nWe received your message and our team will get back to you.\n\nApex Fitness Gym`,
        html: `<p>Hi ${safeName},</p><p>We received your message and our team will get back to you.</p><p>Apex Fitness Gym</p>`,
        idempotencyKey: `contact-${savedMessage.insertId}-ack`,
      });
    } catch (error) {
      console.error("contact acknowledgement email", error.message);
      return res.status(502).json({
        message: "Your inquiry was emailed to the gym, but the confirmation email could not be sent.",
        saved: true,
        delivered: 1,
      });
    }
    return res.status(201).json({
      message: "Your inquiry was emailed to the gym. A confirmation was sent to your address.",
    });
  } catch (e) {
    console.error("contact", e.message);
    res.status(500).json({ message: "Unable to send message." });
  }
});

router.post("/coach-applications", applicationRateLimit, parseCoachUpload, async (req, res) => {
  const uploaded = [];
  let saved = false;
  try {
    const full_name = String(req.body.full_name || "").replace(/[\r\n]+/g, " ").trim();
    const applicantEmail = String(req.body.email || "").trim().toLowerCase();
    const phone = String(req.body.phone || "").trim();
    const specialization = String(req.body.specialization || "").trim();
    const years = Number(req.body.experience_years);
    const certifications = String(req.body.certifications || "").trim();
    const introduction = String(req.body.introduction || "").trim();

    if (
      !full_name || full_name.length > 150 ||
      !/^\S+@\S+\.\S+$/.test(applicantEmail) || applicantEmail.length > 254 ||
      !phone || phone.length > 20 ||
      !specialization || specialization.length > 150 ||
      !Number.isInteger(years) || years < 0 || years > 80 ||
      !certifications || certifications.length > 2000 ||
      !introduction || introduction.length > 5000
    ) {
      return res.status(400).json({ message: "Complete the application fields with valid values." });
    }

    const files = [
      ...(req.files?.cv || []),
      ...(req.files?.certificate || []),
    ];
    if (!files.every(hasAllowedFileSignature)) {
      return res.status(400).json({
        message: "Documents must be valid PDF files or JPG/PNG images with matching file types.",
      });
    }
    if (files.length && !cloudinaryStorage.isConfigured()) {
      return res.status(503).json({
        message: "Secure application-file storage is not configured. Please try again later.",
      });
    }
    if (!emailService.isConfigured()) {
      return res.status(503).json({
        message: "Application email is not configured. Please try again later.",
      });
    }

    const cv = req.files?.cv?.[0];
    const certificate = req.files?.certificate?.[0];
    const cvAsset = cv
      ? await cloudinaryStorage.uploadPrivateDocument(cv.buffer, safeFilename(cv.originalname))
      : null;
    if (cvAsset) uploaded.push(cvAsset.public_id);
    const certificateAsset = certificate
      ? await cloudinaryStorage.uploadPrivateDocument(
          certificate.buffer,
          safeFilename(certificate.originalname),
        )
      : null;
    if (certificateAsset) uploaded.push(certificateAsset.public_id);

    const storedFields = await existingFields("coach_applications", [
      "user_id",
      "certifications",
      "cv_url",
      "certificate_url",
    ]);
    const values = {
      full_name,
      email: applicantEmail,
      phone,
      specialization,
      experience_years: years,
      introduction,
      status: "pending",
    };
    if (!storedFields || storedFields.has("user_id")) values.user_id = null;
    if (!storedFields || storedFields.has("certifications")) {
      values.certifications = certifications;
    }
    if ((!storedFields || storedFields.has("cv_url")) && cvAsset) {
      values.cv_url = cvAsset.secure_url;
    }
    if ((!storedFields || storedFields.has("certificate_url")) && certificateAsset) {
      values.certificate_url = certificateAsset.secure_url;
    }
    const savedApplication = await insertDocument("coach_applications", values);
    saved = true;

    const attachmentFiles = [cv, certificate].filter(Boolean).map((file) => ({
      filename: safeFilename(file.originalname),
      content: file.buffer.toString("base64"),
    }));
    const safe = emailService.escapeHtml;
    const details = [
      ["Name", full_name],
      ["Email", applicantEmail],
      ["Phone", phone],
      ["Specialization", specialization],
      ["Years of experience", years],
      ["Certifications", certifications],
      ["Introduction", introduction],
    ].map(([label, value]) => `<p><strong>${label}:</strong> ${safe(value).replace(/\r?\n/g, "<br>")}</p>`).join("");
    try {
      await emailService.sendEmail({
        to: process.env.APEX_CONTACT_EMAIL,
        replyTo: applicantEmail,
        subject: `New coach application: ${full_name}`,
        text: `Name: ${full_name}\nEmail: ${applicantEmail}\nPhone: ${phone}\nSpecialization: ${specialization}\nExperience: ${years} years\nCertifications: ${certifications}\n\n${introduction}`,
        html: `<h2>New coach application</h2>${details}`,
        attachments: attachmentFiles,
        idempotencyKey: `coach-application-${savedApplication.insertId}`,
      });
    } catch (error) {
      console.error("coach application email", error.message);
      return res.status(502).json({
        message: "Your application was saved, but the email notification failed. Please contact Apex Fitness Gym to confirm receipt.",
        saved: true,
        email_sent: false,
      });
    }
    return res.status(201).json({
      message: "Your application was submitted and emailed to the Apex team.",
      email_sent: true,
    });
  } catch (error) {
    console.error("coach application", error.message);
    if (uploaded.length && !saved) {
      const cleanup = await Promise.allSettled(
        uploaded.map((publicId) => cloudinaryStorage.deletePrivateDocument(publicId)),
      );
      cleanup
        .filter((result) => result.status === "rejected")
        .forEach((result) => console.error("coach application file cleanup", result.reason.message));
    }
    return res.status(502).json({
      message: "The application could not be fully delivered. Please try again later.",
    });
  }
});

module.exports = router;
