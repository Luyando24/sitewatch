/*
 * SiteWatch 360 — tower sensor node (ESP32)
 *
 * Posts a batch of readings to the SiteWatch API over HTTPS every 30 seconds.
 * The device key identifies the tower, so no tower ID is needed here.
 *
 * 1. Fill in the configuration block below.
 * 2. Register the device on the tower page in SiteWatch and copy its key once.
 * 3. Replace the placeholder read*() functions with your sensor drivers.
 *
 * See ../README.md for the payload schema, metric ranges and status codes.
 */
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

// ── Configuration ────────────────────────────────────────────────────────────
// Prefer a secrets.h file for these on shared machines; it is git-ignored.
const char *WIFI_SSID = "YOUR_WIFI_NAME";
const char *WIFI_PASS = "YOUR_WIFI_PASSWORD";

// API origin only, no trailing slash. Use https:// in production.
const char *API_URL = "https://sitewatch360-api.fly.dev";

// Shown once when the device is created or its key is rotated.
const char *DEVICE_KEY = "swd_PASTE_DEVICE_KEY_HERE";

const unsigned long POST_INTERVAL_MS = 30000UL;  // 8 readings / 30 s ≈ 16 per minute
const uint8_t DOOR_PIN = 4;                      // change to your door reed switch pin
// ─────────────────────────────────────────────────────────────────────────────

WiFiClientSecure tls;
unsigned long lastPostAttempt = 0;
unsigned long lastWifiAttempt = 0;

// ── Sensor reads — replace the bodies with your drivers ──────────────────────
int readPowerSource() {
  // 1 grid, 2 solar, 3 generator
  return 1;
}

float readGridVoltage() {
  // Example: analog mains sensing through a transformer and divider.
  // return analogRead(34) * (3.3f / 4095.0f) * CALIBRATION;
  return 231.0f;
}

float readDieselLevel() {
  return 64.5f;  // percent, from a float sensor or ultrasonic probe
}

float readTemperature() {
  return 27.4f;  // °C, e.g. DHT22 / DS18B20
}

float readHumidity() {
  return 58.0f;  // percent
}

int readDoorOpen() {
  return digitalRead(DOOR_PIN) == HIGH ? 1 : 0;
}
// ─────────────────────────────────────────────────────────────────────────────

void ensureWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (millis() - lastWifiAttempt < 10000UL) return;
  lastWifiAttempt = millis();

  Serial.printf("Connecting to WiFi %s", WIFI_SSID);
  WiFi.disconnect();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}

void postReadings() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Skipping post — WiFi is down");
    return;
  }

  char body[512];
  snprintf(
      body, sizeof(body),
      "{\"readings\":["
      "{\"category\":\"power\",\"metric\":\"power_source\",\"value\":%d},"
      "{\"category\":\"power\",\"metric\":\"grid_voltage\",\"value\":%.1f},"
      "{\"category\":\"fuel\",\"metric\":\"diesel_level\",\"value\":%.1f},"
      "{\"category\":\"environment\",\"metric\":\"temperature\",\"value\":%.1f},"
      "{\"category\":\"environment\",\"metric\":\"humidity\",\"value\":%.1f},"
      "{\"category\":\"environment\",\"metric\":\"door_open\",\"value\":%d}"
      "]}",
      readPowerSource(), readGridVoltage(), readDieselLevel(), readTemperature(),
      readHumidity(), readDoorOpen());

  HTTPClient http;
  http.begin(tls, String(API_URL) + "/api/readings/submit");
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);

  int status = http.POST((uint8_t *)body, strlen(body));
  if (status > 0) {
    Serial.printf("POST %d — %s\n", status, http.getString().c_str());
  } else {
    Serial.printf("POST failed: %s\n", http.errorToString(status).c_str());
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  delay(100);
  pinMode(DOOR_PIN, INPUT_PULLUP);

  // The sample trusts any certificate. For production, load the API's CA with
  // tls.setCACert(root_ca) instead so the connection is verified.
  tls.setInsecure();

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  lastWifiAttempt = millis();
}

void loop() {
  ensureWiFi();

  if (millis() - lastPostAttempt >= POST_INTERVAL_MS) {
    lastPostAttempt = millis();
    postReadings();
  }

  delay(50);
}
