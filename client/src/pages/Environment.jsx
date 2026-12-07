import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSocket } from "../hooks/useSocket";
import useScopedSites from "../hooks/useScopedSites";
import { useEnvironmentQuery, qk } from "../hooks/queries";
import AnimatedNumber from "../hooks/useAnimatedNumber";
import { tidyMessage } from "../lib/labels";
import { assessFlood, floodTrend, FLOOD_META, FLOOD_IMPACT } from "../lib/flood";
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";

const ENV_ALERT_TYPES = new Set([
  "high_temperature",
  "fire_smoke",
  "equipment_fault",
  "flooding",
  "flood_watch",
  "weather_alert",
]);

const TREND_LABEL = { rising: "Rising", falling: "Falling", steady: "Steady" };

function toChartRows(rows, field, digits) {
  return [...(rows || [])].reverse().map((r) => ({
    time: new Date(r.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
    [field]: +Number(r.value).toFixed(digits),
  }));
}

function nowLabel() {
  return new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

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
  const [selectedSite, setSelectedSite] = useState("");
  const [tempData, setTempData] = useState([]);
  const [humData, setHumData] = useState([]);
  const [waterData, setWaterData] = useState([]);
  const [liveMetrics, setLiveMetrics] = useState({});
  const { on } = useSocket();
  const { siteIds, siteOptions } = useScopedSites();
  const queryClient = useQueryClient();
  const siteIdsKey = siteIds.join(",");

  const { data } = useEnvironmentQuery(selectedSite);

  useEffect(() => {
    if (siteIds.length && !siteIds.includes(selectedSite)) setSelectedSite(siteIds[0]);
  }, [siteIdsKey]);

  // Seed tiles and charts from the cached/aggregate payload. A cached payload
  // paints immediately on mount; the query then refreshes it in the background.
  useEffect(() => {
    if (!data) return;
    setTempData(toChartRows(data.readings?.temperature, "temp", 1));
    setHumData(toChartRows(data.readings?.humidity, "hum", 0));
    setWaterData(toChartRows(data.readings?.water_level, "water", 1));

    const lm = {};
    (data.latest || []).forEach((r) => { lm[`${r.category}:${r.metric}`] = r.value; });
    setLiveMetrics(lm);
  }, [data]);

  useEffect(() => {
    if (!selectedSite) return;

    on("reading", ({ siteId, category, metric, value, unit, timestamp }) => {
      if (siteId !== selectedSite) return;
      setLiveMetrics((prev) => ({ ...prev, [`${category}:${metric}`]: value }));

      if (category === "environment" && metric === "temperature") {
        setTempData((prev) => [...prev.slice(-49), { time: nowLabel(), temp: +value.toFixed(1) }]);
      }
      if (category === "environment" && metric === "humidity") {
        setHumData((prev) => [...prev.slice(-49), { time: nowLabel(), hum: +value.toFixed(0) }]);
      }
      if (category === "environment" && metric === "water_level") {
        setWaterData((prev) => [...prev.slice(-49), { time: nowLabel(), water: +value.toFixed(1) }]);
      }

      // Keep the cached payload coherent so returning to this tower paints the
      // same reading without a round trip.
      queryClient.setQueryData(qk.environment(siteId), (prev) => {
        if (!prev) return prev;
        const row = { category, metric, value, unit, timestamp };
        const latest = [...(prev.latest || [])];
        const idx = latest.findIndex((r) => r.category === category && r.metric === metric);
        if (idx >= 0) latest[idx] = row;
        else latest.push(row);
        const readings = { ...prev.readings };
        if (readings[metric]) readings[metric] = [row, ...readings[metric]].slice(0, 50);
        return { ...prev, latest, readings };
      });
    });

    on("alert", () => {
      queryClient.invalidateQueries({ queryKey: qk.environment(selectedSite) });
    });
  }, [selectedSite]);

  const envAlerts = (data?.alerts || []).filter((a) => ENV_ALERT_TYPES.has(a.type));
  const floodRow = data?.flood || null;

  const temp = liveMetrics["environment:temperature"] || 0;
  const hum = liveMetrics["environment:humidity"] || 0;
  const smoke = liveMetrics["environment:smoke"] || 0;
  const doorOpen = !!liveMetrics["environment:door_open"];
  const motion = !!liveMetrics["environment:motion"];
  const fault = !!liveMetrics["environment:equipment_fault"];
  const rainfall = liveMetrics["environment:rainfall"] || 0;
  const waterLevel = liveMetrics["environment:water_level"] || 0;
  const flood = assessFlood({ waterLevel, rainfall });
  const floodMeta = FLOOD_META[flood.level];
  const trend = floodTrend(waterData.map((d) => d.water));
  const hasFloodFeed =
    liveMetrics["environment:water_level"] !== undefined || liveMetrics["environment:rainfall"] !== undefined;
  const forecast = floodRow?.weather || null;
  const predicted =
    floodRow?.predicted_level && floodRow.predicted_level !== floodRow.level
      ? floodRow.predicted_level
      : null;

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Environment</h1>
          <p className="page-sub">Temperature, humidity, smoke, rainfall and flood risk</p>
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

      {/* Live sensor tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">Temperature</p>
          <p className={`text-2xl font-medium mt-1 tabular-nums ${temp > 45 ? "text-red-600" : temp > 38 ? "text-amber-600" : "text-slate-900"}`}>
            <AnimatedNumber value={temp} format={(n) => n.toFixed(1)} /><span className="text-sm font-normal text-slate-500">°C</span>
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
            <AnimatedNumber value={hum} format={(n) => n.toFixed(0)} /><span className="text-sm font-normal text-slate-500">%</span>
          </p>
        </div>

        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">Smoke</p>
          <p className={`text-2xl font-medium mt-1 tabular-nums ${smoke > 40 ? "text-red-600" : "text-slate-900"}`}>
            <AnimatedNumber value={smoke} format={(n) => n.toFixed(0)} /><span className="text-sm font-normal text-slate-500"> ppm</span>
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

      {/* Flood risk — water level and rainfall, framed by connectivity impact */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Flood risk</h3>
            <p className="text-xs text-slate-500 mt-0.5">Water level, rainfall and forecast at {selectedSite}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
            <span className={`status-lamp ${floodMeta.lamp}`} />
            <span className={floodMeta.text}>{floodMeta.label}</span>
            <span className="font-mono tabular-nums text-slate-400">{flood.score}/100</span>
          </span>
        </div>
        <div className="card-body grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          <div>
            <p className="text-xs font-medium text-slate-500">Water level</p>
            <p className={`text-2xl font-medium mt-1 tabular-nums ${floodMeta.value}`}>
              <AnimatedNumber value={waterLevel} format={(n) => n.toFixed(1)} />
              <span className="text-sm font-normal text-slate-500"> cm</span>
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">{TREND_LABEL[trend]} over the last readings</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Rainfall</p>
            <p className={`text-2xl font-medium mt-1 tabular-nums ${rainfall >= 20 ? "text-amber-700" : "text-slate-900"}`}>
              <AnimatedNumber value={rainfall} format={(n) => n.toFixed(1)} />
              <span className="text-sm font-normal text-slate-500"> mm/h</span>
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {rainfall >= 40 ? "Torrential" : rainfall >= 20 ? "Heavy" : rainfall >= 5 ? "Moderate" : "Light or none"}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Forecast</p>
            {forecast ? (
              <>
                <p className="text-2xl font-medium mt-1 tabular-nums text-slate-900">
                  {forecast.rain_next_6h_mm.toFixed(1)}
                  <span className="text-sm font-normal text-slate-500"> mm / 6h</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5 capitalize">
                  {forecast.description || forecast.condition}
                  {forecast.thunderstorm ? " · thunderstorms" : ""}
                </p>
                {predicted && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mt-1.5">
                    <span className={`status-lamp ${FLOOD_META[predicted].lamp}`} />
                    Predicted {FLOOD_META[predicted].label.toLowerCase()}
                  </span>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-400 mt-1.5">Weather feed unavailable</p>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Connectivity impact</p>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">{FLOOD_IMPACT[flood.level]}</p>
          </div>
        </div>
        {!hasFloodFeed && (
          <p className="px-5 pb-4 text-xs text-slate-400">No flood sensors are reporting at this site yet.</p>
        )}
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

      {waterData.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Water level around the site</h3>
            <span className="text-xs text-slate-500 flex items-center gap-1.5"><span className="live-dot" /> Live</span>
          </div>
          <div className="card-body">
            <ResponsiveContainer width="100%" height={170}>
              <AreaChart data={waterData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="time" tick={{ fontSize: 9, fill: "#94a3b8" }} />
                <YAxis domain={[0, 60]} tick={{ fontSize: 9, fill: "#94a3b8" }} unit="cm" />
                <Tooltip formatter={(v) => [`${v} cm`, "Water level"]} />
                <ReferenceLine y={30} stroke="#ef4444" strokeDasharray="4 4" label={{ value: "Critical 30 cm", fill: "#b91c1c", fontSize: 9 }} />
                <ReferenceLine y={15} stroke="#f97316" strokeDasharray="4 4" label={{ value: "Warning 15 cm", fill: "#c2410c", fontSize: 9 }} />
                <ReferenceLine y={5} stroke="#eab308" strokeDasharray="4 4" label={{ value: "Watch 5 cm", fill: "#a16207", fontSize: 9 }} />
                <Area type="monotone" dataKey="water" stroke="#475569" fill="#e2e8f0" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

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
