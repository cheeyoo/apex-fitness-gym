import { EmptyState, Feedback } from "./Shared";

export default function PublicDataState({ loading, error, reload, empty, title = "NOTHING AVAILABLE YET", description = "Please check back later or contact the gym for details." }) {
  if (loading) return <p className="muted loading" role="status">Loading information…</p>;
  if (error) return <div className="apex-panel"><Feedback error={error} />{reload && <button type="button" className="btn-outline" onClick={reload}>Try again</button>}</div>;
  if (empty) return <EmptyState title={title} description={description} />;
  return null;
}
