export type AltitudeBandId = 'all' | 'sfc_1500' | '1500_3000' | '3000_5000';

export type FlightCategory = 'VMC' | 'MVFR' | 'IMC';

export type SectorCategory = 'Airfield' | 'Chokepoint' | 'Gliding Ridge' | 'Regional';

export interface AltitudeBandMeta {
  id: AltitudeBandId;
  label: string;
  shortLabel: string;
  description: string;
}

export const ALTITUDE_BANDS: AltitudeBandMeta[] = [
  {
    id: 'all',
    label: 'All < 5,000 ft',
    shortLabel: 'SFC–5000',
    description: 'Combined low-altitude GA, circuit, transit, and gliding traffic',
  },
  {
    id: 'sfc_1500',
    label: 'SFC – 1,500 ft',
    shortLabel: 'SFC–1500',
    description: 'Aerodrome circuits, microlights, helicopters, and departures',
  },
  {
    id: '1500_3000',
    label: '1,500 – 3,000 ft',
    shortLabel: '1500–3000',
    description: 'Low-level VFR transit beneath London and Midlands TMA bases',
  },
  {
    id: '3000_5000',
    label: '3,000 – 5,000 ft',
    shortLabel: '3000–5000',
    description: 'Cross-country VFR cruise, soaring thermals, and wave ridges',
  },
];

export interface UkSector {
  id: string;
  icaoOrCode: string;
  name: string;
  region: 'South East & London' | 'South & South West' | 'Midlands & East' | 'North & Wales' | 'Scotland' | 'Northern Ireland';
  category: SectorCategory;
  lat: number;
  lng: number;
  baseTrafficWeight: number;
  tmaPinchFactor: number;
  glidingAffinity: number;
  elevationFt: number;
  runwayOrAirspaceNote: string;
}

export const UK_SECTORS: UkSector[] = [
  // South East & London TMA Fringe
  {
    id: 'egtb',
    icaoOrCode: 'EGTB',
    name: 'Wycombe Air Park (Booker)',
    region: 'South East & London',
    category: 'Airfield',
    lat: 51.6117,
    lng: -0.8083,
    baseTrafficWeight: 0.96,
    tmaPinchFactor: 0.92,
    glidingAffinity: 0.55,
    elevationFt: 520,
    runwayOrAirspaceNote: 'Class G below London TMA 2,500–3,500 ft; heavy training & circuit volume',
  },
  {
    id: 'eglk',
    icaoOrCode: 'EGLK',
    name: 'Blackbushe',
    region: 'South East & London',
    category: 'Airfield',
    lat: 51.3239,
    lng: -0.8475,
    baseTrafficWeight: 0.91,
    tmaPinchFactor: 0.88,
    glidingAffinity: 0.25,
    elevationFt: 325,
    runwayOrAirspaceNote: 'Farnborough CTR/CTA edge; busy GA & twin-engine VFR arrivals',
  },
  {
    id: 'egkr',
    icaoOrCode: 'EGKR',
    name: 'Redhill',
    region: 'South East & London',
    category: 'Airfield',
    lat: 51.2136,
    lng: -0.1386,
    baseTrafficWeight: 0.89,
    tmaPinchFactor: 0.95,
    glidingAffinity: 0.30,
    elevationFt: 222,
    runwayOrAirspaceNote: 'Gatwick CTR northern boundary & Kenley corridor compression',
  },
  {
    id: 'bov-cor',
    icaoOrCode: 'BOV-COR',
    name: 'Bovingdon / Watford Gap',
    region: 'South East & London',
    category: 'Chokepoint',
    lat: 51.7250,
    lng: -0.5490,
    baseTrafficWeight: 0.94,
    tmaPinchFactor: 1.0,
    glidingAffinity: 0.45,
    elevationFt: 510,
    runwayOrAirspaceNote: 'Narrow VFR funnel between Luton CTR and Heathrow / London TMA',
  },
  {
    id: 'eghp',
    icaoOrCode: 'EGHP',
    name: 'Popham',
    region: 'South East & London',
    category: 'Airfield',
    lat: 51.1956,
    lng: -1.2361,
    baseTrafficWeight: 0.84,
    tmaPinchFactor: 0.65,
    glidingAffinity: 0.35,
    elevationFt: 550,
    runwayOrAirspaceNote: 'High-density grass GA, microlight, and weekend fly-in traffic',
  },
  {
    id: 'egsu',
    icaoOrCode: 'EGSU',
    name: 'Duxford',
    region: 'South East & London',
    category: 'Airfield',
    lat: 52.0908,
    lng: 0.1319,
    baseTrafficWeight: 0.86,
    tmaPinchFactor: 0.78,
    glidingAffinity: 0.40,
    elevationFt: 125,
    runwayOrAirspaceNote: 'Stansted CTA northern shelf; active GA & heritage display corridor',
  },
  {
    id: 'egto',
    icaoOrCode: 'EGTO',
    name: 'Rochester',
    region: 'South East & London',
    category: 'Airfield',
    lat: 51.3519,
    lng: 0.5033,
    baseTrafficWeight: 0.78,
    tmaPinchFactor: 0.80,
    glidingAffinity: 0.25,
    elevationFt: 435,
    runwayOrAirspaceNote: 'Thames Estuary / Southend VFR transit corridor below TMA',
  },
  {
    id: 'egka',
    icaoOrCode: 'EGKA',
    name: 'Shoreham (Brighton City)',
    region: 'South East & London',
    category: 'Airfield',
    lat: 50.8356,
    lng: -0.2972,
    baseTrafficWeight: 0.87,
    tmaPinchFactor: 0.62,
    glidingAffinity: 0.45,
    elevationFt: 7,
    runwayOrAirspaceNote: 'South Coast VFR highway & Cross-Channel departure hub',
  },

  // South & South West
  {
    id: 'egbp',
    icaoOrCode: 'EGBP',
    name: 'Kemble (Cotswold)',
    region: 'South & South West',
    category: 'Airfield',
    lat: 51.6681,
    lng: -2.0569,
    baseTrafficWeight: 0.80,
    tmaPinchFactor: 0.58,
    glidingAffinity: 0.50,
    elevationFt: 433,
    runwayOrAirspaceNote: 'Brize Norton LARS / Cotswold ridge VFR transit',
  },
  {
    id: 'egho',
    icaoOrCode: 'EGHO',
    name: 'Thruxton',
    region: 'South & South West',
    category: 'Airfield',
    lat: 51.2103,
    lng: -1.6003,
    baseTrafficWeight: 0.76,
    tmaPinchFactor: 0.52,
    glidingAffinity: 0.45,
    elevationFt: 295,
    runwayOrAirspaceNote: 'Salisbury Plain danger area edge & Solent corridor feeder',
  },
  {
    id: 'egha',
    icaoOrCode: 'EGHA',
    name: 'Compton Abbas',
    region: 'South & South West',
    category: 'Airfield',
    lat: 50.9672,
    lng: -2.1539,
    baseTrafficWeight: 0.73,
    tmaPinchFactor: 0.35,
    glidingAffinity: 0.55,
    elevationFt: 811,
    runwayOrAirspaceNote: 'Dorset hill ridge & weekend coastal VFR waypoint',
  },
  {
    id: 'egtu',
    icaoOrCode: 'EGTU',
    name: 'Dunkeswell',
    region: 'South & South West',
    category: 'Airfield',
    lat: 50.8606,
    lng: -3.2356,
    baseTrafficWeight: 0.68,
    tmaPinchFactor: 0.30,
    glidingAffinity: 0.50,
    elevationFt: 839,
    runwayOrAirspaceNote: 'Blackdown Hills GA, microlight, and parachuting drop zone',
  },
  {
    id: 'egte',
    icaoOrCode: 'EGTE',
    name: 'Exeter Corridor',
    region: 'South & South West',
    category: 'Regional',
    lat: 50.7344,
    lng: -3.4139,
    baseTrafficWeight: 0.66,
    tmaPinchFactor: 0.42,
    glidingAffinity: 0.30,
    elevationFt: 102,
    runwayOrAirspaceNote: 'Devon Class G coastal and moorland transit below Exeter CTA',
  },
  {
    id: 'egla',
    icaoOrCode: 'EGLA',
    name: 'Bodmin',
    region: 'South & South West',
    category: 'Airfield',
    lat: 50.5017,
    lng: -4.6664,
    baseTrafficWeight: 0.55,
    tmaPinchFactor: 0.22,
    glidingAffinity: 0.35,
    elevationFt: 623,
    runwayOrAirspaceNote: 'Cornwall moorland GA; sensitive to Atlantic sea fog & low stratus',
  },

  // Midlands & East Anglia
  {
    id: 'egbk',
    icaoOrCode: 'EGBK',
    name: 'Sywell',
    region: 'Midlands & East',
    category: 'Airfield',
    lat: 52.3053,
    lng: -0.7931,
    baseTrafficWeight: 0.88,
    tmaPinchFactor: 0.72,
    glidingAffinity: 0.45,
    elevationFt: 424,
    runwayOrAirspaceNote: 'High-volume Midlands GA hub, aerobatics, and touring arrivals',
  },
  {
    id: 'egtc',
    icaoOrCode: 'EGTC',
    name: 'Cranfield',
    region: 'Midlands & East',
    category: 'Airfield',
    lat: 52.0722,
    lng: -0.6167,
    baseTrafficWeight: 0.85,
    tmaPinchFactor: 0.82,
    glidingAffinity: 0.35,
    elevationFt: 358,
    runwayOrAirspaceNote: 'Luton western TMA boundary; intensive flight school training',
  },
  {
    id: 'egbw',
    icaoOrCode: 'EGBW',
    name: 'Wellesbourne Mountford',
    region: 'Midlands & East',
    category: 'Airfield',
    lat: 52.1922,
    lng: -1.6144,
    baseTrafficWeight: 0.83,
    tmaPinchFactor: 0.74,
    glidingAffinity: 0.45,
    elevationFt: 159,
    runwayOrAirspaceNote: 'Birmingham CTA southern shelf; heavy weekend GA training',
  },
  {
    id: 'mid-gap',
    icaoOrCode: 'MID-GAP',
    name: 'Midlands VFR Corridor',
    region: 'Midlands & East',
    category: 'Chokepoint',
    lat: 52.5800,
    lng: -1.6300,
    baseTrafficWeight: 0.86,
    tmaPinchFactor: 0.94,
    glidingAffinity: 0.35,
    elevationFt: 310,
    runwayOrAirspaceNote: 'Narrow Class G channel between Birmingham and East Midlands CTRs',
  },
  {
    id: 'egbg',
    icaoOrCode: 'EGBG',
    name: 'Leicester',
    region: 'Midlands & East',
    category: 'Airfield',
    lat: 52.6078,
    lng: -1.0319,
    baseTrafficWeight: 0.77,
    tmaPinchFactor: 0.68,
    glidingAffinity: 0.45,
    elevationFt: 469,
    runwayOrAirspaceNote: 'East Midlands CTA edge & soaring thermal convergence zone',
  },
  {
    id: 'egcv',
    icaoOrCode: 'EGCV',
    name: 'Sleap',
    region: 'Midlands & East',
    category: 'Airfield',
    lat: 52.8339,
    lng: -2.7717,
    baseTrafficWeight: 0.74,
    tmaPinchFactor: 0.56,
    glidingAffinity: 0.60,
    elevationFt: 277,
    runwayOrAirspaceNote: 'Shropshire plains GA, Shawbury MATZ transit & Long Mynd gliding',
  },
  {
    id: 'egcl',
    icaoOrCode: 'EGCL',
    name: 'Fenland',
    region: 'Midlands & East',
    category: 'Airfield',
    lat: 52.7392,
    lng: -0.0294,
    baseTrafficWeight: 0.65,
    tmaPinchFactor: 0.34,
    glidingAffinity: 0.50,
    elevationFt: 10,
    runwayOrAirspaceNote: 'Wash / Lincolnshire flatland touring & military low-level sharing',
  },
  {
    id: 'tib-e',
    icaoOrCode: 'TIB-GLD',
    name: 'Tibenham / Norfolk Soaring',
    region: 'Midlands & East',
    category: 'Gliding Ridge',
    lat: 52.4564,
    lng: 1.1578,
    baseTrafficWeight: 0.64,
    tmaPinchFactor: 0.28,
    glidingAffinity: 0.92,
    elevationFt: 187,
    runwayOrAirspaceNote: 'Major East Anglian soaring launch site & Norwich CTA southern margin',
  },

  // North England & Wales
  {
    id: 'egcj',
    icaoOrCode: 'EGCJ',
    name: 'Sherburn-in-Elmet',
    region: 'North & Wales',
    category: 'Airfield',
    lat: 53.7867,
    lng: -1.2178,
    baseTrafficWeight: 0.82,
    tmaPinchFactor: 0.68,
    glidingAffinity: 0.45,
    elevationFt: 28,
    runwayOrAirspaceNote: 'Vale of York primary GA club airfield below Leeds Bradford CTA',
  },
  {
    id: 'egcb',
    icaoOrCode: 'EGCB',
    name: 'Manchester Barton',
    region: 'North & Wales',
    category: 'Airfield',
    lat: 53.4717,
    lng: -2.3897,
    baseTrafficWeight: 0.85,
    tmaPinchFactor: 0.93,
    glidingAffinity: 0.25,
    elevationFt: 73,
    runwayOrAirspaceNote: 'Manchester Low Level Route (LLR) north entry & helipad traffic',
  },
  {
    id: 'sut-gld',
    icaoOrCode: 'SUT-GLD',
    name: 'Sutton Bank Ridge',
    region: 'North & Wales',
    category: 'Gliding Ridge',
    lat: 54.2286,
    lng: -1.2133,
    baseTrafficWeight: 0.62,
    tmaPinchFactor: 0.30,
    glidingAffinity: 0.96,
    elevationFt: 919,
    runwayOrAirspaceNote: 'Westerly ridge lift & wave soaring hotspot along North York Moors',
  },
  {
    id: 'egnc',
    icaoOrCode: 'EGNC',
    name: 'Carlisle Lake District',
    region: 'North & Wales',
    category: 'Regional',
    lat: 54.9375,
    lng: -2.8092,
    baseTrafficWeight: 0.56,
    tmaPinchFactor: 0.25,
    glidingAffinity: 0.55,
    elevationFt: 190,
    runwayOrAirspaceNote: 'Solway / Tyne Gap VFR transit route between England and Scotland',
  },
  {
    id: 'egcw',
    icaoOrCode: 'EGCW',
    name: 'Welshpool',
    region: 'North & Wales',
    category: 'Airfield',
    lat: 52.6286,
    lng: -3.1533,
    baseTrafficWeight: 0.59,
    tmaPinchFactor: 0.24,
    glidingAffinity: 0.65,
    elevationFt: 235,
    runwayOrAirspaceNote: 'Mid-Wales Severn Valley corridor & LFA 7 low-level coordination',
  },
  {
    id: 'egck',
    icaoOrCode: 'EGCK',
    name: 'Caernarfon',
    region: 'North & Wales',
    category: 'Airfield',
    lat: 53.1008,
    lng: -4.3375,
    baseTrafficWeight: 0.54,
    tmaPinchFactor: 0.20,
    glidingAffinity: 0.45,
    elevationFt: 14,
    runwayOrAirspaceNote: 'Menai Strait coastal VFR & Snowdonia valley transit',
  },
  {
    id: 'egfe',
    icaoOrCode: 'EGFE',
    name: 'Haverfordwest',
    region: 'North & Wales',
    category: 'Airfield',
    lat: 51.8331,
    lng: -4.9611,
    baseTrafficWeight: 0.48,
    tmaPinchFactor: 0.18,
    glidingAffinity: 0.30,
    elevationFt: 158,
    runwayOrAirspaceNote: 'Pembrokeshire coastal touring & Irish Sea crossing staging',
  },

  // Scotland
  {
    id: 'egpg',
    icaoOrCode: 'EGPG',
    name: 'Cumbernauld',
    region: 'Scotland',
    category: 'Airfield',
    lat: 55.9750,
    lng: -3.9742,
    baseTrafficWeight: 0.72,
    tmaPinchFactor: 0.79,
    glidingAffinity: 0.35,
    elevationFt: 350,
    runwayOrAirspaceNote: 'Central Belt VFR corridor squeezed between Glasgow & Edinburgh CTAs',
  },
  {
    id: 'egpt',
    icaoOrCode: 'EGPT',
    name: 'Perth (Scone)',
    region: 'Scotland',
    category: 'Airfield',
    lat: 56.4392,
    lng: -3.3722,
    baseTrafficWeight: 0.69,
    tmaPinchFactor: 0.40,
    glidingAffinity: 0.75,
    elevationFt: 397,
    runwayOrAirspaceNote: 'Tay Valley flight training & Portmoak/Grampian wave soaring gate',
  },
  {
    id: 'egpe',
    icaoOrCode: 'EGPE',
    name: 'Inverness / Moray Firth',
    region: 'Scotland',
    category: 'Regional',
    lat: 57.5425,
    lng: -4.0475,
    baseTrafficWeight: 0.50,
    tmaPinchFactor: 0.28,
    glidingAffinity: 0.55,
    elevationFt: 31,
    runwayOrAirspaceNote: 'Highland Great Glen VFR transit & offshore helicopter feeder',
  },
  {
    id: 'egeo',
    icaoOrCode: 'EGEO',
    name: 'Oban',
    region: 'Scotland',
    category: 'Airfield',
    lat: 56.4636,
    lng: -5.3997,
    baseTrafficWeight: 0.44,
    tmaPinchFactor: 0.15,
    glidingAffinity: 0.25,
    elevationFt: 20,
    runwayOrAirspaceNote: 'West Coast islands island-hopper & Highland touring',
  },

  // Northern Ireland
  {
    id: 'egad',
    icaoOrCode: 'EGAD',
    name: 'Newtownards',
    region: 'Northern Ireland',
    category: 'Airfield',
    lat: 54.5811,
    lng: -5.6919,
    baseTrafficWeight: 0.63,
    tmaPinchFactor: 0.60,
    glidingAffinity: 0.35,
    elevationFt: 9,
    runwayOrAirspaceNote: 'Belfast City CTR eastern boundary & Strangford Lough GA circuit',
  },
  {
    id: 'egab',
    icaoOrCode: 'EGAB',
    name: 'Enniskillen (St Angelo)',
    region: 'Northern Ireland',
    category: 'Airfield',
    lat: 54.3989,
    lng: -7.6517,
    baseTrafficWeight: 0.43,
    tmaPinchFactor: 0.16,
    glidingAffinity: 0.30,
    elevationFt: 155,
    runwayOrAirspaceNote: 'Lough Erne western VFR touring & cross-border GA traffic',
  },
];

export interface HourlyWeatherSnapshot {
  tempC: number;
  dewPointC: number;
  cloudBaseFt: number;
  lowCloudPct: number;
  totalCloudPct: number;
  visibilityKm: number;
  windKt: number;
  gustKt: number;
  precipMm: number;
  isDay: boolean;
}

export interface BandForecast {
  congestionScore: number; // 0-100
  congestionScoreLow: number; // 5th percentile (90% CI lower bound)
  congestionScoreHigh: number; // 95th percentile (90% CI upper bound)
  projectedAircraft: number; // estimated aircraft within 25nm radius
  projectedAircraftLow: number; // 90% CI lower bound aircraft count
  projectedAircraftHigh: number; // 90% CI upper bound aircraft count
  densityLabel: 'Low' | 'Moderate' | 'High' | 'Severe';
}

export type AirspaceEventType = 'Airshow' | 'Fly-In' | 'RA(T) NOTAM' | 'Military Exercise';

export interface AirspaceEventInfo {
  id: string;
  title: string;
  type: AirspaceEventType;
  region: UkSector['region'];
  sectorId?: string;
  icaoOrCode?: string;
  startDateIso: string;
  endDateIso: string;
  startHourUtc: number;
  endHourUtc: number;
  notamRef?: string;
  congestionDeltaPts: number; // local sector congestion delta (+ surge or corridor compression)
  regionalWeight: number; // 0..1 regional spillover intensity for Ridge feature vector
  summary: string;
  isCustom?: boolean;
}

export interface CalendarDayStatus {
  isBankHoliday: boolean;
  bankHolidayName: string | null;
  isBankHolidayWeekend: boolean;
  isSchoolHoliday: boolean;
  schoolHolidayName: string | null;
}

export interface SectorHourForecast {
  sectorId: string;
  hourUtc: number;
  flightCategory: FlightCategory;
  weather: HourlyWeatherSnapshot;
  topDrivers: string[];
  activeEvents: AirspaceEventInfo[];
  bands: Record<AltitudeBandId, BandForecast>;
}

export interface HourlyUkSummary {
  hourUtc: number;
  totalProjectedAircraft: number;
  totalProjectedAircraftLow: number;
  totalProjectedAircraftHigh: number;
  meanCongestion: number;
  peakSectorName: string;
  peakScore: number;
  vmcSharePct: number;
}

export interface AdsbDatasetSummary {
  datasetName: string;
  uploadedAtIso: string;
  format: 'csv' | 'json';
  importedRows: number;
  uniqueRegionHours: number;
  matchedTrainingSamples: number;
  matchedValidationSamples: number;
  validationCoveragePct: number;
  dateRangeStart: string;
  dateRangeEnd: string;
}

export interface UncertaintyCalibration {
  confidenceLevelPct: number; // 90
  residualQ05: number; // 5th percentile holdout residual (actual - pred)
  residualQ95: number; // 95th percentile holdout residual (actual - pred)
  holdoutCoveragePct: number; // empirical % of 2026 holdout within [p05, p95]
  holdoutYearLabel: string;
}

export interface FeatureWeightInfo {
  feature: string;
  label: string;
  coefficient: number;
  importancePct: number;
  direction: 'positive' | 'negative';
  description: string;
}

export interface ValidationCurvePoint {
  monthLabel: string;
  actualMeanCongestion: number;
  predictedMeanCongestion: number;
  avgCloudBaseFt: number;
}

export interface HistoricalScatterPoint {
  cloudBaseFt: number;
  gustKt: number;
  isWeekend: boolean;
  actualCongestion: number;
  predictedCongestion: number;
  region: string;
}

export interface ModelMetrics {
  r2: number;
  mae: number;
  rmse: number;
  daytimeMae: number;
  daytimeRmse: number;
  hotspotRecallPct: number;
  hotspotPrecisionPct: number;
  severeRecallPct: number;
  climatologySkillScore: number;
  rankSpearman: number;
  trainingSamples: number;
  validationSamples: number;
  trainingYears: number;
  ridgeAlpha: number;
  peakSurgeWeight: number;
  includeWeekendInteraction: boolean;
  dateRangeStart: string;
  dateRangeEnd: string;
  validationDateStart: string;
  validationDateEnd: string;
  weatherSource: 'open-meteo-live' | 'calibrated-fallback';
  adsbSource: 'calibrated-simulated' | 'empirical-hybrid' | 'empirical-full';
  adsbDataset: AdsbDatasetSummary | null;
  uncertainty: UncertaintyCalibration;
  trainedAtIso: string;
  featureWeights: FeatureWeightInfo[];
  validationCurve: ValidationCurvePoint[];
  scatterSample: HistoricalScatterPoint[];
}

export interface ForecastResponse {
  targetDateIso: string;
  targetDayName: string;
  isTargetWeekend: boolean;
  calendarStatus: CalendarDayStatus;
  activeTargetDateEvents: AirspaceEventInfo[];
  upcomingUkEvents: AirspaceEventInfo[];
  generatedAtIso: string;
  forecastWeatherSource: 'open-meteo-live' | 'calibrated-fallback';
  sectors: UkSector[];
  hourlyUkSummary: Record<AltitudeBandId, HourlyUkSummary[]>;
  sectorForecasts: Record<string, SectorHourForecast[]>; // keyed by sectorId, 24 entries (0..23 UTC)
  modelMetrics: ModelMetrics;
}

export interface TrainingConfig {
  trainingYears: number;
  ridgeAlpha: number;
  peakSurgeWeight?: number;
  includeWeekendInteraction: boolean;
}

export interface HistoricalAnalogExample {
  dateIso: string;
  congestionScore: number;
  projectedAircraft: number;
  cloudBaseFt: number;
  gustKt: number;
  targetSource: 'empirical' | 'simulated';
}

export interface HistoricalAnalogSummary {
  sectorId: string;
  icaoOrCode: string;
  sectorName: string;
  region: string;
  hourUtc: number;
  flightCategory: FlightCategory;
  dayTypeLabel: string;
  yearSpanLabel: string;
  matchCount: number;
  meanCongestion: number;
  minCongestion: number;
  maxCongestion: number;
  meanAircraft: number;
  summaryText: string;
  topAnalogs: HistoricalAnalogExample[];
}
