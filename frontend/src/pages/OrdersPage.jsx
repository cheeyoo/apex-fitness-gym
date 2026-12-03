import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PageHeading, SectionTitle, Metric, ImageSlot, EmptyState, Feedback } from "../components/Shared";
import { getError } from "../utils/errors";
import PublicDataState from "../components/PublicDataState";
import ConfirmationDialog from "../components/ConfirmationDialog";
import { useMember } from "../services/useMember";
import { useAuth } from "../context/useAuth";
import { money, readableDate } from "../data/figmaContent";
import api from "../services/api";
import { productImage } from "../data/productImage";

export default function OrdersPage() {
  const { user } = useAuth();
  const { data, reload, error, loading } = useMember("/orders");
  const orders = Array.isArray(data) ? data : data?.orders || [];
  const [selected, setSelected] = useState(null);
  const [cancelOrder, setCancelOrder] = useState(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(null);
  const acting = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  const totalSpent = orders.filter((order) => order.payment_status === "paid").reduce((total, order) => total + Number(order.total_amount || order.total || 0), 0);

  async function resumePayment(order) {
    if (acting.current) return;
    acting.current = true;
    setBusy(order.id);
    setActionError("");
    try {
      const { data: payment } = await api.post(`/payments/${order.payment_id}/retry`);
      if (payment.checkout_url) window.location.assign(payment.checkout_url);
      else navigate(`/payment/return?payment_id=${encodeURIComponent(order.payment_id)}`);
    } catch (err) {
      setActionError(getError(err));
    } finally {
      acting.current = false;
      setBusy(null);
    }
  }

  async function cancelPayment() {
    if (acting.current || !cancelOrder) return;
    acting.current = true;
    setBusy(cancelOrder.id);
    setActionError("");
    try {
      await api.post(`/payments/${cancelOrder.payment_id}/cancel`);
      setCancelOrder(null);
      await reload();
    } catch (err) {
      setActionError(getError(err));
    } finally {
      acting.current = false;
      setBusy(null);
    }
  }

  return (
    <main className="page-shell member-page orders-page">
      <PageHeading kicker="APEX SHOP" title="ORDERS & ORDER HISTORY" description={`Review your purchases, pickup details, and order status${user?.full_name ? ` — ${user.full_name}` : ""}.`} />
      {location.state?.justPlaced && <p role="status" className="form-success">Your order was submitted. Check its payment and pickup status below.</p>}
      <div className="four-grid">
        <Metric label="TOTAL ORDERS" value={orders.length} detail="All orders" />
        <Metric label="LAST ORDER" value={orders[0] ? `#${orders[0].id}` : "—"} detail={readableDate(orders[0]?.created_at)} />
        <Metric label="AWAITING PICKUP" value={orders.filter((order) => /ready/i.test(order.fulfillment_status || order.status || "")).length} detail="Ready at your selected branch" />
        <Metric label="TOTAL SPENT" value={money(totalSpent)} detail="Across recorded orders" />
      </div>
      <section className="content-section">
        <SectionTitle sub={`${orders.length} orders total`}>ORDER HISTORY</SectionTitle>
        {!cancelOrder && <Feedback error={actionError} />}
        <PublicDataState loading={loading} error={error} reload={reload} />
        {!loading && !error && orders.length ? <div className="record-list">
          {orders.map((order) => {
            const paymentStatus = String(order.payment_status || "pending").toLowerCase();
            const awaitingPayment = order.payment_id && !["paid", "cancelled", "expired", "refunded"].includes(paymentStatus);
            return <article className="apex-panel order-card" key={order.id}>
              <div className="record-row">
                <div>
                  <span className="status-small">{order.fulfillment_status || order.status || "Pending"}</span>
                  <h3>Order #{order.id}</h3>
                  <p className="muted">{readableDate(order.created_at)} · {order.branch_name || "Branch pickup"}</p>
                  <p className="muted">Payment: {paymentStatus.replaceAll("_", " ")}{order.payment_method === "maya" ? " · Maya (PayMaya)" : ""}</p>
                </div>
                <strong className="plan-price">{money(order.total_amount || order.total)}</strong>
              </div>
              {(order.items || []).map((item, index) => <div className="order-line" key={item.id || index}>
                <ImageSlot src={productImage(item)} alt={item.product_name || item.name} fallback="Item" />
                <div><b>{item.product_name || item.name}</b><p className="muted">Qty: {item.quantity}</p></div>
                <span>{money(item.unit_price ?? item.price)}</span>
              </div>)}
              <div className="card-actions">
                <button className="btn-outline" onClick={() => setSelected(selected === order.id ? null : order.id)}>{selected === order.id ? "Hide Details" : "View Details"}</button>
                {awaitingPayment && <>
                  <button className="btn-primary" disabled={busy !== null} onClick={() => resumePayment(order)}>{busy === order.id ? "Please wait…" : "Continue Payment"}</button>
                  <button className="btn-outline" disabled={busy !== null} onClick={() => { setActionError(""); setCancelOrder(order); }}>Cancel Unpaid Order</button>
                </>}
              </div>
              {selected === order.id && <div className="order-detail">
                <h3>ORDER DETAIL</h3>
                <dl className="details-list">
                  <div><dt>Order Date</dt><dd>{readableDate(order.created_at)}</dd></div>
                  <div><dt>Status</dt><dd>{order.fulfillment_status || order.status}</dd></div>
                  <div><dt>Payment Status</dt><dd>{paymentStatus.replaceAll("_", " ")}</dd></div>
                  <div><dt>Total</dt><dd>{money(order.total_amount || order.total)}</dd></div>
                </dl>
                {/ready/i.test(order.fulfillment_status || order.status || "") && <p className="muted small">Collect your order at your selected branch. Gym staff will confirm pickup.</p>}
              </div>}
            </article>;
          })}
        </div> : !loading && !error && <EmptyState title="NO ORDERS YET" description="Your Apex Shop purchases will appear here after checkout." to="/shop" label="Explore Shop" />}
      </section>
      <ConfirmationDialog open={Boolean(cancelOrder)} title="CANCEL UNPAID ORDER?" confirmLabel="Cancel Order" busy={busy !== null} onCancel={() => setCancelOrder(null)} onConfirm={cancelPayment}>
        <p>Cancel order #{cancelOrder?.id} for {money(cancelOrder?.total_amount || cancelOrder?.total)}? Its reserved items will be returned to stock once the unpaid payment session is closed.</p>
        <Feedback error={actionError} />
      </ConfirmationDialog>
    </main>
  );
}
