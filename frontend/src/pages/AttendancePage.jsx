import { PageHeading, SectionTitle, Metric } from "../components/Shared";
import PublicDataState from "../components/PublicDataState";
import { useMember } from "../services/useMember";
import { readableDate } from "../data/figmaContent";
import { readableTime } from "../utils/dates";
import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";

export default function AttendancePage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useMember("/member/attendance");
  const rows = Array.isArray(data) ? data : data?.attendance || [];
  const streakLabel = data?.streak === 1 ? "day" : "days";

  return (
    <main className="page-shell member-page">
      <PageHeading
        kicker="MEMBER ATTENDANCE"
        title="ATTENDANCE HISTORY"
        description="Track your visits, recent check-ins, and active streak from one clean dashboard."
      />
      {user?.role === "admin" && (
        <p>
          <Link className="btn-primary" to="/admin/attendance">
            Open staff attendance desk
          </Link>
        </p>
      )}
      <PublicDataState loading={loading} error={error} reload={reload} />
      {!loading && !error && (
        <>
          <div className="four-grid">
            <Metric label="TOTAL VISITS" value={data?.total_visits ?? rows.length} detail="Lifetime gym attendance" />
            <Metric label="THIS MONTH" value={data?.this_month ?? "—"} detail="This month's visits" />
            <Metric
              label="LAST CHECK-IN"
              value={rows[0] ? readableDate(rows[0].check_in_time || rows[0].checked_in_at) : "—"}
              detail={rows[0]?.branch_name || "No recent visit"}
            />
            <Metric label="ACTIVE STREAK" value={data?.streak != null ? `${data.streak} ${streakLabel}` : "—"} detail="Consecutive check-ins" />
          </div>
          <section className="content-section">
            <SectionTitle sub="Recent member visits">RECENT CHECK-INS</SectionTitle>
            <div className="table-wrap">
              <table className="apex-table">
                <thead>
                  <tr><th>DATE</th><th>TIME IN</th><th>BRANCH</th><th>ATTENDANCE STATUS</th></tr>
                </thead>
                <tbody>
                  {rows.length ? rows.map((row, index) => {
                    const checkedInAt = row.check_in_time || row.checked_in_at;
                    return (
                      <tr key={row.id || index}>
                        <td>{readableDate(checkedInAt)}</td>
                        <td>{readableTime(checkedInAt)}</td>
                        <td>{row.branch_name || "Apex Fitness Gym"}</td>
                        <td><span className="status-small">Checked in</span></td>
                      </tr>
                    );
                  }) : <tr><td colSpan="4">No attendance records yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
