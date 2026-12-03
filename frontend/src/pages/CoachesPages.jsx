import PublicDataState from "../components/PublicDataState";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import {
  PageHeading,
  SectionTitle,
  ImageSlot,
  ButtonLink,
  Feedback,
  SubmitButton,
} from "../components/Shared";
import { getName } from "../data/figmaContent";
import { isAvailableCoach } from "../data/publicData";
import { usePublic } from "../services/usePublic";
import { useAuth } from "../context/useAuth";
import { getError } from "../utils/errors";
import api from "../services/api";
import { coachImage } from "../data/images";
import "./CoachesPages.css";
function CoachCard({ coach }) {
  return (
    <article className="listing-card coach-card">
      <ImageSlot
        src={coachImage(coach)}
        fallback="Coach photo unavailable"
        alt={getName(coach)}
      />
      <div className="listing-body">
        <span className="status-small">
          {coach.availability || "By request"}
        </span>
        <h3>{getName(coach)}</h3>
        <p className="muted">{coach.specialization}</p>
        <p className="coach-bio">{coach.bio || ""}</p>
        <div className="item-meta">
          <span>{coach.experience_years != null ? `${coach.experience_years} years exp` : "Experience not listed"}</span>
        </div>
        <div className="card-actions">
          <Link
            className="btn-primary"
            to={`/coach-requests?coach=${coach.id}`}
          >
            Request Coach
          </Link>
          <Link
            className="btn-outline"
            to={`/coaches/${coach.slug || coach.id}`}
          >
            View Profile
          </Link>
        </div>
      </div>
    </article>
  );
}
export function CoachesPage() {
  const catalog = usePublic("/coaches");
  const { data: coaches } = catalog;
  const [search, setSearch] = useState("");
  const [spec, setSpec] = useState("all");
  const [availability, setAvailability] = useState("all");
  const specialties = [
    ...new Set(coaches.map((c) => c.specialization).filter(Boolean)),
  ];
  const shown = useMemo(
    () =>
      coaches.filter(
        (c) =>
          (!search ||
            `${getName(c)} ${c.specialization}`
              .toLowerCase()
              .includes(search.toLowerCase())) &&
          (spec === "all" || c.specialization === spec) &&
          (availability === "all" ||
            isAvailableCoach(c)),
      ),
    [coaches, search, spec, availability],
  );
  return (
    <main className="page-shell coaches-page">
      <PageHeading
        kicker="APEX COACHES"
        title="TRAIN WITH THE RIGHT COACH."
        description="Find a specialist who understands your goals, training style, and schedule. Every coach is handpicked for expertise, accountability, and results."
      />
      <div className="filter-bar">
        <input
          aria-label="Search coaches"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or specialty"
        />
        <select
          value={spec}
          aria-label="Specialization"
          onChange={(e) => setSpec(e.target.value)}
        >
          <option value="all">Specialization</option>
          {specialties.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          value={availability}
          aria-label="Availability"
          onChange={(e) => setAvailability(e.target.value)}
        >
          <option value="all">Availability</option>
          <option value="available">Available</option>
        </select>
      </div>
      <PublicDataState {...catalog} empty={!shown.length} title="NO COACHES FOUND" description={coaches.length ? "Try adjusting the filters." : "The coach directory has no published profiles yet."} />
      {shown.length > 0 && (
        <div className="three-grid listing-grid coach-grid">
          {shown.map((c) => (
            <CoachCard
              key={c.id}
              coach={c}
            />
          ))}
        </div>
      )}
      <section className="bottom-cta">
        <h2>READY TO TRAIN WITH A SPECIALIST?</h2>
        <p>
          Browse profiles, compare availability, and request the coach who best
          fits your goals and training style.
        </p>
        <ButtonLink to="/become-coach" outline>
          Become a Coach
        </ButtonLink>
      </section>
    </main>
  );
}
export function CoachProfilePage() {
  const { slug } = useParams();
  const catalog = usePublic("/coaches");
  const { data: coaches } = catalog;
  const coach = coaches.find((x) => String(x.slug || x.id) === String(slug));
  return (
    <main className="page-shell">
      <Link to="/coaches" className="back-link">
        <ArrowLeft size={18} /> Back to Coaches
      </Link>
      <PublicDataState {...catalog} empty={!coach} title="COACH NOT FOUND" description="This coach is not currently in the directory." />
      {coach && (
        <>
          <PageHeading
            kicker="COACH PROFILE"
            title={getName(coach).toUpperCase()}
            description={[coach.specialization, coach.experience_years != null ? `${coach.experience_years} years experience` : null, coach.availability || "By request"].filter(Boolean).join(" / ")}
          />
          <div className="coach-hero">
            <ImageSlot
              src={coachImage(coach)}
              alt={getName(coach)}
              fallback="Coach profile portrait"
            />
            <div>
              <h2 className="section-title">About the Coach</h2>
              <p className="lead">
                {coach.bio ||
                  "Contact the gym to learn more about this coach."}
              </p>
              <div className="three-grid coach-stats">
                <div className="apex-panel">
                  <span className="eyebrow">YEARS EXPERIENCE</span>
                  <h3>{coach.experience_years != null ? `${coach.experience_years} years` : "Not listed"}</h3>
                </div>
                <div className="apex-panel">
                  <span className="eyebrow">COACHING FOCUS</span>
                  <h3>{coach.specialization}</h3>
                </div>
                <div className="apex-panel">
                  <span className="eyebrow">AVAILABILITY</span>
                  <h3>{coach.availability || "By request"}</h3>
                </div>
              </div>
              <ButtonLink to={`/coach-requests?coach=${coach.id}`}>
                Request This Coach <ArrowRight size={17} />
              </ButtonLink>
            </div>
          </div>
          <section className="coach-detail-section">
            <SectionTitle>COACHING DETAILS</SectionTitle>
            <div className="two-grid">
              <div className="apex-panel">
                <p className="eyebrow">SPECIALIZATION</p>
                <h3>{coach.specialization || "Contact the gym for details"}</h3>
                <p>{coach.bio || "Further coaching information has not been published."}</p>
              </div>
              <div className="apex-panel">
                <p className="eyebrow">SCHEDULE</p>
                <h3>{coach.availability || "By request"}</h3>
                <p>{coach.schedule || "Send your preferred schedule with your request. The gym will confirm available sessions and fees."}</p>
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
export function BecomeCoachPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({
    full_name: user?.full_name || "",
    email: user?.email || "",
    phone: user?.phone || "",
    specialization: "",
    experience_years: "",
    certifications: "",
    introduction: "",
  });
  const [cv, setCv] = useState(null);
  const [certificate, setCertificate] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const change = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const data = new FormData();
      Object.entries(form).forEach(([k, v]) => data.append(k, v));
      if (cv) data.append("cv", cv);
      if (certificate) data.append("certificate", certificate);
      const { data: response } = await api.post("/coach-applications", data);
      setSuccess(response.message);
    } catch (err) {
      setError(getError(err));
      if (err.response?.data?.saved) {
        setCv(null);
        setCertificate(null);
        setForm({
          full_name: user?.full_name || "",
          email: user?.email || "",
          phone: user?.phone || "",
          specialization: "",
          experience_years: "",
          certifications: "",
          introduction: "",
        });
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="page-shell">
      <PageHeading
        center
        kicker="BECOME A COACH"
        title="LEAD THE NEXT APEX."
        description="Join a premium training environment where coaching excellence, community support, and consistent results come first."
      />
      <section className="content-section">
        <SectionTitle>WHY COACH AT APEX</SectionTitle>
        <div className="three-grid">
          {[
            [
              "Premium Environment",
              "Train in a high-end facility with premium equipment and a focused, results-driven community.",
            ],
            [
              "Strong Client Pipeline",
              "Access motivated members, referral opportunities, and a steady flow of new clients.",
            ],
            [
              "Ongoing Support",
              "Work with a dedicated team that handles operations, scheduling, and member onboarding.",
            ],
          ].map(([t, d]) => (
            <div className="apex-panel" key={t}>
              <h3>{t}</h3>
              <p className="muted">{d}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="form-section">
        <SectionTitle>PROFESSIONAL APPLICATION</SectionTitle>
        <form onSubmit={submit} className="apex-panel stack">
          <div className="form-grid">
            <label className="field">
              FULL NAME
              <input
                required
                placeholder="Enter your full name"
                value={form.full_name}
                onChange={change("full_name")}
              />
            </label>
            <label className="field">
              EMAIL
              <input
                type="email"
                required
                placeholder="name@apexfitness.com"
                value={form.email}
                onChange={change("email")}
              />
            </label>
            <label className="field">
              PHONE
              <input
                required
                placeholder="+63 000 000 0000"
                value={form.phone}
                onChange={change("phone")}
              />
            </label>
            <label className="field">
              SPECIALIZATION
              <input
                required
                placeholder="Strength, HIIT, Mobility, Nutrition"
                value={form.specialization}
                onChange={change("specialization")}
              />
            </label>
            <label className="field">
              YEARS OF EXPERIENCE
              <input
                type="number"
                min="0"
                required
                placeholder="0–5, 5–10, 10+"
                value={form.experience_years}
                onChange={change("experience_years")}
              />
            </label>
            <label className="field">
              CERTIFICATIONS
              <input
                required
                placeholder="List primary certifications"
                value={form.certifications}
                onChange={change("certifications")}
              />
            </label>
          </div>
          <p className="muted small">
            Uploaded documents are stored privately and attached to the application email sent to the gym.
          </p>
          <label className="field">
            SHORT INTRODUCTION
            <textarea
              rows="5"
              required
              placeholder="Tell us about your coaching style, specialties, and what you bring to the Apex team."
              value={form.introduction}
              onChange={change("introduction")}
            />
          </label>
          <div className="form-grid">
            <label className="field">
              UPLOAD CV (PDF, max 5 MB)
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setCv(e.target.files?.[0] || null)}
              />
            </label>
            <label className="field">
              UPLOAD CERTIFICATE (PDF, JPG, or PNG; max 5 MB)
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => setCertificate(e.target.files?.[0] || null)}
              />
            </label>
          </div>
          <Feedback error={error} success={success} />
          <SubmitButton busy={busy}>SUBMIT APPLICATION</SubmitButton>
          <p className="muted small">
            Submission does not guarantee a coaching position. Our team reviews
            every application and contacts selected candidates for the next
            step.
          </p>
        </form>
      </section>
    </main>
  );
}
