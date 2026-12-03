// Privacy settings and full storage must not prevent sign-in or checkout.
export function readSessionValue(key) {
  try { return globalThis.sessionStorage?.getItem(key) ?? null; }
  catch { return null; }
}

export function writeSessionValue(key, value) {
  try { globalThis.sessionStorage?.setItem(key, value); }
  catch { /* The active page can still hold its checkout request key. */ }
}

export function removeSessionValue(key) {
  try { globalThis.sessionStorage?.removeItem(key); }
  catch { /* Storage is optional. */ }
}

export function removeLegacyValue(key) {
  try { globalThis.localStorage?.removeItem(key); }
  catch { /* A browser that denies storage must still be able to sign in. */ }
}
