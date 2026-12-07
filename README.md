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
`ALERT_EMAIL_FROM` must use a domain verified in Resend; `onboarding@resend.dev` works for testing to the Resend account owner's address. When the key or recipients are unset, email sending is skipped and the app keeps running.

### Network intelligence assistant (optional)

The **Intelligence** page answers operational questions from the same live data the dashboards use: latest readings, 30 days of alert history and a derived event log. Risk scores, recurrence patterns and evidence are computed server-side first; the model only explains them.

```
EXA_API_KEY=...          # reuses the HELSB CRM key
GROQ_API_KEY=...         # reuses the HELSB CRM key
ASSISTANT_AI_MODEL=qwen/qwen3.8-27b
ASSISTANT_AI_MODEL_FALLBACK=allam-2-7b
```

Both keys are server-side only. When they are missing or a provider is down, `/api/assistant` returns a rule-based summary built from the same telemetry, so the page keeps working. The assistant is read-only: it cannot change configuration or restart devices.

### Weather forecasts for flood detection (optional)

Flood risk combines on-site water level and rainfall with an OpenWeather forecast for each tower coordinate. A free OpenWeather key is enough (5-day / 3-hour forecast):

```
OPENWEATHER_API_KEY=...
```

The server polls every 15 minutes and caches results for 10 minutes. Forecast rain extends the flood-risk window on the Dashboard and Environment pages, raises `weather_alert` warnings when heavy rain or thunderstorms are due, and feeds the assistant's risk factors. Without the key, flood scoring stays telemetry-only and the app runs unchanged.

Access is role-based. `super_admin` and `admin` see every tower; `vendor` sees towers their organisation owns; `isp` sees towers where they have active tenancy and is guided to escalate physical fixes to the tower operator. The legacy `operator` role, which is not part of the multi-tenant model, has no access to the assistant: the API returns `403` and the nav entry is hidden. All requests are scoped to the caller's towers.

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

This starts **server + simulator + client** concurrently with color-coded output.

Open **http://localhost:5173**

> **Or start individually** (three separate PowerShell tabs):
> ```powershell
> # Tab 1
> cd server; npm run dev
>
> # Tab 2
> cd simulator; npm start
>
> # Tab 3
> cd client; npm run dev
> ```

---

## Authentication

Login is handled by **Supabase Auth**. Authorization roles live in `app_metadata.role`
(server-controlled, safe for access checks):

| Role          | Access                                                        |
|---------------|---------------------------------------------------------------|
| `super_admin` / `admin` | Full dashboard + Admin Demo Panel + `/api/admin` endpoints |
| anything else (`operator`) | Dashboard only                                          |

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

## Architecture

```
[Simulator] ── HTTP POST ──> [Backend (Express + Socket.IO)] ── WebSocket ──> [Frontend (React)]
                                        ↕
                                   [Supabase]
```

- **`/simulator`** — Sends realistic time-series readings to the backend via HTTP POST requests
- **`/server`** — Receives readings, persists to Supabase, runs alert logic, and pushes live updates to the frontend via Socket.IO
- **`/client`** — React (Vite + Tailwind) dashboard with 8 pages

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