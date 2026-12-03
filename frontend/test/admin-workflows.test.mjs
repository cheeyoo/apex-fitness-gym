import test from "node:test";
import assert from "node:assert/strict";
import { adminActions, adminActionRequest, isOpenCardRequest, safeDocumentUrl, recordAmount } from "../src/utils/admin.js";
import { createCheckoutKey, checkoutKey, forgetCheckout } from "../src/utils/checkout.js";

test("unpaid orders never offer pickup actions and paid orders move through fulfillment", () => {
  for (const payment_status of ["pending", "failed", "cancelled", "refunded"]) assert.deepEqual(adminActions("orders", { payment_status, status: "pending" }), []);
  assert.deepEqual(adminActions("orders", { payment_status: "paid", fulfillment_status: "processing" }), [["ready", "Ready for pickup"]]);
  assert.deepEqual(adminActions("orders", { payment_status: "paid", fulfillment_status: "ready" }), [["picked_up", "Confirm picked up"]]);
  assert.deepEqual(adminActions("orders", { payment_status: "paid", fulfillment_status: "picked_up" }), []);
});

test("cash confirmation is limited to pending cash records with an explicit receipt confirmation", () => {
  assert.deepEqual(adminActions("pending_payments", { method: "maya", status: "pending" }), []);
  assert.deepEqual(adminActions("pending_payments", { method: "cash", status: "paid" }), []);
  assert.equal(adminActions("pending_payments", { method: "cash", status: "pending" })[0][0], "paid");
  assert.deepEqual(adminActionRequest("pending_payments", "payment-1", "paid"), { method: "post", url: "/admin/payments/payment-1/confirm-cash", data: { confirmed: true } });
  assert.equal(recordAmount({ amount_centavos: 150000 }), 1500);
  assert.equal(recordAmount({ total_amount: 450 }), 450);
});

test("card fulfillment respects delivery method and blocks duplicate requests until receipt", () => {
  assert.deepEqual(adminActions("physical_card_requests", { status: "processing", delivery_method: "delivery" }), [["shipped", "Mark shipped"]]);
  assert.deepEqual(adminActions("physical_card_requests", { status: "processing", delivery_method: "pickup" }), [["ready", "Ready for pickup"]]);
  for (const status of ["pending", "requested", "processing", "approved", "ready", "shipped"]) assert.equal(isOpenCardRequest({ status }), true);
  for (const status of ["completed", "cancelled", "rejected"]) assert.equal(isOpenCardRequest({ status }), false);
});

test("completed workflows have no repeated actions and staff notes are sent to the correct resource", () => {
  assert.deepEqual(adminActions("coach_requests", { status: "completed" }), []);
  assert.deepEqual(adminActions("coach_applications", { status: "rejected" }), []);
  assert.deepEqual(adminActionRequest("contact_messages", 3, "resolved", "  Answered at reception.  "), { method: "patch", url: "/admin/contact-messages/3/status", data: { status: "resolved", staff_notes: "Answered at reception." } });
  assert.equal(safeDocumentUrl("javascript:alert(1)"), null);
  assert.equal(safeDocumentUrl("https://example.com/document.pdf"), "https://example.com/document.pdf");
});

test("checkout works on LAN browsers without randomUUID and retains keys across reloads", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const values = new Map();
  let sequence = 0;
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues: (bytes) => { bytes.fill(++sequence); return bytes; } } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) } });
  t.after(() => {
    Object.defineProperty(globalThis, "crypto", original);
    if (storage) Object.defineProperty(globalThis, "sessionStorage", storage); else delete globalThis.sessionStorage;
  });
  assert.match(createCheckoutKey(), /^[a-f0-9]{32}$/);
  const key = checkoutKey("membership", "member-7-plan-1");
  const freshModule = await import("../src/utils/checkout.js?reload=membership");
  assert.equal(freshModule.checkoutKey("membership", "member-7-plan-1"), key);
  assert.notEqual(freshModule.checkoutKey("membership", "member-8-plan-1"), key);
  forgetCheckout("membership");
});
