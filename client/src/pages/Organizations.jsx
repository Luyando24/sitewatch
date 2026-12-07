import { useEffect, useState } from "react";
import { api } from "../lib/api";

const TYPE_META = {
  platform: { label: "Platform", lamp: "bg-amber-500" },
  vendor:   { label: "Vendor",   lamp: "bg-slate-400" },
  isp:      { label: "ISP",      lamp: "bg-emerald-500" },
};

const money = (n) => {
  const v = Number(n || 0);
  return v >= 1000
    ? `ZMW ${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K`
    : `ZMW ${v.toLocaleString("en-US")}`;
};

export default function Organizations() {
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getOrganizations()
      .then(setOrgs)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading organizations...</div>;
  if (error) return <div className="p-8 text-sm text-red-600">{error}</div>;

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
