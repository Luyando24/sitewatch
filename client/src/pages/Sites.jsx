import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useSocket } from "../hooks/useSocket";
import { useAuth } from "../context/AuthContext";
import { useSitesQuery, qk } from "../hooks/queries";
import SiteFormModal from "../components/SiteFormModal";

const STATUS_CONFIG = {
  up:       { dot: "bg-emerald-500", label: "Online"   },
  down:     { dot: "bg-red-500",     label: "Offline"  },
  degraded: { dot: "bg-amber-500",   label: "Degraded" },
};

export default function Sites() {
  const { isIsp, can } = useAuth();
  const { data, isLoading } = useSitesQuery();
  const sites = data || [];
  const [filter, setFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const { on } = useSocket();
  const queryClient = useQueryClient();

  useEffect(() => {
    on("site_status", ({ siteId, status }) => {
      queryClient.setQueryData(qk.sites, (prev) =>
        (prev || []).map((s) => (s.id === siteId ? { ...s, status } : s))
      );
      queryClient.invalidateQueries({ queryKey: qk.overview });
    });
  }, []);

  const filtered = filter === "all" ? sites : sites.filter((s) => s.status === filter);

  if (isLoading) return <div className="p-8 text-sm text-slate-600">Loading sites...</div>;

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">{isIsp ? "My towers" : "Sites"}</h1>
          <p className="page-sub">
            {isIsp ? `${sites.length} towers you're connected to` : `${sites.length} infrastructure sites`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {["all", "up", "degraded", "down"].map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${
                filter === f ? "bg-[#FFCC00] text-slate-950 font-semibold" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
          {can("manageSites") && (
            <button onClick={() => setCreating(true)} className="btn-primary text-xs px-3 py-1.5 ml-1">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              New tower
            </button>
          )}
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: "Online", count: sites.filter((s) => s.status === "up").length, lamp: "bg-emerald-500" },
          { label: "Degraded", count: sites.filter((s) => s.status === "degraded").length, lamp: "bg-amber-500" },
          { label: "Offline", count: sites.filter((s) => s.status === "down").length, lamp: "bg-red-500" },
        ].map((stat) => (
          <div key={stat.label} className="card p-4 flex items-center gap-3">
            <div className={`status-lamp w-2.5 h-2.5 ${stat.lamp}`} />
            <div>
              <p className="text-xl font-medium text-slate-900 tabular-nums">{stat.count}</p>
              <p className="text-xs text-slate-500">{stat.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Site grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((site) => {
          const cfg = STATUS_CONFIG[site.status] || STATUS_CONFIG.up;
          return (
            <Link
              key={site.id}
              to={`/dashboard/sites/${site.id}`}
              className="card p-5 hover:border-slate-300 hover:shadow-md transition-colors group"
            >
              {/* Site header */}
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <h3 className="text-sm font-medium text-slate-900 group-hover:underline underline-offset-4">
                    {site.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">{site.id} · {site.owner?.name || "Unassigned"}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 flex-shrink-0">
                  <span className={`status-lamp ${cfg.dot}`} />
                  {cfg.label}
                </span>
              </div>

              {/* Location */}
              <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-3 font-mono">
                <svg className="w-3.5 h-3.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span>{site.latitude?.toFixed(4)}, {site.longitude?.toFixed(4)}</span>
              </div>

              {/* Stats row */}
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <div className="text-center">
                  <p className="text-xs text-slate-500">Capacity</p>
                  <p className="text-sm font-medium text-slate-800 tabular-nums">{site.capacity}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-slate-500">Alerts</p>
                  <p className={`text-sm font-medium tabular-nums ${site.active_alerts > 0 ? "text-slate-800" : "text-slate-400"}`}>
                    {site.active_alerts || 0}
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-slate-500">Sensors</p>
                  <p className="text-sm font-medium text-slate-800 tabular-nums">{site.config?.sensors?.length ?? 0}</p>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {creating && (
        <SiteFormModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            queryClient.invalidateQueries({ queryKey: qk.sites });
            queryClient.invalidateQueries({ queryKey: qk.overview });
          }}
        />
      )}
    </div>
  );
}
