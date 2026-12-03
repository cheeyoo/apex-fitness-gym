export const isStudentPlan = (plan) =>
  [true, 1, "1", "true"].includes(plan?.student_only);

export const formatMembershipCardId = (id) => {
  if (id == null) return "ID UNAVAILABLE";
  const value = String(id).trim();
  return value ? `APX-${value.padStart(5, "0")}` : "ID UNAVAILABLE";
};
