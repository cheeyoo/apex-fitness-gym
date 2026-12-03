import PublicDataState from "../components/PublicDataState";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  PageHeading,
  Feedback,
  SubmitButton,
} from "../components/Shared";
import { getError } from "../utils/errors";
import {
  money,
  getPlanDays,
  isWalkInPlan,
  getName,
} from "../data/figmaContent";
import { usePublic } from "../services/usePublic";
import { useAuth } from "../context/useAuth";
import api from "../services/api";
import { checkoutKey, forgetCheckout, paymentRecoveryPath } from "../utils/checkout";
import PaymentMethod from "../components/PaymentMethod";
import StudentProofField from "../components/StudentProofField";
import { isStudentPlan } from "../data/membership";
import ConfirmationDialog from "../components/ConfirmationDialog";

export default function JoinPage() {
  const {
    data: availablePlans,
    loading: plansLoading,
    error: plansError,
    reload: reloadPlans,
  } = usePublic("/plans");
  const {
    data: coaches,
    loading: coachesLoading,
    error: coachesError,
  } = usePublic("/coaches");
  const { user, register, loading: accountLoading } = useAuth();
  const [params] = useSearchParams();
  const selectedPlanId = params.get("plan");
  const plans = availablePlans.filter((item) => !isWalkInPlan(item));
  const plan =
    selectedPlanId !== null
      ? plans.find((item) => String(item.id) === selectedPlanId)
      : plans.find(
          (item) =>
            item.code === "basic-monthly" || item.name === "Basic Monthly",
        ) || plans[0];
  const studentOnly = isStudentPlan(plan);
  const [studentProof, setStudentProof] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("maya");
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const [coachMode, setCoachMode] = useState("independent");
  const [coachId, setCoachId] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    password: "",
    coach_notes: "",
    coach_schedule: "",
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const submitting = useRef(false);
  const set = (key) => (event) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async () => {
    if (submitting.current || submitted) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setSuccess("");

    try {
      if (paymentMethod !== "cash" && !onlineAvailable)
        throw Error(
          "Online checkout is unavailable. Please try again shortly.",
        );
      if (plansLoading || accountLoading)
        throw Error(
          "Please wait for your account and membership plans to load.",
        );
      if (plansError)
        throw Error(
          "Membership plans are temporarily unavailable. Please reload and try again.",
        );
      if (
        !plan ||
        isWalkInPlan(plan) ||
        !Number.isSafeInteger(Number(plan.id)) ||
        Number(plan.id) < 1
      ) {
        throw Error("Please choose an available membership plan.");
      }
      if (!agreed)
        throw Error(
          "Please agree to the Terms and Conditions and Privacy Policy.",
        );
      if (studentOnly && !studentProof)
        throw Error("Upload your proof of student status before continuing.");
      if (coachMode === "coach") {
        if (coachesLoading || coachesError)
          throw Error(
            "The coach directory is temporarily unavailable. Please try again or choose to train independently.",
          );
        if (
          !coaches.some((coach) => String(coach.id) === coachId) ||
          !form.coach_schedule.trim()
        ) {
          throw Error(
            "Choose an available coach and enter your preferred schedule.",
          );
        }
      }
      let accountId = user?.id;
      if (!user) {
        if (!form.full_name.trim() || !form.phone.trim())
          throw Error("Please enter your full name and phone number.");
        if (form.password.length < 8)
          throw Error("Password must contain at least 8 characters.");
        if (new TextEncoder().encode(form.password).length > 72)
          throw Error("Use a shorter password (at most 72 UTF-8 bytes).");
        const account = await register({
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password,
        });
        accountId = account.user?.id;
        if (!account.token)
          throw Error(
            "Your account was created. Please sign in before submitting your membership request.",
          );
      }

      const { data: booking } = await api.post("/member/memberships", {
        plan_id: Number(plan.id),
        payment_method: paymentMethod,
        student_proof: studentOnly ? studentProof : undefined,
        idempotency_key: checkoutKey("membership", JSON.stringify({ user_id: accountId, plan_id: plan.id, payment_method: paymentMethod })),
      });
      forgetCheckout("membership");
      setSubmitted(true);
      setCheckoutUrl(booking.checkout_url || "");
      setStudentProof(null);

      if (coachMode === "coach") {
        try {
          await api.post("/member/coach-requests", {
            coach_id: Number(coachId),
            goal: form.coach_notes.trim(),
            preferred_schedule: form.coach_schedule.trim(),
          });
        } catch {
          setSuccess(
            <>
              Membership saved. Your coach request could not be submitted.{" "}
              <Link to="/coach-requests">Manage your coach request</Link>{" "}
              separately.{" "}
              {booking.checkout_url &&
                "Continue to payment below to complete your membership."}
            </>,
          );
          return;
        }
      }
      if (booking.checkout_url) {
        setSuccess(
          "Membership saved. Continue to checkout to complete payment.",
        );
        window.location.assign(booking.checkout_url);
      } else {
        setSuccess("Membership saved. Pay at the gym to activate your plan.");
      }
    } catch (err) {
      const recovery = paymentRecoveryPath(err);
      if (recovery) {
        forgetCheckout("membership");
        setSubmitted(true);
        setCheckoutUrl(recovery);
        setStudentProof(null);
        setSuccess("Your membership is saved. Continue to your payment status to resume checkout.");
      }
      setError(getError(err));
    } finally {
      submitting.current = false;
      setBusy(false);
      setConfirming(false);
    }
  };

  const heading = (
    <PageHeading
      center
      kicker="APEX MEMBERSHIP"
      title="JOIN THE APEX"
      description="You're one step closer to reaching your fitness goals."
    />
  );

  if (!plan) {
    return (
      <main className="page-shell join-page">
        {heading}
        <PublicDataState loading={plansLoading} error={plansError} reload={reloadPlans} empty title="PLAN UNAVAILABLE" description="Choose an available membership plan to continue." />
        {!plansLoading && !plansError && <Link className="btn-outline" to="/membership">View Memberships</Link>}
      </main>
    );
  }

  return (
    <main className="page-shell join-page">
      {heading}
      <div className="join-layout">
        <aside className="apex-panel selected-plan">
          <p className="eyebrow">SELECTED PLAN</p>
          <h2>{plan.name}</h2>
          <strong className="plan-price">{money(plan.price)}</strong>
          <p className="muted">
            Duration: {getPlanDays(plan)}{" "}
            {getPlanDays(plan) === 1 ? "day" : "days"}
          </p>
          <Link to="/membership" className="text-link">
            Change Plan
          </Link>
        </aside>
        <form
          className="apex-panel stack"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            if (studentOnly && !studentProof) {
              setError(
                "Upload your proof of student status before continuing.",
              );
              return;
            }
            setConfirming(true);
          }}
          aria-busy={busy}
        >
          <h2 className="section-title">ACCOUNT DETAILS</h2>
          {accountLoading ? (
            <p className="muted" role="status">
              Loading your account…
            </p>
          ) : !user ? (
            <>
              <label className="field">
                Full Name
                <input
                  required
                  value={form.full_name}
                  onChange={set("full_name")}
                  placeholder="Enter your full name"
                  autoComplete="name"
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  Email Address
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={set("email")}
                    placeholder="you@example.com"
                    autoComplete="email"
                  />
                </label>
                <label className="field">
                  Phone Number
                  <input
                    type="tel"
                    required
                    value={form.phone}
                    onChange={set("phone")}
                    placeholder="09XX XXX XXXX"
                    autoComplete="tel"
                  />
                </label>
              </div>
              <label className="field">
                Password
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={set("password")}
                  placeholder="Create a password"
                  autoComplete="new-password"
                />
              </label>
            </>
          ) : (
            <dl className="details-list">
              <div>
                <dt>Name</dt>
                <dd>{user.full_name}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{user.email}</dd>
              </div>
              <div>
                <dt>Contact number</dt>
                <dd>{user.phone || user.contact_number || "Not provided"}</dd>
              </div>
            </dl>
          )}
          {studentOnly && !submitted && (
            <StudentProofField
              value={studentProof}
              onChange={setStudentProof}
              disabled={busy}
            />
          )}
          <h2 className="section-title">PERSONAL COACH</h2>
          <p className="muted">
            Want extra guidance? Choose a coach or train independently.
          </p>
          <div className="choice-grid">
            <label
              className={`choice-card ${coachMode === "independent" ? "selected" : ""}`}
            >
              <input
                type="radio"
                name="coach_preference"
                value="independent"
                checked={coachMode === "independent"}
                onChange={() => setCoachMode("independent")}
              />
              <strong>Train Independently</strong>
              <small>I'll train on my own for now.</small>
            </label>
            <label
              className={`choice-card ${coachMode === "coach" ? "selected" : ""}`}
            >
              <input
                type="radio"
                name="coach_preference"
                value="coach"
                checked={coachMode === "coach"}
                onChange={() => setCoachMode("coach")}
              />
              <strong>Find My Coach</strong>
              <small>Get guidance from an Apex fitness coach.</small>
            </label>
          </div>
          {coachMode === "coach" && (
            <>
              <PublicDataState loading={coachesLoading} error={coachesError} empty={!coaches.length} title="NO COACHES AVAILABLE" description="You can train independently and request a coach later." />
              <label className="field">
                Coaching Goals
                <textarea
                  rows="3"
                  maxLength={500}
                  value={form.coach_notes}
                  onChange={set("coach_notes")}
                  placeholder="Your preferred specialty or training goals"
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  SELECT A COACH
                  <select
                    required
                    value={coachId}
                    onChange={(event) => setCoachId(event.target.value)}
                  >
                    <option value="">Choose a coach</option>
                    {coaches.map((coach) => (
                      <option key={coach.id} value={coach.id}>
                        {getName(coach)} — {coach.specialization}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  PREFERRED SCHEDULE
                  <input
                    required
                    maxLength={200}
                    value={form.coach_schedule}
                    onChange={set("coach_schedule")}
                    placeholder="Mon / Wed / Fri 6–10 AM"
                  />
                </label>
              </div>
              <p className="muted">
                Coaching requests and fees are confirmed separately.
              </p>
            </>
          )}
          <div className="apex-panel fee-summary">
            <h3>CONFIRM DETAILS</h3>
            <p>
              Membership Fee <b>{money(plan.price)}</b>
            </p>
            <p>
              Personal Coach{" "}
              <b>{coachMode === "coach" ? "Quoted separately" : "None"}</b>
            </p>
            <p className="plan-price">TOTAL DUE: {money(plan.price)}</p>
            <small className="muted">
              Coaching fees and any other charges are not included until
              confirmed.
            </small>
          </div>
          <PaymentMethod
            value={paymentMethod}
            onChange={setPaymentMethod}
            onAvailabilityChange={setOnlineAvailable}
            disabled={busy || submitted}
          />
          <label className="checkbox-line">
            <input
              type="checkbox"
              required
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
            />{" "}
            I agree to the Terms and Conditions and Privacy Policy.
          </label>
          <Feedback
            error={
              error ||
              (plansError
                ? "Membership plans are temporarily unavailable. Please reload before submitting your request."
                : "")
            }
            success={success}
          />
          {submitted ? (
            <>
              <button type="submit" className="btn-primary" disabled>
                MEMBERSHIP SAVED
              </button>
              {checkoutUrl && (
                <a className="btn-primary" href={checkoutUrl}>
                  CONTINUE TO PAYMENT
                </a>
              )}
              <Link className="text-link" to="/membership/my">
                View my membership
              </Link>
            </>
          ) : plansError ? (
            <button type="submit" className="btn-primary" disabled>
              SUBMIT MEMBERSHIP REQUEST
            </button>
          ) : (
            <SubmitButton
              busy={
                busy ||
                plansLoading ||
                accountLoading ||
                (coachMode === "coach" &&
                  (coachesLoading || !!coachesError || !coaches.length))
              }
              disabled={paymentMethod !== "cash" && !onlineAvailable}
            >
              REVIEW & CONTINUE
            </SubmitButton>
          )}
          <p className="muted small">
            {studentOnly
              ? "Upload your student proof, then pay online to activate your membership automatically."
              : "Online payment activates your membership automatically. Cash payments are recorded at the gym."}
          </p>
        </form>
      </div>
      <ConfirmationDialog
        open={confirming}
        title="CONFIRM YOUR MEMBERSHIP"
        confirmLabel="Confirm membership"
        cancelLabel="Cancel booking"
        busy={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={submit}
      >
        <p>
          {plan.name} · {getPlanDays(plan)} days ·{" "}
          <strong>{money(plan.price)}</strong>
        </p>
        <p className="muted">
          {paymentMethod !== "cash"
            ? `Pay with ${paymentMethod === "gcash" ? "GCash" : "Maya (PayMaya)"}.`
            : "Payment will be collected at the gym."}{" "}
          {studentOnly
            ? "Your student proof will be saved with your membership. Your membership activates after verified online payment."
            : ""}
        </p>
        <Feedback error={error} />
      </ConfirmationDialog>
    </main>
  );
}
