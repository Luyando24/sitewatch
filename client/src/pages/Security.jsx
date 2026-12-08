import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import useScopedSites from "../hooks/useScopedSites";
import { alertLabel, tidyMessage } from "../lib/labels";
import { useAuth } from "../context/AuthContext";

// Placeholder CCTV feed tiles
function CCTVTile({ siteId, channel }) {
  return (
    <div className="rounded-lg overflow-hidden border border-slate-200 aspect-video relative bg-slate-900">
      <span className="absolute top-2 left-2 text-[10px] font-medium text-white/70 bg-white/10 rounded px-1.5 py-0.5">
        Sim
      </span>
      <div className="absolute bottom-2 left-2 text-white/60 text-[11px] font-mono">
        CAM {channel + 1} · {siteId}
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <svg className="w-8 h-8 text-white/20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
        </svg>
      </div>
    </div>
  );
}

const SEVERITY_LAMP = { critical: "bg-red-500", high: "bg-orange-500", medium: "bg-amber-500", low: "bg-slate-400" };

export default function Security() {
  const [selectedSite, setSelectedSite] = useState("");
  const [alerts, setAlerts] = useState([]);
  const [intrusionEvents, setIntrusionEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const { on } = useSocket();
  const { can } = useAuth();
  const { siteIds, siteOptions } = useScopedSites();
  const siteIdsKey = siteIds.join(",");

  useEffect(() => {
    if (siteIds.length && !siteIds.includes(selectedSite)) setSelectedSite(siteIds[0]);
  }, [siteIdsKey]);

  const load = async () => {
    setLoading(true);
    try {
      const [a, i] = await Promise.all([
        api.getAlerts({ type: "intrusion", limit: 20 }),
        api.getReadings({ site_id: selectedSite, category: "security", metric: "intrusion", limit: 30 }),
      ]);
      setAlerts(a);
      setIntrusionEvents(i.filter((r) => r.value === 1));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedSite) {
      setLoading(false);
      return;
    }
    load();
    on("alert", (alert) => {
      if (alert.type === "intrusion") {
        setAlerts((prev) => [alert, ...prev.slice(0, 19)]);
      }
    });
  }, [selectedSite]);

  const acknowledgeAlert = async (id) => {
    await api.acknowledgeAlert(id);
    setAlerts((prev) => prev.map((a) => a.id === id ? { ...a, acknowledged: true } : a));
  };

  const resolveAlert = async (id) => {
    await api.resolveAlert(id);
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  };

  const activeAlerts = alerts.filter((a) => !a.acknowledged && !a.resolved_at);
  const acknowledgedAlerts = alerts.filter((a) => a.acknowledged && !a.resolved_at);

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Security</h1>
          <p className="page-sub">CCTV, intrusion detection and alarm management</p>
        </div>
        <select
          value={selectedSite}
          onChange={(e) => setSelectedSite(e.target.value)}
          disabled={siteIds.length === 0}
          className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500 self-start sm:self-auto"
        >
          {siteOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>

      {/* CCTV tiles */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">CCTV feeds · {selectedSite}</h3>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <span className="status-lamp bg-slate-400" />
            4 cameras
          </span>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <CCTVTile key={i} siteId={selectedSite} channel={i} />
          ))}
        </div>
      </div>

      {/* Alert management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Active alarms */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Active alarms</h3>
            {activeAlerts.length > 0 && (
              <span className="text-xs text-slate-500 tabular-nums">{activeAlerts.length} open</span>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {activeAlerts.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">No active alarms</div>
            ) : (
              activeAlerts.map((a) => (
                <div key={a.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`status-lamp ${SEVERITY_LAMP[a.severity] || "bg-slate-400"}`} />
                        <span className="text-xs font-medium text-slate-900 font-mono">{a.site_id}</span>
                        <span className="text-[11px] text-slate-500 capitalize">{a.severity}</span>
                      </div>
                      <p className="text-xs text-slate-600">{tidyMessage(a.message)}</p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">{new Date(a.triggered_at).toLocaleString()}</p>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      {can("acknowledgeAlerts") && (
                        <>
                          <button onClick={() => acknowledgeAlert(a.id)} className="text-xs text-slate-500 hover:text-slate-900">Acknowledge</button>
                          <button onClick={() => resolveAlert(a.id)} className="text-xs font-medium text-slate-800 hover:text-slate-950">Resolve</button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Acknowledged alarms */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Acknowledged</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {acknowledgedAlerts.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">None</div>
            ) : (
              acknowledgedAlerts.map((a) => (
                <div key={a.id} className="px-4 py-3 flex items-start gap-3">
                  <svg className="w-3.5 h-3.5 text-slate-400 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <div className="flex-1">
                    <p className="text-xs font-medium text-slate-800">{a.site_id} · {alertLabel(a.type)}</p>
                    <p className="text-xs text-slate-500">Acknowledged by {a.acknowledged_by}</p>
                  </div>
                  <button onClick={() => resolveAlert(a.id)} className="text-xs font-medium text-slate-800 hover:text-slate-950">Resolve</button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Intrusion event log */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Intrusion events · {selectedSite}</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {loading ? (
            <div className="px-5 py-6 text-sm text-slate-500">Loading...</div>
          ) : intrusionEvents.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">No intrusion events recorded</div>
          ) : (
            intrusionEvents.map((e, i) => (
              <div key={i} className="px-4 py-2.5 flex items-center gap-3">
                <span className="status-lamp bg-amber-500" />
                <div>
                  <p className="text-xs font-medium text-slate-800">Intrusion detected</p>
                  <p className="text-xs text-slate-500 tabular-nums">{new Date(e.timestamp).toLocaleString()}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
