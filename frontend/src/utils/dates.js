// Legacy database timestamps without an offset are UTC. Display gym activity in Manila.
export function parseDate(value) {
  if (value === null || value === undefined || value === "") return null;
  let normalized = value;
  if (typeof value === "string") {
    normalized = value.trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(normalized))
      normalized = `${normalized.replace(" ", "T")}Z`;
  }
  const result = new Date(normalized);
  return Number.isFinite(result.getTime()) ? result : null;
}

export function readableDate(value) {
  const date = parseDate(value);
  return date ? date.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric",
  }) : "—";
}

export function readableTime(value) {
  const date = parseDate(value);
  return date ? date.toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit",
  }) : "—";
}
