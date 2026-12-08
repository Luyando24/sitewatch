import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const GROUPS = [
  { key: "power", label: "Power", hint: "Grid outages and power-source failures" },
  { key: "environment", label: "Environment", hint: "Temperature, smoke, flooding and equipment faults" },
  { key: "fuel", label: "Fuel & generator", hint: "Low diesel, fuel theft and generator service" },
  { key: "security", label: "Security", hint: "Intrusion and unauthorised access" },
  { key: "weather", label: "Weather", hint: "Forecast flood and storm warnings" },
];

const fieldClass =
  "w-full text-sm px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 focus:ring-2 focus:ring-[#FFCC00]/40";

const PHONE_CHANNELS = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "sms", label: "SMS" },
];

const ZAMBIA_CODE = "+260";
const PHONE_STORAGE_PREFIX = "smarttower:alert-phones:";

function draftsFrom(routing) {
  return Object.fromEntries(
    GROUPS.map((group) => [group.key, (routing?.alert_emails?.[group.key] || []).join(", ")])
  );
}

function emptyPhoneDrafts() {
  return Object.fromEntries(
    PHONE_CHANNELS.map((channel) => [
      channel.key,
      Object.fromEntries(GROUPS.map((group) => [group.key, ""])),
    ])
  );
}

// WhatsApp and SMS are interface-only for now, so numbers live in this
// browser until delivery is connected to the alert pipeline.
function loadPhoneDrafts(orgId) {
  const drafts = emptyPhoneDrafts();
  if (!orgId) return drafts;
  try {
    const stored = JSON.parse(localStorage.getItem(PHONE_STORAGE_PREFIX + orgId) || "null");
    PHONE_CHANNELS.forEach((channel) => {
      GROUPS.forEach((group) => {
        const list = stored?.[channel.key]?.[group.key];
        if (Array.isArray(list)) drafts[channel.key][group.key] = list.join(", ");
      });
    });
  } catch {
    // Unreadable or unavailable storage falls back to empty drafts.
  }
  return drafts;
}

// Zambian mobile numbers are nine digits after +260. Numbers entered with a
// country code are kept as typed; a leading zero (local format) is dropped.
function normalizePhone(raw) {
  let digits = raw.replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+")) {
    return /^\+\d{8,15}$/.test(digits) ? { value: digits } : { error: true };
  }
  const national = digits.replace(/^0/, "");
  if (!/^\d{9}$/.test(national)) return { error: true };
  return { value: `${ZAMBIA_CODE}${national}` };
}

export default function AlertRouting() {
  const { isAdmin, user } = useAuth();
  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState(isAdmin ? "" : user?.orgId || "");
  const [routing, setRouting] = useState(null);
  const [drafts, setDrafts] = useState(draftsFrom(null));
  const [phoneDrafts, setPhoneDrafts] = useState(() => emptyPhoneDrafts());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    api.getOrganizations()
      .then((list) => {
        setOrgs(list);
        setOrgId((current) => current || list[0]?.id || "");
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, [isAdmin]);

  useEffect(() => {
    if (!orgId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setNotice("");
    setError("");
    setPhoneDrafts(loadPhoneDrafts(orgId));
    api.getOrgAlertEmails(orgId)
      .then((data) => {
        setRouting(data);
        setDrafts(draftsFrom(data));
      })
      .catch((e) => {
        setRouting(null);
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [orgId]);

  const setDraft = (key) => (e) => {
    setNotice("");
    setDrafts((prev) => ({ ...prev, [key]: e.target.value }));
  };

  const setPhoneDraft = (channel, key) => (e) => {
    setNotice("");
    setPhoneDrafts((prev) => ({
      ...prev,
      [channel]: { ...prev[channel], [key]: e.target.value },
    }));
  };

  const save = async (e) => {
    e.preventDefault();
    setNotice("");
    setError("");

    const alert_emails = {};
    for (const group of GROUPS) {
      const emails = drafts[group.key]
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (emails.length) alert_emails[group.key] = emails;
    }

    const phones = {};
    for (const channel of PHONE_CHANNELS) {
      phones[channel.key] = {};
      for (const group of GROUPS) {
        const numbers = [];
        const parts = (phoneDrafts[channel.key][group.key] || "")
          .split(/[,;\s]+/)
          .filter(Boolean);
        for (const part of parts) {
          const normalized = normalizePhone(part);
          if (normalized.error) {
            setError(`Invalid ${channel.label} number for ${group.label}: ${part}`);
            return;
          }
          if (!numbers.includes(normalized.value)) numbers.push(normalized.value);
        }
        if (numbers.length) phones[channel.key][group.key] = numbers;
      }
    }

    setSaving(true);
    try {
      const data = await api.updateOrgAlertEmails(orgId, { alert_emails });
      setRouting(data);
      setDrafts(draftsFrom(data));
      try {
        localStorage.setItem(PHONE_STORAGE_PREFIX + orgId, JSON.stringify(phones));
      } catch {
        // Storage can be unavailable in private mode; email routing still saves.
      }
      setPhoneDrafts(loadPhoneDrafts(orgId));
      setNotice("Routing saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin && !user?.orgId) {
    return (
      <div className="p-4 sm:p-6 animate-fade-in-up">
        <h1 className="page-title">Alert routing</h1>
        <p className="page-sub mt-1">This account is not attached to an organization.</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Alert routing</h1>
          <p className="page-sub">
            {isAdmin
              ? "Choose which addresses and phone numbers receive each alert group for an organization"
              : `Addresses and phone numbers that receive each alert group for ${routing?.name || user?.orgName || "your organization"}`}
          </p>
        </div>
        {isAdmin && orgs.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-500">
            Organization
            <select
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              className="text-sm px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-400 focus:ring-2 focus:ring-[#FFCC00]/40"
            >
              {orgs.map((org) => (
                <option key={org.id} value={org.id}>{org.name} · {org.type}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {loading ? (
        <div className="card p-5 text-sm text-slate-500">Loading routing...</div>
      ) : routing ? (
        <form onSubmit={save} className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h2 className="card-title">Recipients by alert group</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Alerts match the group for the tower owner and every ISP renting at the tower. Separate addresses and numbers with commas.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Phone numbers default to Zambia (+260) — enter 097 123 4567. WhatsApp and SMS are interface-only for now; numbers stay in this browser.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {GROUPS.map((group) => (
              <div key={group.key} className="px-5 py-4 space-y-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{group.label}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{group.hint}</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="block">
                    <span className="block text-xs text-slate-500 mb-1">Email</span>
                    <input
                      type="text"
                      value={drafts[group.key]}
                      onChange={setDraft(group.key)}
                      placeholder="noc@company.com"
                      className={fieldClass}
                      aria-label={`${group.label} email recipients`}
                    />
                  </label>
                  {PHONE_CHANNELS.map((channel) => (
                    <label key={channel.key} className="block">
                      <span className="block text-xs text-slate-500 mb-1">{channel.label}</span>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={phoneDrafts[channel.key][group.key]}
                        onChange={setPhoneDraft(channel.key, group.key)}
                        placeholder="097 123 4567"
                        className={fieldClass}
                        aria-label={`${group.label} ${channel.label} numbers`}
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="px-5 py-4 border-t border-slate-100 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs">
              {error ? (
                <span className="text-red-600">{error}</span>
              ) : notice ? (
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <span className="status-lamp bg-emerald-500" />
                  {notice}
                </span>
              ) : routing.email_configured === false ? (
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <span className="status-lamp bg-amber-500" />
                  Email delivery is not configured on the server; addresses are saved but no mail is sent yet
                </span>
              ) : (
                <span className="text-slate-400">Leave a group empty to stop sending it</span>
              )}
            </div>
            <button type="submit" disabled={saving} className="btn-primary self-start sm:self-auto">
              {saving ? "Saving…" : "Save routing"}
            </button>
          </div>
        </form>
      ) : (
        error && <div className="card p-5 text-sm text-red-600">{error}</div>
      )}
    </div>
  );
}
