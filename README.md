# AeroDensity UK — Low-Altitude Traffic Forecast (`< 5,000 ft`)

AeroDensity UK is a full-stack flight-planning and airspace situational-awareness web application that forecasts next-day aircraft congestion **below 5,000 ft AMSL** across 32 UK General Aviation (GA) airfields, gliding ridges, and controlled-airspace (TMA/CTA) chokepoints.

It combines **5 years of historical UK meteorological reanalysis** and **next-day hourly UK forecasts** (via Open-Meteo, with an offline calibrated UK meteorological fallback) with a server-side **Ridge Regression** pipeline to project hour-by-hour (`00:00–23:00 UTC`) traffic density across four altitude bands.

> **Disclaimer:** For pre-flight situational awareness, route planning research, and historical trend modeling only. Not certified for operational navigation, ATC separation, or flight-critical safety decisions.

---

## Key Features

- **Interactive UK Dark-Radar Forecast Map:** Visualizes 0–100 congestion index contours (`Low` → `Moderate` → `High` → `Severe`) over Google Maps dark tiles (with an automatic built-in UK Vector Radar fallback when `VITE_GOOGLE_MAPS_API_KEY` is omitted).
- **Altitude Stratum Filtering:** Slice forecasts across `All < 5,000 ft`, `SFC – 1,500 ft` (circuits/microlights), `1,500 – 3,000 ft` (TMA transit), and `3,000 – 5,000 ft` (cross-country VFR & soaring).
- **24-Hour UTC Trajectory Playback:** Scrub or animate through tomorrow's hourly UK traffic curve alongside VMC sector share and peak hotspot telemetry.
- **Corridor & Sector Breakdown:** Searchable, sortable table of all 32 UK sectors with VFR flight categories (`VMC`, `MVFR`, `IMC`), estimated cloud base (LCL), surface wind/gusts, and primary congestion drivers.
- **5-Year Model Inspector & Live Retraining:** Inspect holdout validation metrics (`R²`, `MAE`, `RMSE`), seasonal validation curves, and learned feature weights, or re-run Ridge regression live via `POST /api/model/train`.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `@vis.gl/react-google-maps`, Lucide Icons
- **Backend:** Node.js, Express (`server.ts`), `tsx`
- **Data & Modeling:** Open-Meteo 5-Year Historical Archive & Forecast APIs, Server-side L2 Ridge Regression (`src/server/forecastModel.ts`)

---

## Getting Started Locally

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables (optional)

Copy `.env.example` to `.env` if you want live Google Maps dark tiles or Gemini API integration (never commit `.env`):

```bash
cp .env.example .env
```

- `VITE_GOOGLE_MAPS_API_KEY` *(optional)*: Enables Google Maps JS tiles; falls back to the built-in UK Vector Radar map automatically if omitted.
- `GEMINI_API_KEY` *(optional)*: Reserved for server-side AI briefing enhancements.

### 3. Run in development mode

```bash
npm run dev
```

The Express + Vite middleware server starts on `http://localhost:3000`.

### 4. Type-check & production build

```bash
npm run lint
npm run build
```

---

## Project Structure

```text
├── server.ts                              # Express API + Vite dev/static server
├── src/
│   ├── App.tsx                            # Top-level layout & tab state
│   ├── components/
│   │   ├── UkMapStage.tsx                 # Google Maps + Vector Radar stage switcher
│   │   ├── UkCongestionCanvasOverlay.tsx  # 2D Canvas heatmap & TMA ring overlay
│   │   ├── UkFallbackRadarMap.tsx         # Self-contained SVG/Canvas UK radar map
│   │   ├── LeftBriefingPanel.tsx          # Altitude selector, layer toggles & VFR briefing
│   │   ├── BottomTrajectoryTray.tsx       # 24h UTC timeline scrubber & UK summary curve
│   │   ├── CorridorBreakdownView.tsx      # Sortable 32-sector operational table
│   │   └── ModelTrainingView.tsx          # 5-year model validation & live retrain UI
│   ├── server/
│   │   ├── weatherService.ts              # Open-Meteo 5-yr archive, forecast & cache
│   │   ├── forecastModel.ts               # Feature extraction, Ridge solver & inference
│   │   └── zipExport.ts                   # Source bundle archive utility
│   ├── shared/
│   │   └── ukAirspace.ts                  # 32 UK sectors, types & altitude band definitions
│   └── utils/
│       └── congestionColor.ts             # Semantic density color ramp & coordinate helpers
└── .env.example                           # Environment variable template
```

> See [IMPROVEMENTS.md](./IMPROVEMENTS.md) for the team's prioritized roadmap, the `< 2026` vs. `2026` validation split plan, and proposed model evaluation metrics.

---

## Team Change Log

All notable changes made by team members are recorded here in reverse chronological order. Please add an entry whenever pushing updates to `main` or merging a pull request.

| Date (UTC) | Author | Area / Scope | Summary of Changes |
| :--- | :--- | :--- | :--- |
| 2026-12-08 | `devstar6466` (`@devstar6466-alt`, with Antigravity) | UI / Analogs (#7) | Added 5-year historical weather-vs-ADS-B analog matching (`GET /api/analogs`, `findHistoricalAnalogs()` in `forecastModel.ts`) and rendered the analog summary + top 3 closest historical dates in `LeftBriefingPanel.tsx`. |
| 2026-12-08 | `devstar6466` (`@devstar6466-alt`, with Antigravity) | Modeling & Cloud Run (`2.A`, `2.C`) | Implemented CSV/JSON historical UK ADS-B / OpenSky / CAA movement ingestion (`/api/adsb/upload`, `/api/adsb/sample.csv`, `/api/adsb/dataset`) with simulated fallback, added 2026 holdout 5th/95th residual quantile 90% confidence intervals across sector & UK traffic views, and added Cloud Run `PORT` binding, `esbuild` production bundle, and multi-stage `Dockerfile`. |
| 2026-12-08 | `@devstar6466-alt` (with Antigravity) | Roadmap / Model | Recorded **Hotspot Surge Recall (`≥52`, `≥76`)** as a priority optimization target with 4 modeling options in `IMPROVEMENTS.md` and GitHub Issue #9. |
| 2026-12-08 | `@devstar6466-alt` (with Antigravity) | Model & Validation (#1) | Replaced flat 80/20 split with explicit pre-2026 training / `2026` holdout validation (`forecastModel.ts`, `ModelTrainingView.tsx`), updated lookback slider to `1–4 Prior Years`, and added Daytime MAE/RMSE (`08–18 UTC`), Hotspot Recall/Precision (`≥52`, `≥76`), Climatology Skill Score, and Spearman Rank $\rho$. |
| 2026-12-08 | `@devstar6466-alt` (with Antigravity) | Documentation | Added `IMPROVEMENTS.md` with the prioritized improvement roadmap, `2026` validation split plan, and proposed model evaluation metrics; linked it from `README.md`. |
| 2026-12-08 | `@devstar6466-alt` (with Antigravity) | Documentation | Added `README.md` with architecture overview, local setup guide, and **Team Change Log** to track ongoing team contributions. |
| 2026-12-08 | `@devstar6466-alt` | Repository | Initialized Git repository, published `devstar6466-alt/aerodensity-uk` on GitHub, and set visibility to Public for team collaboration. |
| 2026-12-08 | Team 4 - Purple (`devstar6464`) | Baseline Import | Imported initial AeroDensity UK prototype (`aerodensity-uk.zip`): 32 UK sectors, Open-Meteo 5-year weather ingestion, Ridge regression forecast engine, dark-radar map UI, corridor table, and model training view. |
