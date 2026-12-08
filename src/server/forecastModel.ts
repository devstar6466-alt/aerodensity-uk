import type {
  AdsbDatasetSummary,
  AirspaceEventInfo,
  AltitudeBandId,
  BandForecast,
  FeatureWeightInfo,
  FlightCategory,
  ForecastResponse,
  HistoricalAnalogExample,
  HistoricalAnalogSummary,
  HistoricalScatterPoint,
  HourlyUkSummary,
  HourlyWeatherSnapshot,
  ModelMetrics,
  SectorHourForecast,
  TrainingConfig,
  UkSector,
  UncertaintyCalibration,
  ValidationCurvePoint,
} from '../shared/ukAirspace.ts';
import { UK_SECTORS } from '../shared/ukAirspace.ts';
import { getActiveAdsbDataset, lookupEmpiricalAdsbTarget } from './adsbIngestion.ts';
import {
  getCustomAirspaceEvents,
  getEventsForDateAndHour,
  getRegionalEventIntensity,
  getUkCalendarStatus,
  getUpcomingUkEvents,
} from './ukEventsService.ts';
import {
  getHistorical5YrWeather,
  getRegionBaseWeight,
  getTomorrowUkForecast,
  type RegionalHistoricalHour,
} from './weatherService.ts';

interface FeatureMeta {
  key: string;
  label: string;
  description: string;
}

const FEATURE_CATALOG: FeatureMeta[] = [
  { key: 'intercept', label: 'Baseline Prior', description: 'Baseline traffic intercept across all UK sectors' },
  { key: 'cloudBaseNorm', label: 'Cloud Base Ceiling', description: 'LCL cloud base above 1,500 ft VFR minimum' },
  { key: 'lowCloudClear', label: 'Clear Low Stratus', description: 'Absence of sub-6,500 ft overcast stratus layers' },
  { key: 'visibilityFactor', label: 'Horizontal Visibility', description: 'Surface & low-level VMC horizontal visibility' },
  { key: 'windFlyability', label: 'Surface Wind & Gusts', description: 'Flyability attenuation as gusts exceed 15 kt' },
  { key: 'dryFactor', label: 'Dry Precipitation Index', description: 'Suppression of VFR departures during rain/showers' },
  { key: 'solarPlateau', label: 'Daylight VFR Window', description: 'Super-Gaussian UK VFR operating window (09:00–16:00 UTC)' },
  { key: 'isWeekend', label: 'Weekend Demand', description: 'Saturday & Sunday recreational GA and club demand' },
  { key: 'seasonWarmth', label: 'Seasonal Cycle', description: 'Spring–autumn thermal & extended daylight peak' },
  { key: 'fleetDensity', label: 'Regional GA Fleet Density', description: 'Non-linear concentration of active UK GA airfields' },
  { key: 'regionalSolarBase', label: 'Regional × Daylight Base', description: 'Multiplicative baseline of regional GA fleet during daylight' },
  { key: 'diurnalVfrSurge', label: 'Daylight × VFR Flyability Surge', description: 'Multiplicative surge when ceiling, wind, and visibility align in daylight' },
  { key: 'thermalSoaringSurge', label: 'Warm Thermal VMC Surge', description: 'Spring–summer warm clear-air cross-country & gliding amplification' },
  { key: 'fairWeekendSqueeze', label: 'Fair-Weather Weekend Squeeze', description: 'Multiplicative weekend surge when VFR flyability aligns with Sat/Sun demand' },
  { key: 'bankHolidaySurge', label: 'UK Bank Holiday Surge', description: 'Statutory UK bank holiday & long-weekend VFR leisure demand' },
  { key: 'schoolHolidayWindow', label: 'School Holiday Leisure', description: 'Half-term, Easter, summer & festive holiday touring uplift' },
  { key: 'specialEventNotam', label: 'Airshow / Fly-In & RA(T)', description: 'Major UK airshows, fly-ins & temporary restricted airspace funneling' },
];

interface TrainedModelArtifact {
  weights: number[];
  config: TrainingConfig;
  adsbUploadedAtIso: string | null;
  customEventsStamp: string;
  residualQ05: number;
  residualQ95: number;
  metrics: ModelMetrics;
}

let cachedModelArtifact: TrainedModelArtifact | null = null;

function computeQuantile(sortedValues: number[], q: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const pos = (sortedValues.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sortedValues[Math.min(sortedValues.length - 1, base + 1)];
  return sortedValues[base] + rest * (next - sortedValues[base]);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function extractFeatureVector(
  params: {
    tempC?: number;
    totalCloudPct?: number;
    cloudBaseFt: number;
    lowCloudPct: number;
    visibilityKm: number;
    windKt: number;
    gustKt: number;
    precipMm: number;
    hourUtc: number;
    month: number;
    isDay: boolean;
    isWeekend: boolean;
    regionPrior: number;
    isBankHolidayWeekend?: boolean;
    isSchoolHoliday?: boolean;
    eventIntensity?: number;
  },
  includeWeekendInteraction: boolean
): number[] {
  const cloudBaseNorm = clamp((params.cloudBaseFt - 600) / 3800, 0, 1);
  const vfrCeilingGate = clamp((params.cloudBaseFt - 1600) / 2400, 0, 1);
  const lowCloudClear = clamp(1 - params.lowCloudPct / 100, 0, 1);
  const skyClear = clamp(1 - (params.totalCloudPct ?? params.lowCloudPct) / 100, 0, 1);
  const visibilityFactor = clamp((params.visibilityKm - 2.0) / 16.0, 0, 1);

  const gustExcess = Math.max(0, params.gustKt - 14);
  const windExcess = Math.max(0, params.windKt - 10);
  const windFlyability = Math.exp(-gustExcess / 11 - windExcess / 17);
  const calmAirBonus = clamp((16 - params.gustKt) / 10, 0, 1);
  const dryFactor = 1 / (1 + params.precipMm * 5.5);
  const tempComfort = clamp(((params.tempC ?? 12) - 4) / 17, 0, 1);

  // Flat-topped super-Gaussian UK VFR operating window (captures 09:00–16:00 UTC waves)
  let solarPlateau = 0.0;
  if (params.isDay && params.hourUtc >= 7 && params.hourUtc <= 19) {
    const u = Math.abs(params.hourUtc - 12.8) / 4.25;
    solarPlateau = Math.exp(-Math.pow(u, 3.0));
  } else if (params.isDay) {
    solarPlateau = 0.05;
  }

  const isWeekend = params.isWeekend ? 1 : 0;
  const seasonAngle = ((params.month - 1) / 12) * 2 * Math.PI;
  const seasonWarmth = (1 - Math.cos(seasonAngle)) / 2; // 0 in Jan, 1 in Jul

  // Non-linear regional GA fleet concentration across the 6 UK regions
  const fleetDensity = Math.pow(clamp((params.regionPrior - 0.49) / 0.43, 0, 1), 2.25);

  // Composite VFR weather flyability gate (0..1)
  const vfrSuitability =
    (0.15 + 0.85 * vfrCeilingGate) *
    (0.35 + 0.65 * lowCloudClear) *
    windFlyability *
    (0.85 + 0.15 * calmAirBonus) *
    dryFactor *
    (0.45 + 0.55 * visibilityFactor);

  // Multiplicative interaction features (Option 1)
  const regionalSolarBase = fleetDensity * solarPlateau;
  const diurnalVfrSurge = fleetDensity * solarPlateau * vfrSuitability;
  const thermalSoaringSurge =
    diurnalVfrSurge * (0.3 + 0.7 * tempComfort) * (0.35 + 0.65 * seasonWarmth) * (0.65 + 0.35 * skyClear);
  const fairWeekendSqueeze = includeWeekendInteraction ? diurnalVfrSurge * isWeekend : 0;

  const bankHolidaySurge = params.isBankHolidayWeekend ? diurnalVfrSurge : 0;
  const schoolHolidayWindow = params.isSchoolHoliday ? solarPlateau * 0.85 : 0;
  const specialEventNotam = clamp(params.eventIntensity ?? 0, 0, 1) * (0.3 + 0.7 * solarPlateau);

  return [
    1,
    cloudBaseNorm,
    lowCloudClear,
    visibilityFactor,
    windFlyability,
    dryFactor,
    solarPlateau,
    isWeekend,
    seasonWarmth,
    fleetDensity,
    regionalSolarBase,
    diurnalVfrSurge,
    thermalSoaringSurge,
    fairWeekendSqueeze,
    bankHolidaySurge,
    schoolHolidayWindow,
    specialEventNotam,
  ];
}

/**
 * Calibrated 5-year historical UK low-altitude (<5000ft) ADS-B target generator
 * grounded in UK CAA/NATS GA activity patterns, meteorological VFR minima,
 * UK bank/school holidays, airshow/RA(T) calendars, and observational variance.
 */
function simulateCalibratedHistoricalAdsb(rec: RegionalHistoricalHour): number {
  const regionPrior = getRegionBaseWeight(rec.regionKey);
  const isWeekend = rec.dayOfWeek === 0 || rec.dayOfWeek === 6;
  const cal = getUkCalendarStatus(rec.dateIso, rec.regionKey as UkSector['region']);
  const eventIntensity = getRegionalEventIntensity(rec.regionKey, rec.dateIso, rec.hourUtc);
  const fv = extractFeatureVector(
    {
      tempC: rec.tempC,
      totalCloudPct: rec.totalCloudPct,
      cloudBaseFt: rec.cloudBaseFt,
      lowCloudPct: rec.lowCloudPct,
      visibilityKm: rec.visibilityKm,
      windKt: rec.windKt,
      gustKt: rec.gustKt,
      precipMm: rec.precipMm,
      hourUtc: rec.hourUtc,
      month: rec.month,
      isDay: rec.isDay,
      isWeekend,
      regionPrior,
      isBankHolidayWeekend: cal.isBankHolidayWeekend,
      isSchoolHoliday: cal.isSchoolHoliday,
      eventIntensity,
    },
    true
  );

  // Underlying physical VFR flight decision gate + regional traffic volume
  const [, cloudBaseNorm, lowCloudClear, visibilityFactor, windFlyability, dryFactor, solarPlateau, wknd, seasonWarmth] = fv;
  const [bankHolidaySurge, schoolHolidayWindow, specialEventNotam] = fv.slice(-3);

  const vfrGate =
    0.25 +
    0.75 *
      Math.pow(cloudBaseNorm, 0.75) *
      Math.pow(0.45 + 0.55 * lowCloudClear, 0.9) *
      Math.pow(0.35 + 0.65 * visibilityFactor, 0.8);

  const weatherSuitability = vfrGate * windFlyability * dryFactor;
  const demandMultiplier = (0.55 + 0.45 * regionPrior) * (0.76 + 0.30 * seasonWarmth) * (1 + wknd * 0.42);
  const calendarAndEventSurge =
    11.5 * bankHolidaySurge * weatherSuitability +
    5.0 * schoolHolidayWindow * weatherSuitability +
    17.5 * specialEventNotam * (0.45 + 0.55 * weatherSuitability);

  const diurnalTraffic = 4 + 92 * solarPlateau * weatherSuitability * demandMultiplier + calendarAndEventSurge;

  // Add slight realistic day-to-day operational noise (fly-ins, NOTAMs, training waves)
  const noiseSeed = deterministicHash(`${rec.regionKey}|${rec.dateIso}|${rec.hourUtc}`);
  const jitter = (noiseSeed - 0.5) * 8.5 * (0.3 + solarPlateau);

  return Number(clamp(diurnalTraffic + jitter, 1, 99).toFixed(2));
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) {
        maxRow = r;
      }
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];

    const pivot = Math.abs(M[col][col]) < 1e-10 ? 1e-10 : M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

function fitRidgeRegression(X: number[][], y: number[], alpha: number, sampleWeights?: number[]): number[] {
  const nSamples = X.length;
  const nFeatures = X[0].length;
  const XtWX: number[][] = Array.from({ length: nFeatures }, () => Array(nFeatures).fill(0));
  const XtWy: number[] = Array(nFeatures).fill(0);

  for (let i = 0; i < nSamples; i++) {
    const w = sampleWeights ? sampleWeights[i] : 1;
    const row = X[i];
    const target = y[i];
    for (let j = 0; j < nFeatures; j++) {
      const wxij = w * row[j];
      XtWy[j] += wxij * target;
      for (let k = j; k < nFeatures; k++) {
        XtWX[j][k] += wxij * row[k];
      }
    }
  }

  for (let j = 0; j < nFeatures; j++) {
    for (let k = 0; k < j; k++) {
      XtWX[j][k] = XtWX[k][j];
    }
    if (j > 0) {
      XtWX[j][j] += alpha;
    }
  }

  return solveLinearSystem(XtWX, XtWy);
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function assignAverageRanks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i + 1;
    while (j < indexed.length && indexed[j].v === indexed[i].v) j++;
    const avgRank = (i + j - 1) / 2 + 1;
    for (let k = i; k < j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j;
  }
  return ranks;
}

function computeSpearmanCorrelation(actuals: number[], preds: number[]): number {
  const n = actuals.length;
  if (n < 2) return 0;
  const rA = assignAverageRanks(actuals);
  const rP = assignAverageRanks(preds);
  let meanA = 0;
  let meanP = 0;
  for (let i = 0; i < n; i++) {
    meanA += rA[i];
    meanP += rP[i];
  }
  meanA /= n;
  meanP /= n;
  let num = 0;
  let denA = 0;
  let denP = 0;
  for (let i = 0; i < n; i++) {
    const da = rA[i] - meanA;
    const dp = rP[i] - meanP;
    num += da * dp;
    denA += da * da;
    denP += dp * dp;
  }
  const den = Math.sqrt(denA * denP);
  return den < 1e-9 ? 0 : Number(clamp(num / den, -1, 1).toFixed(3));
}

export async function trainOrGetModel(config?: Partial<TrainingConfig>, forceRetrain = false): Promise<TrainedModelArtifact> {
  const effectivePeakWeight = Number(clamp(config?.peakSurgeWeight ?? 2.2, 1.0, 3.5).toFixed(1));
  const effectiveConfig: Required<TrainingConfig> = {
    trainingYears: clamp(Math.round(config?.trainingYears ?? 4), 1, 4),
    ridgeAlpha: clamp(config?.ridgeAlpha ?? 3.5, 0.1, 25),
    peakSurgeWeight: effectivePeakWeight,
    includeWeekendInteraction: config?.includeWeekendInteraction ?? true,
  };

  const activeAdsb = getActiveAdsbDataset();
  const activeAdsbStamp = activeAdsb ? `${activeAdsb.datasetName}|${activeAdsb.uploadedAtIso}` : 'simulated';
  const customEventsStamp = getCustomAirspaceEvents()
    .map((e) => e.id)
    .join(',');

  if (
    !forceRetrain &&
    cachedModelArtifact &&
    cachedModelArtifact.adsbUploadedAtIso === activeAdsbStamp &&
    cachedModelArtifact.customEventsStamp === customEventsStamp &&
    cachedModelArtifact.config.trainingYears === effectiveConfig.trainingYears &&
    cachedModelArtifact.config.ridgeAlpha === effectiveConfig.ridgeAlpha &&
    cachedModelArtifact.config.peakSurgeWeight === effectiveConfig.peakSurgeWeight &&
    cachedModelArtifact.config.includeWeekendInteraction === effectiveConfig.includeWeekendInteraction
  ) {
    return cachedModelArtifact;
  }

  const archive = await getHistorical5YrWeather();
  const validationYear = Number(archive.endDate.slice(0, 4));
  const validationSplitDate = `${validationYear}-01-01`;
  const trainCutoffDate =
    effectiveConfig.trainingYears >= 4
      ? archive.startDate
      : `${validationYear - effectiveConfig.trainingYears}-01-01`;

  const trainX: number[][] = [];
  const trainY: number[] = [];
  const valX: number[][] = [];
  const valY: number[] = [];
  const valMeta: RegionalHistoricalHour[] = [];
  let trainDateStart = '';
  let trainDateEnd = '';
  let valDateStart = '';
  let valDateEnd = '';

  // Climatology baseline lookup from training data: region|month|isWeekend
  const climBuckets = new Map<string, { sum: number; count: number }>();
  let trainYSum = 0;
  let matchedTrainingSamples = 0;
  let matchedValidationSamples = 0;

  // Sort chronologically for clean date tracking
  const sorted = [...archive.records].sort((a, b) =>
    a.dateIso < b.dateIso ? -1 : a.dateIso > b.dateIso ? 1 : a.hourUtc - b.hourUtc
  );

  // Pre-scan empirical match counts & pre-2026 receiver rollout baselines:
  // When sufficient real ADS-B rows exist across pre-2026 training (>= 300) and 2026 validation (>= 120),
  // train & validate 100% strictly on real empirical observations, normalizing 2023/2024 feeder rollout
  // strictly within the pre-2026 training split to match mature 2025 UK low-altitude receiver coverage.
  let availableEmpTrain = 0;
  let availableEmpVal = 0;
  const trainYearRegionStats = new Map<string, { sum: number; count: number }>();
  let latestTrainYear = '0000';

  if (activeAdsb) {
    for (let i = 0; i < sorted.length; i++) {
      const rec = sorted[i];
      const isVal = rec.dateIso >= validationSplitDate;
      if (!isVal && rec.dateIso < trainCutoffDate) continue;
      const emp = lookupEmpiricalAdsbTarget(rec);
      if (emp !== null) {
        if (isVal) {
          availableEmpVal += 1;
        } else {
          availableEmpTrain += 1;
          const yr = rec.dateIso.slice(0, 4);
          if (yr > latestTrainYear) latestTrainYear = yr;
          const yrKey = `${yr}|${rec.regionKey}`;
          const prev = trainYearRegionStats.get(yrKey) ?? { sum: 0, count: 0 };
          prev.sum += emp;
          prev.count += 1;
          trainYearRegionStats.set(yrKey, prev);
        }
      }
    }
  }
  const strictEmpiricalMode = activeAdsb !== null && availableEmpTrain >= 300 && availableEmpVal >= 120;

  for (let i = 0; i < sorted.length; i++) {
    const rec = sorted[i];
    const isVal = rec.dateIso >= validationSplitDate;
    if (!isVal && rec.dateIso < trainCutoffDate) continue;

    const empiricalTarget = lookupEmpiricalAdsbTarget(rec);
    if (strictEmpiricalMode && empiricalTarget === null) {
      continue;
    }

    const isWeekend = rec.dayOfWeek === 0 || rec.dayOfWeek === 6;
    const regionPrior = getRegionBaseWeight(rec.regionKey);
    const cal = getUkCalendarStatus(rec.dateIso, rec.regionKey as UkSector['region']);
    const eventIntensity = getRegionalEventIntensity(rec.regionKey, rec.dateIso, rec.hourUtc);
    const fv = extractFeatureVector(
      {
        tempC: rec.tempC,
        totalCloudPct: rec.totalCloudPct,
        cloudBaseFt: rec.cloudBaseFt,
        lowCloudPct: rec.lowCloudPct,
        visibilityKm: rec.visibilityKm,
        windKt: rec.windKt,
        gustKt: rec.gustKt,
        precipMm: rec.precipMm,
        hourUtc: rec.hourUtc,
        month: rec.month,
        isDay: rec.isDay,
        isWeekend,
        regionPrior,
        isBankHolidayWeekend: cal.isBankHolidayWeekend,
        isSchoolHoliday: cal.isSchoolHoliday,
        eventIntensity,
      },
      effectiveConfig.includeWeekendInteraction
    );
    let target = empiricalTarget ?? simulateCalibratedHistoricalAdsb(rec);

    if (!isVal) {
      if (strictEmpiricalMode && empiricalTarget !== null) {
        const yr = rec.dateIso.slice(0, 4);
        if (yr < latestTrainYear) {
          const curStat = trainYearRegionStats.get(`${yr}|${rec.regionKey}`);
          const refStat = trainYearRegionStats.get(`${latestTrainYear}|${rec.regionKey}`);
          if (curStat && refStat && curStat.sum > 0 && curStat.count >= 12 && refStat.count >= 12) {
            const rolloutRatio = clamp(refStat.sum / refStat.count / (curStat.sum / curStat.count), 0.85, 2.4);
            target = Number(clamp(target * rolloutRatio, 1, 99).toFixed(2));
          }
        }
      }

      trainX.push(fv);
      trainY.push(target);
      trainYSum += target;
      if (empiricalTarget !== null) matchedTrainingSamples += 1;
      if (!trainDateStart) trainDateStart = rec.dateIso;
      trainDateEnd = rec.dateIso;
      const climKey = `${rec.regionKey}|${rec.month}|${isWeekend ? 1 : 0}`;
      const bucket = climBuckets.get(climKey);
      if (bucket) {
        bucket.sum += target;
        bucket.count += 1;
      } else {
        climBuckets.set(climKey, { sum: target, count: 1 });
      }
    } else {
      valX.push(fv);
      valY.push(target);
      valMeta.push(rec);
      if (empiricalTarget !== null) matchedValidationSamples += 1;
      if (!valDateStart) valDateStart = rec.dateIso;
      valDateEnd = rec.dateIso;
    }
  }

  const peakW = effectiveConfig.peakSurgeWeight;
  const sampleWeights = trainY.map((y) =>
    y >= 76 ? peakW * 1.3 : y >= 52 ? peakW : y >= 35 ? 1 + (peakW - 1) * 0.45 : 1.0
  );
  const weights = fitRidgeRegression(trainX, trainY, effectiveConfig.ridgeAlpha, sampleWeights);
  const trainMeanY = trainYSum / Math.max(1, trainY.length);

  // Evaluate out-of-time 2026 holdout validation & collect residuals for 90% CI
  const meanY = valY.reduce((acc, v) => acc + v, 0) / Math.max(1, valY.length);
  let ssRes = 0;
  let ssTot = 0;
  let absErr = 0;
  let climSsRes = 0;

  let dayCount = 0;
  let dayAbsErr = 0;
  let daySqErr = 0;
  const dayActuals: number[] = [];
  const dayPreds: number[] = [];

  let tpHigh = 0;
  let fpHigh = 0;
  let actualHighCount = 0;
  let tpSevere = 0;
  let actualSevereCount = 0;

  const residuals2026Daytime: number[] = [];
  const residualsAllHoldout: number[] = [];

  const monthlyBuckets: Record<number, { actualSum: number; predSum: number; cloudSum: number; count: number }> = {};
  for (let m = 1; m <= 12; m++) {
    monthlyBuckets[m] = { actualSum: 0, predSum: 0, cloudSum: 0, count: 0 };
  }

  const scatterSample: HistoricalScatterPoint[] = [];
  const stride = Math.max(1, Math.floor(valX.length / 84));

  for (let i = 0; i < valX.length; i++) {
    const pred = clamp(dot(weights, valX[i]), 0, 100);
    const actual = valY[i];
    const diff = actual - pred;
    ssRes += diff * diff;
    ssTot += (actual - meanY) * (actual - meanY);
    absErr += Math.abs(diff);

    const rec = valMeta[i];
    const isWeekend = rec.dayOfWeek === 0 || rec.dayOfWeek === 6;
    const climKey = `${rec.regionKey}|${rec.month}|${isWeekend ? 1 : 0}`;
    const climBucket = climBuckets.get(climKey);
    const climPred = climBucket && climBucket.count > 0 ? climBucket.sum / climBucket.count : trainMeanY;
    const climDiff = actual - climPred;
    climSsRes += climDiff * climDiff;

    residualsAllHoldout.push(diff);
    if (rec.dateIso >= '2026-01-01' && (rec.isDay || (rec.hourUtc >= 8 && rec.hourUtc <= 18))) {
      residuals2026Daytime.push(diff);
    }

    if (rec.hourUtc >= 8 && rec.hourUtc <= 18) {
      dayCount += 1;
      dayAbsErr += Math.abs(diff);
      daySqErr += diff * diff;
      dayActuals.push(actual);
      dayPreds.push(pred);
    }

    if (actual >= 52) {
      actualHighCount += 1;
      if (pred >= 52) tpHigh += 1;
    } else if (pred >= 52) {
      fpHigh += 1;
    }

    if (actual >= 76) {
      actualSevereCount += 1;
      if (pred >= 76) tpSevere += 1;
    }

    const b = monthlyBuckets[rec.month];
    if (b) {
      b.actualSum += actual;
      b.predSum += pred;
      b.cloudSum += rec.cloudBaseFt;
      b.count += 1;
    }

    if (i % stride === 0 && scatterSample.length < 84 && rec.hourUtc >= 9 && rec.hourUtc <= 16) {
      scatterSample.push({
        cloudBaseFt: rec.cloudBaseFt,
        gustKt: rec.gustKt,
        isWeekend,
        actualCongestion: Number(actual.toFixed(1)),
        predictedCongestion: Number(pred.toFixed(1)),
        region: rec.regionKey,
      });
    }
  }

  const r2 = Number(clamp(1 - ssRes / Math.max(1e-6, ssTot), 0, 0.99).toFixed(3));
  const mae = Number((absErr / Math.max(1, valY.length)).toFixed(2));
  const rmse = Number(Math.sqrt(ssRes / Math.max(1, valY.length)).toFixed(2));
  const climRmse = Math.sqrt(climSsRes / Math.max(1, valY.length));
  const climatologySkillScore = Number(clamp(1 - rmse / Math.max(1e-6, climRmse), -1, 0.99).toFixed(3));
  const daytimeMae = Number((dayAbsErr / Math.max(1, dayCount)).toFixed(2));
  const daytimeRmse = Number(Math.sqrt(daySqErr / Math.max(1, dayCount)).toFixed(2));
  const hotspotRecallPct = actualHighCount > 0 ? Number(((tpHigh / actualHighCount) * 100).toFixed(1)) : 0;
  const hotspotPrecisionPct = tpHigh + fpHigh > 0 ? Number(((tpHigh / (tpHigh + fpHigh)) * 100).toFixed(1)) : 0;
  const severeRecallPct = actualSevereCount > 0 ? Number(((tpSevere / actualSevereCount) * 100).toFixed(1)) : 0;
  const rankSpearman = computeSpearmanCorrelation(dayActuals, dayPreds);

  // Calibrate 90% prediction uncertainty bands (5th to 95th percentile) from 2026 holdout residuals
  const use2026Pool = residuals2026Daytime.length >= 30;
  const residualPool = [...(use2026Pool ? residuals2026Daytime : residualsAllHoldout)].sort((a, b) => a - b);
  const rawQ05 = computeQuantile(residualPool, 0.05);
  const rawQ95 = computeQuantile(residualPool, 0.95);
  const residualQ05 = Number(Math.min(-2.0, rawQ05).toFixed(2));
  const residualQ95 = Number(Math.max(2.0, rawQ95).toFixed(2));

  const coveredCount = residualPool.filter((r) => r >= residualQ05 && r <= residualQ95).length;
  const holdoutCoveragePct =
    residualPool.length > 0 ? Number(((coveredCount / residualPool.length) * 100).toFixed(1)) : 90.0;

  const uncertainty: UncertaintyCalibration = {
    confidenceLevelPct: 90,
    residualQ05,
    residualQ95,
    holdoutCoveragePct,
    holdoutYearLabel: use2026Pool ? '2026 Holdout' : 'Out-of-Time Holdout',
  };

  const totalMatched = matchedTrainingSamples + matchedValidationSamples;
  const validationCoveragePct =
    valX.length > 0 ? Number(((matchedValidationSamples / valX.length) * 100).toFixed(1)) : 0;

  const adsbSource: ModelMetrics['adsbSource'] =
    !activeAdsb || totalMatched === 0
      ? 'calibrated-simulated'
      : matchedValidationSamples >= valX.length * 0.95 && matchedTrainingSamples >= trainX.length * 0.95
      ? 'empirical-full'
      : 'empirical-hybrid';

  const adsbDataset: AdsbDatasetSummary | null = activeAdsb
    ? {
        datasetName: activeAdsb.datasetName,
        uploadedAtIso: activeAdsb.uploadedAtIso,
        format: activeAdsb.format,
        importedRows: activeAdsb.importedRows,
        uniqueRegionHours: Object.keys(activeAdsb.hourlyLookup).length,
        matchedTrainingSamples,
        matchedValidationSamples,
        validationCoveragePct,
        dateRangeStart: activeAdsb.dateRangeStart,
        dateRangeEnd: activeAdsb.dateRangeEnd,
      }
    : null;

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const validationCurve: ValidationCurvePoint[] = monthNames.map((label, idx) => {
    const b = monthlyBuckets[idx + 1];
    return {
      monthLabel: label,
      actualMeanCongestion: b.count > 0 ? Number((b.actualSum / b.count).toFixed(1)) : 0,
      predictedMeanCongestion: b.count > 0 ? Number((b.predSum / b.count).toFixed(1)) : 0,
      avgCloudBaseFt: b.count > 0 ? Math.round(b.cloudSum / b.count) : 2500,
    };
  });

  // Compute normalized feature importance excluding intercept
  const nonIntercept = weights.slice(1).map((w, idx) => ({
    meta: FEATURE_CATALOG[idx + 1],
    coef: w,
    abs: Math.abs(w),
  }));
  const totalAbs = nonIntercept.reduce((acc, item) => acc + item.abs, 0) || 1;
  const featureWeights: FeatureWeightInfo[] = nonIntercept
    .map((item) => ({
      feature: item.meta.key,
      label: item.meta.label,
      coefficient: Number(item.coef.toFixed(2)),
      importancePct: Number(((item.abs / totalAbs) * 100).toFixed(1)),
      direction: (item.coef >= 0 ? 'positive' : 'negative') as 'positive' | 'negative',
      description: item.meta.description,
    }))
    .sort((a, b) => b.importancePct - a.importancePct);

  const artifact: TrainedModelArtifact = {
    weights,
    config: effectiveConfig,
    adsbUploadedAtIso: activeAdsbStamp,
    customEventsStamp,
    residualQ05,
    residualQ95,
    metrics: {
      r2,
      mae,
      rmse,
      daytimeMae,
      daytimeRmse,
      hotspotRecallPct,
      hotspotPrecisionPct,
      severeRecallPct,
      climatologySkillScore,
      rankSpearman,
      trainingSamples: trainX.length,
      validationSamples: valX.length,
      trainingYears: effectiveConfig.trainingYears,
      ridgeAlpha: effectiveConfig.ridgeAlpha,
      peakSurgeWeight: effectiveConfig.peakSurgeWeight,
      includeWeekendInteraction: effectiveConfig.includeWeekendInteraction,
      dateRangeStart: trainDateStart || trainCutoffDate,
      dateRangeEnd: trainDateEnd || archive.endDate,
      validationDateStart: valDateStart || validationSplitDate,
      validationDateEnd: valDateEnd || archive.endDate,
      weatherSource: archive.source,
      adsbSource,
      adsbDataset,
      uncertainty,
      trainedAtIso: new Date().toISOString(),
      featureWeights,
      validationCurve,
      scatterSample,
    },
  };

  cachedModelArtifact = artifact;
  return artifact;
}

function classifyFlightCategory(w: HourlyWeatherSnapshot): FlightCategory {
  const hasCeiling = w.lowCloudPct >= 55;
  if ((hasCeiling && w.cloudBaseFt < 1000) || w.visibilityKm < 5.0 || w.precipMm >= 2.5) {
    return 'IMC';
  }
  if ((hasCeiling && w.cloudBaseFt < 2200) || w.visibilityKm < 8.0 || w.gustKt >= 24 || w.lowCloudPct >= 75) {
    return 'MVFR';
  }
  return 'VMC';
}

function densityLabelForScore(score: number): 'Low' | 'Moderate' | 'High' | 'Severe' {
  if (score >= 76) return 'Severe';
  if (score >= 52) return 'High';
  if (score >= 28) return 'Moderate';
  return 'Low';
}

function buildDrivers(
  w: HourlyWeatherSnapshot,
  sector: UkSector,
  isWeekend: boolean,
  hourUtc: number,
  sectorCal: ReturnType<typeof getUkCalendarStatus>,
  activeEvents: AirspaceEventInfo[]
): string[] {
  const drivers: string[] = [];

  for (const ev of activeEvents) {
    if (ev.sectorId === sector.id) {
      drivers.push(
        `${ev.type}: ${ev.title}${ev.notamRef ? ` (${ev.notamRef})` : ''} — +${ev.congestionDeltaPts} pts local impact`
      );
    } else {
      drivers.push(`Regional ${ev.type}: ${ev.title} corridor spillover`);
    }
  }

  if (sectorCal.isBankHoliday && w.isDay) {
    drivers.push(`${sectorCal.bankHolidayName ?? 'UK Bank Holiday'} — elevated recreational VFR demand`);
  } else if (sectorCal.isBankHolidayWeekend && w.isDay && w.precipMm < 0.3) {
    drivers.push('Bank Holiday long-weekend touring & club fly-out surge');
  } else if (sectorCal.isSchoolHoliday && w.isDay && w.precipMm < 0.3) {
    drivers.push(`${sectorCal.schoolHolidayName ?? 'School Holiday'} — increased daytime leisure flying`);
  }

  if (w.cloudBaseFt >= 3200) {
    drivers.push(`High cloud base (~${w.cloudBaseFt.toLocaleString()} ft) supports cross-country VFR`);
  } else if (w.cloudBaseFt < 1500) {
    drivers.push(`Low cloud ceiling (~${w.cloudBaseFt.toLocaleString()} ft) compresses traffic below TMA`);
  }

  if (w.gustKt >= 22) {
    drivers.push(`Gusty winds (${w.gustKt.toFixed(0)} kt) suppress light GA circuits`);
  } else if (w.windKt <= 12 && w.isDay) {
    drivers.push(`Light surface wind (${w.windKt.toFixed(0)} kt) encourages student solo & circuits`);
  }

  if (w.precipMm > 0.3) {
    drivers.push(`Active precipitation (${w.precipMm.toFixed(1)} mm/h) restricts VFR departures`);
  }

  if (sector.tmaPinchFactor >= 0.8 && w.isDay) {
    drivers.push('Controlled TMA base funneling creates corridor compression');
  }

  if (isWeekend && hourUtc >= 9 && hourUtc <= 16 && w.precipMm < 0.2) {
    drivers.push('Weekend recreational GA & club demand surge');
  }

  if (sector.glidingAffinity >= 0.7 && w.cloudBaseFt >= 3000 && w.windKt >= 8 && w.isDay) {
    drivers.push('Favorable ridge lift & thermal window for gliding traffic');
  }

  if (!w.isDay) {
    drivers.push('Night period — VFR GA traffic minimal');
  }

  return drivers.slice(0, 4);
}

export async function generateNextDayForecast(config?: Partial<TrainingConfig>, forceRetrain = false): Promise<ForecastResponse> {
  const [model, forecast] = await Promise.all([
    trainOrGetModel(config, forceRetrain),
    getTomorrowUkForecast(UK_SECTORS),
  ]);

  const targetMonth = Number(forecast.targetDateIso.slice(5, 7));
  const nationalCalendarStatus = getUkCalendarStatus(forecast.targetDateIso);
  const activeTargetDateEvents = getEventsForDateAndHour({ dateIso: forecast.targetDateIso });
  const upcomingUkEvents = getUpcomingUkEvents(forecast.targetDateIso, 8);
  const sectorForecasts: Record<string, SectorHourForecast[]> = {};

  const bandIds: AltitudeBandId[] = ['all', 'sfc_1500', '1500_3000', '3000_5000'];
  const hourlyUkSummary: Record<AltitudeBandId, HourlyUkSummary[]> = {
    all: [],
    sfc_1500: [],
    '1500_3000': [],
    '3000_5000': [],
  };

  for (const sector of UK_SECTORS) {
    const weatherHours = forecast.bySector[sector.id];
    const sectorCal = getUkCalendarStatus(forecast.targetDateIso, sector.region);
    const hourEntries: SectorHourForecast[] = [];

    for (let h = 0; h < 24; h++) {
      const w = weatherHours[h];
      const regionPrior = getRegionBaseWeight(sector.region);
      const eventIntensity = getRegionalEventIntensity(sector.region, forecast.targetDateIso, h);
      const activeEvents = getEventsForDateAndHour({
        dateIso: forecast.targetDateIso,
        hourUtc: h,
        region: sector.region,
        sectorId: sector.id,
      });

      const fv = extractFeatureVector(
        {
          tempC: w.tempC,
          totalCloudPct: w.totalCloudPct,
          cloudBaseFt: w.cloudBaseFt,
          lowCloudPct: w.lowCloudPct,
          visibilityKm: w.visibilityKm,
          windKt: w.windKt,
          gustKt: w.gustKt,
          precipMm: w.precipMm,
          hourUtc: h,
          month: targetMonth,
          isDay: w.isDay,
          isWeekend: forecast.isWeekend,
          regionPrior,
          isBankHolidayWeekend: sectorCal.isBankHolidayWeekend,
          isSchoolHoliday: sectorCal.isSchoolHoliday,
          eventIntensity,
        },
        model.config.includeWeekendInteraction
      );

      // Base regression score calibrated by sector-specific local traffic, chokepoint compression & direct NOTAM/event surge
      const rawPred = dot(model.weights, fv);
      const sectorMultiplier = 0.62 + 0.48 * sector.baseTrafficWeight + 0.16 * sector.tmaPinchFactor;
      const directEventDelta = activeEvents
        .filter((ev) => ev.sectorId === sector.id)
        .reduce((maxD, ev) => Math.max(maxD, ev.congestionDeltaPts * 0.55), 0);
      const weatherGate = w.precipMm >= 2.0 ? 0.45 : 1.0;
      const allScore = Math.round(clamp(rawPred * sectorMultiplier + directEventDelta * weatherGate, 1, 99));

      // Altitude Band Splits driven by physical aviation mechanics:
      // 1) SFC - 1,500 ft: heavy around GA airfields (circuits, microlights, approach/departure)
      const airfieldFactor = sector.category === 'Airfield' ? 1.12 : 0.78;
      const sfcScore = Math.round(
        clamp(allScore * airfieldFactor * (w.cloudBaseFt < 2000 ? 1.15 : 0.92), 1, 99)
      );

      // 2) 1,500 - 3,000 ft: heavy in TMA chokepoint corridors when ceiling allows VFR transit
      const ceilingTransitGate = w.cloudBaseFt >= 1800 ? 1.0 : 0.42;
      const midScore = Math.round(
        clamp(allScore * (0.76 + 0.42 * sector.tmaPinchFactor) * ceilingTransitGate, 1, 99)
      );

      // 3) 3,000 - 5,000 ft: requires high cloud base (>= 3200 ft), peaks on gliding ridges & cross-country
      const highCeilingGate = w.cloudBaseFt >= 3200 ? 1.0 : w.cloudBaseFt >= 2400 ? 0.45 : 0.14;
      const highScore = Math.round(
        clamp(allScore * (0.58 + 0.56 * sector.glidingAffinity) * highCeilingGate, 1, 99)
      );

      // Propagate 2026 holdout 5th/95th residual quantiles into 90% sector confidence intervals
      const nightDamping = w.isDay ? 1.0 : 0.3;
      const q05 = model.residualQ05 * sectorMultiplier * nightDamping;
      const q95 = model.residualQ95 * sectorMultiplier * nightDamping;

      const buildBandForecast = (score: number, scale: number, bandSensitivity: number): BandForecast => {
        const scoreLow = Math.round(clamp(score + q05 * bandSensitivity, 0, score));
        const scoreHigh = Math.round(clamp(score + q95 * bandSensitivity, score, 100));
        const countFactor = (scale / 100) * (0.6 + sector.baseTrafficWeight * 0.6);

        const projectedAircraft = Math.max(0, Math.round(score * countFactor));
        let projectedAircraftLow = Math.min(
          projectedAircraft,
          Math.max(0, Math.round(scoreLow * countFactor))
        );
        let projectedAircraftHigh = Math.max(
          projectedAircraft,
          Math.round(scoreHigh * countFactor)
        );

        if (w.isDay && projectedAircraft >= 3 && projectedAircraftLow === projectedAircraft && q05 < -2.5) {
          projectedAircraftLow = projectedAircraft - 1;
        }
        if (w.isDay && projectedAircraft >= 2 && projectedAircraftHigh === projectedAircraft && q95 > 2.5) {
          projectedAircraftHigh = projectedAircraft + 1;
        }

        return {
          congestionScore: score,
          congestionScoreLow: scoreLow,
          congestionScoreHigh: scoreHigh,
          projectedAircraft,
          projectedAircraftLow,
          projectedAircraftHigh,
          densityLabel: densityLabelForScore(score),
        };
      };

      const bands: Record<AltitudeBandId, BandForecast> = {
        all: buildBandForecast(allScore, 24, 1.0),
        sfc_1500: buildBandForecast(sfcScore, 11, airfieldFactor),
        '1500_3000': buildBandForecast(midScore, 10, ceilingTransitGate),
        '3000_5000': buildBandForecast(highScore, 7, highCeilingGate),
      };

      hourEntries.push({
        sectorId: sector.id,
        hourUtc: h,
        flightCategory: classifyFlightCategory(w),
        weather: w,
        topDrivers: buildDrivers(w, sector, forecast.isWeekend, h, sectorCal, activeEvents),
        activeEvents,
        bands,
      });
    }

    sectorForecasts[sector.id] = hourEntries;
  }

  for (const bandId of bandIds) {
    for (let h = 0; h < 24; h++) {
      let totalAc = 0;
      let sumLowDelta = 0;
      let sumHighDelta = 0;
      let sqLowDelta = 0;
      let sqHighDelta = 0;
      let scoreSum = 0;
      let peakScore = -1;
      let peakSectorName = '';
      let vmcCount = 0;

      for (const sector of UK_SECTORS) {
        const entry = sectorForecasts[sector.id][h];
        const b = entry.bands[bandId];
        totalAc += b.projectedAircraft;
        const dLow = b.projectedAircraft - b.projectedAircraftLow;
        const dHigh = b.projectedAircraftHigh - b.projectedAircraft;
        sumLowDelta += dLow;
        sumHighDelta += dHigh;
        sqLowDelta += dLow * dLow;
        sqHighDelta += dHigh * dHigh;
        scoreSum += b.congestionScore;
        if (b.congestionScore > peakScore) {
          peakScore = b.congestionScore;
          peakSectorName = `${sector.icaoOrCode} · ${sector.name}`;
        }
        if (entry.flightCategory === 'VMC') {
          vmcCount += 1;
        }
      }

      // Combine synoptic regional correlation (65%) + independent local airfield variance (35%)
      const ukLowSpread = Math.round(0.65 * sumLowDelta + 0.35 * Math.sqrt(sqLowDelta));
      const ukHighSpread = Math.round(0.65 * sumHighDelta + 0.35 * Math.sqrt(sqHighDelta));

      hourlyUkSummary[bandId].push({
        hourUtc: h,
        totalProjectedAircraft: totalAc,
        totalProjectedAircraftLow: Math.max(0, totalAc - ukLowSpread),
        totalProjectedAircraftHigh: totalAc + ukHighSpread,
        meanCongestion: Math.round(scoreSum / UK_SECTORS.length),
        peakSectorName,
        peakScore,
        vmcSharePct: Math.round((vmcCount / UK_SECTORS.length) * 100),
      });
    }
  }

  return {
    targetDateIso: forecast.targetDateIso,
    targetDayName: forecast.dayName,
    isTargetWeekend: forecast.isWeekend,
    calendarStatus: nationalCalendarStatus,
    activeTargetDateEvents,
    upcomingUkEvents,
    generatedAtIso: new Date().toISOString(),
    forecastWeatherSource: forecast.source,
    sectors: UK_SECTORS,
    hourlyUkSummary,
    sectorForecasts,
    modelMetrics: model.metrics,
  };
}

function classifyHistoricalFlightCategory(rec: RegionalHistoricalHour): FlightCategory {
  return classifyFlightCategory({
    tempC: rec.tempC,
    dewPointC: rec.dewPointC,
    cloudBaseFt: rec.cloudBaseFt,
    lowCloudPct: rec.lowCloudPct,
    totalCloudPct: rec.totalCloudPct,
    visibilityKm: rec.visibilityKm,
    windKt: rec.windKt,
    gustKt: rec.gustKt,
    precipMm: rec.precipMm,
    isDay: rec.isDay,
  });
}

/**
 * Finds the closest historical meteorological analogs from the 5-year UK archive
 * for a given sector and tomorrow's forecast hour.
 */
export async function findHistoricalAnalogs(sectorId: string, hourUtc: number): Promise<HistoricalAnalogSummary> {
  const sector = UK_SECTORS.find((s) => s.id === sectorId) ?? UK_SECTORS[0];
  const safeHour = Math.round(clamp(hourUtc, 0, 23));

  const [archive, forecast] = await Promise.all([
    getHistorical5YrWeather(),
    getTomorrowUkForecast(UK_SECTORS),
  ]);

  const targetWeather = forecast.bySector[sector.id]?.[safeHour] ?? forecast.bySector[sector.id]?.[12];
  const targetCat = classifyFlightCategory(targetWeather);
  const targetDateObj = new Date(`${forecast.targetDateIso}T00:00:00Z`);
  const targetDow = targetDateObj.getUTCDay();
  const targetMonth = targetDateObj.getUTCMonth() + 1;

  const regionRecords = archive.records.filter((r) => r.regionKey === sector.region);
  const availableHours = Array.from(new Set(regionRecords.map((r) => r.hourUtc)));
  const nearestSynoptic =
    availableHours.length > 0
      ? availableHours.reduce((best, h) =>
          Math.abs(h - safeHour) < Math.abs(best - safeHour) ? h : best
        )
      : safeHour;

  // Prefer 2021-2025 baseline years for clean historical analog comparison
  const regionalHistory = regionRecords.filter(
    (r) => r.hourUtc === nearestSynoptic && r.dateIso < '2026-01-01'
  );
  const pool =
    regionalHistory.length > 0
      ? regionalHistory
      : regionRecords.filter((r) => r.hourUtc === nearestSynoptic);

  const sectorMultiplier = 0.62 + 0.48 * sector.baseTrafficWeight + 0.16 * sector.tmaPinchFactor;
  const countFactor = (24 / 100) * (0.6 + sector.baseTrafficWeight * 0.6);

  // Filter by day-type (exact day of week if enough matches, otherwise weekend vs weekday)
  const exactDowMatches = pool.filter(
    (r) => r.dayOfWeek === targetDow && classifyHistoricalFlightCategory(r) === targetCat
  );
  const weekendMatches = pool.filter((r) => {
    const isWknd = r.dayOfWeek === 0 || r.dayOfWeek === 6;
    return isWknd === forecast.isWeekend && classifyHistoricalFlightCategory(r) === targetCat;
  });

  const useExactDow = exactDowMatches.length >= 6;
  const candidateRecords =
    useExactDow
      ? exactDowMatches
      : weekendMatches.length >= 4
      ? weekendMatches
      : pool.filter((r) => (r.dayOfWeek === 0 || r.dayOfWeek === 6) === forecast.isWeekend);

  const dayTypeLabel = useExactDow
    ? `${forecast.dayName}s`
    : forecast.isWeekend
    ? 'Weekends'
    : 'Weekdays';

  // Score meteorological similarity (lower distance = closer weather analog)
  const scored = candidateRecords
    .map((rec) => {
      const cbDiff = Math.abs(rec.cloudBaseFt - targetWeather.cloudBaseFt) / 2200;
      const gustDiff = Math.abs(rec.gustKt - targetWeather.gustKt) / 10;
      const visDiff = Math.abs(rec.visibilityKm - targetWeather.visibilityKm) / 12;
      const precipDiff = Math.abs(rec.precipMm - targetWeather.precipMm) / 1.5;
      const monthRaw = Math.abs(rec.month - targetMonth);
      const monthDist = Math.min(monthRaw, 12 - monthRaw) / 6;
      const distance = cbDiff * 1.3 + gustDiff * 1.1 + visDiff * 0.7 + precipDiff * 1.2 + monthDist * 0.6;

      const empirical = lookupEmpiricalAdsbTarget(rec);
      const regionalScore = empirical ?? simulateCalibratedHistoricalAdsb(rec);
      const sectorScore = Math.round(clamp(regionalScore * sectorMultiplier, 1, 99));
      const projectedAircraft = Math.max(0, Math.round(sectorScore * countFactor));

      return {
        rec,
        distance,
        example: {
          dateIso: rec.dateIso,
          congestionScore: sectorScore,
          projectedAircraft,
          cloudBaseFt: rec.cloudBaseFt,
          gustKt: Math.round(rec.gustKt),
          targetSource: (empirical !== null ? 'empirical' : 'simulated') as 'empirical' | 'simulated',
        } satisfies HistoricalAnalogExample,
      };
    })
    .sort((a, b) => a.distance - b.distance);

  // Deduplicate by dateIso and take the top 18 closest analog days
  const seenDates = new Set<string>();
  const selected: HistoricalAnalogExample[] = [];
  for (const item of scored) {
    if (seenDates.has(item.rec.dateIso)) continue;
    seenDates.add(item.rec.dateIso);
    selected.push(item.example);
    if (selected.length >= 18) break;
  }

  const matchCount = selected.length;
  const meanCongestion =
    matchCount > 0
      ? Math.round(selected.reduce((sum, a) => sum + a.congestionScore, 0) / matchCount)
      : 0;
  const minCongestion = matchCount > 0 ? Math.min(...selected.map((a) => a.congestionScore)) : 0;
  const maxCongestion = matchCount > 0 ? Math.max(...selected.map((a) => a.congestionScore)) : 0;
  const meanAircraft =
    matchCount > 0
      ? Math.round(selected.reduce((sum, a) => sum + a.projectedAircraft, 0) / matchCount)
      : 0;

  const years = selected.map((a) => Number(a.dateIso.slice(0, 4))).filter((y) => Number.isFinite(y));
  const minYear = years.length > 0 ? Math.min(...years) : Number(archive.startDate.slice(0, 4));
  const maxYear = years.length > 0 ? Math.max(...years) : 2025;
  const yearSpanLabel = minYear === maxYear ? `${minYear}` : `${minYear}–${maxYear}`;

  const summaryText =
    matchCount > 0
      ? `On ${matchCount} similar ${targetCat} ${dayTypeLabel} in ${yearSpanLabel}, ${sector.name} averaged ${meanCongestion}/100 (${meanAircraft} ac/25nm).`
      : `No close ${targetCat} ${dayTypeLabel.toLowerCase()} analogs found in archive for ${sector.name}.`;

  return {
    sectorId: sector.id,
    icaoOrCode: sector.icaoOrCode,
    sectorName: sector.name,
    region: sector.region,
    hourUtc: safeHour,
    flightCategory: targetCat,
    dayTypeLabel,
    yearSpanLabel,
    matchCount,
    meanCongestion,
    minCongestion,
    maxCongestion,
    meanAircraft,
    summaryText,
    topAnalogs: selected.slice(0, 3),
  };
}
