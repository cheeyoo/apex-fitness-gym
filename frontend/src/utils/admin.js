export const adminSections = [
  ["pending_payments", "Cash payments"],
  ["orders", "Shop orders"],
  ["coach_requests", "Coach requests"],
  ["physical_card_requests", "Physical cards"],
  ["coach_applications", "Coach applications"],
  ["contact_messages", "Inquiries"],
  ["attendance", "Attendance"],
];

export function recordStatus(section, record) {
  return String(section === "orders" ? record.fulfillment_status || record.status || "pending" : record.status || (section === "contact_messages" ? "new" : "pending")).toLowerCase();
}

export function adminActions(section, record) {
  const status = recordStatus(section, record);
  if (section === "pending_payments") {
    return status === "pending" && (record.method || record.payment_method) === "cash" ? [["paid", "Confirm cash received"]] : [];
  }
  if (section === "orders") {
    if (record.payment_status !== "paid") return [];
    if (["pending", "processing"].includes(status)) return [["ready", "Ready for pickup"]];
    if (status === "ready") return [["picked_up", "Confirm picked up"]];
  }
  if (section === "coach_requests") {
    if (status === "pending") return [["approved", "Approve request"], ["rejected", "Reject request"]];
    if (status === "approved") return [["completed", "Complete request"], ["cancelled", "Cancel request"]];
  }
  if (section === "physical_card_requests") {
    if (["pending", "requested"].includes(status)) return [["processing", "Start processing"], ["cancelled", "Cancel request"]];
    if (["processing", "approved"].includes(status)) return record.delivery_method === "delivery" ? [["shipped", "Mark shipped"]] : [["ready", "Ready for pickup"]];
    if (["ready", "shipped"].includes(status)) return [["completed", "Confirm received"]];
  }
  if (section === "coach_applications" && status === "pending") return [["approved", "Approve application"], ["rejected", "Reject application"]];
  if (section === "contact_messages") return status === "resolved" ? [["new", "Reopen inquiry"]] : [["resolved", "Mark resolved"]];
  return [];
}

export function adminActionRequest(section, id, status, notes = "") {
  if (section === "pending_payments") return { method: "post", url: `/admin/payments/${encodeURIComponent(id)}/confirm-cash`, data: { confirmed: true } };
  return { method: "patch", url: `/admin/${section.replaceAll("_", "-")}/${encodeURIComponent(id)}/status`, data: { status, staff_notes: notes.trim() } };
}

export function isOpenCardRequest(record) {
  return ["pending", "requested", "processing", "approved", "ready", "shipped"].includes(String(record?.status || "pending").toLowerCase());
}

export function safeDocumentUrl(value) {
  if (typeof value !== "string") return null;
  try { const url = new URL(value); return url.protocol === "https:" ? url.href : null; } catch { return null; }
}

export function recordAmount(record) {
  return record.total_amount ?? record.amount ?? (record.amount_centavos != null ? Number(record.amount_centavos) / 100 : null);
}
