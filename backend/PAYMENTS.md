# Membership and shop payments

Run `npm run migrate` once before starting the updated API. It creates the two payment/proof tables and adds Sting (₱25) and the five uploaded Monster variants (₱95). Newly inserted products receive **25 demo units**; rerunning preserves existing stock. These counts are demonstration inventory, not a physical stock count.

The local `.env` currently enables `PAYMENT_DEMO_MODE=true`, as requested for this demo website. The checkout explicitly asks the signed-in customer to simulate payment. It never opens a real wallet or collects financial credentials. Demo orders and memberships carry `payment_mode: "demo"`, and the API refuses simulated payment completion whenever `NODE_ENV=production`.

When provider checkout is unavailable, the public checkout UI offers a clearly labeled client-side payment demonstration. Confirming it does not call the payment API or create/update memberships, orders, inventory, or payment records. It is not a Maya or GCash transaction.

## Flow

- Creating a membership saves an unpaid request. Student plans require a JPG, PNG, or PDF student ID/COR/COE/proof (up to 5 MiB). Uploads are validated by MIME type, base64 format, size, and file signature, and stored in the database, never a public uploads directory. This demo requires submission, with no separate staff review.
- Nonstudent and student memberships activate only after payment completes. New terms include the activation date and remain valid through their end date in Asia/Manila. Renewal is available only after the previous term expires, with the same rule enforced when a pending checkout is resumed or paid. Expired active rows are updated automatically when membership data is read or a checkout is attempted.
- Walk-in rates are displayed for reference and paid at reception. Migration `003_retire_walkin_checkout.sql` disables those plans in the online catalog while retaining historical membership and payment records. New purchases, renewals, and pending walk-in checkout completion are rejected by the API.
- Shop checkout accepts online payment only. Prices and inventory come from the database, and the order reserves stock in the same transaction. Cancellation returns the reserved stock exactly once.
- Checkout requests require a stable `idempotency_key`. A repeated key with identical data returns the original checkout. Reusing a key for different data returns an error.
- A success redirect or caller-supplied `payment_status` never counts as proof of payment. Real Maya payments are retrieved using the merchant secret key and checked against the saved transaction ID, reference, currency, and amount.

## Connecting Maya later

1. Set `PAYMENT_DEMO_MODE=false`, set `MAYA_ENVIRONMENT=sandbox`, and provide your merchant `MAYA_PUBLIC_KEY` and `MAYA_SECRET_KEY`. No real credentials are included in this project.
2. Set `CLIENT_URL` to the frontend origin and `MAYA_WEBHOOK_TOKEN` to a cryptographically random value of at least 32 characters. Restart the API after environment changes.
3. Register `PAYMENT_SUCCESS`, `PAYMENT_FAILED`, `PAYMENT_EXPIRED`, and `PAYMENT_CANCELLED` webhooks in Maya Manager, pointing to `https://YOUR_API/api/payments/webhook/maya/YOUR_TOKEN`. Keep that URL private. Restrict webhook ingress to Maya's documented environment-specific source IPs at your reverse proxy. The route additionally authenticates its token and retrieves each payment from Maya before processing it.
4. Test successful, cancelled, expired, and failed payments using your Maya sandbox account. Switch to `MAYA_ENVIRONMENT=production` only with production merchant credentials and HTTPS URLs. Hosted Checkout shows the methods enabled for your merchant account. The app offers Maya in real checkout; the GCash option in the current demo is explicitly simulated.

If checkout creation times out, the API keeps its pending request instead of creating another potentially chargeable session. Status retrieval reconciles it by the merchant reference. A pending session whose redirect was never received should be checked/cancelled through Maya Manager before the customer creates a new checkout.

Payment APIs use UUID payment IDs: `GET /api/payments/:id`, `POST /api/payments/:id/confirm`, `POST /api/payments/:id/retry`, and `POST /api/payments/:id/cancel`. Confirmation requires the owning customer's authentication. Demo payments require `{ "confirmed": true }` and never work in production; real payments are verified with Maya and cannot be confirmed by a client assertion. Existing at-gym membership payment remains available; online shop orders do not offer cash.

Provider reference: [Maya one-time Checkout](https://developers.maya.ph/reference/accept-one-time-payment-using-maya-checkout), [webhooks](https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout), [payment states](https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout).
