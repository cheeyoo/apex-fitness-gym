import { useSearchParams } from "react-router-dom";
import "./PublicPages.css";
import { useState } from "react";
import {
  PageHeading,
  Feedback,
  SubmitButton,
} from "../components/Shared";
import { getError } from "../utils/errors";
import { sendMessage } from "../services/api";
export default function ContactPage() {
  const [params] = useSearchParams();
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    subject: params.get("subject") || "",
    message: "",
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const change = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const { data } = await sendMessage(form);
      setSuccess(data.message);
      setForm({ full_name: "", email: "", subject: "", message: "" });
    } catch (err) {
      setError(getError(err));
      if (err.response?.data?.saved) {
        setForm({ full_name: "", email: "", subject: "", message: "" });
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="page-shell">
      <PageHeading
        kicker="CONTACT US"
        title="LET'S CONNECT."
        description="Questions about your membership, training, or orders? Send us a message."
      />
      <div className="two-grid contact-layout">
        <div className="apex-panel contact-info">
          <h2 className="section-title">GET IN TOUCH</h2>
          <p className="muted">
            Our team can help with membership information, visiting a branch, or
            training inquiries.
          </p>
          <p className="eyebrow">EMAIL</p>
          <p>Use the form to email our team at the configured Apex inbox.</p>
          <p className="eyebrow">BRANCH HOURS</p>
          <p>See Locations & Hours for current information.</p>
        </div>
        <form className="apex-panel stack" onSubmit={submit}>
          <h2 className="section-title">SEND AN INQUIRY</h2>
          <label className="field">
            FULL NAME
            <input
              required
              maxLength={150}
              value={form.full_name}
              onChange={change("full_name")}
            />
          </label>
          <label className="field">
            EMAIL
            <input
              type="email"
              required
              maxLength={254}
              value={form.email}
              onChange={change("email")}
            />
          </label>
          <label className="field">
            SUBJECT
            <input required maxLength={150} value={form.subject} onChange={change("subject")} />
          </label>
          <label className="field">
            MESSAGE
            <textarea
              rows="6"
              required
              maxLength={2000}
              value={form.message}
              onChange={change("message")}
            />
          </label>
          <Feedback error={error} success={success} />
          <SubmitButton busy={busy}>SEND MESSAGE</SubmitButton>
        </form>
      </div>
    </main>
  );
}
