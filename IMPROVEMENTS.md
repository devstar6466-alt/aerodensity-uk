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
- [x] **Improve Hotspot Surge Recall (`≥ 52` High and `≥ 76` Severe)** *(Issue #9)*
  - **Implemented & Verified on 100% Real 2026 UK ADS-B Holdout (`1,620` obs):**
    - Added multiplicative VFR interaction terms (`Daylight × VFR Flyability Surge`, `Regional × Daylight Base`, `Warm Thermal VMC Surge`, `Fair-Weather Weekend Squeeze`), flat-topped UK BST/UTC solar plateau (`09:00–16:00 UTC`), pre-2026 training-only feeder rollout normalization (`2023/2024` → mature `2025` receiver baseline), and interactive **Peak Surge Weight (`1.0×` – `3.5×`, default `2.2×`)** weighted Ridge regression.
    - **Before → After (Real 2026 Holdout):** Hotspot Recall (`≥ 52`): **`0.0%` → `60.0%`** (`81.8%` Precision); Severe Recall (`≥ 76`): **`0.0%` → `44.1%`**; Holdout $R^2$: **`47.0%` → `75.8%`**; Daytime RMSE (`08–18 UTC`): **`17.10` → `11.39` pts** (`-33.4%`); Climatology Skill: **`+15.6%` → `+40.7%`**.
- [x] **Real Historical UK ADS-B Dataset (`2023–2026`) & Ingestion (#2):** Harvested `6,558` real UK sub-5,000 ft ADS-B regional-hour observations across 183 stratified days (`2023-03` to `2026-12`) from `adsb.lol` open ODbL `readsb` radar heatmaps (`scripts/fetch-real-uk-adsb.ts` → `data/uk_adsb_empirical_2023_2026.csv`), auto-loaded by default in strict 100% empirical training/validation mode.
- [x] **UK Bank Holidays, Airshows & NOTAM Events (#10):** Added statutory UK/regional bank holiday & school holiday features plus a curated + custom UK airshow, fly-in, and RA(T) NOTAM calendar (`src/server/ukEventsService.ts`) surfaced in `LeftBriefingPanel.tsx` and evaluated on the 2026 holdout.
- [x] **Prediction Uncertainty Bands (#3):** Compute 90% confidence intervals on sector aircraft counts (e.g., `16 ac/25nm (12–21)`) using residual quantiles from the 2026 holdout set.

### B. Operational & Defence / GA User Value
- [ ] **Wire Up Gemini AI Pre-Flight & Deconfliction Briefing:** `@google/genai` is installed in `package.json` and declared in `metadata.json` (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`), but not yet called in the codebase. Add a `/api/briefing` endpoint to generate concise sortie risk summaries and safer transit window/altitude recommendations.
- [ ] **A-to-B VFR Route & Corridor Deconfliction Planner:** Allow users to select Departure → Destination (e.g., *Kemble → Duxford*) and departure time, scoring choke-point exposure along the route and suggesting `±2h` departure shifts to avoid peak congestion.
- [ ] **Multi-Day Forecast Horizon (Today + 5–7 Days) & LFA / NOTAM Overlays:** Extend `getTomorrowUkForecast()` in `src/server/weatherService.ts` beyond `forecast_days=2` with a date selector, and add UK Low Flying Area (LFA) / danger-area overlays (e.g., Salisbury Plain, LFA 7) for MOD/GA deconfliction.
- [x] **Historical Analog Comparison in Left Briefing Panel:** Implement the planned *"5-year weather-vs-ADS-B comparison for similar conditions"* in `src/components/LeftBriefingPanel.tsx` (e.g., *"On 14 similar VMC Saturdays in 2021–2025, Booker averaged 74/100"*).

### C. Production & Cloud Run Readiness
- [x] **Cloud Run Port & Start Script Fixes:** Update `server.ts` to read `Number(process.env.PORT) || 3000` (Cloud Run injects `PORT=8080`), fix `package.json` `"start"` script so it runs cleanly in production without dev-only assumptions, and add a `Dockerfile` for one-command deployment to Google Cloud Run.

### D. Day 2 Morning Priorities (`2026-12-09`) — Policy, Training & Service Structure
- [x] **Full Every-Day UK ADS-B Dataset (`1,360` days / `48,750` obs) & Verification:** Harvested every available day (`2023-03-01` to `2026-12-08`, `99.6%` archive coverage) into `data/uk_adsb_empirical_2023_2026.csv` (`4.1 MB`) and verified `< 2026` training (`36,504` obs) against the full `2026` holdout (`12,030` obs): **Holdout R² `76.1%`**, **Daytime RMSE `10.81` pts**, **Hotspot Recall `55.6%` (`76.9%` Precision)**, **Climatology Skill `+40.4%`**, **Spearman ρ `0.830`**.
- [ ] **Policy & Governance (Robust Posture vs. JSP 453):** Define and enforce operational/digital policy guardrails, Secure-by-Design controls, provenance/assurance metadata, selectable `robust` vs. `jsp453` profiles, and alignment matrix against UK MOD **JSP 453** (*Digital Policies and Standards for Defence*).
- [ ] **Model Training — Non-Linear Benchmark:** Add Gradient Boosted Decision Trees (GBDT) / Ridge+GBDT Ensemble benchmark alongside Peak-Weighted Ridge on the `48,750`-row dataset.
- [ ] **Service Structure & API Architecture *(Revisit next)*:** Refactor monolithic `server.ts` into modular domain services and clean, documented API routes.
