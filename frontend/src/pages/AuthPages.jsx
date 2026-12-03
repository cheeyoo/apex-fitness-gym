import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { Feedback, SubmitButton } from "../components/Shared";
import api from "../services/api";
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
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const navigate = useNavigate();
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setVerificationRequired(false);
    setResendMessage("");
    try {
      await login(email, password, remember);
      const from = location.state?.from;
      navigate(typeof from === "string" && from.startsWith("/") && !from.startsWith("//") ? from : "/", { replace: true });
    } catch (err) {
      const message = getError(err);
      setError(message);
      setVerificationRequired(
        err.response?.status === 403 && /verify your email/i.test(message),
      );
    } finally {
      setBusy(false);
    }
  }
  async function resendVerification() {
    setResendBusy(true);
    setResendMessage("");
    try {
      const { data } = await api.post("/auth/resend-verification", {
        email: email.trim(),
      });
      setResendMessage(data.message);
    } catch (err) {
      setResendMessage(getError(err));
    } finally {
      setResendBusy(false);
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
        {verificationRequired && (
          <div className="form-meta">
            {email.includes("@") ? (
              <button
                className="btn-outline"
                type="button"
                disabled={resendBusy}
                onClick={resendVerification}
              >
                {resendBusy ? "SENDING…" : "RESEND VERIFICATION LINK"}
              </button>
            ) : (
              <p className="muted small">Enter your email address to request another verification link.</p>
            )}
            {resendMessage && <p role="status">{resendMessage}</p>}
          </div>
        )}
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
  const [registrationPending, setRegistrationPending] = useState(false);
  const [registrationEmail, setRegistrationEmail] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const change = (key) => (e) =>
    setForm((x) => ({ ...x, [key]: e.target.value }));
  async function resendVerification() {
    setResendBusy(true);
    setResendMessage("");
    try {
      const { data } = await api.post("/auth/resend-verification", {
        email: registrationEmail,
      });
      setResendMessage(data.message);
    } catch (err) {
      setResendMessage(getError(err));
    } finally {
      setResendBusy(false);
    }
  }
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
      setRegistrationEmail(form.email);
      setRegistrationEmailMessage(result.message);
      setRegistrationPending(true);
    } catch (err) {
      if (err.response?.data?.account_created) {
        setRegistrationEmail(form.email);
        setRegistrationEmailMessage(getError(err));
        setRegistrationPending(true);
        return;
      }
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
      {registrationPending ? (
        <section className="auth-form" aria-labelledby="registration-result-title">
          <h1 id="registration-result-title">CHECK YOUR EMAIL.</h1>
          <p role="status">{registrationEmailMessage}</p>
          <p className="muted">Verify {registrationEmail} before signing in. The link expires in 24 hours.</p>
          <button
            className="btn-outline"
            type="button"
            disabled={resendBusy}
            onClick={resendVerification}
          >
            {resendBusy ? "SENDING…" : "RESEND VERIFICATION LINK"}
          </button>
          {resendMessage && <p role="status">{resendMessage}</p>}
          <Link className="btn-primary" to="/login">
            Continue to Sign In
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

export function VerifyEmailPage() {
  const location = useLocation();
  const token = new URLSearchParams(location.hash.slice(1)).get("token") || "";
  const [result, setResult] = useState(() => ({
    token,
    status: token ? "loading" : "invalid",
    message: token ? "" : "This verification link is invalid or expired.",
  }));
  const currentResult = result.token === token
    ? result
    : {
        status: token ? "loading" : "invalid",
        message: token ? "" : "This verification link is invalid or expired.",
      };

  useEffect(() => {
    let active = true;
    if (!token) return () => { active = false; };

    window.history.replaceState({}, "", `${location.pathname}${location.search}`);
    api.post("/auth/verify-email", { token })
      .then(({ data }) => {
        if (active) setResult({ token, status: "success", message: data.message });
      })
      .catch((err) => {
        if (active) setResult({ token, status: "error", message: getError(err) });
      });

    return () => { active = false; };
  }, [location.pathname, location.search, token]);

  return (
    <main className="auth-page">
      <section className="auth-form" aria-labelledby="verify-email-title">
        <h1 id="verify-email-title">VERIFY YOUR EMAIL.</h1>
        {currentResult.status === "loading" && <p role="status">Verifying your email…</p>}
        {currentResult.status === "success" && <p role="status">{currentResult.message}</p>}
        {currentResult.status === "error" && <Feedback error={currentResult.message} />}
        {currentResult.status === "invalid" && <Feedback error={currentResult.message} />}
        {currentResult.status !== "loading" && (
          <Link className="btn-primary" to="/login">
            Continue to Sign In
          </Link>
        )}
      </section>
    </main>
  );
}
