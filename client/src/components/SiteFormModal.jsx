import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const STATUSES = ["up", "degraded", "down"];

const inputClass =
  "w-full text-sm px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 focus:ring-2 focus:ring-[#FFCC00]/40";

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-500 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

function emptyForm() {
  return {
    id: "",
    name: "",
    address: "",
    latitude: "",
    longitude: "",
    capacity: "4",
    status: "up",
    owner_org_id: "",
  };
}

function formFromSite(site) {
  return {
    id: site.id || "",
    name: site.name || "",
    address: site.address || "",
    latitude: site.latitude ?? "",
    longitude: site.longitude ?? "",
    capacity: String(site.capacity ?? 4),
    status: site.status || "up",
    owner_org_id: site.owner_org_id || "",
  };
}

export default function SiteFormModal({ site, onClose, onSaved }) {
  const { isAdmin } = useAuth();
  const editing = Boolean(site);
  const [form, setForm] = useState(editing ? formFromSite(site) : emptyForm());
  const [orgs, setOrgs] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    api.getOrganizations()
      .then(setOrgs)
      .catch(() => setOrgs([]));
  }, [isAdmin]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    const payload = {
      name: form.name.trim(),
      address: form.address.trim() || null,
      capacity: Number(form.capacity),
      status: form.status,
      latitude: form.latitude === "" ? null : Number(form.latitude),
      longitude: form.longitude === "" ? null : Number(form.longitude),
    };
    if (isAdmin) payload.owner_org_id = form.owner_org_id || null;

    if (!editing) {
      const id = form.id.trim().toUpperCase();
      if (id) payload.id = id;
    }

    setSaving(true);
    try {
      const saved = editing ? await api.updateSite(site.id, payload) : await api.createSite(payload);
      onSaved(saved);
    } catch (err) {
      setError(err.message || "Could not save tower");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-950/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="site-form-title"
        className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto card shadow-xl"
      >
        <div className="card-header sticky top-0 bg-white rounded-t-xl">
          <h2 id="site-form-title" className="text-sm font-medium text-slate-900">
            {editing ? `Edit ${site.name}` : "Register tower"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-slate-400 hover:text-slate-700 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Site ID" hint={editing ? undefined : "Leave blank to generate"}>
              <input
                className={`${inputClass} font-mono uppercase disabled:bg-slate-50 disabled:text-slate-500`}
                value={form.id}
                onChange={set("id")}
                placeholder="TWR-001"
                maxLength={20}
                disabled={editing}
              />
            </Field>
            <Field label="Name">
              <input
                className={inputClass}
                value={form.name}
                onChange={set("name")}
                placeholder="Lusaka Central"
                maxLength={80}
                required
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Physical address">
                <textarea
                  className={`${inputClass} resize-none`}
                  value={form.address}
                  onChange={set("address")}
                  placeholder="Plot 24, Great East Road, Lusaka"
                  rows={2}
                  maxLength={200}
                />
              </Field>
            </div>
            <Field label="Latitude">
              <input
                type="number"
                step="any"
                min={-90}
                max={90}
                className={`${inputClass} tabular-nums`}
                value={form.latitude}
                onChange={set("latitude")}
                placeholder="-15.4167"
              />
            </Field>
            <Field label="Longitude">
              <input
                type="number"
                step="any"
                min={-180}
                max={180}
                className={`${inputClass} tabular-nums`}
                value={form.longitude}
                onChange={set("longitude")}
                placeholder="28.2833"
              />
            </Field>
            <Field label="Capacity">
              <input
                type="number"
                min={1}
                max={200}
                step={1}
                className={`${inputClass} tabular-nums`}
                value={form.capacity}
                onChange={set("capacity")}
              />
            </Field>
            <Field label="Status">
              <select className={inputClass} value={form.status} onChange={set("status")}>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            </Field>
            {isAdmin && (
              <Field label="Owner">
                <select className={inputClass} value={form.owner_org_id} onChange={set("owner_org_id")}>
                  <option value="">Unassigned</option>
                  {orgs.map((org) => (
                    <option key={org.id} value={org.id}>{org.name} · {org.type}</option>
                  ))}
                </select>
              </Field>
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? "Saving…" : editing ? "Save changes" : "Register tower"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
