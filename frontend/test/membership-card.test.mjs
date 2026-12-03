import assert from "node:assert/strict";
import test from "node:test";
import { formatMembershipCardId } from "../src/data/membership.js";

test("formats numeric membership IDs to match the Apex card design", () => {
  assert.equal(formatMembershipCardId(1), "APX-00001");
  assert.equal(formatMembershipCardId("42"), "APX-00042");
  assert.equal(formatMembershipCardId(" 42 "), "APX-00042");
  assert.equal(formatMembershipCardId(123456), "APX-123456");
});

test("reports a missing membership ID instead of rendering an invalid code", () => {
  assert.equal(formatMembershipCardId(null), "ID UNAVAILABLE");
  assert.equal(formatMembershipCardId(""), "ID UNAVAILABLE");
});
