import { Outlet, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../hooks/useSocket";
import { alertLabel } from "../lib/labels";
import { alertModuleForType } from "../lib/roles";
import { playAlertTone, unlockAudio } from "../lib/sound";
import { useState, useEffect } from "react";

const NAV = [
  { to: "/dashboard",              label: "Overview",     group: "Monitoring", module: "overview" },
  { to: "/dashboard/sites",        label: "Sites",        group: "Monitoring", module: "sites" },
  { to: "/dashboard/power",        label: "Power",        group: "Monitoring", module: "power" },
  { to: "/dashboard/fuel",         label: "Fuel & Gen",   group: "Monitoring", module: "fuel" },
  { to: "/dashboard/security",     label: "Security",     group: "Monitoring", module: "security" },
  { to: "/dashboard/cctv",         label: "CCTV",         group: "Monitoring", module: "cctv" },
  { to: "/dashboard/environment",  label: "Environment",  group: "Monitoring", module: "environment" },
  { to: "/dashboard/intelligence", label: "Intelligence", group: "Analysis",   module: "intelligence" },
  { to: "/dashboard/commercial",   label: "Commercial",   group: "Analysis",   module: "commercial" },
  { to: "/dashboard/reports",      label: "Reports",      group: "Analysis",   module: "reports" },
];

const getIcon = (label) => {
  const css = "w-4 h-4";
  switch(label) {
    case "Overview":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
        </svg>
      );
    case "Intelligence":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" />
          <path strokeLinecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
        </svg>
      );
    case "Sites":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
        </svg>
      );
    case "Power":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
      );
    case "Fuel & Gen":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
        </svg>
      );
    case "Security":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
      );
    case "Environment":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 3v10.158a4 4 0 106 0V3a3 3 0 10-6 0z" />
        </svg>
      );
    case "CCTV":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
        </svg>
      );
    case "Commercial":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case "Reports":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
        </svg>
      );
    case "Organizations":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M5 21V7l7-4 7 4v14M9 9h.01M9 13h.01M9 17h.01M15 9h.01M15 13h.01M15 17h.01" />
        </svg>
      );
    case "Alert routing":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75" />
        </svg>
      );
    case "Users":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
        </svg>
      );
    case "System settings":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <rect x="3" y="8" width="18" height="8" rx="4" />
          <circle cx="15.5" cy="12" r="2.25" />
        </svg>
      );
    case "Control center":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      );
    case "Admin":
      return (
        <svg className={css} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      );
    default:
      return null;
  }
};

export default function Layout() {
  const {
    user,
    logout,
    isAdmin,
    isIsp,
    canManageUsers,
    canManageAlertRouting,
    hasModule,
    roleLabel,
    orgName,
  } = useAuth();
  const navigate = useNavigate();
  const { connected, on } = useSocket();
  const [alertCount, setAlertCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem("sw360_sound") !== "off");

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    localStorage.setItem("sw360_sound", next ? "on" : "off");
    setSoundOn(next);
    if (next) {
      unlockAudio();
      playAlertTone("high");
    }
  };

  const navGroups = [];
  NAV.filter((item) => hasModule(item.module)).forEach((item) => {
    const entry = {
      ...item,
      display: isIsp && item.to === "/dashboard/sites" ? "My Towers" : item.label,
    };
    const group = navGroups.find((g) => g.title === item.group);
    if (group) group.items.push(entry);
    else navGroups.push({ title: item.group, items: [entry] });
  });

  useEffect(() => {
    // Show toast on new critical alerts, but only for channels this role can
    // open — a field technician has no business seeing intrusion toasts.
    on("alert", (alert) => {
      if (alert.severity !== "critical" && alert.severity !== "high") return;
      const section = alertModuleForType(alert.type);
      if (section && !hasModule(section)) return;
      const toastId = Date.now();
      setToasts((prev) => [...prev.slice(-3), { ...alert, id: toastId }]);
      setAlertCount((c) => c + 1);
      playAlertTone(alert.severity);
      setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== toastId)), 10000);
    });
  }, []);

  const handleLogout = async () => {
    // Wait for the session to clear so the public-only guard does not bounce
    // back into the dashboard on the way out.
    await logout();
    navigate("/");
  };

  const closeSidebar = () => setSidebarOpen(false);

  const renderNavItem = (item) =>
    item.to === "/dashboard/intelligence" ? (
      <a
        key={item.to}
        href={item.to}
        target="_blank"
        rel="noopener noreferrer"
        onClick={closeSidebar}
        className="nav-link"
        title="Open Intelligence in a new tab"
      >
        <span className="flex-shrink-0 leading-none">{getIcon(item.label)}</span>
        <span>{item.display}</span>
        <svg
          className="ml-auto h-3 w-3 flex-shrink-0 text-slate-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M9 7h8v8" />
        </svg>
      </a>
    ) : (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === "/dashboard"}
        onClick={closeSidebar}
        className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
      >
        <span className="flex-shrink-0 leading-none">{getIcon(item.label)}</span>
        <span>{item.display}</span>
      </NavLink>
    );

  const renderSidebarContent = (isMobile = false) => (
    <>
      {/* Logo */}
      <div className="px-4 py-5 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img src="/photos/sitewatch360-logo-thick.svg" alt="SiteWatch 360 Logo" className="w-9 h-9" />
          <div className="text-[15px] font-semibold text-slate-900 leading-none">
            SiteWatch <span className="text-yellow-600">360</span>
          </div>
        </div>
        {isMobile && (
          <button onClick={closeSidebar} className="text-gray-400 hover:text-gray-700 p-1">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-3 overflow-y-auto">
        {navGroups.map((group, gi) => (
          <div key={group.title} className={gi === 0 ? "" : "mt-4 pt-3 border-t border-slate-100"}>
            <p className="px-3 pb-1.5 text-[11px] font-medium text-slate-400">{group.title}</p>
            <div className="space-y-0.5">{group.items.map(renderNavItem)}</div>
          </div>
        ))}

        {(canManageUsers || canManageAlertRouting) && (
          <div className="mt-4 pt-3 border-t border-slate-100">
            <p className="px-3 pb-1.5 text-[11px] font-medium text-slate-400">Administration</p>
            <div className="space-y-0.5">
              {canManageUsers && (
                <NavLink
                  to="/dashboard/users"
                  onClick={closeSidebar}
                  className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                >
                  <span className="flex-shrink-0 leading-none">{getIcon("Users")}</span>
                  <span>Users & roles</span>
                </NavLink>
              )}
              {canManageAlertRouting && (
                <NavLink
                  to="/dashboard/alert-routing"
                  onClick={closeSidebar}
                  className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                >
                  <span className="flex-shrink-0 leading-none">{getIcon("Alert routing")}</span>
                  <span>Alert routing</span>
                </NavLink>
              )}
              {isAdmin && (
                <>
                  <NavLink
                    to="/dashboard/orgs"
                    onClick={closeSidebar}
                    className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                  >
                    <span className="flex-shrink-0 leading-none">{getIcon("Organizations")}</span>
                    <span>Organizations</span>
                  </NavLink>
                  <NavLink
                    to="/dashboard/system"
                    onClick={closeSidebar}
                    className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                  >
                    <span className="flex-shrink-0 leading-none">{getIcon("System settings")}</span>
                    <span>System settings</span>
                  </NavLink>
                  <NavLink
                    to="/dashboard/control-center"
                    onClick={closeSidebar}
                    className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                  >
                    <span className="flex-shrink-0 leading-none">{getIcon("Control center")}</span>
                    <span>Control center</span>
                  </NavLink>
                  <NavLink
                    to="/dashboard/admin"
                    onClick={closeSidebar}
                    className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                  >
                    <span className="flex-shrink-0 leading-none">{getIcon("Admin")}</span>
                    <span>Demo controls</span>
                  </NavLink>
                </>
              )}
            </div>
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-slate-200">
        <div className="flex items-center gap-2 px-2 py-2">
          <div className="w-7 h-7 rounded-full bg-yellow-100 flex items-center justify-center text-yellow-800 text-xs font-medium">
            {user?.name?.[0] || "U"}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-gray-800 truncate">{user?.name || "Operator"}</p>
            <p className="text-xs text-slate-500 truncate" title={orgName || roleLabel}>
              {roleLabel}{orgName ? ` · ${orgName}` : ""}
            </p>
          </div>
          <button onClick={handleLogout} className="text-slate-400 hover:text-slate-700 p-1" title="Log out">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12H3m0 0 4-4m-4 4 4 4M9 4h9a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9" />
            </svg>
            <span className="sr-only">Log out</span>
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-screen bg-[#f5f7fa] overflow-hidden relative">
      {/* ── Desktop Sidebar ────────────────────────────────────────────────── */}
      <aside className="w-56 bg-white border-r border-slate-200 flex flex-col flex-shrink-0 hidden md:flex">
        {renderSidebarContent(false)}
      </aside>

      {/* ── Mobile Sidebar Drawer ─────────────────────────────────────────── */}
      {/* Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden transition-opacity duration-300"
          onClick={closeSidebar}
        />
      )}
      {/* Drawer */}
      <aside
        className={`fixed inset-y-0 left-0 w-64 bg-white z-50 flex flex-col transition-transform duration-300 ease-in-out md:hidden ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        } shadow-xl`}
      >
        {renderSidebarContent(true)}
      </aside>

      {/* ── Main ──────────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            {/* Hamburger Button */}
            <button
              onClick={() => setSidebarOpen(true)}
              className="p-1 -ml-1 text-gray-500 hover:text-slate-900 md:hidden focus:outline-none"
              title="Open menu"
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            {/* Mobile Logo */}
            <div className="flex items-center gap-1.5 sm:hidden">
              <img src="/photos/sitewatch360-logo-thick.svg" alt="SiteWatch 360 Logo" className="w-7 h-7" />
              <span className="text-xs font-semibold text-gray-900 leading-tight">SiteWatch 360</span>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {/* Live indicator */}
            <div className="flex items-center gap-1.5 text-xs">
              <div className={`w-1.5 h-1.5 rounded-[1px] ${connected ? "bg-emerald-500 animate-pulse" : "bg-slate-300"}`} />
              <span className={connected ? "text-emerald-700 font-medium" : "text-slate-500"}>
                {connected ? "Live" : "Offline"}
              </span>
            </div>

            {/* Sound toggle */}
            <button
              onClick={toggleSound}
              className={`relative p-1 transition-colors ${soundOn ? "text-slate-600 hover:text-slate-900" : "text-slate-400 hover:text-slate-700"}`}
              title={soundOn ? "Mute alert sound" : "Enable alert sound"}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396.234-.847 1.058-1.354 1.938-1.354h2.24z" />
                {!soundOn && (
                  <path strokeLinecap="round" d="M3 3l18 18" />
                )}
              </svg>
              <span className="sr-only">{soundOn ? "Mute alert sound" : "Enable alert sound"}</span>
            </button>

            {/* Alert bell */}
            <button
              onClick={() => navigate("/dashboard/reports")}
              className="relative p-1 text-gray-500 hover:text-slate-900 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {alertCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-[10px] flex items-center justify-center font-medium">
                  {alertCount > 9 ? "9+" : alertCount}
                </span>
              )}
            </button>

            <div className="text-xs text-slate-500 hidden sm:block">{new Date().toLocaleDateString("en-GB", { dateStyle: "medium" })}</div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto bg-[#f5f7fa]">
          <Outlet />
        </main>
      </div>

      {/* ── Toast notifications ───────────────────────────────────────────── */}
      <div className="fixed bottom-4 right-4 space-y-2 z-50 w-80 max-w-[calc(100vw-2rem)]">
        {toasts.map((toast) => (
          <div key={toast.id} className="card p-3 animate-fade-in-up shadow-lg bg-white">
            <div className="flex items-start gap-2">
              <svg className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <div>
                <p className="text-xs font-medium text-slate-900">{toast.site_id} · {alertLabel(toast.type)}</p>
                <p className="text-xs text-slate-600 mt-0.5">{toast.message}</p>
              </div>
              <button onClick={() => setToasts((p) => p.filter((t) => t.id !== toast.id))} className="text-slate-400 hover:text-slate-600 ml-auto p-1 leading-none" title="Dismiss">×</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
