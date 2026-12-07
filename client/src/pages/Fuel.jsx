import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import useScopedSites from "../hooks/useScopedSites";
import AnimatedNumber from "../hooks/useAnimatedNumber";
import { tidyMessage } from "../lib/labels";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine,
} from "recharts";

function FuelGaugeCircle({ level, siteId }) {
  const pct = Math.min(100, Math.max(0, level || 0));
  const color = pct < 10 ? "#ef4444" : pct < 20 ? "#f97316" : pct < 40 ? "#eab308" : "#475569";
  const circumference = 2 * Math.PI * 36;
  const strokeDash = (pct / 100) * circumference;

  return (
    <div className="card p-4 text-center">
      <p className="text-xs font-medium text-slate-500 mb-3 font-mono">{siteId}</p>
      <div className="relative w-20 h-20 mx-auto">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r="36" fill="none" stroke="#f1f5f9" strokeWidth="12" />
          <circle
            cx="50" cy="50" r="36" fill="none"
            stroke={color} strokeWidth="12"
            strokeDasharray={`${strokeDash} ${circumference}`}
            strokeLinecap="round"
            style={{ transition: "stroke-dasharray 0.5s ease" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-medium text-slate-900 tabular-nums"><AnimatedNumber value={pct} format={(n) => `${n.toFixed(0)}%`} /></span>
        </div>
      </div>
      <p className="text-xs text-slate-500 mt-2">Diesel</p>
      {pct < 20 && (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mt-1.5">
          <span className={`status-lamp ${pct < 10 ? "bg-red-500" : "bg-orange-500"}`} />
          {pct < 10 ? "Critical" : "Low"}
        </span>
      )}
    </div>
  );
}

export default function Fuel() {
  const [selectedSite, setSelectedSite] = useState("");
  const [readings, setReadings] = useState([]);
  const [fuelLevels, setFuelLevels] = useState({});
  const [genRuntime, setGenRuntime] = useState({});
  const [theftAlerts, setTheftAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const { on } = useSocket();
  const { siteIds, siteOptions, loaded } = useScopedSites();
  const siteIdsKey = siteIds.join(",");

  useEffect(() => {
    if (siteIds.length && !siteIds.includes(selectedSite)) setSelectedSite(siteIds[0]);
  }, [siteIdsKey]);

  const load = async () => {
    setLoading(true);
    try {
      // Load fuel readings for chart
      const r = await api.getReadings({ site_id: selectedSite, category: "fuel", metric: "diesel_level", limit: 60 });
      setReadings([...r].reverse().map((d) => ({
        time: new Date(d.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        level: +d.value.toFixed(1),
      })));

      // Load fuel theft alerts
      const ta = await api.getAlerts({ type: "fuel_theft", limit: 10 });
      setTheftAlerts(ta);

      // Latest fuel data per site
      const levels = {};
      const runtimes = {};
      await Promise.all(
        siteIds.map(async (sid) => {
          try {
            const latest = await api.getLatest(sid);
            const lvl = latest.find((r) => r.metric === "diesel_level");
            const rt = latest.find((r) => r.metric === "generator_runtime");
            if (lvl) levels[sid] = lvl.value;
            if (rt) runtimes[sid] = rt.value;
          } catch {}
        })
      );
      setFuelLevels(levels);
      setGenRuntime(runtimes);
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
    on("reading", ({ siteId, category, metric, value }) => {
      if (category === "fuel" && metric === "diesel_level") {
        setFuelLevels((prev) => ({ ...prev, [siteId]: value }));
        if (siteId === selectedSite) {
          setReadings((prev) => {
            const time = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
            return [...prev.slice(-59), { time, level: value }];
          });
        }
      }
      if (category === "fuel" && metric === "generator_runtime") {
        setGenRuntime((prev) => ({ ...prev, [siteId]: value }));
      }
    });
  }, [selectedSite]);

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Fuel and generators</h1>
          <p className="page-sub">Diesel levels, runtime and theft anomalies by site</p>
        </div>
      </div>

      {/* Fuel gauges grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        {siteIds.length === 0 ? (
          <p className="col-span-full card p-4 text-sm text-slate-500">
            {loaded ? "No towers in your organization yet." : "Loading towers..."}
          </p>
        ) : siteIds.map((sid) => (
          <FuelGaugeCircle key={sid} siteId={sid} level={fuelLevels[sid]} />
        ))}
      </div>

      {/* Generator runtime table */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Generator runtime</h3>
          <span className="text-xs text-slate-500">Hours since last service</span>
        </div>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Site</th>
                <th>Runtime (h)</th>
                <th>Status</th>
                <th>Diesel level</th>
              </tr>
            </thead>
            <tbody>
              {siteIds.map((sid) => {
                const rt = genRuntime[sid] || 0;
                const fuel = fuelLevels[sid] || 0;
                const urgent = rt > 350;
                const warn = rt > 200;
                return (
                  <tr key={sid}>
                    <td className="font-medium text-slate-900 font-mono">{sid}</td>
                    <td className={`font-mono tabular-nums font-medium ${urgent ? "text-red-600" : warn ? "text-amber-600" : "text-slate-700"}`}>
                      <AnimatedNumber value={rt} format={(n) => `${n.toFixed(1)}h`} />
                    </td>
                    <td>
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                        <span className={`status-lamp ${urgent ? "bg-red-500" : warn ? "bg-amber-500" : "bg-emerald-500"}`} />
                        {urgent ? "Overdue" : warn ? "Service soon" : "Normal"}
                      </span>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-slate-100 rounded-sm h-1.5 w-20">
                          <div
                            className={`h-1.5 rounded-sm ${fuel < 10 ? "bg-red-500" : fuel < 20 ? "bg-orange-400" : "bg-slate-500"}`}
                            style={{ width: `${Math.min(100, fuel)}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-600"><AnimatedNumber value={fuel} format={(n) => `${n.toFixed(0)}%`} /></span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fuel consumption chart */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Diesel level over time</h3>
          </div>
          <select
            value={selectedSite}
            onChange={(e) => setSelectedSite(e.target.value)}
            disabled={siteIds.length === 0}
            className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500"
          >
            {siteOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
        <div className="card-body">
          {loading ? (
            <div className="text-sm text-slate-500 py-10 text-center">Loading...</div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={readings}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#94a3b8" }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} unit="%" />
                <Tooltip formatter={(v) => [`${v}%`, "Diesel level"]} />
                <ReferenceLine y={20} stroke="#f97316" strokeDasharray="4 4" label={{ value: "Low 20%", fill: "#c2410c", fontSize: 10 }} />
                <ReferenceLine y={10} stroke="#ef4444" strokeDasharray="4 4" label={{ value: "Critical 10%", fill: "#b91c1c", fontSize: 10 }} />
                <Area type="monotone" dataKey="level" stroke="#334155" fill="#e2e8f0" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Theft anomaly log */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Theft anomaly log</h3>
          <span className="text-xs text-slate-500">Rapid drop detection</span>
        </div>
        <div className="divide-y divide-slate-100">
          {theftAlerts.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">No theft anomalies detected</div>
          ) : (
            theftAlerts.map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-start gap-3">
                <span className="status-lamp bg-red-500 mt-1.5" />
                <div className="flex-1">
                  <p className="text-xs font-medium text-slate-900 font-mono">{a.site_id}</p>
                  <p className="text-xs text-slate-500">{tidyMessage(a.message)}</p>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">{new Date(a.triggered_at).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
