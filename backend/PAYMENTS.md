# Membership and shop payments

Run `npm run migrate` to initialize MongoDB indexes and ID counters before starting the API. Existing catalog prices and inventory are preserved.

The local `.env` currently enables `PAYMENT_DEMO_MODE=true`, as requested for this demo website. The checkout explicitly asks the signed-in customer to simulate payment. It never opens a real wallet or collects financial credentials. Demo orders and memberships carry `payment_mode: "demo"`, and simulation works on hosted production builds only when `PAYMENT_DEMO_MODE=true` is explicitly configured. Set it to `false` before accepting real payments.

The Vercel class demonstration explicitly uses `backend/demo-app.js`, which enables `PAYMENT_DEMO_MODE=true` for that deployment. Sign in with a verified account, choose a plan and Maya (Demo) or GCash (Demo), and continue to checkout. Select **Simulate payment** and confirm. The API saves the simulated payment, immediately activates the membership, and enables the digital card. Pay-at-gym requests still require staff confirmation. No wallet credentials or real money are involved. If demo mode and real provider checkout are both unavailable, checkout reports the problem instead of pretending to confirm payment.

Run `npm run qa:atlas -- --production` from `backend` to verify the production-build flow against temporary isolated Atlas collections. It creates no real payments or emails, leaves existing user records untouched, and removes its test collections afterward.

## Flow

- Creating a membership saves an unpaid request. Student plans require a JPG, PNG, or PDF student ID/COR/COE/proof (up to 5 MiB). Uploads are validated by MIME type, base64 format, size, and file signature, and stored in the database, never a public uploads directory. This demo requires submission, with no separate staff review.
- Nonstudent and student memberships activate only after payment completes. New terms include the activation date and remain valid through their end date in Asia/Manila. Renewal is available only after the previous term expires, with the same rule enforced when a pending checkout is resumed or paid. Expired active rows are updated automatically when membership data is read or a checkout is attempted.
- Walk-in rates are displayed for reference and paid at reception. Migration `003_retire_walkin_checkout.sql` disables those plans in the online catalog while retaining historical membership and payment records. New purchases, renewals, and pending walk-in checkout completion are rejected by the API.
- Shop checkout accepts online payment only. Prices and inventory come from the database, and the order reserves stock in the same transaction. Cancellation returns the reserved stock exactly once.
- Checkout requests require a stable `idempotency_key`. A repeated key with identical data returns the original checkout. Reusing a key for different data returns an error.
- A success redirect or caller-supplied `payment_status` never counts as proof of payment. Real Maya payments are retrieved using the merchant secret key and checked against the saved transaction ID, reference, currency, and amount.

## Connecting Maya later

1. Change the backend service entrypoint in `vercel.json` to `app.js`. Set `PAYMENT_DEMO_MODE=false`, set `MAYA_ENVIRONMENT=sandbox`, and provide your merchant `MAYA_PUBLIC_KEY` and `MAYA_SECRET_KEY`. No real credentials are included in this project.
2. Set `CLIENT_URL` to the frontend origin and `MAYA_WEBHOOK_TOKEN` to a cryptographically random value of at least 32 characters. Restart the API after environment changes.
3. Register `PAYMENT_SUCCESS`, `PAYMENT_FAILED`, `PAYMENT_EXPIRED`, and `PAYMENT_CANCELLED` webhooks in Maya Manager, pointing to `https://YOUR_API/api/payments/webhook/maya/YOUR_TOKEN`. Keep that URL private. Restrict webhook ingress to Maya's documented environment-specific source IPs at your reverse proxy. The route additionally authenticates its token and retrieves each payment from Maya before processing it.
4. Test successful, cancelled, expired, and failed payments using your Maya sandbox account. Switch to `MAYA_ENVIRONMENT=production` only with production merchant credentials and HTTPS URLs. Hosted Checkout shows the methods enabled for your merchant account. The app offers Maya in real checkout; the GCash option in the current demo is explicitly simulated.

If checkout creation times out, the API keeps its pending request instead of creating another potentially chargeable session. Status retrieval reconciles it by the merchant reference. A pending session whose redirect was never received should be checked/cancelled through Maya Manager before the customer creates a new checkout.

Payment APIs use UUID payment IDs: `GET /api/payments/:id`, `POST /api/payments/:id/confirm`, `POST /api/payments/:id/retry`, and `POST /api/payments/:id/cancel`. Confirmation requires the owning customer's authentication. Demo payments require `{ "confirmed": true }` and explicit `PAYMENT_DEMO_MODE=true`, including on hosted demo deployments; real payments are verified with Maya and cannot be confirmed by a client assertion. Existing at-gym membership payment remains available; online shop orders do not offer cash.

Provider reference: [Maya one-time Checkout](https://developers.maya.ph/reference/accept-one-time-payment-using-maya-checkout), [webhooks](https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout), [payment states](https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout).
