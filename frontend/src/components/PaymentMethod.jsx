import { useEffect, useId, useState } from "react";
import api from "../services/api";
import "./Payments.css";

export default function PaymentMethod({ value, onChange, onAvailabilityChange, disabled = false, onlineOnly = false }) {
  const group = useId();
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api.get("/payments/config").then(({ data }) => {
      if (active) setConfig(data);
    }).catch(() => {
      if (active) setConfigError(true);
    });
    return () => { active = false; };
  }, [revision]);
  const available = Boolean(config?.online_available);
  const demo = config?.mode === "demo";
  const selectedAvailable = available && Boolean(config?.allowed_methods?.includes(value));
  useEffect(() => {
    onAvailabilityChange?.(selectedAvailable);
  }, [selectedAvailable, onAvailabilityChange]);
  return (
    <fieldset className="payment-method" disabled={disabled}>
      <legend className="section-title">PAYMENT METHOD</legend>
      {available && demo && (
        <p className="demo-payment-box demo-payment-warning" role="note">
          <strong>Demo checkout — no real charge.</strong> Choose Maya or GCash, then confirm the simulated payment on the checkout screen. {onlineOnly ? "Your order will be saved as paid for pickup." : "Online confirmation activates your plan immediately; no staff approval is needed."}
        </p>
      )}
      <div className="choice-grid">
        {available && [ ["maya", "Maya (PayMaya)"], ["gcash", "GCash"] ].map(([method, label]) => (
          <label className={`choice-card ${value === method ? "selected" : ""}`} key={method}>
            <input type="radio" name={group} value={method} checked={value === method} onChange={() => onChange(method)} disabled={!config.allowed_methods?.includes(method)} />
            <strong>{label}{demo ? " (Demo)" : ""}</strong>
            <small>{!config.allowed_methods?.includes(method) ? "Not connected yet." : demo ? "Simulate payment. No wallet login or money required." : `Continue to checkout with ${label}.`}</small>
          </label>
        ))}
        {!onlineOnly && (
          <label className={`choice-card ${value === "cash" || value === "pay-at-branch" ? "selected" : ""}`}>
            <input type="radio" name={group} value="cash" checked={value === "cash" || value === "pay-at-branch"} onChange={() => onChange("cash")} />
            <strong>Pay at the gym</strong>
            <small>Membership stays pending until staff confirms payment.</small>
          </label>
        )}
      </div>
      {!config && !configError && <p className="muted small" role="status">Checking online payment availability...</p>}
      {(configError || (config && !available)) && (
        <div role="alert">
          <p className="muted small">{configError ? "Payment availability could not be checked." : "Online checkout is currently unavailable."}</p>
          <button type="button" className="btn-outline" onClick={() => { setConfig(null); setConfigError(false); setRevision(v => v + 1); }}>Retry payment options</button>
        </div>
      )}
      {available && !demo && <p className="muted small">Review your total and complete checkout. Online membership payments activate the plan once the provider confirms payment.</p>}
    </fieldset>
  );
}
