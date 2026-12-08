import { supabase } from "./supabase";
import { getAccessToken, refreshAccessToken } from "./session";

const API = import.meta.env.VITE_API_URL || "";

async function send(path, options, token) {
  return fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
}

// A 401 means the token the server saw was stale or revoked. Force a session
// refresh and retry once; sign out only when the refresh token is dead.
async function request(path, options = {}) {
  let res = await send(path, options, await getAccessToken());

  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed.token) {
      res = await send(path, options, refreshed.token);
    } else if (refreshed.expired && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Request failed");
  }
  return res.json();
}

async function download(path, filename) {
  const token = await getAccessToken();
  let res = await fetch(`${API}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (!refreshed.token) {
      if (refreshed.expired && supabase) await supabase.auth.signOut().catch(() => {});
      throw new Error("Download failed");
    }
    res = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${refreshed.token}` },
    });
  }
  if (!res.ok) throw new Error("Download failed");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  // Aggregate screen payloads (cached server-side, stale-while-revalidate)
  getOverview: (fresh)      => request(`/api/overview${fresh ? "?fresh=1" : ""}`),
  getEnvironment: (siteId, fresh) =>
    request(`/api/environment/${encodeURIComponent(siteId)}${fresh ? "?fresh=1" : ""}`),

  // Sites
  getSites: ()              => request("/api/sites"),
  getSite: (id)             => request(`/api/sites/${id}`),
  getSiteUptime: (id, days) => request(`/api/sites/${id}/uptime?days=${days}`),
  createSite: (body)        => request("/api/sites", { method: "POST", body: JSON.stringify(body) }),
  updateSite: (id, body)    => request(`/api/sites/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSite: (id)          => request(`/api/sites/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // Readings
  getReadings: (params)     => request(`/api/readings?${new URLSearchParams(params)}`),
  getLatest: (siteId)       => request(`/api/readings/latest?site_id=${siteId}`),
  getPowerTimeline: (siteId)=> request(`/api/readings/power-source-timeline?site_id=${siteId}`),
  getPowerUtilization: (siteId, period) =>
    request(`/api/readings/power-utilization?site_id=${siteId}&period=${period}`),
  getFloodRisk: ()          => request("/api/readings/flood-risk"),

  // Alerts
  getAlerts: (params = {})  => request(`/api/alerts?${new URLSearchParams(params)}`),
  getAlertSummary: ()       => request("/api/alerts/summary"),
  acknowledgeAlert: (id)    => request(`/api/alerts/${id}/acknowledge`, { method: "PATCH", body: JSON.stringify({}) }),
  resolveAlert: (id)        => request(`/api/alerts/${id}/resolve`, { method: "PATCH", body: JSON.stringify({}) }),

  // Tenants
  getTenants: (siteId)      => request(`/api/tenants${siteId ? `?site_id=${siteId}` : ""}`),
  getTenantUtilization: ()  => request("/api/tenants/utilization"),
  getTenantRevenue: ()      => request("/api/tenants/revenue"),

  // Reports
  getExecutive: ()          => request("/api/reports/executive"),
  getSLAReport: (params)    => request(`/api/reports/sla?${new URLSearchParams(params || {})}`),
  downloadSLACSV: ()        => download("/api/reports/sla/csv", `sla_report_${Date.now()}.csv`),
  getPredictive: (refresh, ai) => {
    const params = new URLSearchParams();
    if (refresh) params.set("refresh", "1");
    if (ai) params.set("ai", "1");
    const qs = params.toString();
    return request(`/api/reports/predictive${qs ? `?${qs}` : ""}`);
  },

  // Network intelligence assistant
  getAssistantStatus: ()    => request("/api/assistant/status"),
  getAssistantInsights: ()  => request("/api/assistant/insights"),
  askAssistant: (body)      => request("/api/assistant/chat", { method: "POST", body: JSON.stringify(body) }),

  // Public documentation assistant (docs-first grounding)
  docsChat: (body)          => request("/api/docs/chat", { method: "POST", body: JSON.stringify(body) }),

  // Organizations (admin)
  getOrganizations: ()      => request("/api/orgs"),
  onboardTenant: (body)     => request("/api/orgs", { method: "POST", body: JSON.stringify(body) }),
  getOrgAlertEmails: (id)   => request(`/api/orgs/${encodeURIComponent(id)}/alert-emails`),
  updateOrgAlertEmails: (id, body) =>
    request(`/api/orgs/${encodeURIComponent(id)}/alert-emails`, { method: "PATCH", body: JSON.stringify(body) }),

  // Users & roles (admin / org_admin)
  getUsers: (orgId)         => request(`/api/users${orgId ? `?org_id=${encodeURIComponent(orgId)}` : ""}`),
  createUser: (body)        => request("/api/users", { method: "POST", body: JSON.stringify(body) }),
  updateUser: (id, body)    => request(`/api/users/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),

  // Admin
  injectReading: (body)     => request("/api/admin/inject", { method: "POST", body: JSON.stringify(body) }),
  triggerScenario: (body)   => request("/api/admin/scenario", { method: "POST", body: JSON.stringify(body) }),
  getAdminSettings: ()      => request("/api/admin/settings"),
  updateAdminSettings: (body) => request("/api/admin/settings", { method: "PATCH", body: JSON.stringify(body) }),

  // Hardware devices (per tower)
  getDevices: (siteId)      => request(`/api/devices?site_id=${encodeURIComponent(siteId)}`),
  createDevice: (body)      => request("/api/devices", { method: "POST", body: JSON.stringify(body) }),
  seedDevices: (siteId)     => request("/api/devices/seed", { method: "POST", body: JSON.stringify({ site_id: siteId }) }),
  updateDevice: (id, body)  => request(`/api/devices/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  rotateDeviceKey: (id)     => request(`/api/devices/${encodeURIComponent(id)}/rotate`, { method: "POST" }),
};
