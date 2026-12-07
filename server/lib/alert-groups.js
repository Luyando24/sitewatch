/**
 * Alert groups — the units an organization routes email addresses by.
 * Grouping mirrors the monitoring sections (Power, Environment, Fuel,
 * Security) plus forecast-driven weather warnings.
 */
const ALERT_GROUPS = {
  power: ["power_outage", "grid_outage"],
  environment: ["high_temperature", "fire_smoke", "smoke", "flooding", "flood_watch", "equipment_fault"],
  fuel: ["low_fuel", "fuel_theft", "maintenance_due"],
  security: ["intrusion", "intrusion_detected"],
  weather: ["weather_alert"],
};

const GROUP_KEYS = Object.keys(ALERT_GROUPS);
const MAX_PER_GROUP = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function alertGroup(type) {
  const key = Object.keys(ALERT_GROUPS).find((group) => ALERT_GROUPS[group].includes(type));
  return key || null;
}

// Read side: tolerate null, arrays or partial maps and always return
// { group: [address, ...] } with only the known groups.
function normalizeAlertEmails(value) {
  const result = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  GROUP_KEYS.forEach((group) => {
    const list = value[group];
    if (!Array.isArray(list)) return;
    const emails = [...new Set(
      list
        .filter((email) => typeof email === "string")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    )];
    if (emails.length) result[group] = emails;
  });
  return result;
}

// Write side: validate a client-supplied map. Unknown groups are rejected so
// typos do not silently disappear. Empty arrays mean "stop sending this group".
function parseAlertEmailsInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "alert_emails must be an object keyed by alert group" };
  }

  const unknown = Object.keys(input).filter((key) => !GROUP_KEYS.includes(key));
  if (unknown.length) {
    return { error: `Unknown alert group: ${unknown[0]}` };
  }

  const value = {};
  for (const group of GROUP_KEYS) {
    if (input[group] === undefined) continue;
    const list = input[group];
    if (!Array.isArray(list)) {
      return { error: `Addresses for ${group} must be a list` };
    }

    const emails = [];
    for (const raw of list) {
      const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (!EMAIL_RE.test(email)) {
        return { error: `Invalid email address for ${group}` };
      }
      if (!emails.includes(email)) emails.push(email);
    }

    if (emails.length > MAX_PER_GROUP) {
      return { error: `At most ${MAX_PER_GROUP} addresses per alert group` };
    }
    if (emails.length) value[group] = emails;
  }

  return { value };
}

module.exports = {
  ALERT_GROUPS,
  GROUP_KEYS,
  MAX_PER_GROUP,
  alertGroup,
  normalizeAlertEmails,
  parseAlertEmailsInput,
};
