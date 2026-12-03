import { Link } from "react-router-dom";
import peopleImage from "../assets/home/bodybuilders.png";
import gymBackground from "../assets/home/salman-sidheek-iW79tgCbiMs-unsplash 1.png";
import "./HomePage.css";

const facebookUrl = "https://www.facebook.com/apexfitnessgym";
const instagramUrl = "https://www.instagram.com/apex.fg/";
function SocialIcon({ href, label, children }) {
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
      {children}
    </a>
  ) : (
    <span aria-label={`${label} link not yet configured`} role="img">
      {children}
    </span>
  );
}

export default function HomePage() {
  return (
    <main className="apex-home" id="home">
      <section className="apex-hero" aria-labelledby="apex-home-heading">
        <div
          className="apex-hero__gym"
          style={{ backgroundImage: `url("${gymBackground}")` }}
          aria-hidden="true"
        />
        <div className="apex-hero__shade" aria-hidden="true" />

        {/* Original grayscale bodybuilder cutout from the Apex artwork. */}
        <img
          src={peopleImage}
          alt=""
          className="apex-hero__athletes"
          aria-hidden="true"
          draggable="false"
        />

        <div className="apex-hero__content">
          <h1 id="apex-home-heading" className="apex-hero__title">
            <span className="apex-hero__headline-light">PUSH YOUR LIMITS</span>
            <span className="apex-hero__headline-light">
              REACH YOUR <span className="apex-hero__headline-red">APEX</span>
            </span>
          </h1>

          <p className="apex-hero__description">
            At Apex Fitness Gym, we believe every fitness journey starts with
            determination. Build your strength, challenge your limits, and
            become the best version of yourself.
          </p>

          <Link to="/membership" className="apex-hero__cta">
            Become an <strong>APEX</strong>
          </Link>

          <div className="apex-hero__socials" aria-label="Apex social media">
            <SocialIcon href={facebookUrl} label="Facebook">
              <span className="apex-hero__facebook" aria-hidden="true">
                f
              </span>
            </SocialIcon>
            <SocialIcon href={instagramUrl} label="Instagram">
              <svg
                className="apex-hero__instagram"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle
                  cx="17.5"
                  cy="6.5"
                  r="1"
                  className="apex-hero__instagram-dot"
                />
              </svg>
            </SocialIcon>
          </div>
        </div>
      </section>
    </main>
  );
}
