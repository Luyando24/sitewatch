const ALERT_LABELS = {
  intrusion: "Intrusion detected",
  equipment_fault: "Equipment fault",
  fuel_theft: "Fuel theft",
  high_temperature: "High temperature",
  low_fuel: "Low fuel",
  power_outage: "Power outage",
  smoke: "Smoke detected",
  fire_smoke: "Smoke detected",
  flooding: "Flooding",
  flood_watch: "Flood risk",
  weather_alert: "Weather warning",
};

export function alertLabel(type = "") {
  if (ALERT_LABELS[type]) return ALERT_LABELS[type];
  const words = type.replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Alert";
}

// Sensor values can reach alert messages as long floats (45.09999999999966).
export function tidyMessage(message = "") {
  return message.replace(/\d+\.\d{2,}/g, (n) => Number(n).toFixed(1));
}
