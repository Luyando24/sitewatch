import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import AnimatedNumber from "../hooks/useAnimatedNumber";
import IntrusionCamera from "../components/IntrusionCamera";
import { alertLabel, tidyMessage } from "../lib/labels";

const SCENARIOS = [
  { key: "grid_outage",    label: "Grid outage" },
  { key: "grid_restore",   label: "Grid restore" },
  { key: "low_fuel",       label: "Low fuel" },
  { key: "fuel_theft",     label: "Fuel theft" },
  { key: "high_temp",      label: "High temperature" },
  { key: "intrusion",      label: "Intrusion" },
  { key: "refuel",         label: "Refuel" },
];

const GROUPS = [
  {
    title: "Power",
    rows: [
      {
        kind: "select", category: "power", metric: "power_source", label: "Power source",
        options: [
          { value: 1, label: "Grid" },
          { value: 2, label: "Solar" },
          { value: 3, label: "Generator" },
        ],
      },
      { kind: "number", category: "power", metric: "grid_voltage", label: "Grid voltage", unit: "V", min: 0, max: 260, step: 1 },
    ],
  },
  {
    title: "Fuel and generator",
    rows: [
      { kind: "range", category: "fuel", metric: "diesel_level", label: "Diesel level", unit: "%", min: 0, max: 100, step: 1 },
      { kind: "number", category: "fuel", metric: "generator_runtime", label: "Generator runtime", unit: "h", min: 0, max: 1000, step: 0.1 },
    ],
  },
  {
    title: "Environment",
    rows: [
      { kind: "range", category: "environment", metric: "temperature", label: "Temperature", unit: "°C", min: -5, max: 70, step: 0.1 },
      { kind: "range", category: "environment", metric: "humidity", label: "Humidity", unit: "%", min: 0, max: 100, step: 1 },
      { kind: "range", category: "environment", metric: "rainfall", label: "Rainfall", unit: "mm/h", min: 0, max: 120, step: 1 },
      { kind: "range", category: "environment", metric: "water_level", label: "Water level", unit: "cm", min: 0, max: 60, step: 1 },
      { kind: "number", category: "environment", metric: "smoke", label: "Smoke", unit: "ppm", min: 0, max: 500, step: 1 },
      { kind: "toggle", category: "environment", metric: "door_open", label: "Door", on: "Open", off: "Closed" },
      { kind: "toggle", category: "environment", metric: "motion", label: "Motion", on: "Detected", off: "Clear" },
      { kind: "toggle", category: "environment", metric: "equipment_fault", label: "Equipment fault", on: "Fault", off: "OK" },
    ],
  },
  {
    title: "Security",
    rows: [
      { kind: "toggle", category: "security", metric: "intrusion", label: "Intrusion", on: "Detected", off: "Clear" },
    ],
  },
];

const ALL_ROWS = GROUPS.flatMap((g) => g.rows);
const keyOf = (row) => `${row.category}:${row.metric}`;

// Live sends are throttled per metric: the first change goes out at once, then
// at most one request every LIVE_THROTTLE_MS while the user keeps dragging.
const LIVE_THROTTLE_MS = 400;

function defaultFor(row) {
  if (row.kind === "toggle") return 0;
  if (row.kind === "select") return row.options[0].value;
  return row.min ?? 0;
}

function formatValue(row, value) {
  if (value === undefined || value === null || value === "") return "—";
  if (row.kind === "toggle") return Number(value) === 1 ? row.on : row.off;
  if (row.kind === "select") return row.options.find((o) => o.value === Number(value))?.label || "—";
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(1)}${row.unit ? ` ${row.unit}` : ""}`;
}

export default function ControlCenter() {
  const { connected, on } = useSocket();
  const [sites, setSites] = useState([]);
  const [siteId, setSiteId] = useState("");
  const [search, setSearch] = useState("");
  const [latest, setLatest] = useState({});
  const [draft, setDraft] = useState({});
  const [touched, setTouched] = useState(() => new Set());
  const [applying, setApplying] = useState(false);
  const [scenarioBusy, setScenarioBusy] = useState(null);
  const [feed, setFeed] = useState([]);
  const [loadingSite, setLoadingSite] = useState(false);
  const [settings, setSettings] = useState(null);

  const site = sites.find((s) => s.id === siteId) || null;
  const hardwareMode = settings?.data_source === "hardware";

  // Live-send bookkeeping. Each metric keeps its throttle timer, last send time
  // and the newest queued value while a request is in flight, so a long drag
  // ends on the value the user actually stopped at.
  const liveRef = useRef(new Map());
  const siteIdRef = useRef("");
  const latestRef = useRef({});
  const cameraRef = useRef(null);

  const addFeed = (kind, text, feedKey) => {
    setFeed((prev) => {
      const entry = {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        kind, text, time: new Date().toLocaleTimeString("en-GB"), feedKey,
      };
      // Collapse repeated live sends for one metric into a single line.
      if (feedKey && prev[0]?.feedKey === feedKey) return [entry, ...prev.slice(1)];
      return [entry, ...prev.slice(0, 49)];
    });
  };

  const clearLiveTimers = () => {
    liveRef.current.forEach((state) => state.timer && clearTimeout(state.timer));
    liveRef.current.clear();
  };

  useEffect(() => {
    api.getSites()
      .then((data) => {
        setSites(data || []);
        if (data?.length) setSiteId((cur) => cur || data[0].id);
      })
      .catch((err) => addFeed("error", `Could not load towers — ${err.message}`));
    api.getAdminSettings()
      .then(setSettings)
      .catch(() => setSettings(null));
  }, []);

  useEffect(() => {
    siteIdRef.current = siteId;
    clearLiveTimers();
  }, [siteId]);

  useEffect(() => () => clearLiveTimers(), []);
  useEffect(() => { latestRef.current = latest; }, [latest]);

  // Load the latest telemetry snapshot whenever the selected tower changes
  useEffect(() => {
    if (!siteId) return;
    let active = true;
    setFeed([]);
    setLoadingSite(true);
    api.getLatest(siteId)
      .then((readings) => {
        if (!active) return;
        const snapshot = {};
        (readings || []).forEach((r) => { snapshot[`${r.category}:${r.metric}`] = r.value; });
        const nextDraft = {};
        ALL_ROWS.forEach((row) => {
          const k = keyOf(row);
          nextDraft[k] = snapshot[k] !== undefined ? snapshot[k] : defaultFor(row);
        });
        latestRef.current = snapshot;
        setLatest(snapshot);
        setDraft(nextDraft);
        setTouched(new Set());
      })
      .catch((err) => addFeed("error", `Could not load telemetry — ${err.message}`))
      .finally(() => active && setLoadingSite(false));
    return () => { active = false; };
  }, [siteId]);

  // Live pipeline: readings and alerts arrive over the scoped socket
  useEffect(() => {
    on("reading", (r) => {
      if (r.siteId !== siteId) return;
      const k = `${r.category}:${r.metric}`;
      latestRef.current = { ...latestRef.current, [k]: r.value };
      setLatest((prev) => ({ ...prev, [k]: r.value }));

      // Security sensors wake the webcam: an intrusion or motion hit pulls a
      // snapshot from the browser camera without leaving the Control Center.
      const intrusion = r.category === "security" && r.metric === "intrusion" && Number(r.value) === 1;
      const motion = r.category === "environment" && r.metric === "motion" && Number(r.value) === 1;
      if (intrusion || motion) {
        cameraRef.current?.trigger({
          source: intrusion ? "intrusion" : "motion",
          siteId: r.siteId,
        });
      }
    });
    on("alert", (a) => {
      if (a.site_id !== siteId) return;
      addFeed("alert", `${alertLabel(a.type)} — ${tidyMessage(a.message)}`);
    });
  }, [siteId]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter((s) => s.id.toLowerCase().includes(q) || (s.name || "").toLowerCase().includes(q));
  }, [sites, search]);

  const dirtyRows = ALL_ROWS.filter((row) => touched.has(keyOf(row)));

  const setField = (row, value) => {
    const k = keyOf(row);
    setDraft((prev) => ({ ...prev, [k]: value }));
    setTouched((prev) => new Set(prev).add(k));
  };

  const markSent = (row, value) => {
    const k = keyOf(row);
    latestRef.current = { ...latestRef.current, [k]: value };
    setLatest((prev) => ({ ...prev, [k]: value }));
    setTouched((prev) => {
      if (!prev.has(k)) return prev;
      const next = new Set(prev);
      next.delete(k);
      return next;
    });
    addFeed("sent", `${row.label} → ${formatValue(row, value)}`, k);
  };

  const sendLive = async (row, rawValue) => {
    const targetSite = siteIdRef.current;
    const k = keyOf(row);
    if (rawValue === "" || rawValue === null || rawValue === undefined) return;
    const value = Number(rawValue);
    if (!targetSite || !Number.isFinite(value)) return;

    const state = liveRef.current.get(k) || {};
    if (state.busy) {
      state.queued = value; // send the newest value when the in-flight one lands
      liveRef.current.set(k, state);
      return;
    }

    if (latestRef.current[k] !== undefined && Number(latestRef.current[k]) === value) {
      setTouched((prev) => {
        if (!prev.has(k)) return prev;
        const next = new Set(prev);
        next.delete(k);
        return next;
      });
      return;
    }

    state.busy = true;
    state.last = Date.now();
    liveRef.current.set(k, state);
    try {
      await api.injectReading({ site_id: targetSite, category: row.category, metric: row.metric, value });
      if (siteIdRef.current === targetSite) markSent(row, value);
    } catch (err) {
      if (siteIdRef.current === targetSite) addFeed("error", `${row.label} failed — ${err.message}`, k);
    } finally {
      state.busy = false;
      if (siteIdRef.current !== targetSite) {
        state.queued = undefined; // tower switched mid-flight; drop stale work
      } else if (state.queued !== undefined) {
        const next = state.queued;
        state.queued = undefined;
        sendLive(row, next);
      }
    }
  };

  const scheduleLive = (row, value) => {
    if (hardwareMode || !siteIdRef.current) return;
    const k = keyOf(row);
    const state = liveRef.current.get(k) || {};
    if (state.timer) clearTimeout(state.timer);
    const wait = Math.max(0, LIVE_THROTTLE_MS - (Date.now() - (state.last || 0)));
    if (wait === 0) {
      sendLive(row, value);
      return;
    }
    state.timer = setTimeout(() => {
      state.timer = null;
      sendLive(row, value);
    }, wait);
    liveRef.current.set(k, state);
  };

  const flushLive = (row, value) => {
    const k = keyOf(row);
    const state = liveRef.current.get(k);
    if (state?.timer) clearTimeout(state.timer);
    if (state) state.timer = null;
    sendLive(row, value);
  };

  const resetDrafts = () => {
    clearLiveTimers();
    setDraft(Object.fromEntries(ALL_ROWS.map((row) => {
      const k = keyOf(row);
      return [k, latest[k] !== undefined ? latest[k] : defaultFor(row)];
    })));
    setTouched(new Set());
  };

  const applyChanges = async () => {
    if (!siteId || dirtyRows.length === 0) return;
    setApplying(true);
    for (const row of dirtyRows) {
      const k = keyOf(row);
      const state = liveRef.current.get(k);
      if (state?.timer) clearTimeout(state.timer);
      if (state) state.timer = null;
      const value = Number(draft[k]);
      try {
        await api.injectReading({ site_id: siteId, category: row.category, metric: row.metric, value });
        markSent(row, value);
      } catch (err) {
        addFeed("error", `${row.label} failed — ${err.message}`, k);
      }
    }
    setApplying(false);
  };

  const triggerScenario = async (scenario) => {
    if (!siteId) return;
    setScenarioBusy(scenario.key);
    try {
      await api.triggerScenario({ scenario: scenario.key, site_id: siteId });
      addFeed("sent", `Scenario "${scenario.label}" → ${siteId}`);
      const readings = await api.getLatest(siteId);
      const snapshot = {};
      (readings || []).forEach((r) => { snapshot[`${r.category}:${r.metric}`] = r.value; });
      latestRef.current = snapshot;
      setLatest(snapshot);
      setDraft((prev) => {
        const next = { ...prev };
        ALL_ROWS.forEach((row) => {
          const k = keyOf(row);
          if (!touched.has(k) && snapshot[k] !== undefined) next[k] = snapshot[k];
        });
        return next;
      });
    } catch (err) {
      addFeed("error", `Scenario failed — ${err.message}`);
    } finally {
      setScenarioBusy(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Control center</h1>
          <p className="page-sub">Set sensor telemetry for any tower from the control center</p>
        </div>
        <div className="flex items-center gap-4 self-start sm:self-auto">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span className={`status-lamp ${connected ? "bg-emerald-500" : "bg-slate-300"}`} />
            {connected ? "Live pipeline" : "Offline"}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span className="status-lamp bg-amber-500" />
            Admin only
          </span>
        </div>
      </div>

      {hardwareMode && (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <span className="status-lamp mt-1 bg-amber-500 flex-shrink-0" />
          <div className="flex-1">
            <p className="text-xs font-medium text-slate-800">Data source is set to Hardware</p>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Manual changes are read-only here. Switch to Control center in{" "}
              <Link to="/dashboard/system" className="text-slate-800 underline decoration-slate-300 hover:decoration-slate-500">
                System settings
              </Link>{" "}
              to edit telemetry by hand.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[300px,1fr] gap-5 items-start">
        {/* Left: tower picker + scenarios */}
        <div className="space-y-5">
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Towers</h2>
              <span className="text-xs text-slate-500 tabular-nums">{sites.length}</span>
            </div>
            <div className="px-3 pt-3">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search towers"
                className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
              />
            </div>
            <div className="p-3 space-y-1 max-h-80 overflow-y-auto">
              {filteredSites.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No towers match</p>
              ) : (
                filteredSites.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSiteId(s.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                      siteId === s.id ? "bg-slate-100 ring-1 ring-slate-300" : "hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-900 truncate">{s.name}</span>
                      <span className={`status-lamp ${s.status === "up" ? "bg-emerald-500" : s.status === "down" ? "bg-red-500" : "bg-amber-500"}`} />
                    </span>
                    <span className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="text-[11px] font-mono text-slate-500">{s.id}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums">{s.active_alerts || 0} alerts</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Scenarios</h2>
              <span className="text-xs text-slate-500">One click</span>
            </div>
            <div className="p-3 flex flex-wrap gap-2">
              {SCENARIOS.map((s) => (
                <button
                  key={s.key}
                  onClick={() => triggerScenario(s)}
                  disabled={!siteId || scenarioBusy !== null || hardwareMode}
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium disabled:opacity-50"
                >
                  {scenarioBusy === s.key ? "Sending" : s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: sensor console + activity */}
        <div className="space-y-5">
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Sensor console</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {site ? `${site.name} · ${site.id}` : "Select a tower"}
                </p>
              </div>
              {loadingSite ? (
                <span className="text-xs text-slate-500">Loading telemetry...</span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <span className={`status-lamp ${connected ? "bg-emerald-500" : "bg-slate-300"}`} />
                  {connected ? "Streaming" : "Offline"}
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="px-5 pt-4 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    {group.title}
                  </p>
                  {group.rows.map((row) => {
                    const k = keyOf(row);
                    const live = latest[k];
                    const value = draft[k];
                    const isDirty = touched.has(k);
                    return (
                      <div key={k} className="px-5 py-3 flex items-center gap-4">
                        <div className="w-40 flex-shrink-0">
                          <p className="text-xs font-medium text-slate-800 flex items-center gap-1.5">
                            {row.label}
                            {isDirty && <span className="status-lamp bg-amber-500" title="Change in flight" />}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            Live{" "}
                            {live === undefined || live === null ? (
                              "—"
                            ) : row.kind === "range" || row.kind === "number" ? (
                              <AnimatedNumber value={Number(live)} format={(n) => formatValue(row, n)} />
                            ) : (
                              formatValue(row, live)
                            )}
                          </p>
                        </div>
                        <div className="flex-1 min-w-0">
                          {row.kind === "range" && (
                            <div className="flex items-center gap-3">
                              <input
                                type="range"
                                min={row.min}
                                max={row.max}
                                step={row.step}
                                value={value ?? row.min}
                                onChange={(e) => {
                                  setField(row, Number(e.target.value));
                                  scheduleLive(row, e.target.value);
                                }}
                                onPointerUp={(e) => flushLive(row, e.currentTarget.value)}
                                onKeyUp={(e) => flushLive(row, e.currentTarget.value)}
                                onBlur={(e) => flushLive(row, e.currentTarget.value)}
                                disabled={hardwareMode}
                                className="flex-1 accent-slate-700"
                              />
                              <span className="w-16 text-right text-xs font-mono tabular-nums text-slate-700">
                                {formatValue(row, value)}
                              </span>
                            </div>
                          )}
                          {row.kind === "number" && (
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={row.min}
                                max={row.max}
                                step={row.step}
                                value={value ?? ""}
                                onChange={(e) => {
                                  setField(row, e.target.value);
                                  scheduleLive(row, e.target.value);
                                }}
                                onBlur={(e) => flushLive(row, e.currentTarget.value)}
                                disabled={hardwareMode}
                                className="w-32 text-sm font-mono tabular-nums border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                              />
                              {row.unit && <span className="text-xs text-slate-500">{row.unit}</span>}
                            </div>
                          )}
                          {row.kind === "select" && (
                            <select
                              value={value ?? row.options[0].value}
                              onChange={(e) => {
                                const next = Number(e.target.value);
                                setField(row, next);
                                flushLive(row, next);
                              }}
                              disabled={hardwareMode}
                              className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                            >
                              {row.options.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                          )}
                          {row.kind === "toggle" && (
                            <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
                              {[0, 1].map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={() => {
                                    setField(row, v);
                                    flushLive(row, v);
                                  }}
                                  disabled={hardwareMode}
                                  className={`text-xs px-3 py-1.5 font-medium transition-colors ${
                                    Number(value) === v ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-slate-50"
                                  }`}
                                >
                                  {v === 1 ? row.on : row.off}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                {applying
                  ? "Sending changes…"
                  : dirtyRows.length === 0
                    ? "Changes stream live as you drag"
                    : `${dirtyRows.length} pending ${dirtyRows.length === 1 ? "change" : "changes"}`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={resetDrafts}
                  disabled={dirtyRows.length === 0 || applying || hardwareMode}
                  className="text-xs px-3 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                >
                  Reset
                </button>
                <button
                  onClick={applyChanges}
                  disabled={dirtyRows.length === 0 || applying || !siteId || hardwareMode}
                  className="btn-primary text-xs px-3 py-1.5 disabled:opacity-50"
                >
                  {applying ? "Sending..." : "Apply changes"}
                </button>
              </div>
            </div>
          </div>

          <IntrusionCamera ref={cameraRef} siteName={site ? `${site.name} · ${site.id}` : ""} />

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Activity</h2>
              <button onClick={() => setFeed([])} className="text-xs text-slate-500 hover:text-slate-800">Clear</button>
            </div>
            <div className="p-3 space-y-1.5 max-h-72 overflow-y-auto">
              {feed.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Changes and alerts for the selected tower appear here
                </p>
              ) : (
                feed.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-2.5 text-xs px-2 py-1.5 rounded bg-slate-50">
                    <span className={`status-lamp mt-1 ${entry.kind === "alert" ? "bg-red-500" : entry.kind === "error" ? "bg-red-500" : "bg-emerald-500"}`} />
                    <span className="text-slate-700 flex-1">{entry.text}</span>
                    <span className="text-slate-400 font-mono tabular-nums flex-shrink-0">{entry.time}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
