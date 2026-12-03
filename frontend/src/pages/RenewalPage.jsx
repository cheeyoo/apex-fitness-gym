import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  PageHeading,
  Feedback,
  EmptyState,
} from "../components/Shared";
import { getError } from "../utils/errors";
import PublicDataState from "../components/PublicDataState";
import { useMember } from "../services/useMember";
import { money, readableDate } from "../data/figmaContent";
import PaymentMethod from "../components/PaymentMethod";
import StudentProofField from "../components/StudentProofField";
import { isStudentPlan } from "../data/membership";
import ConfirmationDialog from "../components/ConfirmationDialog";
import api from "../services/api";
import { checkoutKey, forgetCheckout, paymentRecoveryPath } from "../utils/checkout";

export default function RenewalPage() {
  const { data, loading, error: loadError, reload } = useMember("/member/membership");
  const m = data?.membership || data?.current;
  const canRenew = m?.can_renew === true;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("maya");
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [studentProof, setStudentProof] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const submitting = useRef(false);
  const days = Number(m?.duration_days || 30);
  const student = isStudentPlan(m);
  async function submit() {
    if (submitting.current || submitted) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (!canRenew)
        throw Error("Renewal is available only after your membership expires.");
      if (paymentMethod !== "cash" && !onlineAvailable)
        throw Error(
          "Online checkout is unavailable. Please try again shortly.",
        );
      if (student && !studentProof)
        throw Error(
          "Upload current proof of student status to renew this plan.",
        );
      const { data: renewal } = await api.post("/member/renew", {
        membership_id: m.id,
        duration_days: days,
        payment_method: paymentMethod,
        student_proof: student ? studentProof : undefined,
        idempotency_key: checkoutKey("renewal", JSON.stringify({ membership_id: m.id, payment_method: paymentMethod })),
      });
      forgetCheckout("renewal");
      setSubmitted(true);
      setStudentProof(null);
      setCheckoutUrl(renewal.checkout_url || "");
      setSuccess(
        renewal.checkout_url
          ? "Renewal saved. Continue to checkout to complete payment."
          : "Renewal saved. Pay at the gym to complete payment.",
      );
      if (renewal.checkout_url) window.location.assign(renewal.checkout_url);
    } catch (err) {
      const recovery = paymentRecoveryPath(err);
      if (recovery) {
        forgetCheckout("renewal");
        setSubmitted(true);
        setCheckoutUrl(recovery);
        setStudentProof(null);
        setSuccess("Your renewal is saved. Continue to your payment status to resume checkout.");
      }
      setError(getError(err));
    } finally {
      submitting.current = false;
      setBusy(false);
      setConfirming(false);
    }
  }
  return (
    <main className="page-shell member-page">
      <PageHeading
        kicker="MEMBERSHIP RENEWAL"
        title="RENEW YOUR APEX PLAN."
        description="Review your current plan and payment method to continue your membership."
      />
      <PublicDataState loading={loading} error={loadError} reload={reload} />
      {loading ? (
        null
      ) : loadError ? null : !m ? (
        <EmptyState
          title="NO MEMBERSHIP TO RENEW"
          description="Choose a plan to become an Apex member."
          to="/membership"
          label="Explore Plans"
        />
      ) : m.status === "active" ? (
        <EmptyState
          title="YOUR MEMBERSHIP IS STILL ACTIVE"
          description={`Your current plan is active through ${readableDate(m.end_date)}. You can renew after it expires.`}
          to="/membership/my"
          label="View My Membership"
        />
      ) : m.status === "pending" || m.pending_renewal ? (
        <EmptyState
          title="MEMBERSHIP PENDING"
          description="Complete your existing payment before requesting another term."
          to="/membership/my"
          label="My membership"
        />
      ) : !canRenew ? (
        <EmptyState
          title="RENEWAL UNAVAILABLE"
          description="This membership is not eligible for renewal. View your membership details or choose an available plan."
          to="/membership/my"
          label="My Membership"
        />
      ) : (
        <>
          <section className="apex-panel current-renew">
            <p className="eyebrow">CURRENT PLAN</p>
            <h2>{m.plan_name}</h2>
            <p>
              {money(m.price)} / {days} days
            </p>
            <p className="muted">
              Previous period: {readableDate(m.start_date)} –{" "}
              {readableDate(m.end_date)}
            </p>
            <p className="status-small">{m.status}</p>
          </section>
          <form
            className="content-section renewal-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (student && !studentProof) {
                setError("Upload your student proof before continuing.");
                return;
              }
              setConfirming(true);
            }}
          >
            <h2 className="section-title">RENEWAL DURATION</h2>
            <p className="muted">
              Renew your current {days}-day term at its listed price. To change
              plans, contact the gym.
            </p>
            <div className="two-grid renewal-bottom">
              <div className="apex-panel">
                <h3>
                  {days} DAYS · {m.plan_name}
                </h3>
                <strong className="plan-price">{money(m.price)}</strong>
                <p className="muted">
                  Your new term starts when your renewal payment is completed.
                </p>
                <PaymentMethod
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  onAvailabilityChange={setOnlineAvailable}
                  disabled={busy || submitted}
                />
                {student && !submitted && (
                  <StudentProofField
                    value={studentProof}
                    onChange={setStudentProof}
                    disabled={busy}
                  />
                )}
              </div>
              <div className="apex-panel">
                <h3>SUMMARY</h3>
                <dl className="details-list">
                  <div>
                    <dt>Selected option</dt>
                    <dd>
                      {days} days · {m.plan_name}
                    </dd>
                  </div>
                  <div>
                    <dt>Coach add-on</dt>
                    <dd>None selected</dd>
                  </div>
                  <div>
                    <dt>Total</dt>
                    <dd>{money(m.price)}</dd>
                  </div>
                </dl>
                <p className="muted small">
                  {paymentMethod !== "cash"
                    ? `Pay with ${paymentMethod === "gcash" ? "GCash" : "Maya (PayMaya)"}.`
                    : "Pay at reception. Your renewal activates once the gym records your payment."}
                </p>
                <Feedback error={error} success={success} />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={
                    busy ||
                    submitted ||
                    (paymentMethod !== "cash" && !onlineAvailable)
                  }
                >
                  {submitted ? "RENEWAL SAVED" : "REVIEW RENEWAL"}
                </button>
                {checkoutUrl && (
                  <p>
                    <a className="text-link" href={checkoutUrl}>
                      Continue to payment
                    </a>
                  </p>
                )}
                {submitted && (
                  <p>
                    <Link className="text-link" to="/membership/my">
                      View my membership
                    </Link>
                  </p>
                )}
              </div>
            </div>
          </form>
          <ConfirmationDialog
            open={confirming}
            title="CONFIRM YOUR RENEWAL"
            confirmLabel="Confirm renewal"
            busy={busy}
            onConfirm={submit}
            onCancel={() => setConfirming(false)}
          >
            <p>
              {m.plan_name} · {days} days · <strong>{money(m.price)}</strong>
            </p>
            <p className="muted">
              {paymentMethod !== "cash"
                ? `Pay with ${paymentMethod === "gcash" ? "GCash" : "Maya (PayMaya)"}.`
                : "Pay at the gym to complete your renewal."}
            </p>
            <Feedback error={error} />
          </ConfirmationDialog>
        </>
      )}
    </main>
  );
}
