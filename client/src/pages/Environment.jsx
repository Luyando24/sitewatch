import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import { tidyMessage } from "../lib/labels";
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";

const SITES = ["LSK-001", "LSK-002", "LSK-003", "LSK-004", "LSK-005"];

function SensorStatus({ label, value, active, icon }) {
  return (
    <div className="card p-4 flex items-center gap-3">
      <div className="w-8 h-8 rounded-md flex items-center justify-center text-slate-500 bg-slate-100">
        {icon}
      </div>
      <div>
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className={`text-sm font-medium tabular-nums ${active ? "text-amber-700" : "text-slate-700"}`}>{value}</p>
      </div>
    </div>
  );
}

export default function Environment() {
  const [selectedSite, setSelectedSite] = useState("LSK-001");
  const [tempData, setTempData] = useState([]);
  const [humData, setHumData] = useState([]);
  const [liveMetrics, setLiveMetrics] = useState({});
  const [envAlerts, setEnvAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const { on } = useSocket();

  const load = async () => {
    setLoading(true);
    try {
      const [tempR, humR, latest, alerts] = await Promise.all([
        api.getReadings({ site_id: selectedSite, category: "environment", metric: "temperature", limit: 50 }),
        api.getReadings({ site_id: selectedSite, category: "environment", metric: "humidity", limit: 50 }),
        api.getLatest(selectedSite),
        api.getAlerts({ type: "high_temperature", limit: 10 }),
      ]);

      setTempData([...tempR].reverse().map((r) => ({
        time: new Date(r.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        temp: +r.value.toFixed(1),
      })));
      setHumData([...humR].reverse().map((r) => ({
        time: new Date(r.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        hum: +r.value.toFixed(0),
      })));

      const lm = {};
      latest.forEach((r) => { lm[`${r.category}:${r.metric}`] = r.value; });
      setLiveMetrics(lm);
      setEnvAlerts(alerts);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    on("reading", ({ siteId, category, metric, value }) => {
      if (siteId !== selectedSite) return;
      setLiveMetrics((prev) => ({ ...prev, [`${category}:${metric}`]: value }));
      if (category === "environment" && metric === "temperature") {
        const time = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
        setTempData((prev) => [...prev.slice(-49), { time, temp: +value.toFixed(1) }]);
      }
      if (category === "environment" && metric === "humidity") {
        const time = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
        setHumData((prev) => [...prev.slice(-49), { time, hum: +value.toFixed(0) }]);
      }
    });
  }, [selectedSite]);

  const temp = liveMetrics["environment:temperature"] || 0;
  const hum = liveMetrics["environment:humidity"] || 0;
  const smoke = liveMetrics["environment:smoke"] || 0;
  const doorOpen = !!liveMetrics["environment:door_open"];
  const motion = !!liveMetrics["environment:motion"];
  const fault = !!liveMetrics["environment:equipment_fault"];

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Environment</h1>
          <p className="page-sub">Temperature, humidity, smoke, door and motion sensors</p>
        </div>
        <select
          value={selectedSite}
          onChange={(e) => setSelectedSite(e.target.value)}
          className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500 self-start sm:self-auto"
        >
          {SITES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* Live sensor tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">Temperature</p>
          <p className={`text-2xl font-medium mt-1 tabular-nums ${temp > 45 ? "text-red-600" : temp > 38 ? "text-amber-600" : "text-slate-900"}`}>
            {temp.toFixed(1)}<span className="text-sm font-normal text-slate-500">°C</span>
          </p>
          {temp > 38 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mt-1.5">
              <span className={`status-lamp ${temp > 45 ? "bg-red-500" : "bg-amber-500"}`} />
              {temp > 45 ? "Critical" : "High"}
            </span>
          )}
        </div>

        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">Humidity</p>
          <p className="text-2xl font-medium mt-1 text-slate-900 tabular-nums">
            {hum.toFixed(0)}<span className="text-sm font-normal text-slate-500">%</span>
          </p>
        </div>

        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">Smoke</p>
          <p className={`text-2xl font-medium mt-1 tabular-nums ${smoke > 40 ? "text-red-600" : "text-slate-900"}`}>
            {smoke.toFixed(0)}<span className="text-sm font-normal text-slate-500"> ppm</span>
          </p>
          {smoke > 40 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mt-1.5">
              <span className="status-lamp bg-red-500" />
              Fire alert
            </span>
          )}
        </div>

        <SensorStatus 
          label="Door sensor" 
          value={doorOpen ? "Open" : "Closed"} 
          active={doorOpen} 
          icon={
            <svg className="w-4 h-4 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5" />
            </svg>
          } 
        />
        <SensorStatus 
          label="Motion sensor" 
          value={motion ? "Detected" : "Clear"} 
          active={motion} 
          icon={
            <svg className="w-4 h-4 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          } 
        />
      </div>

      {/* Equipment fault banner */}
      {fault && (
        <div className="card p-4 flex items-center gap-3">
          <span className="status-lamp bg-amber-500" />
          <div>
            <p className="text-sm font-medium text-slate-900">Equipment fault reported</p>
            <p className="text-xs text-slate-500 mt-0.5">Site {selectedSite} is reporting a fault condition. Inspection recommended.</p>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Temperature</h3>
            <span className="text-xs text-slate-500 flex items-center gap-1.5"><span className="live-dot" /> Live</span>
          </div>
          <div className="card-body">
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={tempData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="time" tick={{ fontSize: 9, fill: "#94a3b8" }} />
                <YAxis domain={["auto", "auto"]} tick={{ fontSize: 9, fill: "#94a3b8" }} unit="°" />
                <Tooltip formatter={(v) => [`${v}°C`, "Temperature"]} />
                <ReferenceLine y={45} stroke="#ef4444" strokeDasharray="4 4" label={{ value: "Critical 45°C", fill: "#b91c1c", fontSize: 9 }} />
                <Area type="monotone" dataKey="temp" stroke="#b45309" fill="#fef3c7" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Humidity</h3>
            <span className="text-xs text-slate-500 flex items-center gap-1.5"><span className="live-dot" /> Live</span>
          </div>
          <div className="card-body">
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={humData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="time" tick={{ fontSize: 9, fill: "#94a3b8" }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 9, fill: "#94a3b8" }} unit="%" />
                <Tooltip formatter={(v) => [`${v}%`, "Humidity"]} />
                <Area type="monotone" dataKey="hum" stroke="#475569" fill="#e2e8f0" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Environmental alert feed */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Environmental alerts</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {envAlerts.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">No environmental alerts</div>
          ) : (
            envAlerts.map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-start gap-3">
                <span className={`status-lamp mt-1.5 ${a.severity === "critical" ? "bg-red-500" : a.severity === "high" ? "bg-orange-500" : "bg-amber-500"}`} />
                <div className="flex-1">
                  <p className="text-xs font-medium text-slate-900 font-mono">{a.site_id}</p>
                  <p className="text-xs text-slate-500">{tidyMessage(a.message)}</p>
                </div>
                <span className="text-xs text-slate-500 flex-shrink-0 tabular-nums">{new Date(a.triggered_at).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
