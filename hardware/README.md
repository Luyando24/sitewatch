# Hardware integration

SiteWatch 360 accepts telemetry from physical nodes (Arduino, ESP32 or any HTTP-capable
board) over HTTPS. A node authenticates with its own device key and can only write to the
tower it is registered to.

## How it fits together

1. A platform administrator switches the data source to **Hardware** in
   `System settings`. Only one source is active at a time: while Hardware is selected the
   Control center and Demo controls are read-only, and the API rejects manual injections.
2. A tower operator registers a device on the tower's page under **Hardware devices** and
   copies the key that is shown once.
3. The node posts JSON readings to `POST /api/readings/submit` with that key.
   Readings flow through the same pipeline as manual entries: they are persisted,
   evaluated against alert thresholds, broadcast to dashboards over Socket.IO and routed
   to alert emails.

The server derives the tower from the device key, so a node never needs to know its
tower ID.

## Provisioning a device

1. In `System settings`, set **Data source** to **Hardware**.
2. Open **Sites → (tower) → Hardware devices**.
3. Enter a name (for example `Cabin node 1`) and click **Add device**.
4. Copy the key immediately. It starts with `swd_` and is shown only once; the server
   stores a SHA-256 hash and a short prefix for display.
5. Paste the key and your API URL into the sketch (`DEVICE_KEY`, `API_URL`) and flash the
   board.

Rotating a key from the same card issues a new key and invalidates the old one at once.
Disabling a device stops its key from being accepted without deleting its history.

## Endpoint

```
POST {API_URL}/api/readings/submit
Content-Type: application/json
x-device-key: swd_...
```

`API_URL` is the API origin, e.g. `https://sitewatch360-api.fly.dev`.

### Payload

A single reading:

```json
{
  "category": "environment",
  "metric": "temperature",
  "value": 27.4
}
```

A batch (recommended, up to 50 readings per request):

```json
{
  "readings": [
    { "category": "power", "metric": "power_source", "value": 1 },
    { "category": "power", "metric": "grid_voltage", "value": 231 },
    { "category": "fuel", "metric": "diesel_level", "value": 64.5 },
    { "category": "environment", "metric": "temperature", "value": 27.4 },
    { "category": "environment", "metric": "humidity", "value": 58 },
    { "category": "environment", "metric": "door_open", "value": 0 }
  ]
}
```

Each reading may include:

| Field       | Required | Notes                                                        |
| ----------- | -------- | ------------------------------------------------------------ |
| `category`  | yes      | See the metric table below.                                  |
| `metric`    | yes      | See the metric table below.                                  |
| `value`     | yes      | Number; whole numbers where the metric is a flag or enum.    |
| `unit`      | no       | Free text up to 16 chars; the metric's default is used otherwise. |
| `timestamp` | no       | ISO 8601. Omitted → the server stamps arrival time. Must not be more than 5 minutes in the future. |

An optional `site_id` at the top level is checked against the device's tower. If it does
not match, the request is rejected — the device's registration always wins.

### Metrics

| Category      | Metric              | Unit   | Range          | Kind   |
| ------------- | ------------------- | ------ | -------------- | ------ |
| `power`       | `power_source`      | enum   | 0–3            | int    |
| `power`       | `grid_voltage`      | V      | 0–400          | number |
| `power`       | `solar_output`      | kW     | 0–100          | number |
| `fuel`        | `diesel_level`      | %      | 0–100          | number |
| `fuel`        | `diesel_litres`     | L      | 0–200000       | number |
| `fuel`        | `generator_runtime` | h      | 0–100000       | number |
| `fuel`        | `burn_rate`         | L/h    | 0–2000         | number |
| `fuel`        | `theft_anomaly`     | bool   | 0–1            | int    |
| `environment` | `temperature`       | °C     | −40–80         | number |
| `environment` | `humidity`          | %      | 0–100          | number |
| `environment` | `rainfall`          | mm/h   | 0–500          | number |
| `environment` | `water_level`       | cm     | 0–1000         | number |
| `environment` | `smoke`             | ppm    | 0–10000        | number |
| `environment` | `door_open`         | bool   | 0–1            | int    |
| `environment` | `motion`            | bool   | 0–1            | int    |
| `environment` | `equipment_fault`   | bool   | 0–1            | int    |
| `security`    | `intrusion`         | bool   | 0–1            | int    |
| `security`    | `motion`            | bool   | 0–1            | int    |
| `security`    | `door_open`         | bool   | 0–1            | int    |

`power_source`: 1 grid, 2 solar, 3 generator.

### Responses

| Status | Meaning                                                                 |
| ------ | ----------------------------------------------------------------------- |
| `200`  | Accepted. Body: `{ "success": true, "site_id": "...", "accepted": n }`  |
| `400`  | Malformed payload, unknown metric, out-of-range value or bad timestamp. |
| `401`  | Missing or unknown `x-device-key`.                                      |
| `403`  | The key belongs to a disabled device.                                   |
| `409`  | Data source is Control center. Switch to Hardware in System settings.   |
| `429`  | More than 120 readings per minute from this device.                     |

There is a 30 second settings cache, so a mode switch can take up to 30 seconds to be
seen by the ingest endpoint.

## Trying it without a board

```bash
curl -X POST "$API_URL/api/readings/submit" \
  -H "Content-Type: application/json" \
  -H "x-device-key: swd_your_key_here" \
  -d '{"readings":[
        {"category":"power","metric":"power_source","value":1},
        {"category":"power","metric":"grid_voltage","value":231},
        {"category":"environment","metric":"temperature","value":27.4}
      ]}'
```

## Security notes

- Always use HTTPS. The sample sketch uses `WiFiClientSecure` with `setInsecure()` for
  simplicity; pin the server's CA or certificate for a production deployment.
- Keys are per device and hashed at rest. Rotate a key if a node is replaced, lost or
  suspected compromised.
- Disable a device instead of deleting it to stop writes while keeping its audit trail.
- Do not commit real keys to source control. The sketch keeps them in one block at the
  top for easy editing, and `.gitignore` excludes `secrets.h` if you split them out.

## Sample sketch

`sitewatch_node/sitewatch_node.ino` is a complete ESP32 sketch: WiFi connect, a batched
JSON post over HTTPS every 30 seconds, and placeholder sensor functions to replace with
your own drivers.
