import { UK_SECTORS } from '../shared/ukAirspace.ts';

export interface EmpiricalAdsbStatus {
  hasEmpiricalData: boolean;
  recordCount: number;
  fileName?: string;
  uploadedAtIso?: string;
}

interface EmpiricalDatasetState {
  targets: Map<string, number>;
  recordCount: number;
  fileName?: string;
  uploadedAtIso?: string;
}

const VALID_REGIONS = new Set<string>(UK_SECTORS.map((s) => s.region));
const SECTOR_TO_REGION = new Map<string, string>();
for (const s of UK_SECTORS) {
  SECTOR_TO_REGION.set(s.id.toLowerCase(), s.region);
  SECTOR_TO_REGION.set(s.icaoOrCode.toLowerCase(), s.region);
}

let empiricalState: EmpiricalDatasetState = {
  targets: new Map(),
  recordCount: 0,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function resolveRegionKey(rawRegionOrSector: string): string | null {
  const trimmed = rawRegionOrSector.trim();
  if (VALID_REGIONS.has(trimmed)) return trimmed;
  const fromSector = SECTOR_TO_REGION.get(trimmed.toLowerCase());
  if (fromSector) return fromSector;
  for (const r of VALID_REGIONS) {
    if (r.toLowerCase() === trimmed.toLowerCase()) return r;
  }
  return null;
}

function normalizeScore(rawScore?: number, rawAircraftCount?: number): number | null {
  if (typeof rawScore === 'number' && Number.isFinite(rawScore)) {
    return Number(clamp(rawScore, 1, 99).toFixed(2));
  }
  if (typeof rawAircraftCount === 'number' && Number.isFinite(rawAircraftCount)) {
    // Map simultaneous aircraft in 25nm radius (scale ~24) to 1-99 congestion index
    return Number(clamp((rawAircraftCount / 24) * 100, 1, 99).toFixed(2));
  }
  return null;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

interface ParsedRow {
  regionOrSector: string;
  dateIso: string;
  hourUtc: number;
  congestionScore?: number;
  aircraftCount?: number;
}

function parseCsvRows(content: string): ParsedRow[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const regionIdx = headers.findIndex((h) => ['regionkey', 'region', 'sectorid', 'icao', 'icaoorcode'].includes(h));
  const dateIdx = headers.findIndex((h) => ['dateiso', 'date'].includes(h));
  const hourIdx = headers.findIndex((h) => ['hourutc', 'hour'].includes(h));
  const scoreIdx = headers.findIndex((h) => ['congestionscore', 'congestion', 'score'].includes(h));
  const countIdx = headers.findIndex((h) => ['aircraftcount', 'aircraft', 'count'].includes(h));

  if (regionIdx < 0 || dateIdx < 0 || hourIdx < 0 || (scoreIdx < 0 && countIdx < 0)) {
    throw new Error(
      'CSV requires columns: regionKey (or sectorId/icao), dateIso (YYYY-MM-DD), hourUtc (0-23), and congestionScore or aircraftCount.'
    );
  }

  const rows: ParsedRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const hourUtc = Number(cols[hourIdx]);
    const score = scoreIdx >= 0 && cols[scoreIdx] !== '' ? Number(cols[scoreIdx]) : undefined;
    const count = countIdx >= 0 && cols[countIdx] !== '' ? Number(cols[countIdx]) : undefined;
    rows.push({
      regionOrSector: cols[regionIdx] ?? '',
      dateIso: (cols[dateIdx] ?? '').slice(0, 10),
      hourUtc,
      congestionScore: score,
      aircraftCount: count,
    });
  }
  return rows;
}

function parseJsonRows(content: string): ParsedRow[] {
  const parsed = JSON.parse(content) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('JSON upload must be an array of records.');
  }
  return parsed.map((item) => {
    const rec = item as Record<string, unknown>;
    return {
      regionOrSector: String(rec.regionKey ?? rec.region ?? rec.sectorId ?? rec.icaoOrCode ?? ''),
      dateIso: String(rec.dateIso ?? rec.date ?? '').slice(0, 10),
      hourUtc: Number(rec.hourUtc ?? rec.hour),
      congestionScore: rec.congestionScore !== undefined ? Number(rec.congestionScore) : undefined,
      aircraftCount: rec.aircraftCount !== undefined ? Number(rec.aircraftCount) : undefined,
    };
  });
}

/**
 * Parses and stores uploaded empirical UK ADS-B traffic records (CSV or JSON).
 * Multiple sector records for the same region/date/hour are averaged.
 */
export function uploadEmpiricalAdsb(params: {
  format: 'csv' | 'json';
  content: string;
  fileName?: string;
}): EmpiricalAdsbStatus {
  const rows = params.format === 'json' ? parseJsonRows(params.content) : parseCsvRows(params.content);
  const accum = new Map<string, { sum: number; count: number }>();
  let acceptedRows = 0;

  for (const row of rows) {
    const regionKey = resolveRegionKey(row.regionOrSector);
    if (!regionKey) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.dateIso)) continue;
    if (!Number.isInteger(row.hourUtc) || row.hourUtc < 0 || row.hourUtc > 23) continue;

    const score = normalizeScore(row.congestionScore, row.aircraftCount);
    if (score === null) continue;

    const key = `${regionKey}|${row.dateIso}|${row.hourUtc}`;
    const bucket = accum.get(key);
    if (bucket) {
      bucket.sum += score;
      bucket.count += 1;
    } else {
      accum.set(key, { sum: score, count: 1 });
    }
    acceptedRows += 1;
  }

  if (acceptedRows === 0) {
    throw new Error('No valid UK ADS-B records found. Check region/sector names, YYYY-MM-DD dates, and 0-23 UTC hours.');
  }

  const targets = new Map<string, number>();
  for (const [k, v] of accum.entries()) {
    targets.set(k, Number((v.sum / v.count).toFixed(2)));
  }

  empiricalState = {
    targets,
    recordCount: acceptedRows,
    fileName: params.fileName || `adsb-upload.${params.format}`,
    uploadedAtIso: new Date().toISOString(),
  };

  return getEmpiricalAdsbStatus();
}

export function resetEmpiricalAdsb(): EmpiricalAdsbStatus {
  empiricalState = { targets: new Map(), recordCount: 0 };
  return getEmpiricalAdsbStatus();
}

export function getEmpiricalAdsbTarget(regionKey: string, dateIso: string, hourUtc: number): number | undefined {
  if (empiricalState.targets.size === 0) return undefined;
  return empiricalState.targets.get(`${regionKey}|${dateIso}|${hourUtc}`);
}

export function getEmpiricalAdsbStatus(): EmpiricalAdsbStatus {
  return {
    hasEmpiricalData: empiricalState.targets.size > 0,
    recordCount: empiricalState.recordCount,
    fileName: empiricalState.fileName,
    uploadedAtIso: empiricalState.uploadedAtIso,
  };
}
