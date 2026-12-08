import { useEffect, useState } from "react";
import { api } from "../lib/api";
import SiteDevicesCard from "../components/SiteDevicesCard";
import { useSitesQuery } from "../hooks/queries";

const SOURCES = [
  {
    value: "control_center",
    label: "Control center",
    hint: "Manual edits",
  },
  {
    value: "hardware",
    label: "Hardware",
    hint: "Arduino / ESP32 devices",
  },
];

export default function SystemSettings() {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deviceSiteId, setDeviceSiteId] = useState("");

  const { data: sitesData } = useSitesQuery();
  const sites = sitesData || [];

  useEffect(() => {
    const list = sitesData || [];
    if (!list.length) return;
    if (!deviceSiteId || !list.some((s) => s.id === deviceSiteId)) {
      setDeviceSiteId(list[0].id);
    }
  }, [sitesData, deviceSiteId]);

  useEffect(() => {
    api.getAdminSettings()
      .then(setSettings)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const save = async (patch, message) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      setSettings(await api.updateAdminSettings(patch));
      setNotice(message);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const source = settings?.data_source === "hardware" ? "hardware" : "control_center";

  const setSource = (value) => {
    if (!settings || source === value) return;
    save(
      { data_source: value },
      value === "hardware"
        ? "Readings now come from hardware devices"
        : "Readings now come from the Control Center"
    );
  };

  const setWeather = (enabled) => {
    if (!settings || settings.weather_enabled === enabled) return;
    save({ weather_enabled: enabled }, enabled ? "Weather data enabled" : "Weather data disabled");
  };

  const enabled = settings?.weather_enabled !== false;
  const keyConfigured = Boolean(settings?.weather_api_configured);
  const lamp = !enabled ? "bg-slate-300" : keyConfigured ? "bg-emerald-500" : "bg-amber-500";
  const statusLabel = !enabled ? "Disabled" : keyConfigured ? "Enabled" : "No API key";

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div>
        <h1 className="page-title">System settings</h1>
        <p className="page-sub">Platform-wide integrations and data sources</p>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading settings...</p>
      ) : (
        <div className="space-y-5 max-w-2xl">
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Data source</h2>
                <p className="text-xs text-slate-500 mt-0.5">Where tower readings and alerts come from</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <span className={`status-lamp ${source === "hardware" ? "bg-emerald-500" : "bg-slate-400"}`} />
                {source === "hardware" ? "Hardware" : "Control center"}
              </span>
            </div>
            <div className="px-5 py-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800">Active source</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Only one source writes at a time. Switching takes effect immediately.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden flex-shrink-0">
                  {SOURCES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      disabled={saving}
                      onClick={() => setSource(option.value)}
                      title={option.hint}
                      className={`text-xs px-3 py-1.5 font-medium transition-colors disabled:opacity-50 ${
                        source === option.value
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              {source === "hardware" && (
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-800">Tower</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Devices are registered per tower</p>
                  </div>
                  {sites.length ? (
                    <select
                      value={deviceSiteId}
                      onChange={(e) => setDeviceSiteId(e.target.value)}
                      className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 max-w-[260px]"
                    >
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>{s.name} · {s.id}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-[11px] text-slate-500">No towers yet</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {source === "hardware" && deviceSiteId && (
            <SiteDevicesCard key={deviceSiteId} siteId={deviceSiteId} />
          )}

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Weather data</h2>
                <p className="text-xs text-slate-500 mt-0.5">OpenWeather forecast feed</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <span className={`status-lamp ${lamp}`} />
                {statusLabel}
              </span>
            </div>
            <div className="px-5 py-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800">Use OpenWeather forecasts</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {keyConfigured
                      ? "API key configured on the server"
                      : "No API key on the server — weather stays off until OPENWEATHER_API_KEY is set"}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden flex-shrink-0">
                  {[
                    { value: true, label: "On" },
                    { value: false, label: "Off" },
                  ].map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      disabled={saving}
                      onClick={() => setWeather(option.value)}
                      className={`text-xs px-3 py-1.5 font-medium transition-colors disabled:opacity-50 ${
                        enabled === option.value
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {saving && <p className="text-xs text-slate-500">Saving...</p>}
          {notice && <p className="text-xs text-emerald-700">{notice}</p>}
          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>
          )}
        </div>
      )}
    </div>
  );
}
