import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const TYPE_META = {
  platform: { label: "Platform", lamp: "bg-amber-500" },
  vendor:   { label: "Vendor",   lamp: "bg-slate-400" },
  isp:      { label: "ISP",      lamp: "bg-emerald-500" },
};

const ROLE_LABELS = {
  admin: "Administrator",
  vendor: "Tower Operator",
  isp: "ISP Operator",
  org_admin: "Organization Admin",
};

const REGISTER_ROLES = {
  platform: ["admin"],
  vendor: ["vendor", "org_admin"],
  isp: ["isp", "org_admin"],
};

const fmtDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "—";

const money = (n) => {
  const v = Number(n || 0);
  return v >= 1000
    ? `ZMW ${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K`
    : `ZMW ${v.toLocaleString("en-US")}`;
};

export default function Organizations() {
  const { isSuperAdmin } = useAuth();
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [registerOrgId, setRegisterOrgId] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regRole, setRegRole] = useState("");
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState("");
  const [regResult, setRegResult] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.getOrganizations()
      .then(setOrgs)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const openRegister = (org) => {
    setRegisterOrgId(org.id);
    setRegRole(REGISTER_ROLES[org.type]?.[0] || "");
    setRegEmail("");
    setRegError("");
    setRegResult(null);
    setCopied(false);
  };

  const registerAccount = async (e) => {
    e.preventDefault();
    setRegError("");
    setRegResult(null);
    setCopied(false);
    setRegBusy(true);
    try {
      const result = await api.createInvite({ email: regEmail, role: regRole, org_id: registerOrgId });
      setRegResult(result);
      setRegEmail("");
    } catch (err) {
      setRegError(err.message);
    } finally {
      setRegBusy(false);
    }
  };

  const copyInviteLink = async () => {
    if (!regResult) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${regResult.signup_path}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setRegError("Could not copy to the clipboard");
    }
  };

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading organizations...</div>;
  if (error) return <div className="p-8 text-sm text-red-600">{error}</div>;

  const platform = orgs.filter((o) => o.type === "platform");
  const vendors = orgs.filter((o) => o.type === "vendor");
  const isps = orgs.filter((o) => o.type === "isp");
  const ispRevenue = isps.reduce((s, o) => s + (o.monthly_revenue || 0), 0);
  const vendorFees = vendors.reduce((s, o) => s + (o.monthly_fee || 0), 0);

  const OrgRow = ({ o }) => {
    const meta = TYPE_META[o.type] || TYPE_META.vendor;
    const open = registerOrgId === o.id;
    const roles = REGISTER_ROLES[o.type] || [];
    return (
      <div>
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
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => (open ? setRegisterOrgId("") : openRegister(o))}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline underline-offset-4 flex-shrink-0"
            >
              {open ? "Close" : "Register account"}
            </button>
          )}
        </div>

        {open && (
          <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-4">
            <p className="text-xs text-slate-500 mb-3">
              Register an account for {o.name}. The invite is tied to one email address and expires after
              seven days. The account stays pending until you approve it in Users &amp; roles.
            </p>

            <form onSubmit={registerAccount} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="register-email">
                  Email address
                </label>
                <input
                  id="register-email"
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="new.user@company.com"
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="register-role">
                  Role
                </label>
                <select
                  id="register-role"
                  value={regRole}
                  onChange={(e) => setRegRole(e.target.value)}
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>{ROLE_LABELS[role] || role}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={regBusy || !regRole}
                  className="btn-primary py-2 text-xs disabled:opacity-50"
                >
                  {regBusy ? "Generating..." : "Generate invite"}
                </button>
                <button
                  type="button"
                  onClick={() => setRegisterOrgId("")}
                  className="btn-secondary py-2 text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>

            {regError && (
              <p className="mt-3 text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{regError}</p>
            )}

            {regResult && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="status-lamp bg-emerald-500" />
                      <p className="text-xs font-medium text-slate-800">Invite ready for {regResult.email}</p>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Expires {fmtDate(regResult.expires_at)} · {regResult.org.name}
                    </p>
                  </div>
                  <button
                    onClick={copyInviteLink}
                    className="btn-secondary py-1.5 text-xs self-start sm:self-auto"
                  >
                    {copied ? "Link copied" : "Copy sign-up link"}
                  </button>
                </div>
                <p className="mt-2 text-[10px] font-mono text-slate-400 break-all" title="Invite code">
                  {regResult.code}
                </p>
              </div>
            )}
          </div>
        )}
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
      <div>
        <h1 className="page-title">Organizations</h1>
        <p className="page-sub">Tower vendors and ISPs hosted on the platform</p>
      </div>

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
    </div>
  );
}
