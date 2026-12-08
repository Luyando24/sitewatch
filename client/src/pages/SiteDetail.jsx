import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import { alertLabel, tidyMessage } from "../lib/labels";
import SiteFormModal from "../components/SiteFormModal";
import SiteDevicesCard from "../components/SiteDevicesCard";
import { useAuth } from "../context/AuthContext";
import AnimatedNumber, { useAnimatedNumber } from "../hooks/useAnimatedNumber";
import { POWER_SOURCES, SENSORS, configFromSite } from "../lib/towerConfig";
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend
} from "recharts";

const SOURCE_LABEL = { 1: "Grid", 2: "Solar", 3: "Generator" };
const SOURCE_COLOR = { Grid: "#3b82f6", Solar: "#f59e0b", Generator: "#8b5cf6" };

function MetricTile({ label, value, unit, status, format }) {
  const numeric = typeof value === "number" && Number.isFinite(value);
  return (
    <div className="card p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`text-xl font-medium mt-1 tabular-nums ${status === "warn" ? "text-amber-600" : status === "danger" ? "text-red-600" : "text-slate-900"}`}>
        {numeric ? (
          <AnimatedNumber value={value} format={format || ((n) => n.toFixed(1))} />
        ) : (
          value !== undefined && value !== null ? value : "—"
        )}
        <span className="text-sm font-normal text-slate-500 ml-1">{unit}</span>
      </p>
    </div>
  );
}

function FuelGauge({ level }) {
  const display = useAnimatedNumber(level || 0);
  const pct = Math.min(100, Math.max(0, display));
  const actual = level || 0;
  const color = actual < 10 ? "#ef4444" : actual < 20 ? "#f97316" : "#475569";
  return (
    <div className="card p-4">
      <p className="text-xs font-medium text-slate-500 mb-3">Diesel level</p>
      <div className="relative w-24 h-24 mx-auto">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r="40" fill="none" stroke="#f1f5f9" strokeWidth="10" />
          <circle
            cx="50" cy="50" r="40" fill="none"
            stroke={color} strokeWidth="10"
            strokeDasharray={`${2 * Math.PI * 40 * pct / 100} ${2 * Math.PI * 40}`}
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-medium text-slate-900 tabular-nums">{pct.toFixed(0)}%</span>
        </div>
      </div>
    </div>
  );
}

export default function SiteDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, can, hasModule } = useAuth();
  const [site, setSite] = useState(null);
  const [tempSeries, setTempSeries] = useState([]);
  const [uptime, setUptime] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [live, setLive] = useState({});
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [config, setConfig] = useState(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [tab, setTab] = useState("overview");
  const { on } = useSocket();

  const loadSite = async () => {
    try {
      const [s, r, u, a] = await Promise.all([
        api.getSite(id),
        api.getReadings({ site_id: id, limit: 200 }),
        api.getSiteUptime(id, 7),
        api.getAlerts({ site_id: id, active: true }),
      ]);
      setSite(s);
      setConfig(configFromSite(s));
      setUptime(u);
      setAlerts(a);

      // Build live snapshot from latest readings, plus the temperature spark
      // history the chart grows in real time.
      const snapshot = {};
      r.forEach((row) => {
        const k = `${row.category}:${row.metric}`;
        if (!snapshot[k]) snapshot[k] = row.value;
      });
      setLive(snapshot);
      setTempSeries(
        r.filter((row) => row.category === "environment" && row.metric === "temperature")
          .slice(0, 30)
          .reverse()
          .map((row) => ({
            time: new Date(row.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
            temp: row.value,
          }))
      );
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSite();
    on("reading", ({ siteId, category, metric, value, timestamp }) => {
      if (siteId !== id) return;
      setLive((prev) => ({ ...prev, [`${category}:${metric}`]: value }));
      if (category === "environment" && metric === "temperature") {
        setTempSeries((prev) => [
          ...prev.slice(-29),
          {
            time: new Date(timestamp || Date.now()).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
            temp: +Number(value).toFixed(1),
          },
        ]);
      }
    });
  }, [id]);

  const togglePowerSource = (key) => {
    setConfigNotice(null);
    setConfig((prev) => {
      if (!prev) return prev;
      const selected = prev.power_sources.includes(key);
      if (selected && prev.power_sources.length === 1) return prev;
      return {
        ...prev,
        power_sources: selected
          ? prev.power_sources.filter((k) => k !== key)
          : [...prev.power_sources, key],
      };
    });
  };

  const toggleSensor = (key) => {
    setConfigNotice(null);
    setConfig((prev) => {
      if (!prev) return prev;
      const selected = prev.sensors.includes(key);
      return {
        ...prev,
        sensors: selected ? prev.sensors.filter((k) => k !== key) : [...prev.sensors, key],
      };
    });
  };

  const saveConfig = async () => {
    if (!config) return;
    setSavingConfig(true);
    setConfigNotice(null);
    try {
      const saved = await api.updateSite(site.id, { config });
      setSite(saved);
      setConfig(configFromSite(saved));
      setConfigNotice({ text: "Configuration saved", error: false });
    } catch (err) {
      setConfigNotice({ text: err.message || "Could not save configuration", error: true });
    } finally {
      setSavingConfig(false);
    }
  };

  const deleteTower = async () => {
    const ok = window.confirm(
      `Delete ${site.name} (${site.id})?\n\nIts readings, alerts, tenancies and device credentials are deleted with it. This cannot be undone.`
    );
    if (!ok) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteSite(site.id);
      navigate("/dashboard/sites");
    } catch (err) {
      setDeleteError(err.message || "Could not delete tower");
      setDeleting(false);
    }
  };

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading site...</div>;
  if (!site) return <div className="p-8 text-sm text-red-400">Site not found</div>;

  const powerSource = live["power:power_source"];
  const powerLabel = SOURCE_LABEL[powerSource] || "Unknown";
  const isPlatformManager = user?.role === "admin" || user?.role === "super_admin";
  const canManageDevices =
    can("manageDevices") &&
    (isPlatformManager ||
      (Boolean(user?.orgId) && user.orgId === site.owner_org_id));
  const isPlatformOwner = user?.role === "super_admin";
  const canEditTower = can("manageSites");

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      {/* Breadcrumb + header */}
      <div>
        <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
          <Link to="/dashboard/sites" className="hover:text-slate-900">Sites</Link>
          <span>/</span>
          <span className="text-slate-700">{site.name}</span>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="page-title">{site.name}</h1>
            <p className="page-sub font-mono">{site.id} · {site.latitude?.toFixed(4)}, {site.longitude?.toFixed(4)}</p>
            {site.address && <p className="text-xs text-slate-500 mt-1">{site.address}</p>}
          </div>
          <div className="flex items-center gap-4 self-start sm:self-auto">
            {canEditTower && (
              <button onClick={() => setEditing(true)} className="btn-secondary text-xs px-3 py-1.5">
                Edit tower
              </button>
            )}
            {isPlatformOwner && (
              <button
                onClick={deleteTower}
                disabled={deleting}
                className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-60"
              >
                {deleting ? "Deleting…" : "Delete tower"}
              </button>
            )}
            {alerts.length > 0 && (
              <span className="text-xs text-slate-500">
                <span className="font-mono tabular-nums text-slate-700">{alerts.length}</span> active alerts
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 capitalize">
              <span className={`status-lamp ${site.status === "up" ? "bg-emerald-500" : site.status === "down" ? "bg-red-500" : "bg-amber-500"}`} />
              {site.status}
            </span>
          </div>
        </div>
      </div>

      {deleteError && <p className="text-xs text-red-600">{deleteError}</p>}

      {canManageDevices && (
        <div className="flex gap-1 border-b border-slate-100 overflow-x-auto whitespace-nowrap scrollbar-none">
          {[
            { key: "overview", label: "Overview" },
            { key: "devices", label: "Devices" },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-4 py-2.5 text-xs font-medium transition-colors border-b-2 -mb-px flex-shrink-0 ${
                tab === t.key
                  ? "border-[#FFCC00] text-slate-900 font-semibold"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab === "overview" && (
        <>
          {/* Uptime banner */}
      {uptime && (
        <div className="card p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">7-day uptime</p>
            <p className={`text-2xl font-medium tabular-nums ${uptime.compliant ? "text-slate-900" : "text-red-600"}`}>{uptime.overall}%</p>
          </div>
          <div className="flex items-center gap-4">
            <p className="text-xs text-slate-500">SLA target <span className="font-mono text-slate-700">{uptime.sla_target}%</span></p>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className={`status-lamp ${uptime.compliant ? "bg-emerald-500" : "bg-red-500"}`} />
              {uptime.compliant ? "Compliant" : "Breach"}
            </span>
          </div>
        </div>
      )}

      {/* Metric tiles */}
      {(hasModule("power") || hasModule("environment")) && (
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {hasModule("power") && (
          <>
            <MetricTile label="Power source" value={powerLabel} unit="" />
            <MetricTile label="Grid voltage" value={Number(live["power:grid_voltage"]) || 0} format={(n) => n.toFixed(0)} unit="V" status={live["power:grid_voltage"] < 210 ? "warn" : ""} />
          </>
        )}
        {hasModule("environment") && (
          <>
            <MetricTile label="Temperature" value={Number(live["environment:temperature"]) || 0} unit="°C" status={live["environment:temperature"] > 45 ? "danger" : live["environment:temperature"] > 40 ? "warn" : ""} />
            <MetricTile label="Humidity" value={Number(live["environment:humidity"]) || 0} format={(n) => n.toFixed(0)} unit="%" />
            <MetricTile label="Water level" value={Number(live["environment:water_level"]) || 0} unit="cm" status={live["environment:water_level"] >= 30 ? "danger" : live["environment:water_level"] >= 15 ? "warn" : ""} />
            <MetricTile label="Rainfall" value={Number(live["environment:rainfall"]) || 0} unit="mm/h" status={live["environment:rainfall"] >= 40 ? "danger" : live["environment:rainfall"] >= 20 ? "warn" : ""} />
          </>
        )}
      </div>
      )}

      {(hasModule("fuel") || hasModule("environment")) && (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {hasModule("fuel") && (
          <>
            <FuelGauge level={live["fuel:diesel_level"]} />
            <MetricTile label="Generator runtime" value={Number(live["fuel:generator_runtime"]) || 0} unit="h" status={live["fuel:generator_runtime"] > 200 ? "warn" : ""} />
          </>
        )}
        {hasModule("environment") && (
          <>
            <MetricTile label="Door" value={live["environment:door_open"] ? "Open" : "Closed"} unit="" status={live["environment:door_open"] ? "warn" : ""} />
            <MetricTile label="Motion" value={live["environment:motion"] ? "Detected" : "Clear"} unit="" status={live["environment:motion"] ? "warn" : ""} />
          </>
        )}
      </div>
      )}

      {/* Temperature chart */}
      {hasModule("environment") && tempSeries.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Temperature · last 30 readings</h3>
            <span className="text-xs text-slate-500 flex items-center gap-1.5"><span className="live-dot" /> Live</span>
          </div>
          <div className="card-body">
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={tempSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#94a3b8" }} />
                <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "#94a3b8" }} unit="°C" />
                <Tooltip contentStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="temp" stroke="#b45309" fill="#fef3c7" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Active alerts */}
      {alerts.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Active alerts</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {alerts.map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-center gap-3">
                <span className={`status-lamp ${a.severity === "critical" ? "bg-red-500" : a.severity === "high" ? "bg-orange-500" : "bg-amber-500"}`} />
                <div className="flex-1">
                  <p className="text-xs font-medium text-slate-900">{alertLabel(a.type)}</p>
                  <p className="text-xs text-slate-500">{tidyMessage(a.message)}</p>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">{new Date(a.triggered_at).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tower configuration */}
      {config && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Tower configuration</h3>
            <button
              type="button"
              onClick={saveConfig}
              disabled={savingConfig}
              className="btn-primary text-xs px-3 py-1.5"
            >
              {savingConfig ? "Saving…" : "Save configuration"}
            </button>
          </div>
          <div className="card-body space-y-5">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">Power sources</p>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {POWER_SOURCES.map(({ key, label }) => {
                  const checked = config.power_sources.includes(key);
                  const lastOne = checked && config.power_sources.length === 1;
                  return (
                    <label
                      key={key}
                      className={`inline-flex items-center gap-2 text-xs ${lastOne ? "text-slate-400" : "text-slate-700"}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={lastOne}
                        onChange={() => togglePowerSource(key)}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400 mt-2">At least one source must stay enabled.</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">Installed sensors</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2">
                {SENSORS.map(({ key, label }) => (
                  <label key={key} className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={config.sensors.includes(key)}
                      onChange={() => toggleSensor(key)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            {configNotice && (
              <p className={`text-xs ${configNotice.error ? "text-red-600" : "text-emerald-700"}`}>
                {configNotice.text}
              </p>
            )}
          </div>
        </div>
      )}
        </>
      )}

      {canManageDevices && tab === "devices" && (
        <SiteDevicesCard siteId={site.id} />
      )}

      {editing && (
        <SiteFormModal
          site={site}
          onClose={() => setEditing(false)}
          onSaved={(saved) => { setSite(saved); setEditing(false); }}
        />
      )}
    </div>
  );
}
