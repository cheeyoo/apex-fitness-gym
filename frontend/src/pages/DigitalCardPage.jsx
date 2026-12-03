import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { RotateCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  EmptyState,
  PageHeading,
  SectionTitle,
} from "../components/Shared";
import PublicDataState from "../components/PublicDataState";
import { useAuth } from "../context/useAuth";
import { useMember } from "../services/useMember";
import { money, readableDate } from "../data/figmaContent";
import api from "../services/api";

export default function DigitalCardPage() {
  const [flipped, setFlipped] = useState(false);
  const [qr, setQr] = useState("");
  const [qrError, setQrError] = useState("");
  const { user } = useAuth();
  const { data, loading, error, reload } = useMember("/member/membership");
  const membership = data?.membership || data?.current || null;
  const active = membership?.status === "active";

  useEffect(() => {
    if (!active) return undefined;
    let disposed = false;
    async function refreshQr() {
      try {
        const { data } = await api.get("/member/attendance/qr");
        if (!disposed) {
          setQr(data.token);
          setQrError("");
        }
      } catch (error) {
        if (!disposed) {
          setQr("");
          setQrError(
            error.response?.data?.message || "Unable to issue your check-in QR code.",
          );
        }
      }
    }
    void refreshQr();
    const timer = window.setInterval(() => void refreshQr(), 90 * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [active, membership?.id]);

  return (
    <main className="page-shell member-page">
      <PageHeading
        kicker="MY MEMBERSHIP"
        title="YOUR ACTIVE PLAN"
        description="Review your current membership, check your expiration date, and access your digital card anytime."
      />
      <PublicDataState loading={loading} error={error} reload={reload} />
      {!loading && !error && !active && (
        <EmptyState
          title="NO ACTIVE DIGITAL CARD"
          description="A digital membership card is issued when your membership is activated. Contact the gym if your payment is already confirmed."
          to="/membership/my"
          label="My Membership"
        />
      )}
      {!loading && !error && active && (
        <>
          <section className="apex-panel card-plan-summary">
            <div>
              <h2>{membership.plan_name}</h2>
              <p className="status-small">
                Active · {membership.payment_status || "Payment status pending"} ·{" "}
                {membership.branch_name || "Apex Fitness Gym"}
              </p>
              <p className="plan-price">{money(membership.price)}</p>
              <p className="muted">Expires {readableDate(membership.end_date)}</p>
            </div>
            <Link className="btn-outline" to="/membership/my">
              Manage Plan
            </Link>
          </section>
          <section className="content-section card-showcase">
            <SectionTitle>DIGITAL MEMBERSHIP CARD</SectionTitle>
            <p className="muted">
              Your membership card, ready for gym check-in. Select the card to flip it.
            </p>
            <button
              type="button"
              className={`membership-card-flipper ${flipped ? "is-flipped" : ""}`}
              onClick={() => setFlipped((value) => !value)}
              aria-label={flipped ? "View front of card" : "View back of card"}
            >
              <div className="membership-card-inner">
                <div className="membership-card-face membership-card-front">
                  <div className="card-brand">
                    <b>APEX</b>
                    <small>FITNESS GYM</small>
                  </div>
                  <span className="card-active">ACTIVE</span>
                  <div className="card-person">
                    <small>MEMBER NAME</small>
                    <h3>{user?.full_name}</h3>
                    <small>MEMBERSHIP TYPE</small>
                    <p>{membership.plan_name}</p>
                    <small>MEMBER ID</small>
                    <p>{`APX-${String(membership.id).padStart(6, "0")}`}</p>
                  </div>
                  <div className="card-footer">Valid for your active membership only.</div>
                </div>
                <div className="membership-card-face membership-card-back">
                  <div className="card-brand">
                    <b>APEX</b>
                    <small>FITNESS GYM</small>
                  </div>
                  <span>BACK</span>
                  <div className="qr-unavailable">
                    {qr ? (
                      <QRCodeSVG
                        value={qr}
                        size={150}
                        bgColor="#ffffff"
                        fgColor="#121316"
                        level="M"
                        title="Temporary membership check-in QR code"
                      />
                    ) : (
                      <>
                        <strong>CHECK-IN QR UNAVAILABLE</strong>
                        <small>{qrError || "Preparing a secure check-in code…"}</small>
                      </>
                    )}
                  </div>
                  <p>Present this temporary code to staff at reception.</p>
                  <small>For the named member only. Keep your membership details private.</small>
                </div>
              </div>
            </button>
            <button
              type="button"
              className="btn-outline flip-button"
              onClick={() => setFlipped((value) => !value)}
            >
              <RotateCw size={17} /> Flip Card
            </button>
            <p className="muted small">
              Your QR code expires and refreshes automatically. Only staff can record your visit.
            </p>
          </section>
        </>
      )}
    </main>
  );
}
