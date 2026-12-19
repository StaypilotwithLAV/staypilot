# StayPilot

**Hospitality operations, made simple.**

StayPilot is a professional SaaS workspace for vacation-rental and short-stay property managers. It brings properties, bookings, cleaning, maintenance, inventory and team settings into one calm, premium interface.

## Stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19 + TypeScript + Vite |
| Styling | Tailwind CSS v4 (custom midnight-navy / white / teal theme tokens) |
| Routing | React Router v7 |
| Backend | Node.js + Express 5 (`server/`) |
| Persistence | JSON file store (`data/staypilot.json`), seeded automatically |
| Auth | Cookie sessions, scrypt-hashed passwords |

## Screens

- **Login** — split-panel sign-in with demo credentials.
- **Dashboard** — property totals, upcoming check-ins and check-outs, cleaning tasks, maintenance alerts and recent activity.
- **Properties** — searchable card grid with CRUD modal for every listing detail.
- **Bookings** — revenue/occupancy stats, filters, table (desktop) and cards (mobile), full CRUD.
- **Cleaning** — four-column kanban board (To do / In progress / Blocked / Done) with status moves and CRUD.
- **Maintenance** — priority pipeline with quick stage actions (Schedule → Start work → Resolve), filters and CRUD.
- **Inventory** — stock levels against par level, one-tap quantity adjustments, value tracking and CRUD.
- **Settings** — organisation profile, notification toggles, operations defaults, and account profile/password forms.

The UI covers responsive desktop and mobile layouts, loading skeletons, empty states, error recovery and toast confirmations.

## Demo account

```
Email:    demo@staypilot.io
Password: staypilot2026
```

A second view-only-style account (`ops@staypilot.io` / `staypilot2026`) is also seeded. All data is synthetic: there are no real guests, no payment processing and no Airbnb API connections.

## Getting started

```bash
npm install
npm run build       # typecheck + production bundle into dist/
npm start           # Express serves dist/ + /api on http://0.0.0.0:3000
```

For development with hot reload:

```bash
npm run dev         # Vite dev server, proxies /api to http://localhost:3000
```

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server with API proxy |
| `npm run build` | `tsc --noEmit` then Vite production build |
| `npm start` | Production server (client + API) |
| `npm run typecheck` | TypeScript only |
| `npm run smoke` | End-to-end API smoke test against a temp data dir |

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port the Express server listens on |
| `DATA_DIR` | `./data` | Where the JSON store is written |

## Project structure

```
server/
  index.js     Express app, static dist/ serving, SPA fallback, security headers
  routes.js    /api routes: auth, dashboard, properties, bookings, cleaning,
               maintenance, inventory, settings, team
  store.js     JSON persistence + seed data
  auth.js      session cookies, password hashing, requireAuth middleware
src/
  pages/       Login, Dashboard, Properties, Bookings, Cleaning, Maintenance,
               Inventory, Settings
  components/  Layout (responsive sidebar), ui.tsx design system, icons.tsx
  context/     AuthContext, ToastContext
  lib/         api.ts client, types.ts, status maps, formatters, useResource hook
  index.css    Tailwind entry + brand theme + component classes
```

## API overview

All `/api/*` routes except `/api/health` and `/api/auth/login` require a session cookie (`sp_session`).

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `PATCH /api/auth/profile`, `POST /api/auth/password`
- `GET /api/dashboard`
- `GET/POST /api/properties`, `PATCH/DELETE /api/properties/:id`
- `GET/POST /api/bookings`, `PATCH/DELETE /api/bookings/:id`
- `GET/POST /api/cleaning`, `PATCH/DELETE /api/cleaning/:id`
- `GET/POST /api/maintenance`, `PATCH/DELETE /api/maintenance/:id`
- `GET/POST /api/inventory`, `PATCH/DELETE /api/inventory/:id`
- `GET /api/settings`, `PATCH /api/settings`, `GET /api/team`

## Deployment

The repository ships an Alpine-based `Dockerfile` (Node 26 LTS, non-root user, port 3000). The server binds to `0.0.0.0` and reads `process.env.PORT`, so it runs on AppJet hosting without extra configuration. Data persists to `data/staypilot.json` inside the container; a container restart re-seeds the demo data if the file is absent.
