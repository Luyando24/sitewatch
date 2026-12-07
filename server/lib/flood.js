/**
 * Flood risk model for tower sites.
 *
 * Two environmental signals drive it: standing water around the site
 * (`water_level`, cm) and rainfall intensity (`rainfall`, mm/h). Water level
 * leads; heavy rain escalates a site that already has water. Keep the bands in
 * sync with client/src/lib/flood.js, which renders the same assessment live.
 */

const LEVEL_FLOOR = { normal: 0, watch: 30, warning: 55, critical: 75 };

function riskLevel(waterLevel, rainfall) {
  const water = Number(waterLevel) || 0;
  const rain = Number(rainfall) || 0;

  if (water >= 30 || (water >= 15 && rain >= 20)) return "critical";
  if (water >= 15 || (water >= 5 && rain >= 40)) return "warning";
  if (water >= 5 || rain >= 20) return "watch";
  return "normal";
}

function riskScore(waterLevel, rainfall) {
  const water = Math.min(70, (Math.max(0, Number(waterLevel) || 0) / 40) * 70);
  const rain = Math.min(30, (Math.max(0, Number(rainfall) || 0) / 80) * 30);
  return Math.round(water + rain);
}

function assessFlood({ waterLevel, rainfall } = {}) {
  const level = riskLevel(waterLevel, rainfall);
  return {
    level,
    score: Math.max(riskScore(waterLevel, rainfall), LEVEL_FLOOR[level]),
  };
}

// `values` is oldest → newest. Below 3 samples there is no trustworthy trend.
function trendFrom(values) {
  if (!Array.isArray(values) || values.length < 3) return "steady";
  const delta = Number(values[values.length - 1]) - Number(values[0]);
  if (!Number.isFinite(delta) || Math.abs(delta) < 2) return "steady";
  return delta > 0 ? "rising" : "falling";
}

module.exports = { assessFlood, trendFrom, riskLevel, riskScore };
