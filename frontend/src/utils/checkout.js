import { readSessionValue, writeSessionValue, removeSessionValue } from "./storage.js";

const attempts = new Map();

export function checkoutKey(scope, fingerprint) {
  const storageKey = `apex_checkout_${scope}`;
  let saved;
  try { saved = JSON.parse(readSessionValue(storageKey) || "null"); } catch { /* Start a valid attempt. */ }
  if (saved?.fingerprint === fingerprint && typeof saved.key === "string" && /^[A-Za-z0-9_-]{8,100}$/.test(saved.key)) return saved.key;
  if (attempts.get(scope)?.fingerprint === fingerprint) return attempts.get(scope).key;
  const attempt = { fingerprint, key: crypto.randomUUID() };
  attempts.set(scope, attempt);
  writeSessionValue(storageKey, JSON.stringify(attempt));
  return attempt.key;
}

export function forgetCheckout(scope) {
  attempts.delete(scope);
  removeSessionValue(`apex_checkout_${scope}`);
}

export function paymentRecoveryPath(error) {
  const id = error?.response?.data?.payment_id;
  return typeof id === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(id)
    ? `/payment/return?payment_id=${encodeURIComponent(id)}` : null;
}
