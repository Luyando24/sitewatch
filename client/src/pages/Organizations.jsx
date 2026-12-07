import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const TYPE_META = {
  platform: { label: "Platform", lamp: "bg-amber-500" },
  vendor:   { label: "Vendor",   lamp: "bg-slate-400" },
  isp:      { label: "ISP",      lamp: "bg-emerald-500" },
};

const ROLE_LABELS = {
  org_admin: "Organization Admin",
  vendor: "Tower Operator",
  isp: "ISP Operator",
};

const ADMIN_ROLES = {
  vendor: ["org_admin", "vendor"],
  isp: ["org_admin", "isp"],
};

const PLANS = ["standard", "growth", "enterprise"];

const money = (n) => {
  const v = Number(n || 0);
  return v >= 1000
    ? `ZMW ${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K`
    : `ZMW ${v.toLocaleString("en-US")}`;
};

const inputClass =
  "w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300";

function emptyForm() {
  return {
    name: "",
    type: "vendor",
    plan: "standard",
    monthly_fee: "",
    adminName: "",
    adminEmail: "",
    adminPassword: "",
    adminRole: "org_admin",
  };
}

function OnboardModal({ onClose, onDone }) {
  const [form, setForm] = useState(emptyForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const set = (key) => (e) => {
    const value = e.target.value;
    setForm((prev) => {
      if (key !== "type") return { ...prev, [key]: value };
      return { ...prev, type: value, adminRole: "org_admin" };
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.onboardTenant({
        name: form.name.trim(),
        type: form.type,
        plan: form.plan,
        monthly_fee: form.type === "vendor" ? Number(form.monthly_fee || 0) : 0,
        admin: {
          name: form.adminName.trim(),
          email: form.adminEmail.trim(),
          password: form.adminPassword,
          role: form.adminRole,
        },
      });
      onDone({
        name: form.name.trim(),
        email: form.adminEmail.trim().toLowerCase(),
      });
    } catch (err) {
      setError(err.message || "Could not onboard this tenant");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-950/40" onClick={busy ? undefined : onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboard-title"
        className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto card shadow-xl"
      >
        <div className="card-header sticky top-0 bg-white rounded-t-xl">
          <h2 id="onboard-title" className="text-sm font-medium text-slate-900">Onboard tenant</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="text-slate-400 hover:text-slate-700 transition-colors disabled:opacity-50"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="org-name">
                Organization name
              </label>
              <input
                id="org-name"
                className={inputClass}
                value={form.name}
                onChange={set("name")}
                placeholder="Copperbelt Towers Ltd"
                maxLength={80}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="org-type">
                Type
              </label>
              <select id="org-type" className={inputClass} value={form.type} onChange={set("type")}>
                <option value="vendor">Tower vendor</option>
                <option value="isp">ISP</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="org-plan">
                Plan
              </label>
              <select id="org-plan" className={inputClass} value={form.plan} onChange={set("plan")}>
                {PLANS.map((plan) => (
                  <option key={plan} value={plan} className="capitalize">{plan}</option>
                ))}
              </select>
            </div>
            {form.type === "vendor" && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="org-fee">
                  Monthly fee (ZMW)
                </label>
                <input
                  id="org-fee"
                  type="number"
                  min={0}
                  step={100}
                  className={`${inputClass} tabular-nums`}
                  value={form.monthly_fee}
                  onChange={set("monthly_fee")}
                  placeholder="4500"
                />
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <p className="text-xs font-medium text-slate-500 mb-3">First administrator</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="admin-name">
                  Full name
                </label>
                <input
                  id="admin-name"
                  className={inputClass}
                  value={form.adminName}
                  onChange={set("adminName")}
                  placeholder="Chanda Mwale"
                  maxLength={80}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="admin-email">
                  Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  className={inputClass}
                  value={form.adminEmail}
                  onChange={set("adminEmail")}
                  placeholder="admin@company.com"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="admin-role">
                  Role
                </label>
                <select id="admin-role" className={inputClass} value={form.adminRole} onChange={set("adminRole")}>
                  {ADMIN_ROLES[form.type].map((role) => (
                    <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="admin-password">
                  Initial password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  className={inputClass}
                  value={form.adminPassword}
                  onChange={set("adminPassword")}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Share it with the administrator directly — they sign in at the login page.
                </p>
              </div>
            </div>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} disabled={busy} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? "Onboarding…" : "Onboard tenant"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Organizations() {
  const { isSuperAdmin } = useAuth();
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [onboarding, setOnboarding] = useState(false);

  const load = () => {
    return api.getOrganizations()
      .then(setOrgs)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading organizations...</div>;
  if (error && orgs.length === 0) return <div className="p-8 text-sm text-red-600">{error}</div>;

  const platform = orgs.filter((o) => o.type === "platform");
  const vendors = orgs.filter((o) => o.type === "vendor");
  const isps = orgs.filter((o) => o.type === "isp");
  const ispRevenue = isps.reduce((s, o) => s + (o.monthly_revenue || 0), 0);
  const vendorFees = vendors.reduce((s, o) => s + (o.monthly_fee || 0), 0);

  const OrgRow = ({ o }) => {
    const meta = TYPE_META[o.type] || TYPE_META.vendor;
    return (
      <div className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition-colors">
        <div className="w-8 h-8 rounded-md bg-slate-900 text-white text-xs font-medium flex items-center justify-center flex-shrink-0">
          {o.name?.[0] || "?"}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium text-slate-900 truncate">{o.name}</p>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 flex-shrink-0">
              <span className={`status-lamp ${meta.lamp}`} />
              {meta.label}
            </span>
            {o.status !== "active" && (
              <span className="inline-flex items-center gap-1.5 text-xs text-red-600 flex-shrink-0">
                <span className="status-lamp bg-red-500" />
                {o.status}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5 first-letter:uppercase">{o.plan} plan</p>
        </div>
        <div className="hidden sm:flex items-center gap-6 text-right">
          {o.type === "vendor" && (
            <div>
              <p className="text-xs text-slate-500">Towers</p>
              <p className="text-sm font-medium text-slate-800 tabular-nums">{o.sites_owned}</p>
            </div>
          )}
          {o.type === "isp" && (
            <div>
              <p className="text-xs text-slate-500">Tenancies</p>
              <p className="text-sm font-medium text-slate-800 tabular-nums">{o.tenancies}</p>
            </div>
          )}
          <div>
            <p className="text-xs text-slate-500">{o.type === "vendor" ? "Fee / mo" : "Revenue / mo"}</p>
            <p className="text-sm font-medium text-slate-800 tabular-nums">
              {money(o.type === "vendor" ? o.monthly_fee : o.monthly_revenue)}
            </p>
          </div>
        </div>
      </div>
    );
  };

  const Section = ({ title, subtitle, items }) => (
    <div className="card overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100">
        <h2 className="card-title">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-6 text-xs text-slate-500">No organizations.</p>
      ) : (
        <div className="divide-y divide-slate-50">
          {items.map((o) => <OrgRow key={o.id} o={o} />)}
        </div>
      )}
    </div>
  );

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Organizations</h1>
          <p className="page-sub">Tower vendors and ISPs hosted on the platform</p>
        </div>
        {isSuperAdmin && (
          <button
            onClick={() => { setOnboarding(true); setNotice(""); }}
            className="btn-primary text-xs px-3 py-1.5 self-start sm:self-auto"
          >
            Onboard tenant
          </button>
        )}
      </div>

      {notice && (
        <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
          {notice}
        </div>
      )}
      {error && (
        <div className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Tower vendors", value: vendors.length },
          { label: "ISPs", value: isps.length },
          { label: "ISP revenue / mo", value: money(ispRevenue) },
          { label: "Vendor fees / mo", value: money(vendorFees) },
        ].map((s) => (
          <div key={s.label} className="card p-4">
            <p className="text-xs font-medium text-slate-500">{s.label}</p>
            <p className="text-xl font-medium text-slate-900 mt-1 tabular-nums">{s.value}</p>
          </div>
        ))}
      </div>

      <Section title="Platform owner" items={platform} />
      <Section
        title="Tower vendors"
        subtitle="Companies that own towers and are hosted on the platform"
        items={vendors}
      />
      <Section
        title="ISPs"
        subtitle="Operators renting capacity across towers"
        items={isps}
      />

      {onboarding && (
        <OnboardModal
          onClose={() => setOnboarding(false)}
          onDone={({ name, email }) => {
            setOnboarding(false);
            setError("");
            setNotice(`${name} onboarded. ${email} signs in with the initial password you set.`);
            load();
          }}
        />
      )}
    </div>
  );
}
