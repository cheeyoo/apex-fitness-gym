// Shared display formatting and informational membership copy. Catalog records come from the API.
export const membershipFAQs = [
  [
    "Can I upgrade my membership later?",
    "Upgrade options and any price adjustments will be confirmed by the gym.",
  ],
  [
    "What proof do I need for student rates?",
    "Upload a student ID, certificate of registration (COR), certificate of enrollment (COE), or another valid proof of enrollment. Your proof is saved with your membership request.",
  ],
  [
    "Can I pay for my membership online?",
    "Yes. Choose Maya (PayMaya) at checkout. Your membership activates automatically after verified payment; student plans also require a proof upload.",
  ],
  [
    "How do I get my digital membership card?",
    "The digital card becomes available after your membership is activated.",
  ],
  [
    "Can I request a personal coach separately?",
    "Yes. Request a coach in the directory. Fees and schedules are confirmed separately.",
  ],
  [
    "What happens when my membership expires?",
    "Renew to continue training under an active membership.",
  ],
  [
    "Can I use a walk-in pass without creating an account?",
    "Yes. Walk-in visits are arranged and paid for at reception. Check the current rates and bring valid proof for student pricing. No online membership purchase is required.",
  ],
];
export const money = (value) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
export { readableDate } from "../utils/dates.js";
export const getName = (item) => item?.full_name || item?.name || "Unnamed";
export const getPlanDays = (p) => Number(p?.duration_days ?? p?.days ?? 0);
export const isWalkInPlan = (plan) =>
  getPlanDays(plan) === 1 ||
  [plan?.category, plan?.code, plan?.name].some((value) =>
    /walk[\s_-]*in/i.test(String(value || "")),
  );
export const getBenefits = (p) => {
  let x = p?.benefits ?? p?.perks;
  if (Array.isArray(x)) return x;
  if (typeof x === "string") {
    try {
      let v = JSON.parse(x);
      return Array.isArray(v) ? v : Object.values(v || {});
    } catch {
      return x.split(",");
    }
  }
  return [];
};
