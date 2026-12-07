export const POWER_SOURCES = [
  { key: "grid", label: "Grid" },
  { key: "solar", label: "Solar" },
  { key: "generator", label: "Generator" },
];

export const SENSORS = [
  { key: "grid_voltage", label: "Grid voltage", group: "Power" },
  { key: "diesel_level", label: "Diesel level", group: "Fuel" },
  { key: "generator_runtime", label: "Generator runtime", group: "Fuel" },
  { key: "temperature", label: "Temperature", group: "Environment" },
  { key: "humidity", label: "Humidity", group: "Environment" },
  { key: "rainfall", label: "Rainfall", group: "Environment" },
  { key: "water_level", label: "Water level", group: "Environment" },
  { key: "smoke", label: "Smoke", group: "Environment" },
  { key: "door_open", label: "Door", group: "Security" },
  { key: "motion", label: "Motion", group: "Security" },
  { key: "intrusion", label: "Intrusion", group: "Security" },
];

export const DEFAULT_CONFIG = {
  power_sources: POWER_SOURCES.map((s) => s.key),
  sensors: SENSORS.map((s) => s.key),
};

// Reads a tower's stored configuration, filling any missing keys so the
// editor always shows the same complete baseline the server applies.
export function configFromSite(site) {
  const stored = site?.config || {};
  return {
    power_sources: Array.isArray(stored.power_sources) && stored.power_sources.length
      ? stored.power_sources
      : [...DEFAULT_CONFIG.power_sources],
    sensors: Array.isArray(stored.sensors)
      ? stored.sensors
      : [...DEFAULT_CONFIG.sensors],
  };
}
