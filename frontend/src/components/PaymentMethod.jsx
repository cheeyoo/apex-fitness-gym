import { useEffect, useId, useState } from "react";
import api from "../services/api";
import "./Payments.css";

export default function PaymentMethod({
  value,
  onChange,
  onAvailabilityChange,
  disabled = false,
  onlineOnly = false,
}) {
  const group = useId();
  const [config, setConfig] = useState(null);
  useEffect(() => {
    let active = true;
    api
      .get("/payments/config")
      .then(({ data }) => {
        if (active) setConfig(data);
      })
      .catch(() => {
        if (active) setConfig({ online_available: false });
      });
    return () => {
      active = false;
    };
  }, []);
  const available = Boolean(config?.online_available);
  const gcashAvailable =
    available && Boolean(config?.allowed_methods?.includes("gcash"));
  const selectedAvailable = value === "gcash" ? gcashAvailable : available;
  useEffect(() => {
    onAvailabilityChange?.(selectedAvailable);
  }, [selectedAvailable, onAvailabilityChange]);
  return (
    <fieldset className="payment-method" disabled={disabled}>
      <legend className="section-title">PAYMENT METHOD</legend>
      <div className="choice-grid">
        <label className={`choice-card ${value === "maya" ? "selected" : ""}`}>
          <input
            type="radio"
            name={group}
            value="maya"
            checked={value === "maya"}
            onChange={() => onChange("maya")}
            disabled={!available}
          />
          <strong>Maya (PayMaya)</strong>
          <small>Continue to checkout with Maya.</small>
        </label>
        <label className={`choice-card ${value === "gcash" ? "selected" : ""}`}>
          <input
            type="radio"
            name={group}
            value="gcash"
            checked={value === "gcash"}
            onChange={() => onChange("gcash")}
            disabled={!gcashAvailable}
          />
          <strong>GCash</strong>
          <small>
            {gcashAvailable ? "Continue to checkout with GCash." : "Not connected yet."}
          </small>
        </label>
        {!onlineOnly && (
          <label
            className={`choice-card ${value === "cash" ? "selected" : ""}`}
          >
            <input
              type="radio"
              name={group}
              value="cash"
              checked={value === "cash" || value === "pay-at-branch"}
              onChange={() => onChange("cash")}
            />
            <strong>Pay at the gym</strong>
            <small>Payment is confirmed at the branch.</small>
          </label>
        )}
      </div>
      {!config && (
        <p className="muted small" role="status">
          Checking online payment availability...
        </p>
      )}
      {config && !available && (
        <p className="muted small" role="status">
          {onlineOnly
            ? "Online checkout is currently unavailable. Please try again later; your cart has been saved."
            : "Online payment is currently unavailable. You can choose to pay at the gym."}
        </p>
      )}
      {available && (
        <p className="muted small">
          Choose a payment method, review your total, then continue to checkout.
          Your account will show the payment status after confirmation.
        </p>
      )}
    </fieldset>
  );
}
