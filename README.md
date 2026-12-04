# Apex Fitness Gym

A full-stack gym website for membership checkout, digital membership cards, attendance, product pickup orders, and member requests. Built as a Web Development final project.

**This deployment uses simulated Maya and GCash payments. No real money is charged.** Confirmation still saves a payment record and activates the selected membership or marks the order paid.

- **Live website:** https://apex-fitness-gym-proj.vercel.app
- **Source:** https://github.com/cheeyoo/apex-fitness-gym
- **Presentation:** [8–10 minute demonstration script, with a 5-minute alternative](docs/DEMO_SCRIPT.txt)

## Features and roles

### Visitors

- Browse memberships, coaches and profiles, equipment, locations, and products.
- Register and verify an email address before signing in.
- Send a gym inquiry or submit a coach application with supporting documents.
- Ask the gym assistant questions through the configured Gemini integration.

### Members

- View the dashboard, membership details, and attendance history.
- Select a plan and explicitly confirm a simulated online payment for immediate activation.
- Request a cash membership, which waits for staff to confirm receipt at the gym.
- Open an active membership's digital card and temporary signed QR code.
- Request a physical card or coaching and track request statuses.
- Renew an expired membership; early renewal of an active term is blocked.
- Manage a cart, check out online for branch pickup, and track orders.

### Administrators

- Confirm cash received for pending membership payments.
- Move paid shop orders through pickup statuses.
- Manage coach requests, physical card requests, coach applications, and inquiries.
- Record attendance by QR scan or manual member lookup and view attendance records.

Coaching requests are for staff follow-up, not paid or automatically scheduled sessions. Physical card fees and delivery arrangements are confirmed separately; the request form collects no payment. Shop fulfillment is pickup, not shipping.

## Technology and structure

The frontend uses React, Vite, React Router, Tailwind CSS, Axios, and Lucide icons. The Node.js/Express API uses MongoDB Atlas, bcrypt, JWT access tokens, and rotating refresh sessions. Nodemailer handles SMTP email, Cloudinary stores coach application documents, and Gemini powers the gym assistant. Vercel serves the frontend and backend.

```text
apex/
  frontend/
    src/components/    Shared controls, payment selector, navigation
    src/pages/         Visitor, member, and administrator screens
    src/context/       Authentication and cart state
    src/services/      API client and data hooks
    test/              Frontend logic tests
  backend/
    app.js             Express application and API routing
    demo-app.js        Explicit demo-payment entrypoint used by Vercel
    server.js          Local API startup
    config/            MongoDB connection and trusted origins
    routes/            Authentication, member, staff, catalog, payment APIs
    utils/             Sessions, validation, checkout, storage, email
    scripts/           Database initialization, import, and isolated QA
    test/              Backend tests
  docs/DEMO_SCRIPT.txt Presentation actions and narration
  vercel.json          Frontend/backend services and routing
```

MongoDB Atlas is the current application database. MySQL dependencies and SQL migration files are retained for the legacy import workflow; normal operation does not need a MySQL server.

## Local setup

### 1. Install and download

Use Git and Node.js with npm. The development environment used Node.js **24.16.0**. Install dependencies from the committed lockfiles:

```powershell
git clone https://github.com/cheeyoo/apex-fitness-gym.git
cd apex-fitness-gym
cd backend
npm ci
cd ../frontend
npm ci
cd ..
```

### 2. Configure the backend privately

Create `backend/.env` or restore your private backup. Do not commit it. This outline contains placeholders, not working credentials:

```dotenv
NODE_ENV=development
PORT=5000
CLIENT_URL=http://127.0.0.1:5173
MONGODB_URI=YOUR_ATLAS_CONNECTION_STRING
MONGODB_DB=apex_fitness
JWT_SECRET=REPLACE_WITH_A_RANDOM_SECRET
QR_SIGNING_SECRET=REPLACE_WITH_A_DIFFERENT_RANDOM_SECRET
PAYMENT_DEMO_MODE=true

SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=
SMTP_PASS=
SMTP_FROM_EMAIL=
APEX_CONTACT_EMAIL=

GEMINI_API_KEY=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Generate each signing secret separately and paste it only into the private environment:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

- Configure an Atlas database account and permit the development machine through Atlas Network Access. Checkout uses transactions; use Atlas or another transaction-capable MongoDB replica set.
- SMTP is required to complete new-user verification and notification workflows. For Gmail SMTP, use an App Password rather than the ordinary account password. See [integration configuration](backend/INTEGRATIONS.md).
- Gemini and Cloudinary credentials are needed for the assistant and coach-document uploads. Missing integrations do not produce fake success responses.
- Use the frontend origin configured in `CLIENT_URL`. Vite proxies `/api` to `http://127.0.0.1:5000`; update the proxy if the backend port changes. No frontend environment file is needed for the default setup.

### 3. Check Atlas and initialize indexes

```powershell
cd backend
npm run check:atlas
npm run migrate
```

`npm run migrate` creates indexes and initializes ID counters. **It does not seed plans, products, branches, coaches, or other catalog data.** Use the project's existing authorized Atlas database or an appropriately sanitized database backup. A fresh empty database cannot demonstrate checkout until its catalog records exist. The repository does not distribute private user data or a complete standalone catalog seed.

For a legacy MySQL import, follow [the separate migration guide](backend/MONGODB_MIGRATION.md). Do not run that import as a routine startup step.

### 4. Start both services

Open two terminals from the repository root:

```powershell
# Terminal 1
cd backend
npm run dev
```

```powershell
# Terminal 2
cd frontend
npm run dev
```

Open Vite's printed URL, normally `http://127.0.0.1:5173`. The API runs on port 5000 by default. `GET /api/health` checks the API; `GET /api/db-test` checks Atlas connectivity.

### 5. Prepare member and staff access

Register at `/register`, follow the email verification link, then sign in. Existing legacy accounts without the verification field retain compatibility; new registrations must verify.

There are no public administrator credentials. An authorized database administrator can promote a registered, verified account using [the administrator setup procedure](backend/INTEGRATIONS.md#administrator-access). Sign out and back in afterward. Keep evaluator access details private and separate from the repository.

## Demonstrate membership checkout

1. Use a verified member without an active membership or conflicting pending checkout.
2. Open **Membership**, choose a plan, and review the details. Student plans require student proof; a regular plan avoids that extra demo step.
3. Select **Maya (Demo)** or **GCash (Demo)**, then **Review & Continue** and **Confirm membership**.
4. Continue to the payment page if it does not open automatically.
5. Select **Simulate payment** and confirm the dialog.
6. Verify the paid result and active membership, then open the digital card.
7. Refresh My Membership to demonstrate persisted state.

Cash memberships wait for staff to use **Confirm cash received**. Shop checkout accepts online payment only. Merely visiting a success URL does not authorize payment. See [PAYMENTS.md](backend/PAYMENTS.md) for cancellation, retries, duplicate-request protection, and provider setup.

## Validation

Run in the indicated folders:

```powershell
# backend
npm test

# frontend
npm test
npm run lint
npm run build
```

For the opt-in Atlas persistence and simulated-payment integration check:

```powershell
# backend, with a configured Atlas connection
npm run qa:atlas -- --production
```

The Atlas QA script reads existing collection counts, writes to uniquely named temporary test collections, stubs outbound email/payment providers, checks persistence after reconnecting, and cleans up its test collections. It requires permission to create and drop those temporary collections. It does not prove real email deliverability, camera behavior, accessibility, or every live browser interaction.

## Deployment

`vercel.json` defines a Vite frontend and Express backend. `/api/*` routes to the backend and other paths to the frontend. Configure private backend environment values in the hosting project and set `CLIENT_URL` to the deployed frontend origin.

**The current entrypoint, `demo-app.js`, explicitly enables simulation even if an inherited environment setting disables it.** To accept real payments later, change the entrypoint to `app.js`, disable `PAYMENT_DEMO_MODE`, configure the merchant provider, and complete provider testing. See [real-payment setup](backend/PAYMENTS.md#connecting-maya-later). The demo GCash selector is not a live GCash merchant integration.

## Security, limitations, and troubleshooting

- Password hashing, authenticated sessions, ownership checks, and administrator checks protect the relevant workflows. Provider credentials stay on the backend.
- Student proof and coach documents have file-type and size validation. Do not publish identity documents, private database exports, or `.env` files.
- QR codes expire after two minutes. Check-in requires active membership, and duplicate attendance on the same Manila calendar day is blocked. Camera scanning needs HTTPS or localhost.
- For delayed verification email, check the mailbox and spam folder, then use resend verification. Inbox placement depends on the sending provider and recipient filtering.
- Empty catalogs usually require checking the selected database and catalog data. Atlas connection problems require checking credentials, network access, and DNS.
- If checkout is unavailable locally, confirm `PAYMENT_DEMO_MODE=true` and restart the backend. Active memberships or conflicting pending requests can prevent a new purchase.
- Coaching approval does not charge for or reserve a session. Physical card tracking does not integrate with a shipping carrier. Walk-in rates are informational and paid at reception.
- Email, AI, and uploads depend on their configured providers. Saving a record does not prove an external notification was delivered.

## Presentation and submission

The [demonstration script](docs/DEMO_SCRIPT.txt) includes narration, on-screen actions, rehearsal preparation, fallback steps, and likely questions. Suggested duration: **8–10 minutes**, or the **5-minute condensed version**. The supplied rubric does not specify a duration.

The [evaluation rubric](https://drive.google.com/file/d/1zzxu9efOXCqdmQaemkmk1NJuknrLEZ7Q/view) covers functionality (25%), UI (15%), responsiveness/accessibility (10%), code organization (15%), data handling (15%), security/error handling (10%), and documentation/demonstration/delivery (10%). Follow the submission form's separate file and sharing requirements once confirmed.
