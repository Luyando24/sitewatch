import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";

export default function Commercial() {
  const { user, isIsp, isVendor } = useAuth();
  const hideVendorRevenue = user?.role === "admin";
  const [utilization, setUtilization] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [revenue, setRevenue] = useState([]);
  const [loading, setLoading] = useState(true);
  const EXPANSION_THRESHOLD = 50;

  const load = async () => {
    try {
      const [u, t, r] = await Promise.all([
        api.getTenantUtilization(),
        api.getTenants(),
        api.getTenantRevenue(),
      ]);
      setUtilization(u);
      setTenants(t);
      setRevenue(r);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const totalRevenue = revenue.reduce((sum, r) => sum + (r.monthly_revenue || 0), 0);
  const totalTenants = tenants.length;
  const expansionOpps = utilization.filter((u) => u.expansion_opportunity).length;

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading commercial data...</div>;

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div>
        <h1 className="page-title">
          {isIsp ? "My commercial" : "Commercial intelligence"}
        </h1>
        <p className="page-sub">
          {isIsp
            ? "Your contracted capacity and spend across connected towers"
            : isVendor
            ? "Tenants and revenue across your towers"
            : "Tenancy ratios, revenue and expansion opportunities"}
        </p>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card p-5">
          <p className="kpi-label">{isIsp ? "My tenancies" : "Total tenants"}</p>
          <p className="kpi-value">{totalTenants}</p>
          <p className="text-xs text-slate-500 mt-1">
            {isIsp ? "Across connected towers" : isVendor ? "Across your towers" : "Across all sites"}
          </p>
        </div>
        <div className="card p-5">
          <p className="kpi-label">{isIsp ? "Monthly spend" : "Monthly revenue"}</p>
          <p className="kpi-value">ZMW {(totalRevenue / 1000).toFixed(0)}K</p>
          <p className="text-xs text-slate-500 mt-1">
            {hideVendorRevenue ? "Platform-owned towers" : "Contracted"}
          </p>
        </div>
        <div className="card p-5">
          <p className="kpi-label">Expansion opportunities</p>
          <p className={`kpi-value ${expansionOpps > 0 ? "text-amber-600" : "text-slate-900"}`}>{expansionOpps}</p>
          <p className="text-xs text-slate-500 mt-1">Sites below {EXPANSION_THRESHOLD}% capacity</p>
        </div>
      </div>

      {/* Utilization chart */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Tenancy utilization by site</h3>
          <span className="text-xs text-slate-500">Share of capacity used</span>
        </div>
        <div className="card-body">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={utilization}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="site_id" tick={{ fontSize: 11, fill: "#64748b" }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} unit="%" />
              <Tooltip formatter={(v, n, p) => [`${v}% (${p.payload.tenant_count}/${p.payload.capacity})`, "Utilization"]} />
              <Bar dataKey="utilization_pct" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {utilization.map((u, i) => (
                  <Cell key={i} fill={u.expansion_opportunity ? "#d97706" : "#64748b"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="flex gap-4 mt-2 justify-center">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="status-lamp bg-[#64748b]" /> At or above threshold
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="status-lamp bg-[#d97706]" /> Expansion opportunity
            </div>
          </div>
        </div>
      </div>

      {/* Site utilization table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Site utilization</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Tenants</th>
                  <th>Capacity</th>
                  <th>Utilization</th>
                  <th>Flag</th>
                </tr>
              </thead>
              <tbody>
                {utilization.map((u) => (
                  <tr key={u.site_id}>
                    <td>
                      <p className="font-medium text-slate-800">{u.site_name}</p>
                      <p className="font-mono text-xs text-slate-500">{u.site_id}</p>
                    </td>
                    <td className="tabular-nums">{u.tenant_count}</td>
                    <td className="tabular-nums">{u.capacity}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="w-16 bg-slate-100 rounded-full h-1.5">
                          <div
                            className={`h-1.5 rounded-full ${u.expansion_opportunity ? "bg-amber-600" : "bg-slate-500"}`}
                            style={{ width: `${u.utilization_pct}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-700">{u.utilization_pct}%</span>
                      </div>
                    </td>
                    <td>
                      {u.expansion_opportunity ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                          <span className="status-lamp bg-amber-500" />Opportunity
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tenant list */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Tenant directory</h3>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Tenant</th>
                  <th>Site</th>
                  <th>Equipment</th>
                  <th>Revenue</th>
                </tr>
              </thead>
              <tbody>
                {tenants.map((t) => (
                  <tr key={t.id}>
                    <td className="font-medium text-slate-800">{t.tenant_name}</td>
                    <td className="font-mono text-xs text-slate-500">{t.site_id}</td>
                    <td className="text-xs text-slate-500">{t.equipment_type}</td>
                    <td className="text-xs font-mono tabular-nums text-slate-700">
                      {t.monthly_revenue == null ? "—" : `ZMW ${(t.monthly_revenue / 1000).toFixed(0)}K`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Revenue chart */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Monthly revenue by site</h3>
        </div>
        <div className="card-body">
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={revenue}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="site_id" tick={{ fontSize: 11, fill: "#64748b" }} />
              <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}K`} />
              <Tooltip formatter={(v) => [`ZMW ${(v / 1000).toFixed(1)}K`, "Revenue"]} />
              <Bar dataKey="monthly_revenue" fill="#475569" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
