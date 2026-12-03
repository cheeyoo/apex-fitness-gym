import { useEffect, useRef, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import api from "../services/api";
import { getError } from "../utils/errors";

export default function FaqChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const transcript = useRef(null);

  useEffect(() => {
    transcript.current?.scrollTo({ top: transcript.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  async function send(event) {
    event.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user", text }];
    setMessages(next);
    setInput("");
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post("/faq-chat", {
        messages: next.slice(-8).map(({ role, text: message }) => ({ role, text: message })),
      });
      setMessages((current) => [...current, { role: "model", text: data.answer }]);
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="faq-chat">
      {open && (
        <section className="faq-chat-panel" aria-label="Apex AI FAQ assistant">
          <header className="faq-chat-header">
            <div><strong>ASK APEX</strong><small>Membership and gym FAQs</small></div>
            <button type="button" aria-label="Close chat" onClick={() => setOpen(false)}><X size={19} /></button>
          </header>
          <div className="faq-chat-messages" ref={transcript} aria-live="polite">
            {!messages.length && (
              <>
                <p className="faq-chat-message assistant">Hi! Ask me about Apex memberships, coaches, locations, equipment, or the shop.</p>
                <p className="faq-chat-disclaimer">AI answers may be inaccurate. Questions are processed by Google Gemini; don’t share passwords, payment details, or sensitive personal information.</p>
              </>
            )}
            {messages.map((message, index) => (
              <p className={`faq-chat-message ${message.role}`} key={`${message.role}-${index}`}>
                {message.text}
              </p>
            ))}
            {busy && <p className="faq-chat-message assistant">Thinking…</p>}
            {error && <p className="faq-chat-error" role="alert">{error}</p>}
          </div>
          <form className="faq-chat-form" onSubmit={send}>
            <label className="sr-only" htmlFor="faq-chat-input">Ask Apex a question</label>
            <input
              id="faq-chat-input"
              maxLength={1000}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask a question…"
              disabled={busy}
            />
            <button type="submit" disabled={busy || !input.trim()}>Send</button>
          </form>
        </section>
      )}
      <button
        type="button"
        className="faq-chat-toggle"
        aria-label={open ? "Close Apex FAQ chat" : "Open Apex FAQ chat"}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={22} /> : <MessageCircle size={22} />}
        <span>{open ? "Close" : "Ask Apex"}</span>
      </button>
    </aside>
  );
}
