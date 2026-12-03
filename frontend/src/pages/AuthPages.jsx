import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { Feedback, SubmitButton } from "../components/Shared";
import { getError } from "../utils/errors";
export function LoginPage() {
  const { login, sessionError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const location = useLocation();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email, password, remember);
      const from = location.state?.from;
      navigate(typeof from === "string" && from.startsWith("/") && !from.startsWith("//") ? from : "/", { replace: true });
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-illustration auth-brand">
        <img
          className="auth-big-emblem"
          alt="Apex Fitness Gym logo"
          src="/images/apex-emblem.png"
        />
        <h2>APEX FITNESS GYM</h2>
        <p>WELCOME BACK</p>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <h1>WELCOME BACK</h1>
        <p className="muted">Your journey to the top continues here.</p>
        <label className="field">
          USERNAME OR EMAIL
          <input
            autoComplete="username"
            type="text"
            required
            placeholder="Enter your username or email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          PASSWORD
          <div className="password-input">
            <input
              autoComplete="current-password"
              type={show ? "text" : "password"}
              required
              value={password}
              placeholder="••••••••"
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              aria-label={show ? "Hide password" : "Show password"}
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>
        <div className="form-meta">
          <label>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember me
          </label>
          <Link to="/contact">Need help signing in?</Link>
        </div>
        <Feedback error={error || sessionError} />
        <SubmitButton busy={busy}>SIGN IN</SubmitButton>
        <p>
          Don't have an account?{" "}
          <Link className="text-link" to="/register" state={location.state}>
            Sign up
          </Link>
        </p>
      </form>
    </main>
  );
}
export function RegisterPage() {
  const { register } = useAuth();
  const location = useLocation();
  const [form, setForm] = useState({
    full_name: "",
    username: "",
    email: "",
    phone: "",
    password: "",
    confirm: "",
  });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [registrationEmailMessage, setRegistrationEmailMessage] = useState("");
  const navigate = useNavigate();
  const change = (key) => (e) =>
    setForm((x) => ({ ...x, [key]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirm)
      return setError("Passwords do not match.");
    if (form.password.length < 8)
      return setError("Password must have at least 8 characters.");
    if (new TextEncoder().encode(form.password).length > 72)
      return setError("Use a shorter password (at most 72 UTF-8 bytes).");
    if (!agree)
      return setError(
        "Please accept the Terms and Conditions and Privacy Policy.",
      );
    setBusy(true);
    try {
      const result = await register({
        full_name: form.full_name,
        username: form.username.trim() || undefined,
        email: form.email,
        phone: form.phone,
        password: form.password,
      });
      if (result.registration_email_sent === false) {
        setRegistrationEmailMessage(
          result.registration_email_message ||
            "Your account was created, but we could not send the confirmation email. Please contact Apex Fitness Gym for help.",
        );
        return;
      }
      const from = location.state?.from;
      navigate(typeof from === "string" && from.startsWith("/") && !from.startsWith("//") ? from : "/", { replace: true });
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page register-page">
      <div className="auth-illustration auth-brand">
        <img
          className="auth-big-emblem"
          alt="Apex emblem"
          src="/images/apex-emblem.png"
        />
        <h2>APEX FITNESS GYM</h2>
        <p>BECOME AN APEX</p>
      </div>
      {registrationEmailMessage ? (
        <section className="auth-form" aria-labelledby="registration-result-title">
          <h1 id="registration-result-title">ACCOUNT CREATED.</h1>
          <p role="alert" className="form-error">{registrationEmailMessage}</p>
          <p className="muted">
            You are signed in and can continue using your account.
          </p>
          <Link className="btn-primary" to="/">
            Continue to Apex
          </Link>
          <Link className="btn-outline" to="/contact">
            Contact Us
          </Link>
        </section>
      ) : <form className="auth-form" onSubmit={submit}>
        <h1>CREATE YOUR ACCOUNT.</h1>
        <p className="muted">Your journey to the top starts here.</p>
        <label className="field">
          FULL NAME
          <input
            required
            value={form.full_name}
            onChange={change("full_name")}
            placeholder="Enter your full name"
            autoComplete="name"
          />
        </label>
        <label className="field">
          USERNAME (OPTIONAL)
          <input
            value={form.username}
            onChange={change("username")}
            autoComplete="username"
            minLength={3}
            maxLength={30}
            pattern="[A-Za-z0-9_]+"
            title="Use 3–30 letters, numbers, or underscores."
            placeholder="Choose a username"
          />
        </label>
        <label className="field">
          EMAIL ADDRESS
          <input
            type="email"
            required
            value={form.email}
            onChange={change("email")}
            placeholder="you@example.com"
            autoComplete="email"
          />
        </label>
        <label className="field">
          PHONE NUMBER
          <input
            required
            value={form.phone}
            onChange={change("phone")}
            placeholder="09XX XXX XXXX"
            autoComplete="tel"
          />
        </label>
        <div className="form-grid">
          <label className="field">
            PASSWORD
            <input
              type="password"
              minLength={8}
              required
              value={form.password}
              onChange={change("password")}
              placeholder="Create a password"
              autoComplete="new-password"
            />
          </label>
          <label className="field">
            CONFIRM PASSWORD
            <input
              type="password"
              minLength={8}
              required
              value={form.confirm}
              onChange={change("confirm")}
              placeholder="Re-enter your password"
              autoComplete="new-password"
            />
          </label>
        </div>
        <p className="muted small">
          Use at least 8 characters for your password.
        </p>
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={agree}
            onChange={(e) => setAgree(e.target.checked)}
          />{" "}
          I agree to the Terms and Conditions and Privacy Policy.
        </label>
        <Feedback error={error} />
        <SubmitButton busy={busy}>CREATE ACCOUNT</SubmitButton>
        <p>
          Already have an account?{" "}
          <Link to="/login" className="text-link" state={location.state}>
            Sign In
          </Link>
        </p>
      </form>}
    </main>
  );
}
