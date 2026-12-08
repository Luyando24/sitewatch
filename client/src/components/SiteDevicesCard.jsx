import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

const API_ORIGIN = import.meta.env.VITE_API_URL || "";
const SUBMIT_URL = `${API_ORIGIN}/api/readings/submit`;

// A node reports on its own schedule; the server touches last_seen at most once
// a minute, so "online" leaves a little headroom for that throttle.
const ONLINE_MS = 3 * 60 * 1000;
const STALE_MS = 30 * 60 * 1000;
const POLL_MS = 30 * 1000;

// Per-device host/control settings are UI-only for now, so they live in the
// browser keyed by device id rather than in the devices table.
const PREFS_KEY = "sw360_device_prefs";
// The computer registry is also UI-only, shared across towers in this browser.
const COMPUTERS_KEY = "sw360_computers";
const COMPUTER_ROLES = ["Gateway", "Edge node", "Relay", "Workstation"];
const DEFAULT_COMPUTERS = [
  { id: "gateway", name: "SiteWatch Gateway", ip: "", role: "Gateway" },
  { id: "edge", name: "Tower edge node", ip: "", role: "Edge node" },
  { id: "relay", name: "Cloud relay", ip: "", role: "Relay" },
];
const KEY_RE = /^swd_[A-Za-z0-9_-]{6,}$/;
const FIELD =
  "text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300";

function readPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
  } catch {
    return {};
  }
}

function writePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable — keep settings in memory only */
  }
}

function readComputers() {
  try {
    const raw = JSON.parse(localStorage.getItem(COMPUTERS_KEY));
    if (Array.isArray(raw)) return raw;
  } catch {
    /* ignore malformed storage */
  }
  return DEFAULT_COMPUTERS;
}

function writeComputers(list) {
  try {
    localStorage.setItem(COMPUTERS_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable — keep in memory only */
  }
}

function newComputerId() {
  return `pc-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function timeAgo(iso, now = Date.now()) {
  if (!iso) return "never";
  const diff = now - new Date(iso).getTime();
  if (Number.isNaN(diff)) return "never";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

function connectivity(device, now) {
  if (!device.active) return { label: "Disabled", lamp: "bg-slate-300", tone: "text-slate-500" };
  if (!device.last_seen_at) return { label: "Never connected", lamp: "bg-slate-300", tone: "text-slate-500" };
  const age = now - new Date(device.last_seen_at).getTime();
  if (Number.isNaN(age)) return { label: "Never connected", lamp: "bg-slate-300", tone: "text-slate-500" };
  if (age <= ONLINE_MS) return { label: "Online", lamp: "bg-emerald-500", tone: "text-emerald-700" };
  if (age <= STALE_MS) return { label: "Stale", lamp: "bg-amber-500", tone: "text-amber-700" };
  return { label: "Offline", lamp: "bg-red-500", tone: "text-red-600" };
}

function controlState(raw) {
  if (raw === "restarting") return { label: "Restarting", tone: "text-sky-700 bg-sky-50 border-sky-100" };
  if (raw === "paused") return { label: "Paused", tone: "text-amber-700 bg-amber-50 border-amber-100" };
  return { label: "Running", tone: "text-emerald-700 bg-emerald-50 border-emerald-100" };
}

export default function SiteDevicesCard({ siteId }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(null);
  const [issued, setIssued] = useState(null);
  const [seedKeys, setSeedKeys] = useState([]);
  const [copiedKey, setCopiedKey] = useState(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const [prefs, setPrefs] = useState(readPrefs);
  const [computers, setComputers] = useState(readComputers);
  const [computerForm, setComputerForm] = useState({ name: "", ip: "", role: "Gateway" });
  const [editingComputer, setEditingComputer] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [editor, setEditor] = useState({ name: "", computer: "", ip: "", keyInput: "" });
  const [flash, setFlash] = useState(false);

  const flashSaved = () => {
    setFlash(true);
    setTimeout(() => setFlash(false), 2000);
  };

  const patchPrefs = useCallback((id, patch) => {
    setPrefs((prev) => {
      const next = { ...prev, [id]: { ...(prev[id] || {}), ...patch } };
      writePrefs(next);
      return next;
    });
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setDevices((await api.getDevices(siteId)) || []);
    } catch (err) {
      setError(err.message || "Could not load devices");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [siteId]);

  useEffect(() => { load(); }, [load]);

  // Keys belong to the tower on screen; drop them when the tower changes.
  useEffect(() => {
    setSeedKeys([]);
    setIssued(null);
    setOpenId(null);
  }, [siteId]);

  const seedDevices = useCallback(async () => {
    setBusy("seed");
    setError(null);
    try {
      const result = await api.seedDevices(siteId);
      setDevices(result.devices || []);
      if (result.created?.length) {
        setSeedKeys(result.created);
        setCopiedKey(null);
      }
    } catch (err) {
      setError(err.message || "Could not seed sensor devices");
    } finally {
      setBusy(null);
    }
  }, [siteId]);

  // A tower with no hardware nodes gets the full sensor set on first visit so
  // the Devices tab is never empty. The server skips names that already exist.
  const autoSeededFor = useRef(null);
  useEffect(() => {
    if (loading || autoSeededFor.current === siteId) return;
    autoSeededFor.current = siteId;
    if (!error && devices.length === 0) seedDevices();
  }, [loading, error, devices.length, seedDevices, siteId]);

  // Advance "last report" and the connectivity badge without hitting the API.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // Quietly re-read last-seen while there are devices, so a node that starts
  // reporting flips to Online without a manual refresh.
  useEffect(() => {
    if (!devices.length) return;
    const timer = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(timer);
  }, [devices.length, load]);

  const addDevice = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError("Device name must be at least 2 characters");
      return;
    }
    setBusy("add");
    setError(null);
    try {
      const created = await api.createDevice({ site_id: siteId, name: trimmed });
      setName("");
      setIssued(created);
      setCopied(false);
      setDevices((prev) => [...prev, created.device]);
    } catch (err) {
      setError(err.message || "Could not add device");
    } finally {
      setBusy(null);
    }
  };

  const toggleDevice = async (device) => {
    setBusy(device.id);
    setError(null);
    try {
      const updated = await api.updateDevice(device.id, { active: !device.active });
      setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    } catch (err) {
      setError(err.message || "Could not update device");
    } finally {
      setBusy(null);
    }
  };

  const rotateDevice = async (device) => {
    if (!window.confirm(`Issue a new key for "${device.name}"? The current key stops working immediately.`)) return;
    setBusy(device.id);
    setError(null);
    try {
      const rotated = await api.rotateDeviceKey(device.id);
      setIssued(rotated);
      setCopied(false);
      patchPrefs(rotated.device.id, { keyMask: undefined });
      setDevices((prev) => prev.map((d) => (d.id === rotated.device.id ? rotated.device : d)));
    } catch (err) {
      setError(err.message || "Could not rotate the key");
    } finally {
      setBusy(null);
    }
  };

  const openDevice = (device) => {
    if (openId === device.id) {
      setOpenId(null);
      return;
    }
    const p = prefs[device.id] || {};
    setOpenId(device.id);
    setEditor({
      name: device.name,
      computer: p.computer || "",
      ip: p.ip || "",
      keyInput: "",
    });
    setFlash(false);
    setError(null);
  };

  // Name is persisted to the server; computer/IP are UI-only for now.
  const saveDetails = async (device) => {
    const trimmed = editor.name.trim();
    if (trimmed.length < 2) {
      setError("Device name must be at least 2 characters");
      return;
    }
    setBusy(device.id);
    setError(null);
    try {
      if (trimmed !== device.name) {
        const updated = await api.updateDevice(device.id, { name: trimmed });
        setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      }
      patchPrefs(device.id, { computer: editor.computer, ip: editor.ip.trim() });
      flashSaved();
    } catch (err) {
      setError(err.message || "Could not save device");
    } finally {
      setBusy(null);
    }
  };

  const linkKey = (device) => {
    const key = editor.keyInput.trim();
    if (!KEY_RE.test(key)) {
      setError("That doesn't look like a device key (expected swd_…)");
      return;
    }
    setError(null);
    patchPrefs(device.id, { keyMask: `${key.slice(0, 8)}…` });
    setEditor((f) => ({ ...f, keyInput: "" }));
    flashSaved();
  };

  const runControl = (device, next) => {
    patchPrefs(device.id, { control: next });
    if (next === "restarting") {
      setTimeout(() => patchPrefs(device.id, { control: "running" }), 2200);
    }
  };

  const updateComputers = (updater) => {
    setComputers((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      writeComputers(next);
      return next;
    });
  };

  const addComputer = (e) => {
    e.preventDefault();
    const trimmed = computerForm.name.trim();
    if (trimmed.length < 2) {
      setError("Computer name must be at least 2 characters");
      return;
    }
    setError(null);
    updateComputers((prev) => [
      ...prev,
      { id: newComputerId(), name: trimmed, ip: computerForm.ip.trim(), role: computerForm.role },
    ]);
    setComputerForm({ name: "", ip: "", role: "Gateway" });
  };

  const saveComputer = () => {
    if (!editingComputer) return;
    const trimmed = editingComputer.name.trim();
    if (trimmed.length < 2) {
      setError("Computer name must be at least 2 characters");
      return;
    }
    setError(null);
    updateComputers((prev) =>
      prev.map((c) =>
        c.id === editingComputer.id
          ? { ...c, name: trimmed, ip: editingComputer.ip.trim(), role: editingComputer.role }
          : c
      )
    );
    setEditingComputer(null);
  };

  const deleteComputer = (id) => {
    const target = computers.find((c) => c.id === id);
    if (!window.confirm(`Remove "${target?.name || "this computer"}"? Devices assigned to it become unassigned.`)) return;
    updateComputers((prev) => prev.filter((c) => c.id !== id));
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(issued.api_key);
      setCopied(true);
    } catch {
      setError("Copy failed — select the key and copy it manually");
    }
  };

  const copySeedKey = async (key) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKey(key);
    } catch {
      setError("Copy failed — select the key and copy it manually");
    }
  };

  const copyAllSeedKeys = async () => {
    try {
      await navigator.clipboard.writeText(
        seedKeys.map(({ device, api_key }) => `${device.name}: ${api_key}`).join("\n")
      );
      setCopiedKey("all");
    } catch {
      setError("Copy failed — select the keys and copy them manually");
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Hardware devices</h3>
          <p className="text-xs text-slate-500 mt-0.5">Arduino or ESP32 nodes reporting telemetry for this tower</p>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <span className="text-xs text-slate-500 tabular-nums">{devices.length}</span>
          <button
            type="button"
            onClick={seedDevices}
            disabled={busy === "seed" || loading}
            className="text-xs text-slate-500 hover:text-slate-800 disabled:opacity-50"
          >
            {busy === "seed" ? "Seeding…" : "Seed sensors"}
          </button>
          <button
            type="button"
            onClick={() => load(true)}
            className="text-xs text-slate-500 hover:text-slate-800"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="card-body space-y-4">
        {issued && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <p className="text-xs font-medium text-slate-800">
              Key for {issued.device.name} — copy it into the device sketch now
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 text-[11px] font-mono text-slate-800 bg-white border border-slate-200 rounded-md px-2.5 py-2 break-all">
                {issued.api_key}
              </code>
              <button type="button" onClick={copyKey} className="btn-secondary text-xs px-3 py-1.5 flex-shrink-0">
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              This key is shown once. If it is lost, rotate the key to issue a new one.
            </p>
            <button type="button" onClick={() => setIssued(null)} className="text-[11px] text-slate-500 hover:text-slate-800">
              Dismiss
            </button>
          </div>
        )}

        {seedKeys.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-medium text-slate-800">
                {seedKeys.length} sensor device{seedKeys.length === 1 ? "" : "s"} added — copy each key into its node now
              </p>
              <button type="button" onClick={copyAllSeedKeys} className="btn-secondary text-xs px-3 py-1.5 flex-shrink-0">
                {copiedKey === "all" ? "Copied" : "Copy all"}
              </button>
            </div>
            <ul className="max-h-56 overflow-y-auto divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
              {seedKeys.map(({ device, api_key }) => (
                <li key={device.id} className="flex items-center gap-2 px-2.5 py-1.5">
                  <span className="w-36 sm:w-44 flex-shrink-0 truncate text-[11px] text-slate-700">{device.name}</span>
                  <code className="flex-1 min-w-0 truncate font-mono text-[11px] text-slate-800">{api_key}</code>
                  <button
                    type="button"
                    onClick={() => copySeedKey(api_key)}
                    className="flex-shrink-0 px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800"
                  >
                    {copiedKey === api_key ? "Copied" : "Copy"}
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-500">
              Keys are shown once. If one is lost, rotate it from the device's Manage panel.
            </p>
            <button type="button" onClick={() => setSeedKeys([])} className="text-[11px] text-slate-500 hover:text-slate-800">
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <p className="text-xs text-slate-500">Loading devices...</p>
        ) : devices.length === 0 ? (
          <p className="text-xs text-slate-500">
            {busy === "seed" ? "Seeding sensor devices…" : "No devices registered for this tower yet."}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 -mx-5 border-y border-slate-100">
            {devices.map((device) => {
              const pref = prefs[device.id] || {};
              const state = connectivity(device, now);
              const rawControl = pref.control || (device.active ? "running" : "paused");
              const ctl = controlState(rawControl);
              const keyMask = pref.keyMask || `${device.key_prefix}…`;
              const pc = computers.find((c) => c.id === pref.computer);
              const isOpen = openId === device.id;
              const working = busy === device.id;
              return (
                <div key={device.id} className="px-5 py-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-slate-900 flex items-center gap-2 flex-wrap">
                        <span className={`status-lamp ${state.lamp}`} />
                        {device.name}
                        <span className={`text-[11px] font-normal ${state.tone}`}>{state.label}</span>
                        <span className={`text-[10px] font-normal px-1.5 py-0.5 rounded border ${ctl.tone}`}>
                          {ctl.label}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono mt-0.5 break-all">
                        {device.key_prefix}…{pc ? ` · ${pc.name}` : ""}{pref.ip ? ` · ${pref.ip}` : ""} · last report {timeAgo(device.last_seen_at, now)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openDevice(device)}
                      aria-expanded={isOpen}
                      className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1 self-start sm:self-auto flex-shrink-0"
                    >
                      {isOpen ? "Close" : "Manage"}
                      <svg
                        className={`w-3 h-3 transition-transform ${isOpen ? "rotate-180" : ""}`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </div>

                  {isOpen && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-4">
                      {/* Details */}
                      <div>
                        <p className="text-[11px] font-medium text-slate-500">Device</p>
                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <label className="flex flex-col gap-1 min-w-0">
                            <span className="text-[11px] text-slate-500">Name</span>
                            <input
                              type="text"
                              value={editor.name}
                              onChange={(e) => setEditor((f) => ({ ...f, name: e.target.value }))}
                              maxLength={60}
                              className={FIELD}
                            />
                          </label>
                          <label className="flex flex-col gap-1 min-w-0">
                            <span className="text-[11px] text-slate-500">Computer</span>
                            <select
                              value={computers.some((c) => c.id === editor.computer) ? editor.computer : ""}
                              onChange={(e) => {
                                const id = e.target.value;
                                const next = computers.find((c) => c.id === id);
                                setEditor((f) => ({ ...f, computer: id, ip: f.ip || next?.ip || "" }));
                              }}
                              className={FIELD}
                            >
                              <option value="">Unassigned</option>
                              {computers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}{c.role ? ` · ${c.role}` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-1 min-w-0">
                            <span className="text-[11px] text-slate-500">IP address</span>
                            <input
                              type="text"
                              value={editor.ip}
                              onChange={(e) => setEditor((f) => ({ ...f, ip: e.target.value }))}
                              placeholder="192.168.1.50"
                              className={FIELD}
                            />
                          </label>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => saveDetails(device)}
                            disabled={working}
                            className="btn-primary text-xs px-3 py-1.5 disabled:opacity-50"
                          >
                            {working ? "Saving..." : "Save changes"}
                          </button>
                          {flash && <span className="text-[11px] text-emerald-700">Saved</span>}
                        </div>
                      </div>

                      {/* Key */}
                      <div className="pt-3 border-t border-slate-200">
                        <p className="text-[11px] font-medium text-slate-500">Device key</p>
                        <div className="mt-2 flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={editor.keyInput}
                            onChange={(e) => setEditor((f) => ({ ...f, keyInput: e.target.value }))}
                            placeholder="Paste an existing key (swd_…)"
                            className={`${FIELD} flex-1 min-w-0 font-mono`}
                          />
                          <button
                            type="button"
                            onClick={() => linkKey(device)}
                            className="btn-secondary text-xs px-3 py-1.5 flex-shrink-0"
                          >
                            Link key
                          </button>
                        </div>
                        <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
                          <span className="text-[11px] font-mono text-slate-500 break-all">Current: {keyMask}</span>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleDevice(device)}
                              disabled={working}
                              className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                            >
                              {device.active ? "Disable" : "Enable"}
                            </button>
                            <button
                              type="button"
                              onClick={() => rotateDevice(device)}
                              disabled={working}
                              className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                            >
                              Rotate key
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Control */}
                      <div className="pt-3 border-t border-slate-200">
                        <div className="flex items-center justify-between">
                          <p className="text-[11px] font-medium text-slate-500">Power control</p>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded border ${ctl.tone}`}>{ctl.label}</span>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => runControl(device, "running")}
                            disabled={rawControl === "running"}
                            className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                          >
                            Start
                          </button>
                          <button
                            type="button"
                            onClick={() => runControl(device, "restarting")}
                            disabled={rawControl === "restarting"}
                            className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                          >
                            Restart
                          </button>
                          <button
                            type="button"
                            onClick={() => runControl(device, "paused")}
                            disabled={rawControl === "paused"}
                            className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                          >
                            Pause
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-2">Simulated until a device agent is connected.</p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <form onSubmit={addDevice} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Device name, e.g. Cabin node 1"
            maxLength={60}
            className="flex-1 text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          <button type="submit" disabled={busy === "add"} className="btn-primary text-xs px-3 py-2 disabled:opacity-50">
            {busy === "add" ? "Adding..." : "Add device"}
          </button>
        </form>

        <details className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-600 hover:text-slate-900">
            Computers{computers.length ? ` (${computers.length})` : ""}
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-[11px] text-slate-500">
              Register the machines that connect to this tower's devices, then assign one when you manage a device.
            </p>

            <div className="space-y-1.5">
              {computers.length === 0 ? (
                <p className="text-[11px] text-slate-400">No computers yet — add one below.</p>
              ) : (
                computers.map((c) =>
                  editingComputer?.id === c.id ? (
                    <div key={c.id} className="rounded-md border border-slate-200 bg-white p-2 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={editingComputer.name}
                          onChange={(e) => setEditingComputer((f) => ({ ...f, name: e.target.value }))}
                          placeholder="Computer name"
                          maxLength={60}
                          className={FIELD}
                        />
                        <input
                          type="text"
                          value={editingComputer.ip}
                          onChange={(e) => setEditingComputer((f) => ({ ...f, ip: e.target.value }))}
                          placeholder="IP address"
                          className={FIELD}
                        />
                        <select
                          value={editingComputer.role}
                          onChange={(e) => setEditingComputer((f) => ({ ...f, role: e.target.value }))}
                          className={FIELD}
                        >
                          {COMPUTER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={saveComputer} className="btn-primary text-xs px-3 py-1.5">
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingComputer(null)}
                          className="text-[11px] text-slate-500 hover:text-slate-800"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div key={c.id} className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">{c.name}</p>
                        <p className="text-[11px] text-slate-500 font-mono truncate">
                          {c.role}{c.ip ? ` · ${c.ip}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingComputer({ ...c })}
                        className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-1"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteComputer(c.id)}
                        className="text-[11px] text-red-600 hover:text-red-700 px-2 py-1"
                      >
                        Remove
                      </button>
                    </div>
                  )
                )
              )}
            </div>

            <form onSubmit={addComputer} className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                value={computerForm.name}
                onChange={(e) => setComputerForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Computer name"
                maxLength={60}
                className={`${FIELD} flex-1 min-w-0`}
              />
              <input
                type="text"
                value={computerForm.ip}
                onChange={(e) => setComputerForm((f) => ({ ...f, ip: e.target.value }))}
                placeholder="IP address"
                className={`${FIELD} sm:w-40`}
              />
              <select
                value={computerForm.role}
                onChange={(e) => setComputerForm((f) => ({ ...f, role: e.target.value }))}
                className={`${FIELD} sm:w-36`}
              >
                {COMPUTER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <button type="submit" className="btn-primary text-xs px-3 py-1.5 flex-shrink-0">
                Add computer
              </button>
            </form>
          </div>
        </details>

        <details className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-600 hover:text-slate-900">
            Connection details
          </summary>
          <div className="mt-3 space-y-2 text-[11px] text-slate-600">
            <div className="flex gap-2">
              <span className="w-16 flex-shrink-0 text-slate-400">Endpoint</span>
              <code className="min-w-0 font-mono text-slate-800 break-all">POST {SUBMIT_URL}</code>
            </div>
            <div className="flex gap-2">
              <span className="w-16 flex-shrink-0 text-slate-400">Header</span>
              <code className="min-w-0 font-mono text-slate-800 break-all">x-device-key: swd_…</code>
            </div>
            <div className="flex gap-2">
              <span className="w-16 flex-shrink-0 text-slate-400">Body</span>
              <pre className="min-w-0 flex-1 overflow-x-auto font-mono text-slate-800">{`{
  "readings": [
    { "category": "environment", "metric": "temperature", "value": 27.4 }
  ]
}`}</pre>
            </div>
            <p className="text-slate-500 pt-1">
              Up to 50 readings per request. Uploads are accepted only while the data source is set to Hardware.
            </p>
          </div>
        </details>

        {error && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>
        )}
      </div>
    </div>
  );
}
