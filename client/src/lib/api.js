const API = import.meta.env.VITE_API_URL || "";

async function request(path, options = {}) {
  const token = localStorage.getItem("sw360_token");
  const res = await fetch(`${API}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Request failed");
  }
  return res.json();
}

async function download(path, filename) {
  const token = localStorage.getItem("sw360_token");
  const res = await fetch(`${API}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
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
  // Sites
  getSites: ()              => request("/api/sites"),
  getSite: (id)             => request(`/api/sites/${id}`),
  getSiteUptime: (id, days) => request(`/api/sites/${id}/uptime?days=${days}`),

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
  getPredictive: ()         => request("/api/reports/predictive"),

  // Network intelligence assistant
  getAssistantStatus: ()    => request("/api/assistant/status"),
  getAssistantInsights: ()  => request("/api/assistant/insights"),
  askAssistant: (body)      => request("/api/assistant/chat", { method: "POST", body: JSON.stringify(body) }),

  // Organizations (admin)
  getOrganizations: ()      => request("/api/orgs"),

  // Sign up with an organization invite code
  signup: (body)            => request("/api/signup", { method: "POST", body: JSON.stringify(body) }),

  // Users & roles (admin / org_admin)
  getUsers: (orgId)         => request(`/api/users${orgId ? `?org_id=${encodeURIComponent(orgId)}` : ""}`),
  updateUser: (id, body)    => request(`/api/users/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  createInvite: (body)      => request("/api/users/invites", { method: "POST", body: JSON.stringify(body) }),

  // Admin
  injectReading: (body)     => request("/api/admin/inject", { method: "POST", body: JSON.stringify(body) }),
  triggerScenario: (body)   => request("/api/admin/scenario", { method: "POST", body: JSON.stringify(body) }),
};
