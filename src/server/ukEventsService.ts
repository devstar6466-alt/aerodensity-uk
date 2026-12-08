import fs from 'node:fs';
import {
  UK_SECTORS,
  type AirspaceEventInfo,
  type AirspaceEventType,
  type CalendarDayStatus,
  type UkSector,
} from '../shared/ukAirspace.ts';

const CUSTOM_EVENTS_CACHE_PATH = '/tmp/uk_aerodensity_custom_events_v1.json';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function addDaysIso(dateIso: string, deltaDays: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Anonymous Gregorian algorithm (Meeus/Jones/Butcher) for Easter Sunday UTC.
 */
function computeEasterSundayIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toIsoDate(year, month, day);
}

function nthWeekdayOfMonthIso(year: number, month: number, targetDow: number, nth: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (targetDow - first.getUTCDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return toIsoDate(year, month, day);
}

function lastWeekdayOfMonthIso(year: number, month: number, targetDow: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  const offset = (last.getUTCDay() - targetDow + 7) % 7;
  const day = last.getUTCDate() - offset;
  return toIsoDate(year, month, day);
}

function substituteWeekdayIso(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay();
  if (dow === 6) return toIsoDate(year, month, day + 2);
  if (dow === 0) return toIsoDate(year, month, day + 1);
  return toIsoDate(year, month, day);
}

interface YearlyHolidayTable {
  byRegion: Record<string, Map<string, string>>;
  nationalDates: Map<string, string>;
  easterSundayIso: string;
}

const yearlyHolidayCache = new Map<number, YearlyHolidayTable>();
const calendarStatusCache = new Map<string, CalendarDayStatus>();

const REGIONS: UkSector['region'][] = [
  'South East & London',
  'South & South West',
  'Midlands & East',
  'North & Wales',
  'Scotland',
  'Northern Ireland',
];

function getYearlyHolidayTable(year: number): YearlyHolidayTable {
  const cached = yearlyHolidayCache.get(year);
  if (cached) return cached;

  const easterSundayIso = computeEasterSundayIso(year);
  const goodFriday = addDaysIso(easterSundayIso, -2);
  const easterMonday = addDaysIso(easterSundayIso, 1);
  const earlyMay = nthWeekdayOfMonthIso(year, 5, 1, 1);
  const springBank = year === 2022 ? '2022-06-02' : lastWeekdayOfMonthIso(year, 5, 1);
  const augFirstMon = nthWeekdayOfMonthIso(year, 8, 1, 1);
  const augLastMon = lastWeekdayOfMonthIso(year, 8, 1);

  // Christmas & Boxing Day substitute calculation
  const xmasDow = new Date(Date.UTC(year, 11, 25)).getUTCDay();
  let xmasObs = `${year}-12-25`;
  let boxingObs = `${year}-12-26`;
  if (xmasDow === 5) {
    // Friday Dec 25 -> Boxing Day Sat Dec 26 moves to Mon Dec 28
    boxingObs = `${year}-12-28`;
  } else if (xmasDow === 6) {
    // Saturday Dec 25 -> Mon Dec 27 & Tue Dec 28
    xmasObs = `${year}-12-27`;
    boxingObs = `${year}-12-28`;
  } else if (xmasDow === 0) {
    // Sunday Dec 25 -> Mon Dec 26 (Boxing) & Tue Dec 27 (Xmas sub)
    boxingObs = `${year}-12-26`;
    xmasObs = `${year}-12-27`;
  }

  const newYearObs = substituteWeekdayIso(year, 1, 1);

  const byRegion: Record<string, Map<string, string>> = {};
  const nationalDates = new Map<string, string>();

  for (const reg of REGIONS) {
    const map = new Map<string, string>();
    map.set(newYearObs, "New Year's Day Bank Holiday");
    map.set(goodFriday, 'Good Friday');
    map.set(earlyMay, 'Early May Bank Holiday');
    map.set(springBank, 'Spring Bank Holiday');
    map.set(xmasObs, 'Christmas Day Bank Holiday');
    map.set(boxingObs, 'Boxing Day Bank Holiday');

    // One-off UK national bank holidays in the 5-year archive
    if (year === 2022) {
      map.set('2022-06-03', 'Platinum Jubilee Bank Holiday');
      map.set('2022-09-19', 'State Funeral Bank Holiday');
    }
    if (year === 2023) {
      map.set('2023-05-08', 'Coronation Bank Holiday');
    }

    if (reg === 'Scotland') {
      const jan2Dow = new Date(Date.UTC(year, 0, 2)).getUTCDay();
      const jan2Obs =
        jan2Dow === 6
          ? `${year}-01-04`
          : jan2Dow === 0
          ? `${year}-01-04`
          : jan2Dow === 1 && newYearObs === `${year}-01-02`
          ? `${year}-01-03`
          : `${year}-01-02`;
      map.set(jan2Obs, '2nd January Bank Holiday (Scotland)');
      map.set(augFirstMon, 'Summer Bank Holiday (Scotland)');
      map.set(substituteWeekdayIso(year, 11, 30), "St Andrew's Day (Scotland)");
    } else if (reg === 'Northern Ireland') {
      map.set(easterMonday, 'Easter Monday');
      map.set(substituteWeekdayIso(year, 3, 17), "St Patrick's Day (NI)");
      map.set(substituteWeekdayIso(year, 7, 12), 'Battle of the Boyne Bank Holiday (NI)');
      map.set(augLastMon, 'Late Summer Bank Holiday');
    } else {
      map.set(easterMonday, 'Easter Monday');
      map.set(augLastMon, 'Late Summer Bank Holiday');
    }

    for (const [dt, label] of map.entries()) {
      if (!nationalDates.has(dt)) {
        nationalDates.set(dt, label);
      }
    }
    byRegion[reg] = map;
  }

  const entry: YearlyHolidayTable = { byRegion, nationalDates, easterSundayIso };
  yearlyHolidayCache.set(year, entry);
  return entry;
}

function getSchoolHolidayLabel(dateIso: string, region?: UkSector['region']): string | null {
  const year = Number(dateIso.slice(0, 4));
  const mmdd = dateIso.slice(5);
  const { easterSundayIso } = getYearlyHolidayTable(year);

  // Christmas & New Year school holidays
  if (mmdd >= '12-20' || mmdd <= '01-04') {
    return 'Christmas & New Year School Holidays';
  }

  // February half-term (mid-February week)
  const febThirdMon = nthWeekdayOfMonthIso(year, 2, 1, 3);
  if (dateIso >= addDaysIso(febThirdMon, -2) && dateIso <= addDaysIso(febThirdMon, 6)) {
    return 'February Half-Term';
  }

  // Easter school break (~9 days before Easter Sunday through +7 days after)
  if (dateIso >= addDaysIso(easterSundayIso, -9) && dateIso <= addDaysIso(easterSundayIso, 7)) {
    return 'Easter School Holidays';
  }

  // May half-term (week around last Monday in May)
  const mayLastMon = lastWeekdayOfMonthIso(year, 5, 1);
  if (dateIso >= addDaysIso(mayLastMon, -2) && dateIso <= addDaysIso(mayLastMon, 6)) {
    return 'May Half-Term';
  }

  // Summer school holidays (Scotland: late June to mid-August; England/Wales/NI: Jul 20 to Sep 01)
  if (region === 'Scotland') {
    if (mmdd >= '06-28' && mmdd <= '08-16') {
      return 'Scottish Summer School Holidays';
    }
  } else if (mmdd >= '07-21' && mmdd <= '09-01') {
    return 'UK Summer School Holidays';
  }

  // October half-term (last week of October)
  const octLastMon = lastWeekdayOfMonthIso(year, 10, 1);
  if (dateIso >= addDaysIso(octLastMon, -2) && dateIso <= addDaysIso(octLastMon, 6)) {
    return 'October Half-Term';
  }

  return null;
}

export function getUkCalendarStatus(dateIso: string, region?: UkSector['region']): CalendarDayStatus {
  const cacheKey = `${dateIso}|${region ?? 'ALL'}`;
  const hit = calendarStatusCache.get(cacheKey);
  if (hit) return hit;

  const year = Number(dateIso.slice(0, 4));
  const table = getYearlyHolidayTable(year);
  const lookup = region ? table.byRegion[region] ?? table.nationalDates : table.nationalDates;

  const bankHolidayName = lookup.get(dateIso) ?? null;
  const isBankHoliday = bankHolidayName !== null;

  // Check if Saturday/Sunday/Friday is directly attached to a Bank Holiday (long weekend VFR surge)
  const d = new Date(`${dateIso}T00:00:00Z`);
  const dow = d.getUTCDay();
  let isBankHolidayWeekend = isBankHoliday;
  if (!isBankHolidayWeekend && (dow === 0 || dow === 6 || dow === 5)) {
    for (const offset of [-3, -2, -1, 1, 2, 3]) {
      if (lookup.has(addDaysIso(dateIso, offset))) {
        isBankHolidayWeekend = true;
        break;
      }
    }
  }

  const schoolHolidayName = getSchoolHolidayLabel(dateIso, region);
  const status: CalendarDayStatus = {
    isBankHoliday,
    bankHolidayName,
    isBankHolidayWeekend,
    isSchoolHoliday: schoolHolidayName !== null,
    schoolHolidayName,
  };

  calendarStatusCache.set(cacheKey, status);
  return status;
}

let builtEventsCacheYearMin = 0;
let builtEventsCacheYearMax = 0;
let builtCuratedEvents: AirspaceEventInfo[] = [];
let customEventsCache: AirspaceEventInfo[] | undefined = undefined;

function buildYearlyCuratedEvents(year: number): AirspaceEventInfo[] {
  const events: AirspaceEventInfo[] = [];

  // 1. Popham Microlight Trade Fair & Spring Fly-In (1st weekend of May)
  const mayFirstSat = nthWeekdayOfMonthIso(year, 5, 6, 1);
  events.push({
    id: `popham-fair-${year}`,
    title: 'Popham Microlight Fair & Spring Fly-In',
    type: 'Fly-In',
    region: 'South East & London',
    sectorId: 'eghp',
    icaoOrCode: 'EGHP',
    startDateIso: mayFirstSat,
    endDateIso: addDaysIso(mayFirstSat, 1),
    startHourUtc: 8,
    endHourUtc: 17,
    notamRef: `AIC P-Series EGHP PPR Slot`,
    congestionDeltaPts: 17,
    regionalWeight: 0.55,
    summary: '400+ visiting light aircraft & microlights converging on Popham grass circuit below London TMA.',
  });

  // 2. AeroExpo UK General Aviation Exhibition (2nd Thu-Sat of June)
  const junSecondThu = nthWeekdayOfMonthIso(year, 6, 4, 2);
  events.push({
    id: `aeroexpo-uk-${year}`,
    title: 'AeroExpo UK — Wycombe / Cotswold Fly-In',
    type: 'Fly-In',
    region: 'South East & London',
    sectorId: 'egtb',
    icaoOrCode: 'EGTB',
    startDateIso: junSecondThu,
    endDateIso: addDaysIso(junSecondThu, 2),
    startHourUtc: 8,
    endHourUtc: 17,
    notamRef: `EGTT/QFAXX Booker Slot Arrival`,
    congestionDeltaPts: 18,
    regionalWeight: 0.65,
    summary: 'Heavy VFR inbound slot arrivals & demo circuits beneath London TMA 2,500 ft shelf.',
  });

  // 3. IWM Duxford Summer Air Show & RA(T) (3rd Sat-Sun of June)
  const junThirdSat = nthWeekdayOfMonthIso(year, 6, 6, 3);
  events.push({
    id: `duxford-summer-${year}`,
    title: 'IWM Duxford Midsummer Air Show & RA(T)',
    type: 'Airshow',
    region: 'South East & London',
    sectorId: 'egsu',
    icaoOrCode: 'EGSU',
    startDateIso: junThirdSat,
    endDateIso: addDaysIso(junThirdSat, 1),
    startHourUtc: 9,
    endHourUtc: 17,
    notamRef: `EGTT/QRTCA Duxford RA(T) SFC–4500ft`,
    congestionDeltaPts: 22,
    regionalWeight: 0.78,
    summary: 'Active warbird display RA(T) & intense VFR transit skirting Stansted CTA northern edge.',
  });

  // 4. Scottish Aero Club Midsummer Fly-In — Perth Scone (4th Sat-Sun of June)
  const junFourthSat = nthWeekdayOfMonthIso(year, 6, 6, 4);
  events.push({
    id: `perth-flyin-${year}`,
    title: 'Scottish Aero Club Midsummer Fly-In',
    type: 'Fly-In',
    region: 'Scotland',
    sectorId: 'egpt',
    icaoOrCode: 'EGPT',
    startDateIso: junFourthSat,
    endDateIso: addDaysIso(junFourthSat, 1),
    startHourUtc: 9,
    endHourUtc: 17,
    notamRef: `EGPX/QFAXX Perth Fly-In`,
    congestionDeltaPts: 16,
    regionalWeight: 0.52,
    summary: 'Elevated Scottish GA touring arrivals & Tay Valley circuit density.',
  });

  // 5. Silverstone F1 British Grand Prix Helicopter & RA(T) (1st Fri-Sun of July)
  const julFirstFri = nthWeekdayOfMonthIso(year, 7, 5, 1);
  events.push({
    id: `silverstone-f1-${year}`,
    title: 'Silverstone British GP Heli Shuttle & RA(T)',
    type: 'RA(T) NOTAM',
    region: 'Midlands & East',
    sectorId: 'egbk',
    icaoOrCode: 'EGBK',
    startDateIso: julFirstFri,
    endDateIso: addDaysIso(julFirstFri, 2),
    startHourUtc: 7,
    endHourUtc: 19,
    notamRef: `AIC M-Series Silverstone RA(T) SFC–3500ft`,
    congestionDeltaPts: 21,
    regionalWeight: 0.80,
    summary: 'Intense rotary shuttle operations & RA(T) lateral diversions across Sywell / Cranfield.',
  });

  // 6. Goodwood Festival of Speed RA(T) (2nd Fri-Sun of July)
  const julSecondFri = nthWeekdayOfMonthIso(year, 7, 5, 2);
  events.push({
    id: `goodwood-fos-${year}`,
    title: 'Goodwood Festival of Speed Airspace RA(T)',
    type: 'RA(T) NOTAM',
    region: 'South East & London',
    sectorId: 'egka',
    icaoOrCode: 'EGKA',
    startDateIso: julSecondFri,
    endDateIso: addDaysIso(julSecondFri, 2),
    startHourUtc: 8,
    endHourUtc: 18,
    notamRef: `EGTT/QRTCA Goodwood RA(T) SFC–4000ft`,
    congestionDeltaPts: 16,
    regionalWeight: 0.58,
    summary: 'Red Arrows / display RA(T) funnels South Coast VFR traffic toward Shoreham corridor.',
  });

  // 7. Royal International Air Tattoo (RIAT) — RAF Fairford (3rd Fri-Sun of July)
  const julThirdFri = nthWeekdayOfMonthIso(year, 7, 5, 3);
  events.push({
    id: `riat-fairford-${year}`,
    title: 'RIAT RAF Fairford Display & Cotswold RA(T)',
    type: 'Airshow',
    region: 'South & South West',
    sectorId: 'egbp',
    icaoOrCode: 'EGBP',
    startDateIso: addDaysIso(julThirdFri, -1),
    endDateIso: addDaysIso(julThirdFri, 2),
    startHourUtc: 7,
    endHourUtc: 18,
    notamRef: `AIC Mauve EGVA RIAT RA(T) SFC–FL105`,
    congestionDeltaPts: 25,
    regionalWeight: 0.92,
    summary: 'Large-scale Cotswold RA(T) & Brize Norton CTR pinch severely compresses surrounding Class G corridors.',
  });

  // 8. Farnborough International Airshow RA(T) (even years: 2022, 2024, 2026 — 4th Mon-Fri of July)
  if (year % 2 === 0) {
    const julFourthMon = nthWeekdayOfMonthIso(year, 7, 1, 4);
    events.push({
      id: `farnborough-airshow-${year}`,
      title: 'Farnborough International Airshow RA(T)',
      type: 'RA(T) NOTAM',
      region: 'South East & London',
      sectorId: 'eglk',
      icaoOrCode: 'EGLK',
      startDateIso: julFourthMon,
      endDateIso: addDaysIso(julFourthMon, 4),
      startHourUtc: 8,
      endHourUtc: 18,
      notamRef: `AIC Mauve EGLF RA(T) SFC–5500ft`,
      congestionDeltaPts: 21,
      regionalWeight: 0.85,
      summary: 'Expanded Farnborough display RA(T) restricts Blackbushe circuits & compresses western London TMA transit.',
    });
  }

  // 9. Blackpool Airshow & North West Coastal RA(T) (2nd Sat-Sun of August)
  const augSecondSat = nthWeekdayOfMonthIso(year, 8, 6, 2);
  events.push({
    id: `blackpool-airshow-${year}`,
    title: 'Blackpool Seafront Airshow & Coastal RA(T)',
    type: 'Airshow',
    region: 'North & Wales',
    sectorId: 'egcb',
    icaoOrCode: 'EGCB',
    startDateIso: augSecondSat,
    endDateIso: addDaysIso(augSecondSat, 1),
    startHourUtc: 10,
    endHourUtc: 17,
    notamRef: `EGTT/QRTCA Blackpool RA(T) SFC–6000ft`,
    congestionDeltaPts: 17,
    regionalWeight: 0.62,
    summary: 'Coastal display RA(T) increases inland VFR routing via Manchester Low Level Route & Barton.',
  });

  // 10. LAA Grass Roots Rally — Sywell (last Fri-Sun of August)
  const augLastFri = lastWeekdayOfMonthIso(year, 8, 5);
  events.push({
    id: `laa-rally-sywell-${year}`,
    title: 'LAA Grass Roots Rally — Sywell Fly-In',
    type: 'Fly-In',
    region: 'Midlands & East',
    sectorId: 'egbk',
    icaoOrCode: 'EGBK',
    startDateIso: augLastFri,
    endDateIso: addDaysIso(augLastFri, 2),
    startHourUtc: 8,
    endHourUtc: 18,
    notamRef: `AIC Y-Series EGBK LAA Rally ATZ`,
    congestionDeltaPts: 24,
    regionalWeight: 0.88,
    summary: "UK's largest GA fly-in (600+ visiting light aircraft) with non-radio/slot arrivals into Sywell.",
  });

  // 11. Northern Ireland International Airshow (1st Sat-Sun of September)
  const sepFirstSat = nthWeekdayOfMonthIso(year, 9, 6, 1);
  events.push({
    id: `ni-airshow-${year}`,
    title: 'NI International Airshow (Portrush RA(T))',
    type: 'Airshow',
    region: 'Northern Ireland',
    sectorId: 'egad',
    icaoOrCode: 'EGAD',
    startDateIso: sepFirstSat,
    endDateIso: addDaysIso(sepFirstSat, 1),
    startHourUtc: 10,
    endHourUtc: 17,
    notamRef: `EGPX/QRTCA Portrush RA(T) SFC–5000ft`,
    congestionDeltaPts: 16,
    regionalWeight: 0.58,
    summary: 'Display transit movements & spectator GA touring across Newtownards and North Coast.',
  });

  // 12. Goodwood Revival Historic Fly-In (2nd Fri-Sun of September)
  const sepSecondFri = nthWeekdayOfMonthIso(year, 9, 5, 2);
  events.push({
    id: `goodwood-revival-${year}`,
    title: 'Goodwood Revival Vintage Fly-In & Helipad',
    type: 'Fly-In',
    region: 'South East & London',
    sectorId: 'egka',
    icaoOrCode: 'EGKA',
    startDateIso: sepSecondFri,
    endDateIso: addDaysIso(sepSecondFri, 2),
    startHourUtc: 8,
    endHourUtc: 18,
    notamRef: `EGTT/QFAXX EGHR Revival ATZ`,
    congestionDeltaPts: 18,
    regionalWeight: 0.65,
    summary: 'High-density vintage warbird, GA, and charter helicopter movements along the South Downs.',
  });

  // 13. IWM Duxford Battle of Britain Air Show (3rd Sat-Sun of September)
  const sepThirdSat = nthWeekdayOfMonthIso(year, 9, 6, 3);
  events.push({
    id: `duxford-bob-${year}`,
    title: 'IWM Duxford Battle of Britain Air Show',
    type: 'Airshow',
    region: 'South East & London',
    sectorId: 'egsu',
    icaoOrCode: 'EGSU',
    startDateIso: sepThirdSat,
    endDateIso: addDaysIso(sepThirdSat, 1),
    startHourUtc: 9,
    endHourUtc: 17,
    notamRef: `EGTT/QRTCA Duxford BoB RA(T) SFC–4500ft`,
    congestionDeltaPts: 22,
    regionalWeight: 0.78,
    summary: 'Mass formation heritage display RA(T) & dense GA spectators skirting Cambridge/Stansted.',
  });

  // 14. Salisbury Plain / Boscombe Down Military Low-Level & UAS Exercise NOTAMs (Mar, Oct, Dec)
  for (const [m, code] of [
    [3, 'Spring'],
    [10, 'Autumn'],
    [12, 'Winter'],
  ] as const) {
    const secondTue = nthWeekdayOfMonthIso(year, m, 2, 2);
    events.push({
      id: `salisbury-exercise-${year}-${m}`,
      title: `Salisbury Plain Joint UAS & Low-Level Trial (${code})`,
      type: 'Military Exercise',
      region: 'South & South West',
      sectorId: 'egho',
      icaoOrCode: 'EGHO',
      startDateIso: secondTue,
      endDateIso: addDaysIso(secondTue, 3),
      startHourUtc: 8,
      endHourUtc: 17,
      notamRef: `EGTT/QRDCA EG-D123/D125 SFC–4000ft`,
      congestionDeltaPts: 14,
      regionalWeight: 0.48,
      summary: 'Activated Danger Areas EG-D123/D125 & temporary UAS buffer funnel VFR transit past Thruxton/ Wallop.',
    });
  }

  // 15. Mid-Wales / Shropshire Low-Level Exercise (2nd Tue-Thu of December & May)
  for (const m of [5, 12]) {
    const secondTue = nthWeekdayOfMonthIso(year, m, 2, 2);
    events.push({
      id: `lfa7-shawbury-notam-${year}-${m}`,
      title: 'LFA 7 / Shawbury Rotary Concentration NOTAM',
      type: 'Military Exercise',
      region: 'Midlands & East',
      sectorId: 'egcv',
      icaoOrCode: 'EGCV',
      startDateIso: secondTue,
      endDateIso: addDaysIso(secondTue, 2),
      startHourUtc: 9,
      endHourUtc: 16,
      notamRef: `EGTT/QWELW Shawbury Low-Level SFC–2500ft`,
      congestionDeltaPts: 12,
      regionalWeight: 0.42,
      summary: 'Intensive military rotary training & LFA 7 transit advisories near Sleap and Welshpool.',
    });
  }

  return events;
}

function getAllCuratedEvents(minYear = 2021, maxYear = 2027): AirspaceEventInfo[] {
  if (builtEventsCacheYearMin === minYear && builtEventsCacheYearMax === maxYear && builtCuratedEvents.length > 0) {
    return builtCuratedEvents;
  }
  const all: AirspaceEventInfo[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    all.push(...buildYearlyCuratedEvents(y));
  }
  builtEventsCacheYearMin = minYear;
  builtEventsCacheYearMax = maxYear;
  builtCuratedEvents = all;
  return all;
}

export function getCustomAirspaceEvents(): AirspaceEventInfo[] {
  if (customEventsCache !== undefined) {
    return customEventsCache;
  }
  try {
    if (fs.existsSync(CUSTOM_EVENTS_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CUSTOM_EVENTS_CACHE_PATH, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        customEventsCache = parsed as AirspaceEventInfo[];
        return customEventsCache;
      }
    }
  } catch {
    // Ignore corrupted cache
  }
  customEventsCache = [];
  return customEventsCache;
}

export function addCustomAirspaceEvent(input: {
  title: string;
  type: AirspaceEventType;
  sectorId: string;
  startDateIso: string;
  endDateIso?: string;
  startHourUtc?: number;
  endHourUtc?: number;
  notamRef?: string;
  congestionDeltaPts?: number;
  summary?: string;
}): AirspaceEventInfo {
  const sector = UK_SECTORS.find((s) => s.id === input.sectorId) ?? UK_SECTORS[0];
  const startDateIso = input.startDateIso.slice(0, 10);
  const endDateIso = (input.endDateIso ?? startDateIso).slice(0, 10);
  const startHourUtc = Math.max(0, Math.min(23, Math.round(input.startHourUtc ?? 8)));
  const endHourUtc = Math.max(startHourUtc, Math.min(23, Math.round(input.endHourUtc ?? 17)));
  const delta = Math.max(4, Math.min(35, Math.round(input.congestionDeltaPts ?? 18)));

  const created: AirspaceEventInfo = {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim(),
    type: input.type,
    region: sector.region,
    sectorId: sector.id,
    icaoOrCode: sector.icaoOrCode,
    startDateIso,
    endDateIso,
    startHourUtc,
    endHourUtc,
    notamRef: input.notamRef?.trim() || `CUSTOM/${sector.icaoOrCode} SFC–4000ft`,
    congestionDeltaPts: delta,
    regionalWeight: Number(Math.min(0.95, delta / 26).toFixed(2)),
    summary:
      input.summary?.trim() ||
      `Custom ${input.type} active around ${sector.icaoOrCode} (${sector.name}) from ${pad2(startHourUtc)}:00–${pad2(endHourUtc)}:00 UTC.`,
    isCustom: true,
  };

  const existing = getCustomAirspaceEvents();
  const next = [created, ...existing];
  customEventsCache = next;
  try {
    fs.writeFileSync(CUSTOM_EVENTS_CACHE_PATH, JSON.stringify(next), 'utf8');
  } catch {
    // Best-effort cache write
  }
  return created;
}

export function deleteCustomAirspaceEvent(eventId: string): boolean {
  const existing = getCustomAirspaceEvents();
  const next = existing.filter((e) => e.id !== eventId);
  if (next.length === existing.length) return false;
  customEventsCache = next;
  try {
    fs.writeFileSync(CUSTOM_EVENTS_CACHE_PATH, JSON.stringify(next), 'utf8');
  } catch {
    // Best-effort cache write
  }
  return true;
}

export function getAllAirspaceEvents(): AirspaceEventInfo[] {
  return [...getCustomAirspaceEvents(), ...getAllCuratedEvents(2021, 2027)];
}

/**
 * Returns active events on a specific date, optionally filtered by hourUtc, region, or sectorId.
 */
export function getEventsForDateAndHour(params: {
  dateIso: string;
  hourUtc?: number;
  region?: UkSector['region'];
  sectorId?: string;
}): AirspaceEventInfo[] {
  const { dateIso, hourUtc, region, sectorId } = params;
  return getAllAirspaceEvents().filter((ev) => {
    if (dateIso < ev.startDateIso || dateIso > ev.endDateIso) return false;
    if (hourUtc !== undefined && (hourUtc < ev.startHourUtc || hourUtc > ev.endHourUtc)) return false;
    if (sectorId) {
      // Match exact sector, or high-impact regional RA(T)/Airshow spillover in the same region
      if (ev.sectorId === sectorId) return true;
      return ev.region === region && ev.regionalWeight >= 0.75;
    }
    if (region && ev.region !== region) return false;
    return true;
  });
}

/**
 * Computes 0..1 regional event intensity for `extractFeatureVector()` during historical training & inference.
 */
export function getRegionalEventIntensity(region: string, dateIso: string, hourUtc: number): number {
  const active = getAllAirspaceEvents().filter(
    (ev) =>
      ev.region === region &&
      dateIso >= ev.startDateIso &&
      dateIso <= ev.endDateIso &&
      hourUtc >= ev.startHourUtc &&
      hourUtc <= ev.endHourUtc
  );
  if (active.length === 0) return 0;
  const maxWeight = Math.max(...active.map((e) => e.regionalWeight));
  return Math.min(1, maxWeight);
}

/**
 * Lists upcoming UK airshows, fly-ins & NOTAM exercises from `fromDateIso` onward.
 */
export function getUpcomingUkEvents(fromDateIso: string, limit = 8): AirspaceEventInfo[] {
  return getAllAirspaceEvents()
    .filter((ev) => ev.endDateIso >= fromDateIso)
    .sort((a, b) => (a.startDateIso < b.startDateIso ? -1 : a.startDateIso > b.startDateIso ? 1 : 0))
    .slice(0, limit);
}
