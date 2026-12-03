import PublicDataState from "../components/PublicDataState";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Minus, Plus, Trash2 } from "lucide-react";
import { PageHeading, ImageSlot, EmptyState, Feedback } from "../components/Shared";
import ConfirmationDialog from "../components/ConfirmationDialog";
import PaymentMethod from "../components/PaymentMethod";
import { useCart } from "../context/useCart";
import { useAuth } from "../context/useAuth";
import { getError } from "../utils/errors";
import { money } from "../data/figmaContent";
import { usePublic } from "../services/usePublic";
import { productImage } from "../data/productImage";
import api from "../services/api";
import { checkoutKey, forgetCheckout, paymentRecoveryPath } from "../utils/checkout";

export default function CartPage() {
  const {
    items,
    subtotal,
    updateQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartError,
    cartLoading,
    cartSaving,
    retryCart,
  } = useCart();
  const { user } = useAuth();
  const branchCatalog = usePublic("/locations");
  const { data: branches } = branchCatalog;
  const [checkout, setCheckout] = useState(false);
  const [review, setReview] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", location_id: "", payment_method: "maya" });
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const checkoutRef = useRef(null);
  const navigate = useNavigate();
  const pickupId = form.location_id || String(branches[0]?.id || "");
  const pickup = branches.find((branch) => String(branch.id) === pickupId);
  const online = ["gcash", "maya"].includes(form.payment_method);
  const canSubmit = !!user && items.length > 0 && !busy && !cartLoading && !cartSaving && !cartError && !branchCatalog.loading && !branchCatalog.error && !!pickup && online && onlineAvailable;

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active && user) {
        setForm((current) => ({ ...current, full_name: user.full_name || "", email: user.email || "", phone: user.phone || "" }));
      }
    });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (checkout) checkoutRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }, [checkout]);

  function reviewOrder(event) {
    event.preventDefault();
    setError("");
    if (!user) return navigate("/login", { state: { from: "/cart" } });
    if (!canSubmit) return;
    setReview(true);
  }

  async function confirmOrder() {
    if (submitting.current || !canSubmit) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const payload = {
      items: items.map((product) => ({ product_id: product.id, quantity: product.quantity })),
      location_id: Number(pickupId) || null,
      full_name: form.full_name,
      email: form.email,
      phone: form.phone,
      payment_method: form.payment_method,
    };
    try {
      const fingerprint = JSON.stringify({ user_id: user.id, ...payload });
      const { data } = await api.post("/orders", { ...payload, idempotency_key: checkoutKey("order", fingerprint) });
      if (await clearCart()) forgetCheckout("order");
      setReview(false);
      if (data.checkout_url) {
        window.location.assign(data.checkout_url);
      } else if (data.payment_id) {
        navigate(`/payment/return?payment_id=${encodeURIComponent(data.payment_id)}`);
      } else {
        navigate("/orders", { state: { justPlaced: true } });
      }
    } catch (err) {
      const recovery = paymentRecoveryPath(err);
      if (recovery) {
        if (await clearCart()) forgetCheckout("order");
        setReview(false);
        navigate(recovery);
        return;
      }
      setError(getError(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="page-shell cart-page">
      <PageHeading kicker="APEX SHOP" title="CART & CHECKOUT" description="Review your order, confirm pickup details, and complete your purchase." />
      {cartError && <div className="apex-panel stack" role="alert"><p>{cartError}</p><button type="button" className="btn-outline" disabled={cartLoading} onClick={retryCart}>Retry cart</button></div>}
      {cartSaving && <p className="muted" role="status">Saving your cart…</p>}
      {cartLoading ? <p className="muted" role="status">Loading your cart…</p> : items.length === 0 ? (!cartError && <EmptyState title="YOUR CART IS EMPTY" description="Add something from the Apex Shop to begin." to="/shop" label="Browse Shop" />) : (
        <div className="cart-layout">
          <div>
            <section className="apex-panel cart-items">
              <div className="cart-heading"><h2 className="section-title">YOUR CART</h2><span>{cartCount} {cartCount === 1 ? "item" : "items"}</span></div>
              {items.map((item) => <div className="cart-row" key={item.id}>
                <ImageSlot src={productImage(item)} alt={item.name} fallback="Product" />
                <div className="cart-item-detail">
                  <h3>{item.name}</h3><p className="muted">{item.category_name || item.brand || ""}</p><b className="red">{money(item.price)}</b>
                  <button className="remove-link" disabled={busy} onClick={() => removeFromCart(item.id)}><Trash2 size={14} /> Remove</button>
                </div>
                <div className="quantity-control">
                  <button aria-label={`Decrease ${item.name} quantity`} disabled={busy || item.quantity <= 1} onClick={() => updateQuantity(item.id, item.quantity - 1)}><Minus size={15} /></button>
                  <span>{item.quantity}</span>
                  <button aria-label={`Increase ${item.name} quantity`} disabled={busy || item.quantity >= Math.min(100, Number(item.stock))} onClick={() => updateQuantity(item.id, item.quantity + 1)}><Plus size={15} /></button>
                </div>
              </div>)}
            </section>
            <Link to="/shop" className="back-link">Continue Shopping</Link>
            {checkout && <form ref={checkoutRef} id="checkout-form" className="apex-panel checkout-form stack" onSubmit={reviewOrder}>
              <h2 className="section-title">CHECKOUT DETAILS</h2>
              {!user && <p className="form-error">Please sign in to place your order. <Link to="/login" state={{ from: "/cart" }}>Sign in</Link></p>}
              <div className="form-grid">
                <label className="field">Full Name<input value={form.full_name} required autoComplete="name" onChange={(event) => setForm((current) => ({ ...current, full_name: event.target.value }))} /></label>
                <label className="field">Phone<input type="tel" value={form.phone} required autoComplete="tel" onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} /></label>
                <label className="field">Email<input type="email" value={form.email} required autoComplete="email" onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} /></label>
                <label className="field">Pickup Branch<select value={pickupId} required onChange={(event) => setForm((current) => ({ ...current, location_id: event.target.value }))}>{branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.branch_name || branch.name}</option>)}</select></label>
              </div>
              <PaymentMethod value={form.payment_method} onChange={(value) => setForm((current) => ({ ...current, payment_method: value }))} onlineOnly onAvailabilityChange={setOnlineAvailable} disabled={busy} />
              {!review && <Feedback error={error} />}
              <button type="submit" className="btn-primary" disabled={!canSubmit}>REVIEW ORDER</button>
              <p className="muted small">Online payment is required before your order can be fulfilled. For purchases at the gym, buy directly at the counter.</p>
            </form>}
          </div>
          <aside className="apex-panel order-summary">
            <h2 className="section-title">ORDER SUMMARY</h2>
            <PublicDataState {...branchCatalog} empty={!branches.length} title="NO PICKUP BRANCHES" description="Ordering will be available when a pickup branch is published." />
            <label className="field">PICKUP<select value={pickupId} onChange={(event) => setForm((current) => ({ ...current, location_id: event.target.value }))}>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name || branch.name}</option>)}</select></label>
            <p className="muted small">Free branch pickup included with this order.</p>
            <dl><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Pickup</dt><dd>Free</dd></div><div className="grand-total"><dt>Total</dt><dd>{money(subtotal)}</dd></div></dl>
            <button type="button" className="btn-primary" onClick={() => {
              setCheckout(true);
              setError("");
              if (checkout) checkoutRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
            }}>{checkout ? "REVIEW CHECKOUT DETAILS" : "PROCEED TO CHECKOUT"}</button>
          </aside>
        </div>
      )}
      <ConfirmationDialog open={review} title="CONFIRM YOUR ORDER" confirmLabel="Confirm & Continue to Payment" busy={busy} onCancel={() => setReview(false)} onConfirm={confirmOrder}>
        <ul className="checkout-review-items">{items.map((item) => <li key={item.id}><span>{item.quantity} × {item.name}</span><strong>{money(Number(item.price) * item.quantity)}</strong></li>)}</ul>
        <dl className="details-list">
          <div><dt>Pickup</dt><dd>{pickup?.branch_name || pickup?.name || "Your selected branch"}</dd></div>
          <div><dt>Payment</dt><dd>{form.payment_method === "gcash" ? "GCash" : "Maya (PayMaya)"}</dd></div>
          <div><dt>Total</dt><dd><strong>{money(subtotal)}</strong></dd></div>
        </dl>
        <Feedback error={error} />
      </ConfirmationDialog>
    </main>
  );
}
