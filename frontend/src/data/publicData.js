export function normalizePublicList(payload) {
  const list = Array.isArray(payload) ? payload : payload?.items ?? payload?.data;
  if (!Array.isArray(list) || list.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    throw new Error("Invalid catalog response");
  }
  return list;
}

export function isAvailableCoach(coach) {
  return String(coach?.availability || "").trim().toLowerCase() === "available";
}
