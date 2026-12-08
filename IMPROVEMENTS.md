# AeroDensity UK — Improvement Roadmap & Model Evaluation Plan

This document tracks proposed improvements, model validation upgrades, and production-readiness tasks for **AeroDensity UK** (Team 4 — Purple). Use the checkboxes below to coordinate work across the team.

---

## 1. Train / Validation Split (`< 2026` vs. `2026`) & Evaluation Metrics

### Proposed Out-of-Time Split
- [x] **Explicit Pre-2026 Training / 2026 Validation Split** (`src/server/forecastModel.ts`)
  - **Implemented:** Locked **`2026` (`>= 2026-01-01`)** as the fixed out-of-time validation year across all four seasons, training on prior years (**`2021–2025`**). Updated the lookback slider in `src/components/ModelTrainingView.tsx` to `1–4 Prior Years` so there is always a clean pre-2026 training window.

### Recommended Model Accuracy Metrics
Currently, the model evaluates **$R^2$**, **MAE**, and **RMSE** across all hours (including quiet night hours `06:00` / `21:00 UTC`). We added operationally meaningful metrics:

- [x] **Daytime Operational MAE & RMSE (`08:00–18:00 UTC`):** Evaluates accuracy strictly during active VFR flying hours so overnight zeros do not flatter the error score.
- [x] **Hotspot Surge Recall & Precision (`High ≥ 52` and `Severe ≥ 76`):** Measures *"When high/severe congestion actually occurred in 2026, what % of the time did the model predict it (Recall), and how often was a warning a false alarm (Precision)?"*
- [x] **Climatology Skill Score (`1 - RMSE_model / RMSE_seasonal_baseline`):** Proves how much predictive lift live weather inputs provide over a naive seasonal/day-of-week average.
- [x] **Top-Corridor Rank Accuracy (Spearman $\rho$):** Verifies that the model ranks the busiest UK sectors/chokepoints in the right order each day.

---

## 2. Prioritized App Improvements

### A. Data & Modeling Realism
- [ ] **Improve Hotspot Surge Recall (`≥ 52` High and `≥ 76` Severe)** *(Priority Target)*
  - **Baseline (2026 Holdout):** `32.5%` Recall / `99.3%` Precision at `≥ 52`; `0%` Recall at `≥ 76` (linear Ridge regression shrinks peak fair-weather surges toward the mean).
  - **Options to evaluate against 2026 holdout:**
    1. **Multiplicative Interaction Features:** Add `daylightBell × VFR suitability` (cloud base, visibility, wind, dry factor) and weekend/seasonal interactions so good weather scales daytime traffic multiplicatively.
    2. **Peak-Weighted Training / Asymmetric Loss:** Up-weight high-traffic daytime observations (`actual ≥ 52`) during regression fitting so the model prioritizes catching dangerous surges.
    3. **Non-Linear / Tree-Based Model (e.g., Gradient Boosted Trees or Small MLP):** Capture threshold effects (like VFR cloud-base gates and gust cutoffs) that a single linear layer misses.
    4. **Probability / Threshold Calibration:** Tune the alert threshold or add a dedicated surge classifier alongside the `0–100` score.
- [x] **Real / Uploadable Historical ADS-B Ingestion:** Added `src/server/adsbService.ts`, `POST /api/adsb/upload`, `POST /api/adsb/reset`, and CSV/JSON dataset upload + template download in `ModelTrainingView.tsx` (automatically falling back to `simulateCalibratedHistoricalAdsb()` for unmatched hours).
- [ ] **UK Bank Holidays, Airshows & NOTAM Events (#10):** Add calendar flags for UK bank holidays, airshows (Duxford, RIAT, Goodwood), and active NOTAMs/restrictions to `extractFeatureVector()` and `LeftBriefingPanel.tsx`.
- [ ] **Prediction Uncertainty Bands:** Compute 90% confidence intervals on sector aircraft counts (e.g., `16 ac/25nm (12–21)`) using residual quantiles from the 2026 holdout set.

### B. Operational & Defence / GA User Value
- [ ] **Wire Up Gemini AI Pre-Flight & Deconfliction Briefing:** `@google/genai` is installed in `package.json` and declared in `metadata.json` (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`), but not yet called in the codebase. Add a `/api/briefing` endpoint to generate concise sortie risk summaries and safer transit window/altitude recommendations.
- [ ] **A-to-B VFR Route & Corridor Deconfliction Planner:** Allow users to select Departure → Destination (e.g., *Kemble → Duxford*) and departure time, scoring choke-point exposure along the route and suggesting `±2h` departure shifts to avoid peak congestion.
- [ ] **Multi-Day Forecast Horizon (Today + 5–7 Days) & LFA / NOTAM Overlays:** Extend `getTomorrowUkForecast()` in `src/server/weatherService.ts` beyond `forecast_days=2` with a date selector, and add UK Low Flying Area (LFA) / danger-area overlays (e.g., Salisbury Plain, LFA 7) for MOD/GA deconfliction.
- [ ] **Historical Analog Comparison in Left Briefing Panel:** Implement the planned *"5-year weather-vs-ADS-B comparison for similar conditions"* in `src/components/LeftBriefingPanel.tsx` (e.g., *"On 14 similar VMC Saturdays in 2021–2025, Booker averaged 74/100"*).

### C. Production & Cloud Run Readiness
- [ ] **Cloud Run Port & Start Script Fixes:** Update `server.ts` to read `Number(process.env.PORT) || 3000` (Cloud Run injects `PORT=8080`), fix `package.json` `"start"` script so it runs cleanly in production without dev-only assumptions, and add a `Dockerfile` for one-command deployment to Google Cloud Run.
