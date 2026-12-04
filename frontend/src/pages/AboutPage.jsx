import { useEffect, useRef } from "react";
import "./PublicPages.css";
import { Dumbbell, Users, TrendingUp } from "lucide-react";
import { ButtonLink, ImageSlot, SectionTitle } from "../components/Shared";
export default function AboutPage() {
  const pageRef = useRef(null);
  useEffect(() => {
    if (
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const sections = [...pageRef.current.querySelectorAll(".about-reveal")];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.remove("is-pending");
          entry.target.classList.add("is-revealed");
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.08 },
    );
    sections.forEach((section) => {
      section.classList.add("is-pending");
      observer.observe(section);
    });
    return () => {
      observer.disconnect();
      sections.forEach((section) => section.classList.remove("is-pending"));
    };
  }, []);
  const advantages = [
    [
      "Quality Equipment",
      "Train with equipment suited to your fitness goals.",
      Dumbbell,
    ],
    [
      "Supportive Community",
      "Grow stronger alongside people who share your passion.",
      Users,
    ],
    [
      "Progress-Focused",
      "Every workout brings you closer to your goals.",
      TrendingUp,
    ],
  ];
  return (
    <main className="page-shell about-page" ref={pageRef}>
      <section className="about-intro about-reveal">
        <div>
          <p className="eyebrow">ABOUT US</p>
          <h1 className="display-title">
            MORE THAN JUST A<br />
            GYM.
          </h1>
          <p className="lead">
            At Apex Fitness Gym, we believe fitness is more than just lifting
            weights. It's about building strength, discipline, and confidence.
            We aim to provide a welcoming environment where everyone, from
            beginners to experienced lifters, can work toward their fitness
            goals and push beyond their limits.
          </p>
        </div>
        <ImageSlot
          className="about-hero-image"
          src="/images/about/about-hero.jpg"
          alt="Athlete training with weights"
          fallback="About hero image"
        />
      </section>
      <section className="about-purpose about-reveal">
        <SectionTitle
          center
          sub="We are dedicated to helping you reach your full potential."
        >
          OUR PURPOSE
        </SectionTitle>
        <div className="purpose-grid">
          <div>
            <h3>
              OUR
              <br />
              MISSION
            </h3>
            <p>
              To inspire and support individuals in achieving their fitness
              goals through dedication, consistency, and a positive training
              environment.
            </p>
          </div>
          <div>
            <h3>
              OUR
              <br />
              VISION
            </h3>
            <p>
              To empower a community of strong, resilient athletes who thrive in
              every aspect of life through world-class coaching and supportive
              training.
            </p>
          </div>
        </div>
      </section>
      <section className="about-advantages about-reveal">
        <SectionTitle center>
          WHY CHOOSE <span className="red">APEX</span>?
        </SectionTitle>
        <div className="three-grid">
          {advantages.map(([title, desc, Icon]) => (
            <div className="advantage-card" key={title}>
              <Icon size={30} />
              <h3>{title}</h3>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="about-facilities about-reveal">
        <SectionTitle
          center
          sub="Space to lift, move, and build momentum."
        >
          BUILT FOR YOUR <span className="red">PROGRESS.</span>
        </SectionTitle>
        <div className="three-grid">
          {[
            ["apex-gym.png", "Dumbbell racks inside Apex Fitness Gym"],
            ["image.png", "Training community at Apex Fitness Gym"],
            ["Screenshot 2026-12-04 201423.png", "Free weights area at Apex Fitness Gym"],
          ].map(([filename, alt]) => (
            <div className="facility-img" key={filename}>
              <ImageSlot
                src={`/images/about/${encodeURIComponent(filename)}`}
                alt={alt}
                fallback="Gym photo unavailable"
              />
            </div>
          ))}
        </div>
      </section>
      <section className="bottom-cta about-reveal">
        <h2>YOUR JOURNEY TO THE TOP STARTS HERE.</h2>
        <p>Take the next step toward a stronger version of yourself.</p>
        <ButtonLink to="/membership">Explore Memberships</ButtonLink>
      </section>
    </main>
  );
}
