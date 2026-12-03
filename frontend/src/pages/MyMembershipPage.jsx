import { Link } from "react-router-dom";
import {
  PageHeading,
  SectionTitle,
  BenefitList,
  CardAction,
  EmptyState,
} from "../components/Shared";
import PublicDataState from "../components/PublicDataState";
import { useMember } from "../services/useMember";
import { useAuth } from "../context/useAuth";
import { money, readableDate, getBenefits } from "../data/figmaContent";
export default function MyMembershipPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useMember("/member/membership");
  const m = data?.membership || data?.current || null;
  const canRenew = m?.can_renew === true;
  return (
    <main className="page-shell member-page">
      <PageHeading
        kicker="MY MEMBERSHIP"
        title={String(user?.full_name || "YOUR ACCOUNT").toUpperCase()}
        description="Manage your active membership, review benefits, and renew your plan from one place."
      />
      {loading || error ? (
        <PublicDataState loading={loading} error={error} reload={reload} />
      ) : m ? (
        <>
          <div className="membership-summary apex-panel">
            <p className="eyebrow">CURRENT PLAN</p>
            <h2>{m.plan_name || m.name || "Membership"}</h2>
            <strong className="plan-price">{money(m.price)}</strong>
            <div className="three-grid">
              <div>
                <p className="eyebrow">STATUS</p>
                <h3>{m.status || "Pending"}</h3>
              </div>
              <div>
                <p className="eyebrow">DURATION</p>
                <h3>
                  {readableDate(m.start_date)} – {readableDate(m.end_date)}
                </h3>
              </div>
              <div>
                <p className="eyebrow">PAYMENT STATUS</p>
                <h3>{m.payment_status || "Awaiting payment"}</h3>
              </div>
            </div>
            {m.status === "active" && (
              <p className="muted">
                Your membership is active through {readableDate(m.end_date)}.
                Renewal becomes available after it expires.
              </p>
            )}
            {["submitted", "verified"].includes(m.student_verification) && (
              <p className="muted">Student proof received.</p>
            )}
            {m.payment_id &&
              ["maya", "gcash"].includes(m.payment_method) &&
              m.payment_status !== "paid" && (
                <Link
                  className="btn-primary"
                  to={`/payment/return?payment_id=${m.payment_id}`}
                >
                  Manage online payment
                </Link>
              )}
            {m.pending_renewal && (
              <p className="muted">
                A renewal is pending.{" "}
                <Link
                  className="text-link"
                  to={`/payment/return?payment_id=${m.pending_renewal.payment_id}`}
                >
                  View renewal payment
                </Link>
              </p>
            )}
          </div>
          <section className="content-section">
            <SectionTitle>MEMBERSHIP DETAILS</SectionTitle>
            <div className="two-grid">
              <div className="apex-panel">
                <h3>DETAILS</h3>
                <dl className="details-list">
                  <div>
                    <dt>Member ID</dt>
                    <dd>#{m.id}</dd>
                  </div>
                  <div>
                    <dt>Plan</dt>
                    <dd>{m.plan_name}</dd>
                  </div>
                  <div>
                    <dt>Start Date</dt>
                    <dd>{readableDate(m.start_date)}</dd>
                  </div>
                  <div>
                    <dt>Expiration Date</dt>
                    <dd>{readableDate(m.end_date)}</dd>
                  </div>
                </dl>
              </div>
              <div className="apex-panel">
                <h3>INCLUDED BENEFITS</h3>
                <BenefitList
                  items={
                    getBenefits(m).length
                      ? getBenefits(m)
                      : ["Plan benefits confirmed after activation"]
                  }
                />
              </div>
            </div>
          </section>
        </>
      ) : (
        <EmptyState
          title="NO ACTIVE MEMBERSHIP"
          description="Choose a plan to begin your Apex journey. Online payments activate memberships automatically; student plans also require a proof upload."
          to="/membership"
          label="Explore Memberships"
        />
      )}
      <section className="content-section">
        <SectionTitle>QUICK ACTIONS</SectionTitle>
        <div className="three-grid">
          <CardAction
            to="/membership/card"
            title="View Digital Card"
            description="Access your active membership card on your account."
          />
          {canRenew && (
            <CardAction
              to="/membership/renew"
              title="Renew Membership"
              description="Start a new training period with your current plan."
            />
          )}
          <CardAction
            to="/membership/physical-card"
            title="Request Physical Card"
            description="An optional physical card is available for a separate fee."
          />
        </div>
      </section>
      {canRenew && (
        <section className="bottom-cta">
          <h2>READY TO EXTEND YOUR PLAN?</h2>
          <p>
            Your previous term has ended. Renew your membership to continue
            training.
          </p>
          <Link className="btn-primary" to="/membership/renew">
            Renew Membership
          </Link>
        </section>
      )}
    </main>
  );
}
