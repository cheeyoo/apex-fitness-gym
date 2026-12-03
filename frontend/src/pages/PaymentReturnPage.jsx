import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeading, Feedback } from "../components/Shared";
import { getError } from "../utils/errors";
import ConfirmationDialog from "../components/ConfirmationDialog";
import api from "../services/api";
import { money } from "../data/figmaContent";
import "../components/Payments.css";

export default function PaymentReturnPage() {
  const [params] = useSearchParams();
  const paymentId = params.get("payment_id");
  return <PaymentResult key={paymentId} paymentId={paymentId} />;
}

function PaymentResult({ paymentId }) {
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmPayment, setConfirmPayment] = useState(false);
  const operation = useRef(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current?.abort(); };
  }, []);
  const refresh = useCallback(async () => {
    if (!mounted.current || operation.current) return;
    if (!paymentId || !/^[a-zA-Z0-9-]{1,64}$/.test(paymentId)) {
      setError(
        "This payment link is invalid. Open your membership or orders to continue.",
      );
      return;
    }
    setBusy(true);
    setError("");
    const controller = new AbortController();
    operation.current = controller;
    try {
      const { data } = await api.get(`/payments/${paymentId}`, { signal: controller.signal });
      if (mounted.current && !controller.signal.aborted) setPayment(data);
    } catch (err) {
      if (mounted.current && !controller.signal.aborted) setError(getError(err));
    } finally {
      if (operation.current === controller) operation.current = null;
      if (mounted.current) setBusy(false);
    }
  }, [paymentId]);
  useEffect(() => {
    queueMicrotask(() => void refresh());
  }, [refresh]);
  useEffect(() => {
    if (
      payment?.status !== "pending" ||
      payment?.mode === "demo" ||
      payment?.payment_method === "cash"
    ) return;
    let attempts = 0;
    const timer = setInterval(() => {
      if (operation.current) return;
      if (++attempts > 8) {
        clearInterval(timer);
        return;
      }
      refresh();
    }, 6000);
    return () => clearInterval(timer);
  }, [payment?.status, payment?.mode, payment?.payment_method, refresh]);
  async function updatePayment(action, payload) {
    if (operation.current || !mounted.current) return null;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`/payments/${paymentId}/${action}`, payload, { signal: controller.signal });
      if (!mounted.current || controller.signal.aborted) return null;
      setPayment(data);
      return data;
    } catch (err) {
      if (mounted.current && !controller.signal.aborted) setError(getError(err));
      return null;
    } finally {
      if (operation.current === controller) operation.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  async function confirmCheckout() {
    const previousCheckoutUrl = payment?.checkout_url;
    const data = await updatePayment(
      "confirm",
      confirmHere ? { confirmed: true } : {},
    );
    if (!data) return;
    if (data.status === "pending" && data.mode !== "demo") {
      if (data.checkout_url && !previousCheckoutUrl) {
        window.location.assign(data.checkout_url);
        return;
      }
      setError(
        "Maya has not confirmed this payment yet. Complete payment and try again.",
      );
      setConfirmPayment(false);
      return;
    }
    setConfirmPayment(false);
  }
  async function cancel() {
    if (await updatePayment("cancel")) setConfirmCancel(false);
  }
  const paid = payment?.status === "paid";
  const pending = payment?.status === "pending";
  const membership = payment?.kind === "membership";
  const payAtGym = payment?.payment_method === "cash";
  const confirmHere = payment?.mode === "demo" && !payAtGym;
  const title = paid
    ? confirmHere ? "DEMO PAYMENT COMPLETE" : "PAYMENT RECEIVED"
    : pending
      ? "PAYMENT AWAITING COMPLETION"
      : payment
        ? `PAYMENT ${String(payment.status).toUpperCase()}`
        : "CHECKING YOUR PAYMENT";
  return (
    <main className="page-shell">
      <PageHeading
        center
        kicker="APEX CHECKOUT"
        title={title}
        description={
          paid
            ? "Review your completed checkout and account details below."
            : payAtGym
              ? "Complete your payment at the gym to activate your membership."
              : "Review your checkout details and follow the payment steps below."
        }
      />
      <section className="apex-panel payment-result" aria-busy={busy}>
        {payment?.mode === "demo" && (
          <p className="payment-test-notice" role="status">
            Demo checkout — no money is charged
          </p>
        )}
        {payment?.total_amount != null && (
          <p className="plan-price">{money(payment.total_amount)}</p>
        )}
        {payment && (
          <p className="muted">
            Payment method: {payAtGym ? "Pay at the gym" : payment.payment_method === "gcash" ? "GCash" : "Maya (PayMaya)"}
          </p>
        )}
        {paid && (
          <p role="status">
            {membership
              ? payment.membership_status === "active"
                ? "Your membership is active. Your digital card is ready in your account."
                : "Your payment is confirmed. Open your membership to view its activation status."
              : "Your order is paid. You can follow its pickup status in your orders."}
          </p>
        )}
        {pending && confirmHere && (
          <p className="muted">
            Review your total and payment method, then select Simulate payment.
            {membership
              ? " Your membership and digital card become available once payment is confirmed."
              : " Your order moves to pickup processing once payment is confirmed."}
          </p>
        )}
        {pending && payAtGym && (
          <p className="muted">
            Visit the gym to pay at reception. Your membership remains pending
            until your payment is confirmed by staff.
          </p>
        )}
        {pending && !confirmHere && !payAtGym && (
          <p className="muted">
            Confirm your payment to verify its status. Payments are only
            completed after the payment provider confirms them.
          </p>
        )}
        {payment && !paid && !pending && (
          <p className="muted">
            This checkout is {payment.status}. No membership access or paid
            order is granted by this checkout.
          </p>
        )}
        {!payment && !error && (
          <p role="status" className="muted">
            Checking your payment status...
          </p>
        )}
        <Feedback error={error} />
        <div className="card-actions">
          {pending && !payAtGym && (
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => setConfirmPayment(true)}
            >
              {confirmHere ? "Simulate payment" : "Confirm payment"}
            </button>
          )}
          {pending && (
            <button
              type="button"
              className="btn-outline"
              disabled={busy}
              onClick={() => setConfirmCancel(true)}
            >
              Cancel
            </button>
          )}
          {payment && (
            <Link
              className="btn-outline"
              to={membership ? "/membership/my" : "/orders"}
            >
              {membership ? "Return to My Membership" : "Return to My Orders"}
            </Link>
          )}
          {paid && membership && payment.membership_status === "active" && (
            <Link className="btn-primary" to="/membership/card">Open digital membership card</Link>
          )}
        </div>
      </section>
      <ConfirmationDialog
        open={confirmCancel}
        title="CANCEL THIS CHECKOUT?"
        confirmLabel="Cancel checkout"
        cancelLabel="Keep checkout"
        busy={busy}
        onConfirm={cancel}
        onCancel={() => setConfirmCancel(false)}
      >
        <p>
          Cancel this unpaid checkout? You can start a new booking or order
          afterward.
        </p>
        <Feedback error={error} />
      </ConfirmationDialog>
      <ConfirmationDialog
        open={confirmPayment}
        title={confirmHere ? "SIMULATE PAYMENT?" : "CONFIRM PAYMENT"}
        confirmLabel={confirmHere ? "Simulate payment" : "Confirm payment"}
        busy={busy}
        onConfirm={confirmCheckout}
        onCancel={() => setConfirmPayment(false)}
      >
        <p>
          Confirm{" "}
          {payment?.payment_method === "gcash" ? "GCash" : "Maya"} payment
          {payment?.total_amount != null
            ? ` of ${money(payment.total_amount)}`
            : ""}
          ?{" "}
          {membership
            ? "Your membership will activate."
            : "Your order will be marked paid."}
        </p>
        {confirmHere && <p>No money will be charged. This saves a simulated payment and immediately activates your selected plan or marks your order paid.</p>}
        <Feedback error={error} />
      </ConfirmationDialog>
    </main>
  );
}
