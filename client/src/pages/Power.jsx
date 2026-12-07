import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import useScopedSites from "../hooks/useScopedSites";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell, Legend,
} from "recharts";

const SOURCE_COLORS = { Grid: "#eab308", Solar: "#f97316", Generator: "#475569" };
const SOURCE_LAMP = { Grid: "bg-yellow-500", Solar: "bg-orange-500", Generator: "bg-slate-600" };
const PERIODS = ["daily", "weekly", "monthly", "quarterly", "yearly"];

function PowerSourceBadge({ source }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <span className={`status-lamp ${SOURCE_LAMP[source] || "bg-slate-400"}`} />
      {source}
    </span>
  );
}

export default function Power() {
  const [period, setPeriod] = useState("weekly");
  const [selectedSite, setSelectedSite] = useState("");
  const [utilization, setUtilization] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [liveSources, setLiveSources] = useState({});
  const [loading, setLoading] = useState(true);
  const { on } = useSocket();
  const { siteIds, siteOptions, loaded } = useScopedSites();
  const siteIdsKey = siteIds.join(",");

  useEffect(() => {
    if (siteIds.length && !siteIds.includes(selectedSite)) setSelectedSite(siteIds[0]);
  }, [siteIdsKey]);

  const load = async () => {
    try {
      const [util, tl] = await Promise.all([
        api.getPowerUtilization(selectedSite, period),
        api.getPowerTimeline(selectedSite),
      ]);
      setUtilization(util);
      setTimeline(tl.slice(-20));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Load live power sources for every tower in scope
  const loadLive = async () => {
    const sources = {};
    await Promise.all(
      siteIds.map(async (sid) => {
        try {
          const latest = await api.getLatest(sid);
          const src = latest.find((r) => r.metric === "power_source");
          sources[sid] = src ? ({ 1: "Grid", 2: "Solar", 3: "Generator" }[src.value] || "Unknown") : "Unknown";
        } catch { sources[sid] = "Unknown"; }
      })
    );
    setLiveSources(sources);
  };

  useEffect(() => {
    if (!selectedSite) {
      setLoading(false);
      return;
    }
    load();
    loadLive();
    on("reading", ({ siteId, metric, value }) => {
      if (metric === "power_source") {
        setLiveSources((prev) => ({
          ...prev,
          [siteId]: { 1: "Grid", 2: "Solar", 3: "Generator" }[value] || "Unknown",
        }));
      }
    });
  }, [selectedSite, period]);

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Power monitoring</h1>
          <p className="page-sub">Grid, solar and generator state by site</p>
        </div>
      </div>

      {/* Live sources grid */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Live power sources</h3>
          <span className="text-xs text-slate-500 flex items-center gap-1.5"><span className="live-dot" /> Live</span>
        </div>
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          {siteIds.length === 0 ? (
            <p className="col-span-full text-sm text-slate-500 py-2">
              {loaded ? "No towers in your organization yet." : "Loading towers..."}
            </p>
          ) : siteIds.map((sid) => (
            <div key={sid} className="text-center p-3 rounded-lg bg-slate-50">
              <p className="text-xs font-medium text-slate-500 mb-2 font-mono">{sid}</p>
              <PowerSourceBadge source={liveSources[sid] || "—"} />
            </div>
          ))}
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-gray-600">Site:</label>
          <select
            value={selectedSite}
            onChange={(e) => setSelectedSite(e.target.value)}
            disabled={siteIds.length === 0}
            className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500"
          >
            {siteOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`text-xs px-2.5 py-1 rounded-md font-medium capitalize transition-colors ${period === p ? "bg-[#FFCC00] text-slate-950 font-semibold" : "text-slate-500 hover:bg-slate-100"}`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Utilization pie */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Power utilization · {selectedSite}</h3>
            <span className="text-xs text-slate-500 capitalize">{period}</span>
          </div>
          <div className="card-body flex flex-col items-center">
            {loading ? (
              <div className="text-sm text-slate-500 py-10">Loading...</div>
            ) : (
              <>
                <div className="relative">
                  <PieChart width={200} height={200}>
                    <Pie data={utilization} cx={95} cy={95} innerRadius={62} outerRadius={84} dataKey="count" nameKey="source" stroke="none">
                      {utilization.map((u, i) => (
                        <Cell key={i} fill={SOURCE_COLORS[u.source] || "#94a3b8"} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v, n, p) => [`${p.payload.pct}%`, p.payload.source]} />
                  </PieChart>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-lg font-medium text-slate-900 tabular-nums">
                      {utilization.find((u) => u.source === "Grid")?.pct ?? 0}<span className="text-xs text-slate-400">%</span>
                    </span>
                    <span className="text-[11px] text-slate-500">grid</span>
                  </div>
                </div>
                <div className="flex gap-4 mt-2">
                  {utilization.map((u) => (
                    <div key={u.source} className="flex items-center gap-1.5 text-xs text-slate-600">
                      <span className="status-lamp" style={{ backgroundColor: SOURCE_COLORS[u.source] }} />
                      {u.source}: {u.pct}%
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Power switching timeline */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Switching timeline · {selectedSite}</h3>
          </div>
          <div className="card-body">
            {timeline.length === 0 ? (
              <div className="text-sm text-slate-500 text-center py-8">No switching events found</div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {timeline.map((event, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="status-lamp bg-slate-300 flex-shrink-0" />
                    <div>
                      <div className="flex items-center gap-2">
                        <PowerSourceBadge source={event.source} />
                        <span className="text-xs text-slate-500 tabular-nums">
                          {new Date(event.timestamp).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Utilization bar chart across sites */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Power source mix · {selectedSite} ({period})</h3>
        </div>
        <div className="card-body">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={utilization} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" unit="%" tick={{ fontSize: 10, fill: "#94a3b8" }} />
              <YAxis dataKey="source" type="category" tick={{ fontSize: 11, fill: "#64748b" }} width={70} />
              <Tooltip formatter={(v, n, p) => [`${p.payload.pct}%`, "Utilization"]} />
              <Bar dataKey="pct" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {utilization.map((u, i) => (
                  <Cell key={i} fill={SOURCE_COLORS[u.source] || "#94a3b8"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
