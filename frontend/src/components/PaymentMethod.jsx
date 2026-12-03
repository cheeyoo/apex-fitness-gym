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
  const [configError, setConfigError] = useState(false);
  const [demoMethod, setDemoMethod] = useState("maya");
  const [demoConfirmed, setDemoConfirmed] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .get("/payments/config")
      .then(({ data }) => {
        if (active) setConfig(data);
      })
      .catch(() => {
        if (active) {
          setConfigError(true);
          setConfig({ online_available: false });
        }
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
      {available ? (
        <div className="choice-grid">
          <label
            className={`choice-card ${value === "maya" ? "selected" : ""}`}
          >
            <input
              type="radio"
              name={group}
              value="maya"
              checked={value === "maya"}
              onChange={() => onChange("maya")}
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
      ) : (
        <>
          {!onlineOnly && (
            <div className="choice-grid">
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
            </div>
          )}
          {configError ? (
            <p className="muted small" role="alert">
              Payment availability could not be checked. Please try again later.
            </p>
          ) : config && (
            <section className="demo-payment-box" aria-label="Demo payment">
              <p className="demo-payment-warning" role="note">
                <strong>DEMO PAYMENT ONLY.</strong> No real payment will be made,
                and this will not create an order or change membership or
                inventory records.
              </p>
              <div className="choice-grid">
                <label
                  className={`choice-card ${demoMethod === "maya" ? "selected" : ""}`}
                >
                  <input
                    type="radio"
                    name={`${group}-demo`}
                    value="maya"
                    checked={demoMethod === "maya"}
                    onChange={() => {
                      setDemoMethod("maya");
                      setDemoConfirmed(false);
                    }}
                  />
                  <strong>Maya</strong>
                  <small>Simulate a Maya payment.</small>
                </label>
                <label
                  className={`choice-card ${demoMethod === "gcash" ? "selected" : ""}`}
                >
                  <input
                    type="radio"
                    name={`${group}-demo`}
                    value="gcash"
                    checked={demoMethod === "gcash"}
                    onChange={() => {
                      setDemoMethod("gcash");
                      setDemoConfirmed(false);
                    }}
                  />
                  <strong>GCash</strong>
                  <small>Simulate a GCash payment.</small>
                </label>
              </div>
              <button
                className="demo-payment-confirm"
                type="button"
                onClick={() => setDemoConfirmed(true)}
              >
                Confirm demo payment
              </button>
              {demoConfirmed && (
                <p className="demo-payment-success" role="status">
                  Demo payment confirmed for {demoMethod === "gcash" ? "GCash" : "Maya"}.
                  No payment or production records were changed.
                </p>
              )}
            </section>
          )}
        </>
      )}
      {!config && (
        <p className="muted small" role="status">
          Checking online payment availability...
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
