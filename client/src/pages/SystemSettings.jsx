import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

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
              <p className="text-xs text-slate-600 leading-relaxed">
                {source === "hardware"
                  ? "Readings arrive from the Arduino / ESP32 devices provisioned for each tower. Manual changes in the Control Center and Demo controls are rejected while this mode is active."
                  : "Readings come from manual changes in the Control Center and Demo controls. Device uploads are rejected until hardware is selected."}
              </p>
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
                <p className="text-[11px] text-slate-500">
                  Add devices for a tower on its detail page under{" "}
                  <Link to="/dashboard/sites" className="text-slate-700 underline decoration-slate-300 hover:decoration-slate-500">
                    Sites
                  </Link>
                  .
                </p>
              )}
            </div>
          </div>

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
              <p className="text-xs text-slate-600 leading-relaxed">
                Forecast rainfall and thunderstorm warnings feed flood risk scores and the
                Intelligence assistant. Turning this off stops all OpenWeather requests; flood risk
                then relies on on-site sensors only.
              </p>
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
