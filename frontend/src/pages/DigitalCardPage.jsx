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
import { formatMembershipCardId } from "../data/membership";
import api from "../services/api";
import "./DigitalCardPage.css";

export default function DigitalCardPage() {
  const [flipped, setFlipped] = useState(false);
  const [qr, setQr] = useState("");
  const [qrError, setQrError] = useState("");
  const { user } = useAuth();
  const { data, loading, error, reload } = useMember("/member/membership");
  const membership = data?.membership || data?.current || null;
  const active = membership?.status === "active";
  const memberName =
    typeof user?.full_name === "string" && user.full_name.trim()
      ? user.full_name.trim()
      : "MEMBER NAME UNAVAILABLE";
  const memberId = formatMembershipCardId(membership?.id ?? membership?._id);

  useEffect(() => {
    if (!active) return undefined;
    let disposed = false;
    async function refreshQr() {
      try {
        const { data: response } = await api.get("/member/attendance/qr");
        if (typeof response?.token !== "string" || !response.token.trim()) {
          throw new Error("The server did not return a valid check-in QR code.");
        }
        if (!disposed) {
          setQr(response.token.trim());
          setQrError("");
        }
      } catch (error) {
        if (!disposed) {
          setQr("");
          setQrError(
            error.response?.data?.message ||
              error.message ||
              "Unable to issue your check-in QR code.",
          );
        }
      }
    }
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshQr();
    };
    void refreshQr();
    const timer = window.setInterval(() => void refreshQr(), 90 * 1000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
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
              aria-label={
                flipped
                  ? "View front of membership card"
                  : "View back of membership card with check-in QR code"
              }
            >
              <div className="membership-card-inner">
                <div className="membership-card-face membership-card-front">
                  <div className="card-person">
                    <div className="card-field">
                      <small>MEMBER NAME</small>
                      <h3>{memberName}</h3>
                    </div>
                    <div className="card-field card-field--id">
                      <small>MEMBERSHIP ID</small>
                      <p>{memberId}</p>
                    </div>
                  </div>
                </div>
                <div className="membership-card-face membership-card-back">
                  <div className="card-qr-panel">
                    <div className="qr-unavailable">
                      {qr ? (
                        <QRCodeSVG
                          value={qr}
                          size={180}
                          bgColor="#ffffff"
                          fgColor="#121316"
                          level="M"
                          className="card-qr-code"
                          title="Temporary membership check-in QR code"
                        />
                      ) : (
                        <div role="status" aria-live="polite">
                          <strong>CHECK-IN QR UNAVAILABLE</strong>
                          <small>
                            {qrError || "Preparing a secure check-in code…"}
                          </small>
                        </div>
                      )}
                    </div>
                    <span className="card-qr-caption">SCAN TO CHECK IN</span>
                  </div>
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
