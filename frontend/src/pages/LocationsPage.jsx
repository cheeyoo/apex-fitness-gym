import PublicDataState from "../components/PublicDataState";
import { MapPin, Phone, Clock } from "lucide-react";
import {
  PageHeading,
  SectionTitle,
  ImageSlot,
  ButtonLink,
} from "../components/Shared";
import { usePublic } from "../services/usePublic";
import "./LocationsPage.css";
const mapLink = (location) => {
  const branch = location.branch_name || location.name || "";
  const gym = /apex/i.test(branch) ? branch : `Apex Fitness Gym ${branch}`;
  const query = [gym.trim(), location.address].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
};
export default function LocationsPage() {
  const catalog = usePublic("/locations");
  const { data } = catalog;
  const selected = data[0];
  return (
    <main className="page-shell">
      <PageHeading
        kicker="LOCATIONS & HOURS"
        title="FIND YOUR APEX"
        description="Visit the branch closest to you. Each location offers a premium training environment, flexible operating hours, and a welcoming team ready to support your fitness journey."
      />
      <PublicDataState {...catalog} empty={!data.length} title="NO LOCATIONS AVAILABLE" description="Contact the gym for current branch information." />
      {selected && (
        <section className="location-highlight apex-panel">
          <div className="location-highlight__details">
            <p className="eyebrow">MAIN BRANCH</p>
            <p className="muted">Recommended for first-time visitors</p>
            <h2>{selected.branch_name || selected.name}</h2>
            <p>
              <MapPin size={16} />
              {selected.address}
            </p>
            <p>
              <Phone size={16} />
              {selected.contact_number ||
                selected.phone ||
                "Contact the branch"}
            </p>
            <p>
              <Clock size={16} />
              {selected.operating_hours ||
                selected.hours ||
                "Confirm schedule with branch"}
            </p>
            <a
              className="btn-primary"
              href={mapLink(selected)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Get Directions
            </a>
          </div>
          <ImageSlot
            src="/images/locations/apex-gym.png"
            alt={selected.branch_name || selected.name}
            fallback="Main branch image"
          />
        </section>
      )}
      <section className="content-section">
        <SectionTitle>ALL LOCATIONS</SectionTitle>
        <div className="location-list">
          {data.map((l, i) => (
            <article className="apex-panel location-row" key={l.id}>
              <div>
                <p className="eyebrow">
                  {i === 0 ? "Main branch" : `Branch ${i + 1}`}
                </p>
                <h3>{l.branch_name || l.name}</h3>
                <p className="muted">
                  <MapPin size={15} /> {l.address}
                </p>
                <p className="muted">
                  <Phone size={15} />{" "}
                  {l.contact_number || l.phone || "Contact for details"}
                </p>
                <p className="muted">
                  <Clock size={15} />{" "}
                  {l.operating_hours || l.hours || "Hours to be confirmed"}
                </p>
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link"
                  href={mapLink(l)}
                >
                  Get Directions
                </a>
              </div>
              <ImageSlot
                src={i === 0 ? "/images/locations/apex-gym.png" : l.image_url || `/images/locations/branch-${i + 1}.jpg`}
                alt={l.branch_name || l.name}
                fallback={`Branch image ${i + 1}`}
              />
            </article>
          ))}
        </div>
      </section>
      <section className="content-section">
        <SectionTitle>BUSINESS HOURS SUMMARY</SectionTitle>
        <div className="three-grid">
          {data.map((location) => (
            <div className="apex-panel" key={location.id}>
              <h3>{location.branch_name || location.name}</h3>
              <p className="muted">{location.operating_hours || location.hours || "Contact the branch to confirm current hours."}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="bottom-cta">
        <h2>NEED HELP CHOOSING A BRANCH?</h2>
        <p>
          Send us a message and our team will recommend the best location for
          your schedule, commute, and training goals.
        </p>
        <ButtonLink to="/contact">Send Inquiry</ButtonLink>
      </section>
    </main>
  );
}
