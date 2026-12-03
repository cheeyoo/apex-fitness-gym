import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import { parseDate, readableDate, readableTime } from "../src/utils/dates.js";
import { checkoutKey, forgetCheckout, paymentRecoveryPath } from "../src/utils/checkout.js";
import { removeLegacyValue } from "../src/utils/storage.js";

test("attendance and date-only membership dates display in Manila in every browser timezone", t => {
  const original = process.env.TZ;
  t.after(() => original === undefined ? delete process.env.TZ : process.env.TZ = original);
  for (const timezone of ["Asia/Manila", "UTC", "America/Los_Angeles"]) {
    process.env.TZ = timezone;
    assert.equal(parseDate("2026-02-28 17:15:00").toISOString(), "2026-02-28T17:15:00.000Z");
    assert.equal(readableDate("2026-02-28 17:15:00"), readableDate("2026-03-01"));
    assert.equal(readableTime("2026-02-28 17:15:00"), readableTime("2026-03-01T01:15:00+08:00"));
    assert.match(readableDate("2026-03-01"), /Mar 1, 2026/);
  }
  for (const value of [null, undefined, "", "not a date"]) {
    assert.equal(readableDate(value), "—");
    assert.equal(readableTime(value), "—");
  }
});

test("checkout retries keep the same key when browser storage is blocked", t => {
  const unavailable = { configurable: true, get() { throw Error("Storage denied"); } };
  const session = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const local = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "sessionStorage", unavailable);
  Object.defineProperty(globalThis, "localStorage", unavailable);
  t.after(() => {
    if (session) Object.defineProperty(globalThis, "sessionStorage", session); else delete globalThis.sessionStorage;
    if (local) Object.defineProperty(globalThis, "localStorage", local); else delete globalThis.localStorage;
  });
  assert.doesNotThrow(() => removeLegacyValue("apex_token"));
  const key = checkoutKey("qa-order", "account-7:items-1");
  assert.equal(checkoutKey("qa-order", "account-7:items-1"), key);
  assert.notEqual(checkoutKey("qa-order", "account-8:items-1"), key);
  forgetCheckout("qa-order");
  assert.notEqual(checkoutKey("qa-order", "account-7:items-1"), key);
});

test("saved checkout failures expose a safe recovery route", () => {
  assert.equal(paymentRecoveryPath({ response: { data: { payment_id: "saved-payment-123" } } }), "/payment/return?payment_id=saved-payment-123");
  for (const id of [null, "../other", "https://untrusted.test", {}, ""]) {
    assert.equal(paymentRecoveryPath({ response: { data: { payment_id: id } } }), null);
  }
});

let sequence = 0;
async function apiFixture(t, adapter) {
  const original = axios.defaults.adapter;
  axios.defaults.adapter = adapter;
  const module = await import(`../src/services/api.js?qa=${++sequence}`);
  t.after(() => { axios.defaults.adapter = original; module.clearSession(); });
  return module;
}
function success(config, data, status = 200) {
  return { config, data, status, statusText: "OK", headers: {} };
}
function unauthorized(config) {
  return Promise.reject(new axios.AxiosError("Unauthorized", "ERR_BAD_REQUEST", config, {}, { config, status: 401, data: {} }));
}

test("simultaneous unauthorized API calls share one refresh and retry with the new token", async t => {
  let rotations = 0;
  const module = await apiFixture(t, async config => {
    if (config.url === "/auth/refresh") {
      rotations++;
      await new Promise(resolve => setTimeout(resolve, 15));
      return success(config, { token: "fresh-token", user: { id: 7 } });
    }
    if (config.headers.Authorization === "Bearer old-token") return unauthorized(config);
    assert.equal(config.headers.Authorization, "Bearer fresh-token");
    return success(config, { ok: true });
  });
  module.setAccessToken("old-token");
  const responses = await Promise.all([module.api.get("/member/overview"), module.api.get("/cart")]);
  assert.equal(rotations, 1);
  assert.ok(responses.every(response => response.data.ok));
});

test("a late refresh response cannot restore a signed-out account", async t => {
  let finish;
  let begin;
  const started = new Promise(resolve => { begin = resolve; });
  const module = await apiFixture(t, config => new Promise(resolve => {
    finish = () => resolve(success(config, { token: "stale-token", user: { id: 7 } }));
    begin();
  }));
  module.setAccessToken("old-token");
  const pending = module.refreshSession();
  await started;
  module.clearSession();
  finish();
  await assert.rejects(pending, { code: "ERR_CANCELED" });
});

test("a rejected retried request clears the invalid session instead of leaving a signed-in UI", async t => {
  let expired = 0;
  const module = await apiFixture(t, config => config.url === "/auth/refresh"
    ? Promise.resolve(success(config, { token: "invalid-token", user: { id: 7 } }))
    : unauthorized(config));
  module.onSessionExpired(() => expired++);
  module.setAccessToken("old-token");
  await assert.rejects(module.api.get("/member/overview"));
  assert.equal(expired, 1);
});
