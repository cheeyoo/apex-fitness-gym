import test from "node:test";
import assert from "node:assert/strict";
import { normalizePublicList, isAvailableCoach } from "../src/data/publicData.js";

test("public catalogs accept populated and empty API lists without adding records", () => {
  const records = [{ id: 81, name: "Live record" }];
  assert.strictEqual(normalizePublicList(records), records);
  assert.strictEqual(normalizePublicList({ items: records }), records);
  assert.strictEqual(normalizePublicList({ data: records }), records);
  assert.deepEqual(normalizePublicList([]), []);
  assert.deepEqual(normalizePublicList({ items: [] }), []);
});

test("malformed catalog responses are errors rather than fake empty successes", () => {
  for (const payload of [null, undefined, {}, "error", { items: {} }, { data: "error" }, [null], ["record"], [[]]]) {
    assert.throws(() => normalizePublicList(payload), /Invalid catalog response/);
  }
});

test("available coach filter excludes unavailable and unknown availability", () => {
  assert.equal(isAvailableCoach({ availability: "Available" }), true);
  assert.equal(isAvailableCoach({ availability: " available " }), true);
  for (const availability of ["Unavailable", "Not available", "Fully booked", "By request", "", null]) {
    assert.equal(isAvailableCoach({ availability }), false);
  }
  assert.equal(isAvailableCoach(undefined), false);
});
