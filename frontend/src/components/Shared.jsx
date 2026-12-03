import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import {
  Image as ImageIcon,
  ArrowRight,
  Check,
  LoaderCircle,
} from "lucide-react";
import { useAuth } from "../context/useAuth";
import { resolveSiteImage } from "../data/images";

export function PageHeading({ kicker, title, description, center = false }) {
  return (
    <section className={`page-heading ${center ? "center" : ""}`}>
      {kicker && <p className="eyebrow">{kicker}</p>}
      <h1 className="display-title">{title}</h1>
      {description && <p className="lead">{description}</p>}
    </section>
  );
}
export function SectionTitle({ children, sub, center = false }) {
  return (
    <div className={`section-header ${center ? "center" : ""}`}>
      <h2 className="section-title">{children}</h2>
      {sub && <p className="muted">{sub}</p>}
    </div>
  );
}
export function ImageSlot({
  src,
  alt = "",
  className = "",
  fallback = "Image from Figma",
  style,
}) {
  const [brokenSrc, setBrokenSrc] = useState(null);
  const imageSrc = resolveSiteImage(src);
  const broken = brokenSrc === imageSrc;
  return (
    <div className={`image-slot ${className}`} style={style}>
      {imageSrc && !broken ? (
        <img
          src={imageSrc}
          alt={alt}
          loading="lazy"
          onError={() => setBrokenSrc(imageSrc)}
        />
      ) : (
        <div className="image-fallback">
          <ImageIcon size={30} />
          <span>{fallback}</span>
        </div>
      )}
    </div>
  );
}
export function ButtonLink({ to, children, outline = false, className = "" }) {
  return (
    <Link
      to={to}
      className={`${outline ? "btn-outline" : "btn-primary"} ${className}`}
    >
      {children}
    </Link>
  );
}
export function BenefitList({ items }) {
  return (
    <ul className="benefits">
      {items.map((v, i) => (
        <li key={`${v}-${i}`}>
          <Check size={15} />
          <span>{v}</span>
        </li>
      ))}
    </ul>
  );
}
export function Feedback({ error, success }) {
  return (
    <>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="form-success">
          {success}
        </p>
      )}
    </>
  );
}
export function SubmitButton({ busy, disabled = false, children, className = "" }) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      className={`btn-primary ${className}`}
    >
      {busy ? <LoaderCircle size={17} className="spin" /> : null}
      {children}
    </button>
  );
}
export function AuthGate({ children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading)
    return (
      <div className="page-shell">
        <p className="muted">Loading your account…</p>
      </div>
    );
  if (!user)
    return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search + loc.hash }} />;
  return children;
}
export function EmptyState({ title, description, to, label }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p className="muted">{description}</p>
      {to && <ButtonLink to={to}>{label || "Explore"}</ButtonLink>}
    </div>
  );
}
export function Metric({ label, value, detail }) {
  return (
    <div className="apex-panel metric">
      <span className="eyebrow">{label}</span>
      <strong>{value}</strong>
      {detail && <small className="muted">{detail}</small>}
    </div>
  );
}
export function CardAction({ to, title, description }) {
  return (
    <Link className="action-card" to={to}>
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      <ArrowRight size={21} />
    </Link>
  );
}
