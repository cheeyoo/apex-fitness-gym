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

Configure these values privately in `backend/.env`:

```dotenv
RESEND_API_KEY=
RESEND_FROM_EMAIL=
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

- In Resend, verify the sender domain and use its address as
  `RESEND_FROM_EMAIL`. Set `APEX_CONTACT_EMAIL` to the inbox for contact
  messages and coach applications. Contact messages also receive an
  acknowledgement; coach applications arrive with any uploaded documents
  attached. New registrations receive an account-ready confirmation email and
  can sign in immediately. If delivery fails, the account is still created and
  the registration page explains that the email could not be sent.
- Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey)
  and set `GEMINI_API_KEY` in the private backend `.env`. The key is used only
  by the backend FAQ-chat route; never put it in frontend code or commit it.
  `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`; override it
  with a model available to the key if needed. Restart the backend after
  changing the environment. The assistant is grounded at request time in public
  Atlas catalog data (including walk-in rates) and explicit gym policies; it is
  not a fine-tuned model. Update those policies in `routes/apexAi.js` when gym
  rules change. The assistant must not guess when live facts are missing.
- Configure Cloudinary. Application documents are stored as private,
  authenticated raw assets and are also attached to the notification email.
  CVs must be PDF; certificates may be PDF, JPG, or PNG; each file is limited
  to 5 MB.
- Configure Maya merchant keys and a webhook token of at least 32 characters
  to enable real online payments. Without them, online payments are unavailable
  unless explicit local demo mode is enabled. Demo mode never charges a wallet
  and is ignored in production.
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
  `GEMINI_API_KEY` and `GEMINI_MODEL`, it returns a clear unavailable message.
- Contact and coach-application forms report when data was saved but email
  delivery failed. Check backend logs and Resend delivery status for provider
  failures.
- Camera scanning requires HTTPS in production; localhost is allowed during
  development.
