import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeading, Feedback, EmptyState } from "../components/Shared";
import PublicDataState from "../components/PublicDataState";
import ConfirmationDialog from "../components/ConfirmationDialog";
import { useAuth } from "../context/useAuth";
import { useMember } from "../services/useMember";
import api from "../services/api";
import { getError } from "../utils/errors";
import { money, readableDate } from "../data/figmaContent";
import { readableTime } from "../utils/dates";
import { adminSections, adminActions, adminActionRequest, recordStatus, safeDocumentUrl, recordAmount } from "../utils/admin";
import "./AdminPage.css";

export default function AdminPage() {
  const { user } = useAuth();
  if (user?.role !== "admin") return <main className="page-shell"><EmptyState title="ADMIN ACCESS REQUIRED" description="Sign in with an administrator account to manage gym operations." to="/dashboard" label="My dashboard" /></main>;
  return <AdminWorkspace />;
}

function Details({ section, record }) {
  const fields = [
    ["Phone", record.phone], ["Branch", record.branch_name],
    ["Coach", record.coach_name], ["Plan", record.plan_name],
    ["Schedule", record.preferred_schedule], ["Training goals", record.goal],
    ["Delivery", record.delivery_method], ["Address", record.address],
    ["Specialization", record.specialization], ["Experience", record.experience_years != null ? `${record.experience_years} years` : null],
    ["Background", record.bio || record.experience], ["Message", record.message],
    ["Notes", record.notes], ["Staff notes", record.staff_notes],
  ].filter(([, value]) => value !== null && value !== undefined && value !== "");
  return <>
    {fields.length > 0 && <dl className="details-list admin-record-details">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{String(value)}</dd></div>)}</dl>}
    {section === "orders" && <>
      <p className="muted">Payment: {record.payment_status || "pending"} · {record.payment_method || "Online"}</p>
      <ul className="admin-order-items">{(record.items || []).map((item, index) => <li key={item.id || index}>{item.quantity} × {item.product_name || item.name || `Product #${item.product_id}`} <span>{money(Number(item.unit_price ?? item.price ?? 0) * Number(item.quantity || 0))}</span></li>)}</ul>
    </>}
    {section === "attendance" && <p className="muted">{readableDate(record.check_in_time || record.checked_in_at)} · {readableTime(record.check_in_time || record.checked_in_at)} · {record.check_in_method || "Staff check-in"}</p>}
    {section === "coach_applications" && <div className="card-actions">{[["CV", record.cv_url], ["Certificate", record.certificate_url]].map(([label, value]) => safeDocumentUrl(value) && <a key={label} className="text-link" href={safeDocumentUrl(value)} target="_blank" rel="noopener noreferrer">Open {label}</a>)}</div>}
  </>;
}

function AdminWorkspace() {
  const catalog = useMember("/admin/workspace");
  const [params, setParams] = useSearchParams();
  const requested = params.get("section");
  const section = adminSections.some(([key]) => key === requested) ? requested : "pending_payments";
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const acting = useRef(false);
  const records = Array.isArray(catalog.data?.[section]) ? catalog.data[section] : [];
  const shown = records.filter((record) => [record.id, record.full_name, record.email, record.subject, record.branch_name, record.coach_name, recordStatus(section, record)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  async function confirmAction() {
    if (acting.current || !selection) return;
    acting.current = true;
    setBusy(true);
    setError("");
    try {
      await api.request(adminActionRequest(selection.section, selection.record.id, selection.status, notes));
      setSuccess(`${selection.label} saved for #${selection.record.id}.`);
      setSelection(null);
      catalog.reload();
    } catch (requestError) {
      setError(getError(requestError));
    } finally { acting.current = false; setBusy(false); }
  }

  return <main className="page-shell admin-page">
    <PageHeading kicker="GYM OPERATIONS" title="STAFF WORKSPACE" description="Manage payments, pickups, member requests, applications, and inquiries." />
    <div className="admin-toolbar">
      <Link className="btn-primary" to="/admin/attendance">Record attendance</Link>
      <button type="button" className="btn-outline" disabled={catalog.loading || busy} onClick={catalog.reload}>Refresh records</button>
    </div>
    <nav className="admin-sections" aria-label="Staff workspace sections">{adminSections.map(([key, label]) => <button key={key} type="button" className={key === section ? "is-selected" : ""} aria-current={key === section ? "page" : undefined} onClick={() => { setParams({ section: key }); setQuery(""); setSuccess(""); setError(""); }}>{label}<span>{Array.isArray(catalog.data?.[key]) ? catalog.data[key].length : "—"}</span></button>)}</nav>
    <Feedback success={success} error={!selection ? error : ""} />
    <PublicDataState loading={catalog.loading} error={catalog.error} reload={catalog.reload} />
    {!catalog.loading && !catalog.error && <>
      <label className="field admin-search">SEARCH {adminSections.find(([key]) => key === section)[1].toUpperCase()}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, email, reference, branch, or status" /></label>
      <p className="muted small">Showing {shown.length} of {records.length} recent records. Up to 100 records are displayed per section.</p>
      {shown.length ? <div className="record-list">{shown.map((record) => <article className="apex-panel admin-record" key={record.id}>
        <div className="record-row">
          <div><span className="status-small">{recordStatus(section, record).replaceAll("_", " ")}</span><h2>{record.subject || record.full_name || `Record #${record.id}`}</h2><p className="muted">{record.email || ""}{record.email ? " · " : ""}#{record.id} · {readableDate(record.created_at || record.check_in_time)}</p></div>
          {recordAmount(record) != null && <strong className="plan-price">{money(recordAmount(record))}</strong>}
        </div>
        <Details section={section} record={record} />
        <div className="card-actions">{adminActions(section, record).map(([status, label], index) => <button type="button" key={status} className={index === 0 ? "btn-primary" : "btn-outline"} disabled={busy} onClick={() => { setError(""); setNotes(""); setSelection({ section, record, status, label }); }}>{label}</button>)}</div>
      </article>)}</div> : <EmptyState title="NO RECORDS TO SHOW" description={query ? "Try another search." : "New requests will appear here. Refresh to load the latest records."} />}
    </>}
    <ConfirmationDialog open={Boolean(selection)} title={selection?.label || "CONFIRM UPDATE"} confirmLabel={selection?.label || "Confirm"} busy={busy} onConfirm={confirmAction} onCancel={() => { setSelection(null); setError(""); }}>
      <p>{selection?.record.full_name || selection?.record.email || "Selected record"} · #{selection?.record.id}</p>
      {selection?.section === "pending_payments" ? <p>Confirm that you received <strong>{money(recordAmount(selection.record))}</strong> in cash at reception. This records payment and activates the membership.</p> : <>
        <p>Change this record to <strong>{selection?.status.replaceAll("_", " ")}</strong>?</p>
        <label className="field">STAFF NOTES (OPTIONAL)<textarea rows="3" maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
      </>}
      <Feedback error={error} />
    </ConfirmationDialog>
  </main>;
}
