import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { PageHeading, Feedback } from "../components/Shared";
import { useAuth } from "../context/useAuth";
import api from "../services/api";
import { getError } from "../utils/errors";

function AttendanceScanner({ onScan, onError }) {
  const busy = useRef(false);
  useEffect(() => {
    const scanner = new Html5Qrcode("apex-attendance-scanner");
    let active = true;
    let started = false;
    scanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      async (value) => {
        if (busy.current) return;
        busy.current = true;
        await onScan(value);
      },
      () => {},
    ).then(() => {
      started = true;
      if (!active) {
        return scanner.stop().catch((error) => {
          console.error("attendance scanner cleanup", error.message);
        });
      }
    }).catch((error) => {
      if (active) onError(error.message || "Camera could not be started.");
    });

    return () => {
      active = false;
      if (started) {
        scanner.stop().catch((error) => {
          console.error("attendance scanner cleanup", error.message);
        });
      }
    };
  }, [onError, onScan]);

  return <div id="apex-attendance-scanner" className="attendance-scanner" />;
}

export default function AdminAttendancePage() {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selected, setSelected] = useState(null);
  const [locations, setLocations] = useState([]);
  const [locationId, setLocationId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(true);
  const [scanValue, setScanValue] = useState("");

  useEffect(() => {
    let active = true;
    api.get("/locations").then(({ data }) => {
      if (active) setLocations(Array.isArray(data) ? data : []);
    }).catch((requestError) => {
      if (active) setError(getError(requestError));
    });
    return () => {
      active = false;
    };
  }, []);

  async function searchMembers(event) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSelected(null);
    setHasSearched(true);
    try {
      const { data } = await api.get("/admin/members", { params: { search: query.trim() } });
      setMembers(data.members || []);
    } catch (requestError) {
      setError(getError(requestError));
    }
  }

  const submitCheckIn = useCallback(async (path, body) => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const { data } = await api.post(path, body);
      setSuccess(`Attendance recorded for ${data.attendance.full_name}.`);
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setBusy(false);
    }
  }, []);

  const handleScan = useCallback(async (token) => {
    setScanValue(token);
    setScanning(false);
    await submitCheckIn("/admin/attendance/scan", {
      token,
      location_id: locationId || null,
    });
  }, [locationId, submitCheckIn]);

  const handleCameraError = useCallback((message) => {
    setCameraError(message);
  }, []);

  if (user?.role !== "admin") {
    return (
      <main className="page-shell">
        <PageHeading kicker="STAFF ACCESS" title="ADMIN ACCESS REQUIRED" />
        <p className="muted">Only administrator accounts can record member attendance.</p>
      </main>
    );
  }

  return (
    <main className="page-shell">
      <PageHeading
        kicker="STAFF ATTENDANCE"
        title="RECORD A MEMBER VISIT"
        description="Scan the temporary QR on a member’s active digital card, or find the member and record the visit manually. Duplicate visits on the same Manila calendar day are blocked."
      />
      <div className="two-grid">
        <section className="apex-panel stack">
          <h2 className="section-title">SCAN MEMBER QR</h2>
          <p className="muted small">Camera access requires HTTPS or localhost. The QR expires after two minutes.</p>
          {cameraError ? (
            <>
              <Feedback error={cameraError} />
              <button type="button" className="btn-outline" onClick={() => {
                setCameraError("");
                setScanning(true);
              }}>
                Retry camera
              </button>
            </>
          ) : scanning ? (
            <AttendanceScanner
              onScan={handleScan}
              onError={handleCameraError}
            />
          ) : (
            <p className="muted">Scan complete. Start the camera again when ready.</p>
          )}
          {scanValue && (
            <button type="button" className="btn-outline" onClick={() => {
              setScanValue("");
              setCameraError("");
              setScanning(true);
            }}>
              Scan another member
            </button>
          )}
        </section>

        <section className="apex-panel stack">
          <h2 className="section-title">MANUAL CHECK-IN</h2>
          <form onSubmit={searchMembers} className="stack">
            <label className="field">
              SEARCH BY NAME OR EMAIL
              <input
                minLength="2"
                maxLength="100"
                required
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Enter at least two characters"
              />
            </label>
            <button type="submit" className="btn-outline" disabled={busy}>Find members</button>
          </form>
          {members.length > 0 && (
            <label className="field">
              SELECT MEMBER
              <select
                value={selected?.id || ""}
                onChange={(event) => setSelected(members.find((member) => String(member.id) === event.target.value) || null)}
              >
                <option value="">Choose a member</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.full_name} — {member.email}
                  </option>
                ))}
              </select>
            </label>
          )}
          {hasSearched && members.length === 0 && !error && (
            <p className="muted">No members matched that search.</p>
          )}
          <label className="field">
            LOCATION
            <select value={locationId} onChange={(event) => setLocationId(event.target.value)}>
              <option value="">No location selected</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.branch_name || location.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn-primary"
            disabled={!selected || busy}
            onClick={() => void submitCheckIn("/admin/attendance", {
              user_id: selected.id,
              location_id: locationId || null,
            })}
          >
            {busy ? "RECORDING…" : "RECORD CHECK-IN"}
          </button>
        </section>
      </div>
      <div className="attendance-feedback">
        <Feedback error={error} success={success} />
      </div>
    </main>
  );
}
