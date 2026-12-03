import PublicDataState from "../components/PublicDataState";
import { useState } from "react";
import { PageHeading, ImageSlot, ButtonLink } from "../components/Shared";
import { usePublic } from "../services/usePublic";
export default function EquipmentPage() {
  const catalog = usePublic("/equipment");
  const { data } = catalog;
  const [category, setCategory] = useState("All Equipment");
  const labels = [
    "All Equipment",
    ...new Set(data.map((item) => item.category).filter(Boolean)),
  ];
  const shown = data.filter(
    (x) =>
      category === "All Equipment" ||
      String(x.category).toLowerCase() === category.toLowerCase(),
  );
  return (
    <main className="page-shell">
      <PageHeading
        kicker="GYM EQUIPMENT"
        title="EQUIPPED FOR YOUR BEST"
        description="A premium equipment catalog designed for strength, cardio, and functional training. Every machine is maintained for a clean, focused workout experience."
      />
      <div className="category-tabs">
        {labels.map((t) => (
          <button
            key={t}
            className={t === category ? "active" : ""}
            onClick={() => setCategory(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <PublicDataState {...catalog} empty={!shown.length} title="NO EQUIPMENT FOUND" description="Try another category or check back when equipment is added." />
      <div className="three-grid listing-grid">
        {shown.map((e) => {
          const idx = data.indexOf(e);
          return (
            <article className="listing-card" key={e.id}>
              <ImageSlot
                src={
                  e.image_url || `/images/equipment/equipment-${idx + 1}.jpg`
                }
                alt={e.name}
                fallback={`Equipment image ${idx + 1}`}
              />
              <div className="listing-body">
                <p className="eyebrow">{e.muscle_group}</p>
                <h3>{e.name}</h3>
                <p>{e.description}</p>
              </div>
            </article>
          );
        })}
      </div>
      <section className="bottom-cta">
        <h2>READY TO TRAIN?</h2>
        <p>
          Explore our full facility, meet your coach, and find the right
          membership for your fitness goals.
        </p>
        <ButtonLink to="/membership">View Membership Plans</ButtonLink>
      </section>
    </main>
  );
}
