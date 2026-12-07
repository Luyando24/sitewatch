import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { alertLabel, tidyMessage } from "../lib/labels";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell,
} from "recharts";

const SEVERITY_LAMP = { critical: "bg-red-500", high: "bg-orange-500", medium: "bg-amber-500", low: "bg-slate-400" };

export default function Reports() {
  const [sla, setSla] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [predictive, setPredictive] = useState([]);
  const [from, setFrom] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("sla");

  const load = async () => {
    setLoading(true);
    try {
      const [s, a, p] = await Promise.all([
        api.getSLAReport({ from, to }),
        api.getAlerts({ limit: 50 }),
        api.getPredictive(),
      ]);
      setSla(s);
      setAlerts(a);
      setPredictive(p);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [from, to]);

  const handleExportCSV = () => {
    api.downloadSLACSV();
  };

  const acknowledgeAlert = async (id) => {
    await api.acknowledgeAlert(id);
    setAlerts((prev) => prev.map((a) => a.id === id ? { ...a, acknowledged: true } : a));
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Reports</h1>
          <p className="page-sub">SLA compliance, alert history and predictive maintenance</p>
        </div>
        <button onClick={handleExportCSV} className="btn-secondary text-xs flex items-center self-start sm:self-auto">
          <svg className="w-4 h-4 mr-1 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
          </svg>
          Export SLA CSV
        </button>
      </div>

      {/* Date range */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 card p-3">
        <span className="text-xs font-medium text-slate-500">Date range</span>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input
            type="date" value={from} onChange={(e) => setFrom(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500 w-full sm:w-auto"
          />
          <span className="text-xs text-slate-500">to</span>
          <input
            type="date" value={to} onChange={(e) => setTo(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500 w-full sm:w-auto"
          />
        </div>
        <button onClick={load} className="btn-primary text-xs py-1.5 self-start sm:self-auto">Apply</button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-100 overflow-x-auto whitespace-nowrap scrollbar-none">
        {["sla", "alerts", "predictive"].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2.5 text-xs font-medium transition-colors border-b-2 -mb-px flex-shrink-0 ${
              activeTab === tab ? "border-[#FFCC00] text-slate-900 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {tab === "sla" ? "SLA compliance" : tab === "alerts" ? "Alert history" : "Predictive maintenance"}
          </button>
        ))}
      </div>

      {/* SLA Tab */}
      {activeTab === "sla" && (
        <div className="space-y-4">
          {loading ? (
            <div className="text-sm text-slate-500 py-8 text-center">Loading SLA data...</div>
          ) : (
            <>
              {/* Chart */}
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Uptime vs SLA target</h3>
                </div>
                <div className="card-body">
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={sla?.sites || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="site_id" tick={{ fontSize: 11, fill: "#64748b" }} />
                      <YAxis domain={[90, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} unit="%" />
                      <Tooltip formatter={(v, n) => [`${v}%`, n === "uptime_pct" ? "Actual" : "Target"]} />
                      <Bar dataKey="uptime_pct" name="Actual uptime" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                        {(sla?.sites || []).map((s, i) => (
                          <Cell key={i} fill={s.compliant ? "#eab308" : "#ef4444"} />
                        ))}
                      </Bar>
                      <Bar dataKey="target_pct" name="SLA target" fill="#e2e8f0" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* SLA table */}
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">SLA report · {from} to {to}</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>Site</th>
                        <th>Actual uptime</th>
                        <th>SLA target</th>
                        <th>Gap</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(sla?.sites || []).map((s) => (
                        <tr key={s.site_id}>
                          <td>
                            <div>
                              <p className="font-medium text-slate-800">{s.site_name}</p>
                              <p className="text-xs text-slate-500 font-mono">{s.site_id}</p>
                            </div>
                          </td>
                          <td className={`font-mono tabular-nums font-medium ${s.compliant ? "text-slate-800" : "text-red-600"}`}>
                            {s.uptime_pct}%
                          </td>
                          <td className="text-slate-500 font-mono tabular-nums">{s.target_pct}%</td>
                          <td className={`font-mono tabular-nums text-xs ${s.gap >= 0 ? "text-emerald-700" : "text-red-600"}`}>
                            {s.gap >= 0 ? "+" : ""}{s.gap}%
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                              <span className={`status-lamp ${s.compliant ? "bg-emerald-500" : "bg-red-500"}`} />
                              {s.compliant ? "Compliant" : "Breach"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Alerts Tab */}
      {activeTab === "alerts" && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Alert history</h3>
            <span className="text-xs text-slate-500 tabular-nums">{alerts.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Site</th>
                  <th>Type</th>
                  <th>Severity</th>
                  <th>Message</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td className="text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {new Date(a.triggered_at).toLocaleString()}
                    </td>
                    <td className="font-mono text-xs text-slate-700">{a.site_id}</td>
                    <td className="text-xs text-slate-700">{alertLabel(a.type)}</td>
                    <td>
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                        <span className={`status-lamp ${SEVERITY_LAMP[a.severity] || "bg-slate-400"}`} />
                        {a.severity}
                      </span>
                    </td>
                    <td className="text-xs text-slate-500 max-w-xs truncate">{tidyMessage(a.message)}</td>
                    <td>
                      {a.resolved_at ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                          <span className="status-lamp bg-emerald-500" />Resolved
                        </span>
                      ) : a.acknowledged ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                          <span className="status-lamp bg-slate-400" />Acknowledged
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                          <span className="status-lamp bg-red-500" />Active
                        </span>
                      )}
                    </td>
                    <td>
                      {!a.acknowledged && !a.resolved_at && (
                        <button onClick={() => acknowledgeAlert(a.id)} className="text-xs text-slate-500 hover:text-slate-900 hover:underline underline-offset-4">
                          Acknowledge
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Predictive Tab */}
      {activeTab === "predictive" && (
        <div className="space-y-3">
          {predictive.length === 0 ? (
            <div className="card p-12 text-center text-sm text-slate-500 flex flex-col items-center justify-center">
              <svg className="w-8 h-8 text-slate-400 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              All generators within safe service thresholds
            </div>
          ) : (
            predictive.map((p) => (
              <div key={p.site_id} className="card p-4 flex items-start gap-4">
                <div className={`p-2 rounded-lg flex-shrink-0 ${p.urgent ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600"}`}>
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <h3 className="text-sm font-medium text-slate-900">{p.site_name} · <span className="font-mono text-xs text-slate-500">{p.site_id}</span></h3>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                      <span className={`status-lamp ${p.urgent ? "bg-red-500" : "bg-amber-500"}`} />
                      {p.urgent ? "Urgent" : "Service due"}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    Generator runtime <span className="font-mono tabular-nums font-medium text-slate-800">{p.generator_runtime_h}h</span>
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
