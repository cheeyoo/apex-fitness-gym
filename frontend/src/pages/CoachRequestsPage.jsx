import PublicDataState from "../components/PublicDataState";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  PageHeading,
  SectionTitle,
  ImageSlot,
  Feedback,
  SubmitButton,
} from "../components/Shared";
import { getError } from "../utils/errors";
import { useMember } from "../services/useMember";
import { usePublic } from "../services/usePublic";
import { getName, readableDate } from "../data/figmaContent";
import api from "../services/api";
import { coachImage } from "../data/images";
export default function CoachRequestsPage() {
  const { data, loading, error: loadError, reload } = useMember("/member/coach-requests");
  const coachCatalog = usePublic("/coaches");
  const { data: coaches } = coachCatalog;
  const requests = Array.isArray(data) ? data : data?.requests || [];
  const active = requests.find((r) => r.status === "pending");
  const [params] = useSearchParams();
  const [coachId, setCoachId] = useState(params.get("coach") || "");
  const [goal, setGoal] = useState("");
  const [schedule, setSchedule] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (loading || loadError || coachCatalog.loading || coachCatalog.error || !coaches.some((coach) => String(coach.id) === coachId)) throw Error("Choose a coach from the available directory before submitting.");
      await api.post("/member/coach-requests", {
        coach_id: Number(coachId),
        goal,
        preferred_schedule: schedule,
      });
      setSuccess(
        "Coach request submitted for review. Fees and scheduling are confirmed separately.",
      );
      reload();
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (id) => {
    if (!window.confirm("Cancel this coach request?")) return;
    try {
      await api.patch(`/member/coach-requests/${id}/cancel`);
      reload();
    } catch (err) {
      setError(getError(err));
    }
  };
  return (
    <main className="page-shell member-page">
      <PageHeading
        kicker="PERSONAL COACH REQUESTS"
        title="MANAGE YOUR COACH MATCH"
        description="Track your active request, review history, and browse recommended specialists from the Apex directory."
      />
      <PublicDataState loading={loading} error={loadError} reload={reload} />
      <Feedback error={error} success={success} />
      {active && (
        <section className="apex-panel current-coach">
          <p className="eyebrow">REQUEST SUMMARY</p>
          <h2>{active.coach_name || "Requested Coach"}</h2>
          <p className="muted">{active.specialization}</p>
          <p className="status-small">Pending review</p>
          <p className="muted">
            Submitted {readableDate(active.created_at)} ·{" "}
            {active.preferred_schedule}
          </p>
          <button className="btn-outline" onClick={() => cancel(active.id)}>
            Cancel Request
          </button>
        </section>
      )}
      <section className="content-section">
        <SectionTitle>REQUEST A COACH</SectionTitle>
        {active ? (
          <p className="muted">
            You have an active request. Cancel it before requesting a different
            coach.
          </p>
        ) : !loading && !loadError ? (
          <form className="apex-panel stack" onSubmit={submit}>
            <PublicDataState {...coachCatalog} empty={!coaches.length} title="NO COACHES AVAILABLE" description="Check back when the gym publishes its coach directory." />
            <label className="field">
              CHOOSE YOUR COACH
              <select
                required
                value={coachId}
                onChange={(e) => setCoachId(e.target.value)}
              >
                <option value="">Select a coach</option>
                {coaches.map((c) => (
                  <option value={c.id} key={c.id}>
                    {getName(c)} — {c.specialization}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              PREFERRED SCHEDULE
              <input
                required
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                placeholder="Mon / Wed / Fri · 6:00 AM – 10:00 AM"
              />
            </label>
            <label className="field">
              TRAINING GOALS
              <textarea
                rows="3"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="What do you want to achieve?"
              />
            </label>
            <SubmitButton busy={busy || coachCatalog.loading || !!coachCatalog.error || !coaches.length}>REQUEST COACH</SubmitButton>
            <p className="muted small">
              Coaching fees are quoted separately. A request does not book or
              pay for sessions.
            </p>
          </form>
        ) : null}
      </section>
      <section className="content-section">
        <SectionTitle>REQUEST HISTORY</SectionTitle>
        {requests.length ? (
          <div className="record-list">
            {requests.map((r) => (
              <div className="apex-panel record-row" key={r.id}>
                <div>
                  <h3>{r.coach_name || `Coach #${r.coach_id}`}</h3>
                  <p className="muted">
                    Submitted {readableDate(r.created_at)} ·{" "}
                    {r.preferred_schedule}
                  </p>
                </div>
                <span className="status-small">{r.status}</span>
              </div>
            ))}
          </div>
        ) : (
          !loading && !loadError && <p className="muted">No coaching requests yet.</p>
        )}
      </section>
      <section className="content-section">
        <SectionTitle>RECOMMENDED COACHES</SectionTitle>
        <div className="three-grid listing-grid">
          {coaches.slice(0, 3).map((c) => (
            <article className="listing-card" key={c.id}>
              <ImageSlot
                src={coachImage(c)}
                alt={getName(c)}
                fallback="Coach portrait"
              />
              <div className="listing-body">
                <h3>{getName(c)}</h3>
                <p className="muted">
                  {c.specialization} · {c.experience_years} years experience
                </p>
                <Link className="btn-outline" to={`/coaches/${c.slug || c.id}`}>
                  View Profile
                </Link>
              </div>
            </article>
          ))}
        </div>
        <div className="center-cta">
          <Link className="btn-primary" to="/coaches">
            Browse Directory
          </Link>
        </div>
      </section>
    </main>
  );
}
