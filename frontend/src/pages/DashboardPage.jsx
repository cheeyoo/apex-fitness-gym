import { Link } from "react-router-dom";
import {
  PageHeading,
  SectionTitle,
  Metric,
  CardAction,
} from "../components/Shared";
import PublicDataState from "../components/PublicDataState";
import { useAuth } from "../context/useAuth";
import { useMember } from "../services/useMember";
import { readableDate, money } from "../data/figmaContent";
const actions = [
  [
    "My Membership",
    "View plan details, benefits, and renewal status.",
    "/membership/my",
  ],
  [
    "View My Card",
    "Access your digital membership card for check-in.",
    "/membership/card",
  ],
  [
    "Attendance History",
    "Review all visits, streaks, and branch activity.",
    "/attendance",
  ],
  ["Orders", "Track purchases, pickups, and completed orders.", "/orders"],
  ["Coach Requests", "Manage your personal coach requests.", "/coach-requests"],
  [
    "Request Physical Card",
    "Get an optional physical member card.",
    "/membership/physical-card",
  ],
];
export default function DashboardPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useMember("/member/overview");
  const mem = data?.membership;
  const lastOrder = data?.recent_orders?.[0];
  return (
    <main className="page-shell member-page">
      <PageHeading
        kicker="MEMBER DASHBOARD"
        title={`WELCOME, ${String(user?.full_name || "MEMBER").toUpperCase()}`}
        description="Track your membership, attendance, coaching requests, and recent orders in one place."
      />
      {user?.role === "admin" && <p><Link className="btn-primary" to="/admin">Open staff workspace</Link></p>}
      <PublicDataState loading={loading} error={error} reload={reload} />
      {!loading && !error && (
        <>
          <div className="four-grid">
            <Metric
              label="ACTIVE MEMBERSHIP"
              value={mem?.plan_name || "No active plan"}
              detail={
                mem
                  ? `${readableDate(mem.start_date)} – ${readableDate(mem.end_date)}`
                  : "Choose a membership to get started"
              }
            />
            <Metric
              label="ATTENDANCE COUNT"
              value={`${data?.attendance_count ?? "—"} visits`}
              detail={
                data?.last_check_in
                  ? `Last visit: ${readableDate(data.last_check_in)}`
                  : "No check-in data yet"
              }
            />
            <Metric
              label="CURRENT COACH / STATUS"
              value={data?.coach_request?.coach_name || "No assigned coach"}
              detail={data?.coach_request?.status || "No active request"}
            />
            <Metric
              label="RECENT ORDERS"
              value={`${data?.total_orders ?? "—"} orders`}
              detail={
                lastOrder
                  ? `${readableDate(lastOrder.created_at)} · ${money(lastOrder.total_amount)}`
                  : "No orders yet"
              }
            />
          </div>
          {mem && (
            <section className="apex-panel membership-alert">
              <div>
                <p className="eyebrow">UPCOMING MEMBERSHIP STATUS</p>
                <h3>{mem.plan_name}</h3>
                <p className="muted">
                  Your current plan expires {readableDate(mem.end_date)}. Renewal is
                  available through your account.
                </p>
              </div>
              <Link className="btn-primary" to="/membership/renew">
                Renew Now
              </Link>
            </section>
          )}
        </>
      )}
      <section className="content-section">
        <SectionTitle sub="Shortcuts">QUICK ACTIONS</SectionTitle>
        <div className="three-grid">
          {actions.map(([title, desc, to]) => (
            <CardAction key={to} to={to} title={title} description={desc} />
          ))}
        </div>
      </section>
      {!loading && !error && (
        <section className="two-grid content-section">
          <div className="apex-panel">
            <h2 className="section-title">RECENT ATTENDANCE</h2>
            {data?.attendance?.length ? (
              data.attendance.slice(0, 3).map((item, index) => (
                <div className="member-record" key={item.id || index}>
                  <b>{readableDate(item.check_in_time || item.checked_in_at)}</b>
                  <span className="muted">{item.branch_name || "Gym visit"}</span>
                </div>
              ))
            ) : (
              <p className="muted">No attendance records to show.</p>
            )}
            <Link className="text-link" to="/attendance">
              View All Attendance
            </Link>
          </div>
          <div className="apex-panel">
            <h2 className="section-title">LATEST ORDER</h2>
            {lastOrder ? (
              <>
                <h3>Order #{lastOrder.id}</h3>
                <p>{money(lastOrder.total_amount)}</p>
                <span className="status-small">
                  {lastOrder.fulfillment_status || lastOrder.status}
                </span>
              </>
            ) : (
              <p className="muted">You have not placed an order yet.</p>
            )}
            <Link className="text-link" to="/orders">
              View Order History
            </Link>
          </div>
        </section>
      )}
    </main>
  );
}
