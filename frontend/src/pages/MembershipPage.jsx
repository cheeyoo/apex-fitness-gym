import PublicDataState from "../components/PublicDataState";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import {
  PageHeading,
  SectionTitle,
  BenefitList,
  ButtonLink,
} from "../components/Shared";
import {
  money,
  getBenefits,
  getPlanDays,
  membershipFAQs,
} from "../data/figmaContent";
import { usePublic } from "../services/usePublic";
import "./HomePage.css";
const tabs = [
  ["walk-in", "WALK-IN"],
  ["monthly", "MONTHLY"],
  ["long-term", "LONG-TERM"],
];
const subtitles = {
  "walk-in": "Single-visit rates. Visit reception and pay at the gym.",
  monthly: "Flexible month-to-month plans for consistent training.",
  "long-term": "Commit to your goals and save with longer terms.",
};
export default function MembershipPage() {
  const planCatalog = usePublic("/plans");
  const walkInCatalog = usePublic("/walk-in-rates");
  const plans = planCatalog.data;
  const [params, setParams] = useSearchParams();
  const active = tabs.some((x) => x[0] === params.get("tab"))
    ? params.get("tab")
    : "monthly";
  const [faq, setFaq] = useState(0);
  const navigate = useNavigate();
  const catalog = active === "walk-in" ? walkInCatalog : planCatalog;
  const shown =
    active === "walk-in"
      ? walkInCatalog.data
      : plans.filter(
          (p) => String(p.category).toLowerCase().replace("_", "-") === active,
        );
  const choose = (p) => navigate(`/join?plan=${encodeURIComponent(p.id)}`);
  return (
    <main className="page-shell memberships-page">
      <PageHeading
        center
        kicker="APEX MEMBERSHIPS"
        title="CHOOSE YOUR STRENGTH."
        description="Find the right membership for your fitness journey. Whether you're just starting out or training consistently, there's a plan for you."
      />
      <div
        className={`tab-switch tab-switch--${active}`}
        role="tablist"
        aria-label="Membership duration"
      >
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={active === id}
            className={active === id ? "active" : ""}
            onClick={() => setParams({ tab: id })}
          >
            {label}
          </button>
        ))}
      </div>
      <SectionTitle sub={subtitles[active]}>
        {active === "walk-in"
          ? "WALK-IN RATES"
          : `${active.toUpperCase()} MEMBERSHIPS`}
      </SectionTitle>
      <PublicDataState {...catalog} empty={!shown.length} title="NO PLANS AVAILABLE" description="Contact the gym for current membership options." />
      <div className={`plan-grid ${shown.length === 2 ? "two-plans" : ""}`}>
        {shown.map((p) => (
          <article
            key={p.id}
            className={`plan-card ${p.featured || p.is_featured ? "featured" : ""}`}
          >
            {(p.featured || p.is_featured) && (
              <span className="flag">
                {active === "long-term" ? "BEST VALUE" : "MOST POPULAR"}
              </span>
            )}
            <h3>{p.name}</h3>
            <strong className="plan-price">
              {money(p.price)}{" "}
              <small>
                /{" "}
                {active === "walk-in"
                  ? "visit"
                  : active === "monthly"
                    ? "month"
                    : `${Math.round(getPlanDays(p) / 30)} months`}
              </small>
            </strong>
            <p className="plan-description">{p.description || ""}</p>
            <BenefitList items={getBenefits(p)} />
            {active === "walk-in" ? (
              <p className="muted small">
                Pay at reception · No online booking needed
              </p>
            ) : (
              <button className="btn-primary" onClick={() => choose(p)}>
                Choose{" "}
                {p.featured || p.is_featured ? p.name.split(" ")[0] : "Plan"}
              </button>
            )}
          </article>
        ))}
      </div>
      <p className="pricing-note">
        Walk-in visits are arranged and paid for at reception. Bring valid
        student proof to receive an available student rate.
      </p>
      <section
        className="apex-martial"
        aria-labelledby="martial-arts-heading"
        id="martial-arts"
      >
        <div className="apex-martial__intro">
          <div>
            <p className="eyebrow">APEX MARTIAL ARTS</p>
            <h2 id="martial-arts-heading" className="section-title">
              BUILD STRENGTH.{" "}
              <span className="red">TRAIN WITH DISCIPLINE.</span>
            </h2>
            <p className="muted">
              Explore a new discipline and find a training schedule that
              works for you.
            </p>
          </div>
        </div>
        <div className="apex-martial__grid">
          <article className="apex-panel apex-martial__card">
            <h3>FIND YOUR DISCIPLINE</h3>
            <p className="muted">Ask our team about current martial arts programs, session lengths, and rates.</p>
            <Link className="text-link" to="/contact?subject=Martial%20arts%20training%20inquiry">
              Ask about training <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </article>
        </div>
        <p className="muted small apex-martial__note">
          Contact the gym to arrange your schedule and confirm session
          availability.
        </p>
      </section>
      {shown.length > 0 && <section className="compare-section">
        <SectionTitle>COMPARE YOUR OPTIONS</SectionTitle>
        <div className="table-wrap">
          <table className="apex-table">
            <thead>
              <tr>
                <th>FEATURE</th>
                {shown.map((p) => (
                  <th key={p.id}>{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                [
                  "Membership duration",
                  (p) =>
                    getPlanDays(p) === 1
                      ? "Single day"
                      : `${getPlanDays(p)} days`,
                ],
                ["Student eligibility", (p) => p.student_only ? "Student proof required" : "Open to all"],
                ["Included benefits", (p) => getBenefits(p).join(" / ") || "Contact the gym for details"],
              ].map(([label, get], i) => (
                <tr key={i}>
                  <th>{label}</th>
                  {shown.map((p) => (
                    <td key={p.id}>{get(p)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>}
      <section className="faq-section">
        <SectionTitle>FREQUENTLY ASKED QUESTIONS</SectionTitle>
        <div className="faq-list">
          {membershipFAQs.map(([question, answer], i) => (
            <div key={question} className="faq-item">
              <button
                onClick={() => setFaq(faq === i ? -1 : i)}
                aria-expanded={faq === i}
              >
                {question}
                <b>{faq === i ? "−" : "+"}</b>
              </button>
              {faq === i && <p>{answer}</p>}
            </div>
          ))}
        </div>
      </section>
      <section className="bottom-cta">
        <h2>YOUR NEXT LEVEL STARTS HERE</h2>
        <p>
          Choose your plan, stay consistent, and take the next step toward your
          fitness goals.
        </p>
        <ButtonLink to="/join">BECOME AN APEX</ButtonLink>
      </section>
    </main>
  );
}
