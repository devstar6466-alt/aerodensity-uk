import { UK_SECTORS, type UkSector } from '../shared/ukAirspace.ts';

export type UkEventKind = 'bank-holiday' | 'airshow' | 'notam-rat' | 'notam-surge';

export interface UkAirspaceEvent {
  id: string;
  kind: UkEventKind;
  title: string;
  startDateIso: string;
  endDateIso: string;
  regionKeys: UkSector['region'][];
  sectorIds?: string[];
  congestionDelta: number; // + surge or - suppression on 0-100 scale
  source: 'gov-uk-api' | 'uk-airshow-calendar' | 'operator-notam';
  advisoryNote: string;
}

const FALLBACK_BANK_HOLIDAYS: Array<{ date: string; title: string; regions: UkSector['region'][] }> = [
  {
    date: '2026-01-01',
    title: "New Year's Day",
    regions: [
      'South East & London',
      'South & South West',
      'Midlands & East',
      'North & Wales',
      'Scotland',
      'Northern Ireland',
    ],
  },
  {
    date: '2026-04-03',
    title: 'Good Friday',
    regions: [
      'South East & London',
      'South & South West',
      'Midlands & East',
      'North & Wales',
      'Scotland',
      'Northern Ireland',
    ],
  },
  {
    date: '2026-04-06',
    title: 'Easter Monday',
    regions: ['South East & London', 'South & South West', 'Midlands & East', 'North & Wales', 'Northern Ireland'],
  },
  {
    date: '2026-05-04',
    title: 'Early May Bank Holiday',
    regions: [
      'South East & London',
      'South & South West',
      'Midlands & East',
      'North & Wales',
      'Scotland',
      'Northern Ireland',
    ],
  },
  {
    date: '2026-05-25',
    title: 'Spring Bank Holiday',
    regions: [
      'South East & London',
      'South & South West',
      'Midlands & East',
      'North & Wales',
      'Scotland',
      'Northern Ireland',
    ],
  },
  {
    date: '2026-08-31',
    title: 'Summer Bank Holiday',
    regions: ['South East & London', 'South & South West', 'Midlands & East', 'North & Wales', 'Northern Ireland'],
  },
  {
    date: '2026-12-25',
    title: 'Christmas Day',
    regions: [
      'South East & London',
      'South & South West',
      'Midlands & East',
      'North & Wales',
      'Scotland',
      'Northern Ireland',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Boxing Day (Substitute)',
    regions: [
      'South East & London',
      'South & South West',
      'Midlands & East',
      'North & Wales',
      'Scotland',
      'Northern Ireland',
    ],
  },
];

// Recurring major UK airshows & GA fly-in events (month-day windows for multi-year matching)
const RECURRING_AIRSHOWS: Array<{
  id: string;
  title: string;
  month: number;
  startDay: number;
  endDay: number;
  regionKeys: UkSector['region'][];
  sectorIds: string[];
  congestionDelta: number;
  advisoryNote: string;
}> = [
  {
    id: 'cosford-airshow',
    title: 'RAF Cosford Air Show',
    month: 6,
    startDay: 13,
    endDay: 15,
    regionKeys: ['Midlands & East', 'North & Wales'],
    sectorIds: ['egwc'],
    congestionDelta: 12,
    advisoryNote: 'RA(T) active around RAF Cosford; heavy Midlands VFR diversion traffic.',
  },
  {
    id: 'riat-fairford',
    title: 'Royal International Air Tattoo (RIAT)',
    month: 7,
    startDay: 17,
    endDay: 20,
    regionKeys: ['South & South West', 'South East & London'],
    sectorIds: ['egbp', 'egva'],
    congestionDelta: 16,
    advisoryNote: 'RIAT RA(T) & Cotswold/Kemble inbound/outbound GA surge.',
  },
  {
    id: 'farnborough-airshow',
    title: 'Farnborough Airshow / Blackbushe Corridor',
    month: 7,
    startDay: 20,
    endDay: 26,
    regionKeys: ['South East & London'],
    sectorIds: ['eglk', 'egtb'],
    congestionDelta: 14,
    advisoryNote: 'Farnborough RA(T) compresses South-East VFR transit routes via Blackbushe/Booker.',
  },
  {
    id: 'duxford-bob',
    title: 'IWM Duxford Battle of Britain Air Show',
    month: 9,
    startDay: 12,
    endDay: 14,
    regionKeys: ['Midlands & East', 'South East & London'],
    sectorIds: ['egsu'],
    congestionDelta: 15,
    advisoryNote: 'High East Anglian GA fly-in volume & Duxford display RA(T).',
  },
  {
    id: 'goodwood-revival',
    title: 'Goodwood Revival Aviation Fly-In',
    month: 9,
    startDay: 18,
    endDay: 20,
    regionKeys: ['South & South West', 'South East & London'],
    sectorIds: ['egka', 'eghr'],
    congestionDelta: 13,
    advisoryNote: 'South Coast VFR corridor & Goodwood/Shoreham circuit saturation.',
  },
];

let cachedBankHolidays: Map<string, UkAirspaceEvent> | null = null;
let bankHolidaysCachedAtMs = 0;
const customNotams: UkAirspaceEvent[] = [];

function divisionToRegions(division: string): UkSector['region'][] {
  if (division === 'scotland') return ['Scotland'];
  if (division === 'northern-ireland') return ['Northern Ireland'];
  return ['South East & London', 'South & South West', 'Midlands & East', 'North & Wales'];
}

export async function getBankHolidayMap(): Promise<Map<string, UkAirspaceEvent>> {
  const now = Date.now();
  if (cachedBankHolidays && now - bankHolidaysCachedAtMs < 24 * 60 * 60 * 1000) {
    return cachedBankHolidays;
  }

  const map = new Map<string, UkAirspaceEvent>();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://www.gov.uk/bank-holidays.json', { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as Record<
      string,
      { division: string; events: Array<{ title: string; date: string }> }
    >;

    for (const [division, block] of Object.entries(json)) {
      const regions = divisionToRegions(division);
      for (const ev of block.events ?? []) {
        const existing = map.get(ev.date);
        if (existing) {
          for (const r of regions) {
            if (!existing.regionKeys.includes(r)) existing.regionKeys.push(r);
          }
        } else {
          map.set(ev.date, {
            id: `bh-${ev.date}`,
            kind: 'bank-holiday',
            title: ev.title,
            startDateIso: ev.date,
            endDateIso: ev.date,
            regionKeys: [...regions],
            congestionDelta: 9,
            source: 'gov-uk-api',
            advisoryNote: `UK Bank Holiday (${ev.title}): elevated recreational GA/gliding demand.`,
          });
        }
      }
    }
    cachedBankHolidays = map;
    bankHolidaysCachedAtMs = now;
    return map;
  } catch (err) {
    console.warn('GOV.UK bank-holidays.json fetch failed, using offline fallback:', err);
    for (const fb of FALLBACK_BANK_HOLIDAYS) {
      map.set(fb.date, {
        id: `bh-${fb.date}`,
        kind: 'bank-holiday',
        title: fb.title,
        startDateIso: fb.date,
        endDateIso: fb.date,
        regionKeys: [...fb.regions],
        congestionDelta: 9,
        source: 'gov-uk-api',
        advisoryNote: `UK Bank Holiday (${fb.title}): elevated recreational GA/gliding demand.`,
      });
    }
    cachedBankHolidays = map;
    bankHolidaysCachedAtMs = now;
    return map;
  }
}

export function addOperatorNotam(input: {
  title: string;
  startDateIso: string;
  endDateIso: string;
  regionKeys?: UkSector['region'][];
  sectorIds?: string[];
  kind?: 'notam-rat' | 'notam-surge';
  congestionDelta?: number;
  advisoryNote?: string;
}): UkAirspaceEvent {
  const validSectorIds = (input.sectorIds ?? []).filter((id) => UK_SECTORS.some((s) => s.id === id));
  const derivedRegions =
    input.regionKeys && input.regionKeys.length > 0
      ? input.regionKeys
      : Array.from(
          new Set(
            UK_SECTORS.filter((s) => validSectorIds.includes(s.id)).map((s) => s.region)
          )
        );

  const kind = input.kind ?? 'notam-rat';
  const ev: UkAirspaceEvent = {
    id: `notam-${Date.now().toString(36)}`,
    kind,
    title: input.title.trim(),
    startDateIso: input.startDateIso,
    endDateIso: input.endDateIso,
    regionKeys:
      derivedRegions.length > 0
        ? derivedRegions
        : ['South East & London', 'South & South West', 'Midlands & East'],
    sectorIds: validSectorIds.length > 0 ? validSectorIds : undefined,
    congestionDelta:
      typeof input.congestionDelta === 'number'
        ? input.congestionDelta
        : kind === 'notam-rat'
          ? -12
          : 10,
    source: 'operator-notam',
    advisoryNote: input.advisoryNote?.trim() || `Active ${kind.toUpperCase()}: ${input.title.trim()}`,
  };
  customNotams.push(ev);
  return ev;
}

export async function getEventsForDate(
  dateIso: string,
  regionKey?: UkSector['region'],
  sectorId?: string
): Promise<UkAirspaceEvent[]> {
  const bhMap = await getBankHolidayMap();
  const events: UkAirspaceEvent[] = [];

  const bh = bhMap.get(dateIso);
  if (bh && (!regionKey || bh.regionKeys.includes(regionKey))) {
    events.push(bh);
  }

  const month = Number(dateIso.slice(5, 7));
  const day = Number(dateIso.slice(8, 10));
  const year = dateIso.slice(0, 4);

  for (const show of RECURRING_AIRSHOWS) {
    if (month === show.month && day >= show.startDay && day <= show.endDay) {
      const regionMatch = !regionKey || show.regionKeys.includes(regionKey);
      const sectorMatch = !sectorId || show.sectorIds.includes(sectorId);
      if (regionMatch || sectorMatch) {
        events.push({
          id: `${show.id}-${year}`,
          kind: 'airshow',
          title: show.title,
          startDateIso: `${year}-${String(show.month).padStart(2, '0')}-${String(show.startDay).padStart(2, '0')}`,
          endDateIso: `${year}-${String(show.month).padStart(2, '0')}-${String(show.endDay).padStart(2, '0')}`,
          regionKeys: show.regionKeys,
          sectorIds: show.sectorIds,
          congestionDelta: show.congestionDelta,
          source: 'uk-airshow-calendar',
          advisoryNote: show.advisoryNote,
        });
      }
    }
  }

  for (const notam of customNotams) {
    if (dateIso >= notam.startDateIso && dateIso <= notam.endDateIso) {
      const regionMatch = !regionKey || notam.regionKeys.includes(regionKey);
      const sectorMatch = !sectorId || !notam.sectorIds || notam.sectorIds.includes(sectorId);
      if (regionMatch && sectorMatch) {
        events.push(notam);
      }
    }
  }

  return events;
}
