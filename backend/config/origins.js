function trustedOrigins() {
  const origins = new Set();
  try {
    const url = new URL(process.env.CLIENT_URL);
    if (["http:", "https:"].includes(url.protocol)) origins.add(url.origin);
  } catch {
    // An unset or invalid URL must not authorize an arbitrary origin.
  }
  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:5173");
    origins.add("http://127.0.0.1:5173");
  }
  return origins;
}

module.exports = { trustedOrigins };
