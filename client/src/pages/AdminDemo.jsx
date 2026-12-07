import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import useScopedSites from "../hooks/useScopedSites";

const SCENARIOS = [
  {
    key: "grid_outage",
    label: "Grid outage",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
      </svg>
    ),
    desc: "Cuts grid power, triggers generator failover",
  },
  {
    key: "grid_restore",
    label: "Grid restored",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    desc: "Restores grid power, deactivates generator",
  },
  {
    key: "low_fuel",
    label: "Low fuel alert",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2" />
      </svg>
    ),
    desc: "Sets diesel level to 8% (critical)",
  },
  {
    key: "fuel_theft",
    label: "Fuel theft",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
      </svg>
    ),
    desc: "Simulates sudden diesel level drop + anomaly flag",
  },
  {
    key: "high_temp",
    label: "High temperature",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 3v10.158a4 4 0 106 0V3a3 3 0 10-6 0z" />
      </svg>
    ),
    desc: "Sets temp to 52°C + smoke alert",
  },
  {
    key: "flood",
    label: "Flood event",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 15a4 4 0 004 4h10a4 4 0 100-8 5 5 0 00-9.6-2A4 4 0 003 15z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 19v2m4-2v2m4-2v2" />
      </svg>
    ),
    desc: "Sets 32 cm water level + torrential rain",
  },
  {
    key: "intrusion",
    label: "Security intrusion",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
      </svg>
    ),
    desc: "Triggers intrusion alert + door open event",
  },
  {
    key: "refuel",
    label: "Refuel",
    icon: (
      <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2" />
      </svg>
    ),
    desc: "Sets diesel to 92%",
  },
];

const METRICS = [
  { category: "power",       metric: "power_source",      label: "Power source (1 grid, 2 solar, 3 generator)" },
  { category: "power",       metric: "grid_voltage",      label: "Grid voltage (V)" },
  { category: "fuel",        metric: "diesel_level",      label: "Diesel level (%)" },
  { category: "fuel",        metric: "generator_runtime", label: "Generator runtime (h)" },
  { category: "environment", metric: "temperature",       label: "Temperature (°C)" },
  { category: "environment", metric: "humidity",          label: "Humidity (%)" },
  { category: "environment", metric: "rainfall",          label: "Rainfall (mm/h)" },
  { category: "environment", metric: "water_level",       label: "Water level (cm)" },
  { category: "environment", metric: "smoke",             label: "Smoke level (ppm)" },
  { category: "environment", metric: "door_open",         label: "Door open (0 closed, 1 open)" },
  { category: "security",    metric: "intrusion",         label: "Intrusion (0 clear, 1 detected)" },
];

export default function AdminDemo() {
  const { user } = useAuth();
  const [selectedSite, setSelectedSite] = useState("");
  const [selectedMetric, setSelectedMetric] = useState(METRICS[0]);
  const [value, setValue] = useState("");
  const [log, setLog] = useState([]);
  const [injectLoading, setInjectLoading] = useState(false);
  const [scenarioLoading, setScenarioLoading] = useState(null);
  const [hardwareMode, setHardwareMode] = useState(false);
  const { siteIds } = useScopedSites();
  const siteIdsKey = siteIds.join(",");

  useEffect(() => {
    api.getAdminSettings()
      .then((s) => setHardwareMode(s?.data_source === "hardware"))
      .catch(() => setHardwareMode(false));
  }, []);

  useEffect(() => {
    if (siteIds.length && !siteIds.includes(selectedSite)) setSelectedSite(siteIds[0]);
  }, [siteIdsKey]);

  const addLog = (msg, type = "success") => {
    const entry = { msg, type, time: new Date().toLocaleTimeString() };
    setLog((prev) => [entry, ...prev.slice(0, 29)]);
  };

  const handleInject = async (e) => {
    e.preventDefault();
    if (!value || !selectedSite) return;
    setInjectLoading(true);
    try {
      const metric = METRICS.find((m) => m.metric === selectedMetric.metric);
      await api.injectReading({
        site_id: selectedSite,
        category: metric.category,
        metric: metric.metric,
        value: parseFloat(value),
      });
      addLog(`Success: Injected ${metric.metric}=${value} → ${selectedSite}`);
      setValue("");
    } catch (err) {
      addLog(`Error: ${err.message}`, "error");
    } finally {
      setInjectLoading(false);
    }
  };

  const handleScenario = async (scenario) => {
    setScenarioLoading(scenario.key);
    try {
      await api.triggerScenario({ scenario: scenario.key, site_id: selectedSite });
      addLog(`Scenario: "${scenario.label}" triggered on ${selectedSite}`);
    } catch (err) {
      addLog(`Error: ${err.message}`, "error");
    } finally {
      setScenarioLoading(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Demo controls</h1>
          <p className="page-sub">Inject sensor readings and trigger demo scenarios for a live demonstration</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <span className="text-xs text-slate-500">Signed in as <span className="font-mono text-slate-700">{user?.email}</span></span>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span className="status-lamp bg-amber-500" />
            Admin only
          </span>
        </div>
      </div>

      {/* Warning */}
      {hardwareMode ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex gap-3">
          <span className="status-lamp mt-1 bg-amber-500 flex-shrink-0" />
          <div>
            <p className="text-xs font-medium text-slate-800">Data source is set to Hardware</p>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Sensors are writing from physical devices, so scenarios and injections are disabled.
              Switch to Control center in{" "}
              <Link to="/dashboard/system" className="text-slate-800 underline decoration-slate-300 hover:decoration-slate-500">
                System settings
              </Link>{" "}
              to run demos.
            </p>
          </div>
        </div>
      ) : (
        <div className="card p-4 flex gap-3">
          <svg className="w-5 h-5 text-amber-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <p className="text-xs text-slate-600">
            This panel submits readings directly to the API. Injected readings flow through the normal pipeline — they are persisted, trigger alerts and appear on every dashboard.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Scenarios + Inject */}
        <div className="space-y-4">
          {/* Site selector */}
          <div className="card p-4">
            <label className="text-xs font-medium text-slate-600 block mb-2">Target site</label>
            <div className="flex flex-wrap gap-2">
              {siteIds.length === 0 ? (
                <p className="text-xs text-slate-500">No towers in your organization yet.</p>
              ) : siteIds.map((s) => (
                <button
                  key={s}
                  onClick={() => setSelectedSite(s)}
                  className={`text-xs px-3 py-1.5 rounded-lg font-mono transition-colors ${selectedSite === s ? "bg-[#FFCC00] text-slate-950 font-semibold" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Pre-built scenarios */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Demo scenarios</h3>
              <span className="text-xs text-slate-500">One-click triggers</span>
            </div>
            <div className="p-3 space-y-2">
              {SCENARIOS.map((s) => (
                <div key={s.key} className="flex items-center justify-between p-2.5 rounded-lg border border-slate-100 hover:bg-slate-50 transition-colors">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">{s.icon}</span>
                      <span className="text-xs font-medium text-slate-800">{s.label}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 ml-6">{s.desc}</p>
                  </div>
                  <button
                    onClick={() => handleScenario(s)}
                    disabled={scenarioLoading === s.key || !selectedSite || hardwareMode}
                    className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium flex-shrink-0 ml-3 disabled:opacity-50"
                  >
                    {scenarioLoading === s.key ? "..." : "Trigger"}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Manual inject */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Manual sensor override</h3>
            </div>
            <div className="card-body">
              <form onSubmit={handleInject} className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Metric</label>
                  <select
                    value={selectedMetric.metric}
                    onChange={(e) => setSelectedMetric(METRICS.find((m) => m.metric === e.target.value))}
                    disabled={hardwareMode}
                    className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  >
                    {METRICS.map((m) => <option key={m.metric} value={m.metric}>{m.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Value</label>
                  <input
                    type="number"
                    step="0.1"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    disabled={hardwareMode}
                    placeholder="Enter value"
                    className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                    required
                  />
                </div>
                <button type="submit" disabled={injectLoading || !selectedSite || hardwareMode} className="btn-primary w-full justify-center text-xs">
                  {injectLoading ? "Injecting..." : "Inject reading"}
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Right: Event log */}
        <div className="card self-start">
          <div className="card-header">
            <h3 className="card-title">Injection log</h3>
            <button onClick={() => setLog([])} className="text-xs text-slate-500 hover:text-slate-800">Clear</button>
          </div>
          <div className="h-[480px] overflow-y-auto p-3 space-y-1.5 font-mono">
            {log.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-8">No events yet — trigger a scenario or inject a reading</div>
            ) : (
              log.map((entry, i) => (
                <div key={i} className={`text-xs p-2 rounded ${entry.type === "error" ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-700"}`}>
                  <span className="text-slate-400 mr-2 tabular-nums">[{entry.time}]</span>
                  {entry.msg}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
