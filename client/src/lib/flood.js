/**
 * Flood risk model — mirrors server/lib/flood.js so live socket readings and
 * the flood-risk API agree on the same bands. Keep both in sync.
 */

const LEVEL_FLOOR = { normal: 0, watch: 30, warning: 55, critical: 75 };

export const FLOOD_META = {
  normal: { label: "Normal", lamp: "bg-emerald-500", text: "text-slate-700", value: "text-slate-900" },
  watch: { label: "Watch", lamp: "bg-amber-500", text: "text-amber-700", value: "text-amber-700" },
  warning: { label: "Warning", lamp: "bg-orange-500", text: "text-orange-700", value: "text-orange-700" },
  critical: { label: "Critical", lamp: "bg-red-500", text: "text-red-600", value: "text-red-600" },
};

export const FLOOD_IMPACT = {
  normal: "No flood stress. Water level and rainfall are inside operating limits.",
  watch: "Heavy rain or shallow standing water. Backhaul and grid power still have margin — keep monitoring.",
  warning: "Water is approaching equipment level. Power cabinets and backhaul links are exposed; stage mitigation.",
  critical: "Site flooding. Expect cabinet inundation, grid loss and backhaul outage — dispatch mitigation now.",
};

export function assessFlood({ waterLevel, rainfall } = {}) {
  const water = Number(waterLevel) || 0;
  const rain = Number(rainfall) || 0;

  let level = "normal";
  if (water >= 30 || (water >= 15 && rain >= 20)) level = "critical";
  else if (water >= 15 || (water >= 5 && rain >= 40)) level = "warning";
  else if (water >= 5 || rain >= 20) level = "watch";

  const raw =
    Math.min(70, (Math.max(0, water) / 40) * 70) + Math.min(30, (Math.max(0, rain) / 80) * 30);

  return { level, score: Math.max(Math.round(raw), LEVEL_FLOOR[level]) };
}

// `values` is oldest → newest.
export function floodTrend(values) {
  if (!Array.isArray(values) || values.length < 3) return "steady";
  const delta = Number(values[values.length - 1]) - Number(values[0]);
  if (!Number.isFinite(delta) || Math.abs(delta) < 2) return "steady";
  return delta > 0 ? "rising" : "falling";
}
