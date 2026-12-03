# Apex integrations and staff attendance

The live API uses MongoDB Atlas (`MONGODB_URI`, `MONGODB_DB`). MySQL settings
are used only by the one-time import script. Attendance and coach applications
are stored in Atlas; uploaded application documents are private Cloudinary
assets. Provider credentials belong in the private `backend/.env`; never commit
or paste them into chat.

## Atlas setup and MySQL import

1. Configure `MONGODB_URI` and `MONGODB_DB` in `backend/.env`. The import also
   needs the source MySQL settings `DB_HOST`, `DB_PORT`, `DB_USER`,
   `DB_PASSWORD`, and `DB_NAME`.
2. Inspect the migration first:

   ```sh
   cd backend
   npm run migrate:mysql-to-mongodb:dry-run
   ```

3. Back up Atlas, then run the idempotent import:

   ```sh
   npm run migrate:mysql-to-mongodb
   ```

   Source documents are upserted by their existing primary keys. MySQL is not
   modified, and Atlas-only documents are preserved. Compare the per-collection
   source and target counts after import. Start the API only after the import
   and verification succeed.
4. Initialize/verify required Atlas indexes and ID counters:

   ```sh
   npm run migrate
   ```

## Email, AI, uploads, payments, and QR

Configure these values privately in `backend/.env` and in the Vercel Production
environment:

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=
SMTP_PASS=
SMTP_FROM_EMAIL=
APEX_CONTACT_EMAIL=
GEMINI_API_KEY=
# Optional; defaults to gemini-3.5-flash-lite
GEMINI_MODEL=gemini-3.5-flash-lite
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
MAYA_PUBLIC_KEY=
MAYA_SECRET_KEY=
MAYA_WEBHOOK_TOKEN=
QR_SIGNING_SECRET=
```

- Configure authenticated SMTP using the provider's submission host and port.
  Use port 465 with `SMTP_SECURE=true` or port 587 with
  `SMTP_SECURE=false` (STARTTLS); Vercel blocks outbound SMTP on port 25.
  See the [Vercel SMTP guide](https://vercel.com/kb/guide/serverless-functions-and-smtp)
  for platform details.
  For Gmail, enable 2-Step Verification and create an App Password; use the
  Gmail address as `SMTP_USER` and `SMTP_FROM_EMAIL`, and the App Password as
  `SMTP_PASS`. Do not use the normal Google account password.
  `SMTP_FROM_EMAIL` must be an address authorized by the SMTP provider.
  `APEX_CONTACT_EMAIL` is the gym inbox for contact messages and coach
  applications. Contact messages also receive an acknowledgement; coach
  applications arrive with any uploaded documents attached. New registrations
  must verify their email address using the one-time link before they can sign
  in. Links expire after 24 hours; existing accounts without an
  `email_verified` field remain usable. If delivery fails, the account is
  created but remains unverified; the registration and sign-in pages allow
  requesting a replacement link.
- Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey)
  and set `GEMINI_API_KEY` in the private backend `.env` and Vercel Production
  environment. The key is used only by the backend FAQ-chat route; never put it
  in frontend code or commit it.
  `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`; override it
  with a model available to the key if needed. Restart the local backend or
  redeploy Vercel after changing the environment. The assistant is grounded at
  request time in public Atlas catalog data (including walk-in rates) and
  explicit gym policies; it is
  not a fine-tuned model. Update those policies in `routes/apexAi.js` when gym
  rules change. The assistant must not guess when live facts are missing.
- Configure Cloudinary. Application documents are stored as private,
  authenticated raw assets and are also attached to the notification email.
  CVs must be PDF; certificates may be PDF, JPG, or PNG; each file is limited
  to 5 MB.
- Configure Maya merchant keys and a webhook token of at least 32 characters
  to enable real online payments. Without them, online payments are unavailable
  unless explicit demo mode is enabled. Demo mode never charges a wallet
  and works on hosted builds when PAYMENT_DEMO_MODE=true. Disable it before accepting real payments.
- Generate a dedicated QR signing secret with
  `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
  Changing it invalidates issued QR codes.

## Administrator access

Promote a trusted account directly in a private Atlas session; public
registration must never accept a caller-supplied role:

```javascript
db.users.updateOne({ email: "owner@example.com" }, { $set: { role: "admin" } });
```

Confirm exactly one account matched. Sign out and back in after promotion.
Only admins can use the staff attendance desk.

## Behavior

- The member digital card obtains a signed QR token from the API. It expires
  after two minutes and refreshes automatically.
- An administrator can scan the member QR or find a member by name/email and
  record a visit. The API requires an active membership and prevents a second
  visit on the same Manila calendar day.
- The FAQ assistant answers gym-related questions and is rate limited. Without
  `GEMINI_API_KEY`, it returns a clear unavailable message.
- Contact and coach-application forms report when data was saved but email
  delivery failed. Check backend runtime logs and the SMTP provider's delivery
  logs for failures.
- Camera scanning requires HTTPS in production; localhost is allowed during
  development.
