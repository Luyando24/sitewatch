/**
 * Alert notification fan-out — email via Resend.
 * Driven by env vars; when the API key or recipients are absent the module
 * stays inert so local and demo installs keep working without mail credentials.
 */
const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "SiteWatch 360 <onboarding@resend.dev>";

const SEVERITY_LABELS = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

let disabledNoticeShown = false;

function parseList(value) {
  return String(value || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function collectRecipients(extra = [], includeGlobal = true) {
  const global = includeGlobal ? parseList(process.env.ALERT_EMAIL_TO) : [];
  const all = [...global, ...extra.map((s) => String(s || "").trim().toLowerCase())];
  return [...new Set(all.filter(Boolean))];
}

function isEnabled() {
  return Boolean(process.env.RESEND_API_KEY);
}

function buildBody(alert, when) {
  const severity = SEVERITY_LABELS[alert.severity] || alert.severity;
  const lines = [
    `Site: ${alert.site_id}`,
    `Severity: ${severity}`,
    `Type: ${alert.type.replace(/_/g, " ")}`,
    `Message: ${alert.message}`,
    `Time: ${when}`,
  ];
  return {
    subject: `[${severity}] ${alert.site_id} — ${alert.type.replace(/_/g, " ")}`,
    text: lines.join("\n"),
    html: `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;color:#0f172a;line-height:1.6">
  <p style="margin:0 0 12px"><strong>${escapeHtml(severity)} alert</strong> on ${escapeHtml(alert.site_id)}</p>
  <p style="margin:0 0 12px">${escapeHtml(alert.message)}</p>
  <table style="border-collapse:collapse;font-size:13px;color:#475569">
    <tr><td style="padding:2px 12px 2px 0">Site</td><td>${escapeHtml(alert.site_id)}</td></tr>
    <tr><td style="padding:2px 12px 2px 0">Type</td><td>${escapeHtml(alert.type.replace(/_/g, " "))}</td></tr>
    <tr><td style="padding:2px 12px 2px 0">Time</td><td>${escapeHtml(when)}</td></tr>
  </table>
</div>`,
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

// `includeGlobal` is false for tenant-owned towers: the platform owner's
// ALERT_EMAIL_TO mailbox only covers towers owned by the platform organization.
async function sendAlertEmail(alert, extraRecipients = [], { includeGlobal = true } = {}) {
  const to = collectRecipients(extraRecipients, includeGlobal);
  if (!isEnabled() || !to.length) {
    if (!disabledNoticeShown) {
      console.log("Email alerts disabled — set RESEND_API_KEY and ALERT_EMAIL_TO or organization alert routing to enable");
      disabledNoticeShown = true;
    }
    return { sent: false, reason: "not-configured" };
  }

  const when = new Date().toLocaleString("en-GB", { timeZone: "Africa/Lusaka" });
  const { subject, text, html } = buildBody(alert, when);

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.ALERT_EMAIL_FROM || process.env.RESEND_FROM_ADDRESS || DEFAULT_FROM,
        to,
        subject,
        text,
        html,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const reason = body.message || `${res.status} ${res.statusText}`;
      console.error("Alert email failed:", reason);
      return { sent: false, reason };
    }

    return { sent: true };
  } catch (err) {
    console.error("Alert email failed:", err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = { sendAlertEmail, emailAlertsEnabled: isEnabled };
