import { useRef, useState } from "react";
import { PageHeading, SectionTitle, Feedback, SubmitButton, EmptyState } from "../components/Shared";
import { getError } from "../utils/errors";
import PublicDataState from "../components/PublicDataState";
import { useMember } from "../services/useMember";
import { usePublic } from "../services/usePublic";
import { money, readableDate } from "../data/figmaContent";
import api from "../services/api";
import { isOpenCardRequest } from "../utils/admin";

export default function PhysicalCardPage() {
  const membership = useMember("/member/membership");
  const history = useMember("/member/physical-card-requests");
  const requests = history.data?.requests || [];
  const openRequest = requests.find(isOpenCardRequest);
  const m = membership.data?.membership || membership.data?.current;
  const active = m?.status === "active";
  const branchCatalog = usePublic("/locations");
  const branches = branchCatalog.data;
  const [method, setMethod] = useState("pickup");
  const [branch, setBranch] = useState("");
  const [note, setNote] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const submitting = useRef(false);
  const pickupId = branch || String(branches[0]?.id || "");
  const pickupReady = !branchCatalog.loading && !branchCatalog.error && branches.some((item) => String(item.id) === pickupId);

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    setSuccess("");
    if (!active) return setError("An active membership is required.");
    if (history.loading || history.error) return setError("Load your existing card requests before submitting a new request.");
    if (openRequest) return setError("Your card request is already in progress. Check its status below.");
    if (method === "pickup" && !pickupReady) return setError("Choose an available pickup branch.");
    if (method === "delivery" && !address.trim()) return setError("Enter your delivery address.");
    submitting.current = true;
    setBusy(true);
    try {
      await api.post("/member/physical-card-requests", {
        membership_id: m.id,
        location_id: method === "pickup" ? Number(pickupId) : null,
        delivery_method: method,
        address: method === "delivery" ? address.trim() : null,
        notes: note.trim(),
      });
      setSuccess("Card request submitted. Staff will confirm collection or delivery arrangements and the card fee.");
      history.reload();
    } catch (err) { setError(getError(err)); }
    finally { submitting.current = false; setBusy(false); }
  }

  return <main className="page-shell member-page">
    <PageHeading kicker="PHYSICAL CARD REQUEST" title="GET YOUR APEX CARD." description="Request a physical card for your active membership. The gym will confirm the fee and collection arrangements." />
    <div className="two-grid">
      <div className="apex-panel"><p className="eyebrow">DIGITAL CARD</p><h3>Included with your membership</h3><p className="muted">Your digital card is available after your membership becomes active.</p></div>
      <div className="apex-panel"><p className="eyebrow">PHYSICAL CARD</p><h3>Request your card</h3><p className="muted">Card fees, delivery availability, and pickup details are confirmed by the gym.</p></div>
    </div>
    <section className="content-section">
      <SectionTitle>CARD REQUEST HISTORY</SectionTitle>
      <PublicDataState loading={history.loading} error={history.error} reload={history.reload} />
      {!history.loading && !history.error && (requests.length ? <div className="record-list">{requests.map((request) => <article className="apex-panel" key={request.id}>
        <div className="record-row"><div><h3>Card request #{request.id}</h3><p className="muted">{readableDate(request.created_at)} · {request.delivery_method === "delivery" ? "Delivery" : "Branch pickup"}</p></div><span className="status-small">{String(request.status || "pending").replaceAll("_", " ")}</span></div>
        <p>{request.delivery_method === "delivery" ? request.address : request.branch_name || "Pickup branch to be confirmed"}</p>
        {request.staff_notes && <p className="muted">Staff update: {request.staff_notes}</p>}
        {request.fee != null && <p className="muted">Card fee: {money(request.fee)}</p>}
      </article>)}</div> : <p className="muted">No physical card requests yet.</p>)}
    </section>
    <section className="content-section">
      <SectionTitle>REQUEST DETAILS</SectionTitle>
      <PublicDataState loading={membership.loading} error={membership.error} reload={membership.reload} />
      {!membership.loading && !membership.error && (!active ? <EmptyState title="ACTIVE MEMBERSHIP REQUIRED" description="You need an active membership before requesting a physical card." to="/membership/my" label="My Membership" /> : openRequest ? <EmptyState title="YOUR CARD REQUEST IS IN PROGRESS" description="Track your request above. Staff will update its status when your card is ready." /> : <form className="apex-panel stack" onSubmit={submit}>
        <div><p className="eyebrow">SELECTED MEMBERSHIP</p><h3>{m.plan_name || "Membership"}</h3><p className="muted">{money(m.price)} / {m.status} / {readableDate(m.end_date)}</p></div>
        <div><p className="eyebrow">DELIVERY / PICKUP METHOD</p><div className="choice-grid">
          <label className={`choice-card ${method === "pickup" ? "selected" : ""}`}><input type="radio" name="delivery-method" checked={method === "pickup"} onChange={() => setMethod("pickup")} /><strong>Branch pickup</strong><small>Collect at your preferred branch</small></label>
          <label className={`choice-card ${method === "delivery" ? "selected" : ""}`}><input type="radio" name="delivery-method" checked={method === "delivery"} onChange={() => setMethod("delivery")} /><strong>Delivery</strong><small>Availability confirmed separately</small></label>
        </div></div>
        {method === "pickup" ? <>
          <PublicDataState {...branchCatalog} empty={!branches.length} title="NO PICKUP BRANCHES" description="Please check back when pickup locations are available." />
          <label className="field">PREFERRED BRANCH<select required value={pickupId} onChange={(event) => setBranch(event.target.value)}><option value="" disabled>Select a branch</option>{branches.map((location) => <option key={location.id} value={location.id}>{location.branch_name || location.name}</option>)}</select></label>
        </> : <label className="field">DELIVERY ADDRESS<textarea required rows="3" maxLength={500} value={address} onChange={(event) => setAddress(event.target.value)} /></label>}
        <label className="field">OPTIONAL NOTE<textarea rows="3" maxLength={350} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add pickup instructions, preferred timing, or any other request details." /></label>
        <div className="apex-panel fee-summary"><h3>CARD FEE SUMMARY</h3><p>Card and delivery fees will be confirmed by the gym.</p><small className="muted">No charge is collected by this form.</small></div>
        <Feedback error={error} success={success} />
        <SubmitButton busy={busy || history.loading || !!history.error || !!success || (method === "pickup" && !pickupReady)}>{success ? "REQUEST SUBMITTED" : "REQUEST CARD"}</SubmitButton>
      </form>)}
    </section>
  </main>;
}
