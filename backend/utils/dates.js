// SQL-era timestamps are UTC even when they omit a timezone suffix.
function utcDate(value) {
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

function membershipDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = utcDate(value);
  return date ? new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10) : null;
}

module.exports = { utcDate, membershipDate };
