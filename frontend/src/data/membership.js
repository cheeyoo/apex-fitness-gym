export const isStudentPlan = (plan) =>
  [true, 1, "1", "true"].includes(plan?.student_only);
