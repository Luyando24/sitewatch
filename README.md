# SiteWatch 360

**Smart Tower Monitoring & Infrastructure Intelligence Platform**

Real-time visibility, alerting, and analytics across telecom tower sites — power, fuel, security, environmental sensors, and commercial intelligence in one unified dashboard.

---

## Quick Start

### Prerequisites
- Node.js 18+
- A Supabase project (free tier works)

### 1. Clone & configure

```powershell
# Copy env file and fill in your Supabase credentials
Copy-Item .env.example .env
```

Edit `.env`:
```
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_ANON_KEY=your-anon-key
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

> The client (Vite) reads `VITE_*` variables from this same repo-root `.env`; only the anon/publishable key belongs in client code. Never expose the service-role key to the browser.

Alert emails are optional and sent through [Resend](https://resend.com). Add these to `.env` to enable them:
```
RESEND_API_KEY=re_...
ALERT_EMAIL_FROM=SiteWatch 360 <onboarding@resend.dev>
ALERT_EMAIL_TO=ops@example.com
```
`ALERT_EMAIL_FROM` must use a domain verified in Resend; `onboarding@resend.dev` works for testing to the Resend account owner's address. `ALERT_EMAIL_TO` only covers towers owned by the platform organization — alerts on tenant-owned towers go to their owner and tenancy organizations' routed addresses (Alert routing page), never to the platform owner's global mailbox. When the key or recipients are unset, email sending is skipped and the app keeps running.

### Network intelligence assistant (optional)

The **Intelligence** page answers operational questions from the same live data the dashboards use: latest readings, 30 days of alert history and a derived event log. Risk scores, recurrence patterns and evidence are computed server-side first; the model only explains them.

```
EXA_API_KEY=...          # reuses the HELSB CRM key
GROQ_API_KEY=...         # reuses the HELSB CRM key
ASSISTANT_AI_MODEL=qwen/qwen3.8-27b
ASSISTANT_AI_MODEL_FALLBACK=allam-2-7b
```

Both keys are server-side only. When they are missing or a provider is down, `/api/assistant` returns a rule-based summary built from the same telemetry, so the page keeps working. The assistant is read-only: it cannot change configuration or restart devices.

### Predictive maintenance

`GET /api/reports/predictive` scores each tower from its own telemetry: generator runtime against the service interval (`GENERATOR_SERVICE_INTERVAL_H`, default 250 h), runtime growth and projected service date, diesel level and burn-down, heat stress, grid failover frequency and equipment faults. The deterministic assessment always works and is returned immediately. When `GROQ_API_KEY` is set, passing `?ai=1` batches the top flagged towers to Groq and merges strict JSON plans (summary, dispatch actions, parts, confidence, time window); when `EXA_API_KEY` is set, each tower's leading signal also pulls reference guidance. The Reports page renders the computed plan first, then requests the AI pass and swaps it in when ready. Results are cached by scope and telemetry fingerprint for 30 minutes; **Refresh analysis** forces a recompute (`?refresh=1&ai=1`). Alerts remain independent: a `maintenance_due` alert still fires through the normal threshold path.

Access is role-based. `super_admin` sees every tower on the platform. Every other account sees its organization's towers: `admin` and `operator` use their own organization (the platform organization when none is attached), `vendor` sees towers its organisation owns, and `isp` sees towers where it has active tenancy and is guided to escalate physical fixes to the tower operator. The `operator` role has no access to the assistant: the API returns `403` and the nav entry is hidden. HTTP responses and realtime socket events are both filtered to the caller's towers.

### Weather forecasts for flood detection (optional)

Flood risk combines on-site water level and rainfall with an OpenWeather forecast for each tower coordinate. A free OpenWeather key is enough (5-day / 3-hour forecast):

```
OPENWEATHER_API_KEY=...
```

Forecasts are fetched on demand and cached for 10 minutes. Forecast rain extends the flood-risk window on the Dashboard and Environment pages and feeds the assistant's risk factors. Weather alerts are not raised in the background — alerts come only from readings submitted through the Control Center and Demo controls. Without the key, flood scoring stays telemetry-only and the app runs unchanged.

### 2. Configure the database

**Local Supabase (recommended for development):**
```powershell
supabase start        # requires Docker Desktop
supabase db reset     # applies migrations + supabase/seed.sql
supabase status       # copy SUPABASE_URL and keys into .env
```

**Hosted project:**
```powershell
supabase link --project-ref <your-project-ref>
supabase db push
```

Alternatively, run `supabase/migrations/001_initial_schema.sql` and `supabase/seed.sql` in the Supabase SQL Editor.

### 3. Install all dependencies

```powershell
npm install              # installs root (concurrently)
npm run install:all      # installs server, simulator, and client
```

### 4. Seed demo data

Demo data ships in `supabase/seed.sql` and loads automatically on `supabase db reset`.

To regenerate fresh time-series data (timestamps relative to now) against an already-migrated database:

```powershell
npm run seed
```

### 5. Create an admin user

Login uses **Supabase Auth** (email + password). Roles are stored in `app_metadata.role` (`admin` or `super_admin`) and are required to reach the admin panel and `/api/admin` endpoints.

```powershell
npm run create-admin -- admin@sitewatch.io auto super_admin "Super Admin"
```

Pass `auto` (or omit the password) to have a strong password generated and printed once. Pass an explicit password instead of `auto` to set your own. Re-running the command updates the existing user (resets password and role).

### 6. Start everything (single command)

```powershell
npm run dev
```

This starts **server + client** concurrently with color-coded output. The
simulator is not part of the dev pipeline — readings come from the Control
Center / Demo controls or registered hardware.

Open **http://localhost:5173**

> **Or start individually** (two separate PowerShell tabs):
> ```powershell
> # Tab 1
> cd server; npm run dev
>
> # Tab 2
> cd client; npm run dev
> ```
>
> The simulator is opt-in only: `cd simulator; npm start`.

---

## Authentication

Login is handled by **Supabase Auth**. Authorization roles live in `app_metadata.role`
(server-controlled, safe for access checks):

| Role          | Access                                                        |
|---------------|---------------------------------------------------------------|
| `super_admin` | Every tower on the platform, across all vendor and ISP organizations, plus Admin Demo Panel + `/api/admin` endpoints |
| `admin` | Its own organization's towers (the platform organization when no org is attached) + Admin Demo Panel + `/api/admin` endpoints |
| `vendor` / `isp` / `org_admin` | Towers their organization owns (vendors) or rents (ISPs); their own organization's users and alert-routing addresses |
| `operator` | Its organization's towers, dashboard only |

Create or reset the super admin at any time:

```powershell
npm run create-admin -- admin@sitewatch.io auto super_admin "Super Admin"
```

The command prints the generated password once. The admin API verifies the caller's
Supabase access token (sent by the client as `Authorization: Bearer <token>`) and
rejects non-admin roles with `403`.

---

## Demo Scenarios (seeded)

| Site     | Scenario                          |
|----------|-----------------------------------|
| LSK-001  | Normal grid operation             |
| LSK-002  | Mid generator failover (grid down 40min ago) |
| LSK-003  | Fuel theft anomaly (25min ago)    |
| LSK-004  | High temperature alert (52°C)     |
| LSK-005  | Grid outage + critically low fuel |

---

## Hardware devices

Towers can report real telemetry from an Arduino / ESP32 node instead of the built-in
control center:

1. In **System settings → Data source**, choose **Hardware**. Manual injections in the
   Control center and Demo controls are disabled while this is active.
2. On the tower page, add a device under **Hardware devices** and copy its key once.
3. The node posts JSON to `POST /api/readings/submit` with an `x-device-key` header.
   The key identifies the tower; keys are hashed at rest and can be rotated or disabled.

See [`hardware/README.md`](hardware/README.md) for the payload schema, metric ranges,
status codes and a ready-to-flash ESP32 sketch.

---

## Architecture

```
[Control center / Demo] ──┐
                          ├─ HTTP POST ──> [Backend (Express + Socket.IO)] ── WebSocket ──> [Frontend (React)]
[Arduino / ESP32 node] ───┘                        ↕
                                              [Supabase]
```

- **`/simulator`** — local development tool that posts realistic time-series readings over HTTP. It is **not** deployed and **not** started by `npm run dev`: the Fly image runs the API only, and telemetry comes from manual Control Center / Demo injections or registered hardware devices
- **`/server`** — Receives readings, persists to Supabase, runs alert logic, and pushes live updates to the frontend via Socket.IO
- **`/client`** — React (Vite + Tailwind) dashboard with 8 pages
- **`/hardware`** — ESP32 sample sketch and device integration guide

---

## Feature Coverage

| # | Feature Area               | Coverage |
|---|---------------------------|----------|
| 1 | Infrastructure Monitoring  | ✅ Site list, uptime, SLA |
| 2 | Power Monitoring           | ✅ Live source, timeline, utilization |
| 3 | Fuel & Generator           | ✅ Gauges, consumption chart, theft detection |
| 4 | Security Monitoring        | ✅ CCTV tiles, intrusion log, alarm management |
| 5 | Environmental Sensors      | ✅ Temp/humidity charts, smoke, door, motion |
| 6 | Commercial Intelligence    | ✅ Tenancy ratios, revenue, expansion flags |
| 7 | Reporting & Analytics      | ✅ SLA reports, CSV export, predictive maintenance |

---

## Tech Stack

- **Frontend:** React 18, Vite, Tailwind CSS, Recharts, React Router
- **Backend:** Node.js, Express, Socket.IO
- **Database:** Supabase (PostgreSQL)
#   s i t e w a t c h  