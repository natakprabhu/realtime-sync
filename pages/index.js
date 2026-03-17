import { useState } from "react";
import Head from "next/head";

export default function Home() {
  const [card, setCard] = useState("");
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState(null);   // { message, results[] }
  const [error, setError] = useState(null);

  async function submit(e) {
    if (e) e.preventDefault();
    if (!card) return;

    setLoading(true);
    setSummary(null);
    setError(null);

    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ card })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || data.message || "Unknown error");
      } else {
        setSummary(data);
        setCard("");
      }
    } catch (err) {
      setError("Network error — could not reach the server.");
    } finally {
      setLoading(false);
    }
  }

  const successCount = summary?.results?.filter(r => r.status === "success").length ?? 0;
  const totalCount   = summary?.results?.length ?? 0;
  const allOk        = summary && successCount === totalCount;

  return (
    <div className="container">
      <Head>
        <title>Sync Devices | Realsoft Hub</title>
        <meta name="description" content="Push biometric users to all devices instantly" />
      </Head>

      <div className="card">
        <div className="header">
          <h1>Device Sync</h1>
          <p>Instantly push biometric users to all devices</p>
        </div>

        <form onSubmit={submit}>
          <div className="input-group">
            <label className="input-label">Biometric / Card Number</label>
            <div className="input-wrapper">
              <input
                placeholder="Ex: 503"
                value={card}
                onChange={(e) => setCard(e.target.value)}
                disabled={loading}
                autoFocus
              />
            </div>
          </div>

          <button className="btn" type="submit" disabled={loading || !card}>
            {loading ? (
              <>
                <div className="loader" />
                <span>Syncing… this may take ~10 seconds</span>
              </>
            ) : (
              "Upload to All Devices"
            )}
          </button>
        </form>

        {/* Error state */}
        {error && (
          <div className="status-msg status-error">
            ✕ {error}
          </div>
        )}

        {/* Per-device results table */}
        {summary && (
          <div className="results-wrap">
            <div className={`status-msg ${allOk ? "status-success" : "status-partial"}`}>
              {allOk ? "✓" : "⚠"} {summary.message}
            </div>

            <table className="results-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Status</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {summary.results.map((r) => (
                  <tr key={r.device}>
                    <td className="device-id">{r.device}</td>
                    <td>
                      <span className={`badge badge-${r.status}`}>
                        {r.status === "success" ? "✓ Success" : "✕ Failed"}
                      </span>
                    </td>
                    <td className="msg-cell">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p style={{ marginTop: '24px', textAlign: 'center', color: '#64748b', fontSize: '12px' }}>
        Powered by Realsoft Automation Engine
      </p>
    </div>
  );
}
