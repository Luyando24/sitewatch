import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";

const API_ORIGIN = import.meta.env.VITE_API_URL || "";
const SUBMIT_URL = `${API_ORIGIN}/api/readings/submit`;

// A node reports on its own schedule; the server touches last_seen at most once
// a minute, so "online" leaves a little headroom for that throttle.
const ONLINE_MS = 3 * 60 * 1000;
const STALE_MS = 30 * 60 * 1000;
const POLL_MS = 30 * 1000;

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

export default function SiteDevicesCard({ siteId }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(null);
  const [issued, setIssued] = useState(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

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
      setDevices((prev) => prev.map((d) => (d.id === rotated.device.id ? rotated.device : d)));
    } catch (err) {
      setError(err.message || "Could not rotate the key");
    } finally {
      setBusy(null);
    }
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(issued.api_key);
      setCopied(true);
    } catch {
      setError("Copy failed — select the key and copy it manually");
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

        {loading ? (
          <p className="text-xs text-slate-500">Loading devices...</p>
        ) : devices.length === 0 ? (
          <p className="text-xs text-slate-500">No devices registered for this tower yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 -mx-5 border-y border-slate-100">
            {devices.map((device) => {
              const state = connectivity(device, now);
              return (
                <div key={device.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-slate-900 flex items-center gap-2">
                      <span className={`status-lamp ${state.lamp}`} />
                      {device.name}
                      <span className={`text-[11px] font-normal ${state.tone}`}>{state.label}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {device.key_prefix}… · last report {timeAgo(device.last_seen_at, now)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleDevice(device)}
                      disabled={busy === device.id}
                      className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                    >
                      {device.active ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateDevice(device)}
                      disabled={busy === device.id}
                      className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                    >
                      {busy === device.id ? "Working..." : "Rotate key"}
                    </button>
                  </div>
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
