import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../hooks/useSocket";
import AnimatedNumber from "../hooks/useAnimatedNumber";
import { useOverviewQuery, usePredictiveQuery, qk } from "../hooks/queries";
import { alertLabel, tidyMessage } from "../lib/labels";
import { assessFlood, FLOOD_META } from "../lib/flood";
import { PieChart, Pie, Cell } from "recharts";

const SEVERITY_COLOR = { critical: "#ef4444", high: "#f97316", medium: "#eab308", low: "#3b82f6" };
const PRIORITY_LAMP = { critical: "bg-red-500", high: "bg-orange-500", medium: "bg-amber-500", low: "bg-slate-400" };
const STATUS_COLORS = ["#10b981", "#f59e0b", "#ef4444"];
const LEVEL_RANK = { normal: 0, watch: 1, warning: 2, critical: 3 };

function effectiveLevel(row) {
  return (LEVEL_RANK[row.predicted_level] || 0) > (LEVEL_RANK[row.level] || 0)
    ? row.predicted_level
    : row.level;
}

function KPICard({ label, value, sub, tone }) {
  return (
    <div className="card p-5">
      <p className="kpi-label">{label}</p>
      <p className={`kpi-value ${tone === "danger" ? "text-red-600" : ""}`}>{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-1 tabular-nums">{sub}</p>}
    </div>
  );
}

export default function Dashboard() {
  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useOverviewQuery();
  const { data: predictive = [] } = usePredictiveQuery();
  const queryClient = useQueryClient();
  const { on, connected } = useSocket();
  const { can, hasModule } = useAuth();

  const exec = data?.executive;
  const sites = data?.sites || [];
  const alerts = data?.alerts || [];
  const floodRisk = data?.flood_risk || [];

  useEffect(() => {
    const refreshFleet = () => {
      queryClient.invalidateQueries({ queryKey: qk.overview });
      queryClient.invalidateQueries({ queryKey: qk.sites });
    };

    on("alert", refreshFleet);
    on("site_status", refreshFleet);
    on("reading", ({ siteId, category, metric, value }) => {
      if (category !== "environment" || (metric !== "rainfall" && metric !== "water_level")) return;
      queryClient.setQueryData(qk.overview, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          flood_risk: prev.flood_risk
            .map((f) => {
              if (f.site_id !== siteId) return f;
              const next = { ...f, [metric]: value };
              const current = assessFlood({ waterLevel: next.water_level, rainfall: next.rainfall });
              const predicted = assessFlood({
                waterLevel: next.water_level,
                rainfall: Math.max(Number(next.rainfall) || 0, Number(next.forecast_rate_mm_h) || 0),
              });
              return {
                ...next,
                ...current,
                predicted_level: predicted.level,
                predicted_score: predicted.score,
              };
            })
            .sort(
              (a, b) =>
                Math.max(b.score, b.predicted_score) - Math.max(a.score, a.predicted_score) ||
                a.site_id.localeCompare(b.site_id)
            ),
        };
      });
    });
  }, []);

  // A dropped socket can miss any number of events; resync the whole payload
  // as soon as the connection is back instead of waiting for the interval.
  useEffect(() => {
    if (!connected) return;
    queryClient.invalidateQueries({ queryKey: qk.overview });
    queryClient.invalidateQueries({ queryKey: qk.sites });
  }, [connected, queryClient]);

  const acknowledgeAlert = async (id) => {
    await api.acknowledgeAlert(id);
    queryClient.setQueryData(qk.overview, (prev) =>
      prev ? { ...prev, alerts: prev.alerts.filter((a) => a.id !== id) } : prev
    );
    queryClient.invalidateQueries({ queryKey: qk.overview });
    queryClient.invalidateQueries({ queryKey: qk.sites });
  };

  if (isLoading) return <div className="p-8 text-sm text-slate-600">Loading dashboard...</div>;

  // No payload at all means the request failed: showing zeros would read as a
  // real, empty fleet, so say what happened and offer a retry instead.
  if (!data) {
    return (
      <div className="p-4 sm:p-6">
        <h1 className="page-title">Executive overview</h1>
        <div className="card p-6 mt-5 max-w-lg">
          <p className="text-sm text-slate-900 font-medium">Dashboard data could not be loaded</p>
          <p className="text-xs text-slate-500 mt-1">{error?.message || "The API did not respond"}</p>
          <button onClick={() => refetch()} className="btn-primary text-xs mt-4">
            Retry
          </button>
        </div>
      </div>
    );
  }

  const updated = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : null;
  const total = exec?.total_sites || 0;
  const up = exec?.sites_up || 0;
  const degraded = exec?.sites_degraded || 0;
  const down = exec?.sites_down || 0;
  const critical = exec?.critical_alerts || 0;
  const floodAtRisk = floodRisk.filter((f) => effectiveLevel(f) !== "normal").length;

  const statusData = [
    { name: "Up", value: up },
    { name: "Degraded", value: degraded },
    { name: "Down", value: down },
  ];

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Executive overview</h1>
          <p className="page-sub">Power, fuel, security and tenancy across every site</p>
          {updated && <p className="text-[11px] text-slate-400 mt-1 tabular-nums">Updated {updated}</p>}
          {isError && (
            <p className="text-[11px] text-amber-600 mt-1">Could not refresh — showing the last data received</p>
          )}
        </div>
        {hasModule("reports") && (
          <Link to="/dashboard/reports" className="btn-secondary text-xs flex items-center self-start sm:self-auto">
            <svg className="w-4 h-4 mr-1 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
            Full report
          </Link>
        )}
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          label="Total sites"
          value={total}
          sub={`${up} online · ${degraded} degraded`}
        />
        <KPICard
          label="Sites fully up"
          value={`${exec?.overall_uptime_pct || 0}%`}
          sub={`${up} of ${total} sites`}
        />
        <KPICard
          label="Active alerts"
          value={<AnimatedNumber value={exec?.active_alerts || 0} />}
          tone={critical > 0 ? "danger" : undefined}
          sub={`${critical} critical`}
        />
        {can("viewRevenue") && (
          <KPICard
            label="Monthly revenue"
            value={`ZMW ${((exec?.monthly_revenue || 0) / 1000).toFixed(0)}K`}
            sub={`${exec?.total_tenants || 0} tenants`}
          />
        )}
      </div>

      {/* Fleet ring + sites table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Fleet status</h3>
            <span className="text-xs text-slate-500 tabular-nums">{total} sites</span>
          </div>
          <div className="card-body">
            <div className="relative w-[176px] h-[176px] mx-auto">
              <PieChart width={176} height={176}>
                <Pie data={statusData} cx={88} cy={88} innerRadius={58} outerRadius={80} dataKey="value" paddingAngle={2} stroke="none">
                  {statusData.map((_, i) => (
                    <Cell key={i} fill={STATUS_COLORS[i]} />
                  ))}
                </Pie>
              </PieChart>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-medium text-slate-900 tabular-nums">
                  {up}<span className="text-sm text-slate-400">/{total}</span>
                </span>
                <span className="text-[11px] text-slate-500">sites up</span>
              </div>
            </div>
            <div className="mt-3 divide-y divide-slate-100">
              {statusData.map((d, i) => (
                <div key={d.name} className="flex items-center gap-2 py-1.5 text-xs">
                  <span className="status-lamp" style={{ backgroundColor: STATUS_COLORS[i] }} />
                  <span className="text-slate-600">{d.name}</span>
                  <span className="ml-auto font-mono tabular-nums text-slate-500">{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card lg:col-span-2">
          <div className="card-header">
            <h3 className="card-title">Sites</h3>
            <Link to="/dashboard/sites" className="text-xs text-slate-500 hover:text-slate-900">View all</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Status</th>
                  <th>Alerts</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link to={`/dashboard/sites/${s.id}`} className="text-slate-900 font-medium hover:underline underline-offset-4">
                        {s.name}
                      </Link>
                      <span className="text-xs text-slate-400 ml-1.5 font-mono">{s.id}</span>
                    </td>
                    <td>
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 capitalize">
                        <span className={`status-lamp ${s.status === "up" ? "bg-emerald-500" : s.status === "down" ? "bg-red-500" : "bg-amber-500"}`} />
                        {s.status}
                      </span>
                    </td>
                    <td>
                      {s.active_alerts > 0 ? (
                        <span className="text-xs text-slate-500">
                          <span className="font-mono tabular-nums text-slate-700">{s.active_alerts}</span> active
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Flood risk */}
      {hasModule("environment") && (
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Flood risk</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {floodRisk.length === 0
                ? "Water level and rainfall"
                : floodAtRisk === 0
                  ? "All sites within flood limits"
                  : `${floodAtRisk} of ${floodRisk.length} sites at flood risk`}
            </p>
          </div>
          <Link to="/dashboard/environment" className="text-xs text-slate-500 hover:text-slate-900">
            Environment
          </Link>
        </div>
        {floodRisk.length > 0 && (
          <div className="divide-y divide-slate-100">
            {floodRisk.map((f) => {
              const level = effectiveLevel(f);
              const meta = FLOOD_META[level];
              return (
                <div key={f.site_id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className={`status-lamp ${meta.lamp}`} />
                  <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-xs font-medium text-slate-900">{f.site_id}</span>
                    <span className="text-xs text-slate-400 truncate">{f.name}</span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {" · water "}
                      {f.water_level == null ? "—" : (
                        <>
                          <AnimatedNumber value={f.water_level} format={(n) => n.toFixed(1)} /> cm
                        </>
                      )}
                      {" · rain "}
                      {f.rainfall == null ? "—" : (
                        <>
                          <AnimatedNumber value={f.rainfall} format={(n) => n.toFixed(1)} /> mm/h
                        </>
                      )}
                      {f.weather ? ` · 6h ${f.weather.rain_next_6h_mm.toFixed(1)} mm` : ""}
                    </span>
                  </div>
                  <span className={`text-xs font-medium ${meta.text}`}>
                    {meta.label}
                    {level !== f.level ? " (forecast)" : ""}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Alerts + predictive */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card lg:col-span-2">
          <div className="card-header">
            <h3 className="card-title">Active alerts</h3>
            {hasModule("reports") && (
              <Link to="/dashboard/reports" className="text-xs text-slate-500 hover:text-slate-900">All alerts</Link>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {alerts.length === 0 && (
              <div className="px-5 py-8 text-center text-sm text-slate-500">No active alerts</div>
            )}
            {alerts.slice(0, 5).map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-center gap-3">
                <span className="status-lamp" style={{ backgroundColor: SEVERITY_COLOR[a.severity] }} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-slate-900">
                    {a.site_id} · {alertLabel(a.type)}
                  </p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{tidyMessage(a.message)}</p>
                </div>
                {can("acknowledgeAlerts") && (
                  <button onClick={() => acknowledgeAlert(a.id)} className="text-xs text-slate-500 hover:text-slate-900 flex-shrink-0">
                    Ack
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Predictive maintenance</h3>
            <span className="text-xs text-slate-500">Service flags</span>
          </div>
          <div className="divide-y divide-slate-100">
            {predictive.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">No service flags</div>
            ) : (
              predictive.map((p) => (
                <div key={p.site_id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-xs font-medium text-slate-900">{p.site_name}</span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                      <span
                        className={`status-lamp ${
                          p.priority ? PRIORITY_LAMP[p.priority] : p.urgent ? "bg-red-500" : "bg-amber-500"
                        }`}
                      />
                      {p.priority ? `${p.priority} priority` : p.urgent ? "Urgent" : "Service due"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{p.headline || p.message}</p>
                  {p.projections?.generator_due_in_h !== null &&
                    p.projections?.generator_due_in_h !== undefined && (
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {p.projections.generator_due_in_h === 0
                          ? "Generator service overdue"
                          : `Generator service due in ${p.projections.generator_due_in_h} h`}
                      </p>
                    )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
