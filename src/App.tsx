import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Volume2, VolumeX, X } from 'lucide-react';
import { BottomTrajectoryTray } from './components/BottomTrajectoryTray';
import { CorridorBreakdownView } from './components/CorridorBreakdownView';
import { LeftBriefingPanel } from './components/LeftBriefingPanel';
import { ModelTrainingView } from './components/ModelTrainingView';
import { UkMapStage } from './components/UkMapStage';
import type {
  AirspaceEventType,
  AltitudeBandId,
  ForecastResponse,
  TrainingConfig,
} from './shared/ukAirspace';
import {
  loadSoundAlertsEnabled,
  playArmedConfirmationChime,
  playHighCongestionChime,
  playSevereCongestionWarning,
  saveSoundAlertsEnabled,
  severityForScore,
  severityRank,
  unlockAudioContext,
} from './utils/soundAlerts';

type ActiveTab = 'map' | 'corridors' | 'model';

interface ActiveSoundToast {
  level: 'high' | 'severe';
  title: string;
  detail: string;
}

export default function App() {
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [isTraining, setIsTraining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [selectedHourUtc, setSelectedHourUtc] = useState<number>(11);
  const [altitudeBand, setAltitudeBand] = useState<AltitudeBandId>('all');
  const [selectedSectorId, setSelectedSectorId] = useState<string>('bov-cor');
  const [focusTrigger, setFocusTrigger] = useState<number>(0);

  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showAirfields, setShowAirfields] = useState(true);
  const [showChokepoints, setShowChokepoints] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);

  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState<boolean>(() => loadSoundAlertsEnabled());
  const [activeSoundToast, setActiveSoundToast] = useState<ActiveSoundToast | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevAlertStateRef = useRef<{
    initialized: boolean;
    sectorId: string;
    altitudeBand: AltitudeBandId;
    sectorRank: number;
    ukPeakRank: number;
  }>({
    initialized: false,
    sectorId: '',
    altitudeBand: 'all',
    sectorRank: 0,
    ukPeakRank: 0,
  });

  const triggerSoundToast = useCallback((toast: ActiveSoundToast) => {
    setActiveSoundToast(toast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setActiveSoundToast(null);
      toastTimerRef.current = null;
    }, 4200);
  }, []);

  // Unlock Web Audio context on first user gesture anywhere in the app
  useEffect(() => {
    const unlock = () => unlockAudioContext();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const handleToggleSoundAlerts = useCallback(() => {
    setSoundAlertsEnabled((prev) => {
      const next = !prev;
      saveSoundAlertsEnabled(next);
      if (next) {
        playArmedConfirmationChime();
      } else {
        setActiveSoundToast(null);
      }
      return next;
    });
  }, []);

  const handleTestSoundAlert = useCallback(
    (level: 'high' | 'severe') => {
      if (!soundAlertsEnabled) {
        setSoundAlertsEnabled(true);
        saveSoundAlertsEnabled(true);
      }
      const sector = data?.sectors.find((s) => s.id === selectedSectorId) ?? data?.sectors[0];
      const label = sector ? `${sector.icaoOrCode} · ${sector.name}` : 'UK Airspace';
      if (level === 'severe') {
        playSevereCongestionWarning(true);
        triggerSoundToast({
          level: 'severe',
          title: 'MASTER TRAFFIC WARNING (TEST)',
          detail: `${label} — Severe congestion chime (≥ 76/100 threshold)`,
        });
      } else {
        playHighCongestionChime(true);
        triggerSoundToast({
          level: 'high',
          title: 'TRAFFIC ADVISORY CAUTION (TEST)',
          detail: `${label} — High congestion chime (52–75/100 threshold)`,
        });
      }
    },
    [data?.sectors, selectedSectorId, soundAlertsEnabled, triggerSoundToast]
  );

  const loadForecast = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/forecast');
      if (!res.ok) {
        throw new Error(`Forecast request failed (${res.status})`);
      }
      const payload = (await res.json()) as ForecastResponse;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load UK forecast data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadForecast();
  }, [loadForecast]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setSelectedHourUtc((prev) => (prev + 1) % 24);
    }, 950);
    return () => clearInterval(timer);
  }, [isPlaying]);

  // Monitor selected sector & UK peak threshold escalations for cockpit audio alerts
  useEffect(() => {
    if (!data) return;
    const sector = data.sectors.find((s) => s.id === selectedSectorId) ?? data.sectors[0];
    if (!sector) return;

    const sectorEntry = data.sectorForecasts[sector.id]?.[selectedHourUtc];
    const bandForecast = sectorEntry?.bands[altitudeBand];
    const ukSummary = data.hourlyUkSummary[altitudeBand]?.[selectedHourUtc];
    if (!bandForecast || !ukSummary) return;

    const nextSectorSev = severityForScore(bandForecast.congestionScore);
    const nextSectorRank = severityRank(nextSectorSev);
    const nextUkSev = severityForScore(ukSummary.peakScore);
    const nextUkRank = severityRank(nextUkSev);

    const prev = prevAlertStateRef.current;
    prevAlertStateRef.current = {
      initialized: true,
      sectorId: sector.id,
      altitudeBand,
      sectorRank: nextSectorRank,
      ukPeakRank: nextUkRank,
    };

    if (!prev.initialized || !soundAlertsEnabled) return;

    const hourStr = `${String(selectedHourUtc).padStart(2, '0')}:00 UTC`;
    const sectorChanged = prev.sectorId !== sector.id || prev.altitudeBand !== altitudeBand;

    // 1. Selected sector entered High/Severe or user switched onto an active High/Severe sector
    const sectorEscalated = sectorChanged ? nextSectorRank >= 2 : nextSectorRank > prev.sectorRank && nextSectorRank >= 2;

    if (sectorEscalated) {
      if (nextSectorSev === 'severe') {
        if (playSevereCongestionWarning()) {
          triggerSoundToast({
            level: 'severe',
            title: `SEVERE TRAFFIC WARNING · ${sector.icaoOrCode}`,
            detail: `${sector.name} reached ${bandForecast.congestionScore}/100 (${bandForecast.projectedAircraft} ac/25nm) at ${hourStr}`,
          });
        }
      } else if (nextSectorSev === 'high') {
        if (playHighCongestionChime()) {
          triggerSoundToast({
            level: 'high',
            title: `HIGH CONGESTION CAUTION · ${sector.icaoOrCode}`,
            detail: `${sector.name} reached ${bandForecast.congestionScore}/100 (${bandForecast.projectedAircraft} ac/25nm) at ${hourStr}`,
          });
        }
      }
      return;
    }

    // 2. During 24h playback/scrubbing, also alert if the UK-wide peak hotspot crosses into High or Severe
    if (!sectorChanged && nextUkRank > prev.ukPeakRank && nextUkRank >= 2) {
      if (nextUkSev === 'severe') {
        if (playSevereCongestionWarning()) {
          triggerSoundToast({
            level: 'severe',
            title: 'UK PEAK SEVERE WARNING',
            detail: `${ukSummary.peakSectorName} surged to ${ukSummary.peakScore}/100 at ${hourStr}`,
          });
        }
      } else if (nextUkSev === 'high') {
        if (playHighCongestionChime()) {
          triggerSoundToast({
            level: 'high',
            title: 'UK PEAK TRAFFIC CAUTION',
            detail: `${ukSummary.peakSectorName} rose to ${ukSummary.peakScore}/100 at ${hourStr}`,
          });
        }
      }
    }
  }, [altitudeBand, data, selectedHourUtc, selectedSectorId, soundAlertsEnabled, triggerSoundToast]);

  const handleRetrain = useCallback(async (config?: TrainingConfig) => {
    setIsTraining(true);
    setError(null);
    try {
      const res = await fetch('/api/model/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config ?? { trainingYears: 4, ridgeAlpha: 3.5, includeWeekendInteraction: true }),
      });
      if (!res.ok) {
        throw new Error(`Model training failed (${res.status})`);
      }
      const payload = (await res.json()) as ForecastResponse;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retrain model.');
    } finally {
      setIsTraining(false);
    }
  }, []);

  const handleUploadAdsbDataset = useCallback(async (filename: string, content: string, config?: TrainingConfig) => {
    setIsTraining(true);
    setError(null);
    try {
      const res = await fetch('/api/adsb/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename,
          content,
          config: config ?? { trainingYears: 4, ridgeAlpha: 3.5, includeWeekendInteraction: true },
        }),
      });
      const body = (await res.json()) as ForecastResponse & { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? `ADS-B dataset upload failed (${res.status})`);
      }
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ingest ADS-B dataset.');
      throw err;
    } finally {
      setIsTraining(false);
    }
  }, []);

  const handleClearAdsbDataset = useCallback(async (config?: TrainingConfig) => {
    setIsTraining(true);
    setError(null);
    try {
      const res = await fetch('/api/adsb/dataset', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config ?? { trainingYears: 4, ridgeAlpha: 3.5, includeWeekendInteraction: true }),
      });
      if (!res.ok) {
        throw new Error(`Failed to reset ADS-B baseline (${res.status})`);
      }
      const payload = (await res.json()) as ForecastResponse;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset ADS-B baseline.');
    } finally {
      setIsTraining(false);
    }
  }, []);

  const handleInspectSectorOnMap = useCallback((sectorId: string) => {
    setSelectedSectorId(sectorId);
    setActiveTab('map');
    setFocusTrigger((n) => n + 1);
  }, []);

  const handleCenterSelectedSector = useCallback(() => {
    setFocusTrigger((n) => n + 1);
  }, []);

  const handleAddCustomEvent = useCallback(
    async (input: {
      title: string;
      type: AirspaceEventType;
      sectorId: string;
      startHourUtc: number;
      endHourUtc: number;
      congestionDeltaPts: number;
      notamRef?: string;
    }) => {
      setIsTraining(true);
      setError(null);
      try {
        const res = await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const body = (await res.json()) as ForecastResponse & { error?: string };
        if (!res.ok) {
          throw new Error(body.error ?? `Failed to add event/NOTAM (${res.status})`);
        }
        setData(body);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to add custom event/NOTAM.');
      } finally {
        setIsTraining(false);
      }
    },
    []
  );

  const handleDeleteCustomEvent = useCallback(async (eventId: string) => {
    setIsTraining(true);
    setError(null);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error(`Failed to remove custom event (${res.status})`);
      }
      const payload = (await res.json()) as ForecastResponse;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove custom event/NOTAM.');
    } finally {
      setIsTraining(false);
    }
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07090E] text-slate-100 overflow-hidden">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 px-5 border-b border-slate-800 bg-[#0B0F17] flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('map')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-cyan-200 transition-colors"
        >
          AeroDensity UK
        </button>

        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'map'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Forecast Map
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('corridors')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'corridors'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Corridor Breakdown
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('model')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'model'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            5-Year Model
          </button>
        </nav>

        <div className="shrink-0 flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleSoundAlerts}
            title={
              soundAlertsEnabled
                ? 'Cockpit audio alerts armed (chimes on High ≥52 & Severe ≥76 congestion). Click to mute.'
                : 'Cockpit audio alerts muted. Click to enable.'
            }
            aria-pressed={soundAlertsEnabled}
            className={`px-3 py-2 text-xs font-medium rounded border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              soundAlertsEnabled
                ? activeSoundToast
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-[#111827] border-cyan-500/50 text-cyan-200 hover:border-cyan-400'
                : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            {soundAlertsEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span className="hidden sm:inline">{soundAlertsEnabled ? 'Audio Alerts On' : 'Alerts Muted'}</span>
          </button>

          <button
            type="button"
            disabled={isTraining || loading}
            onClick={() => void handleRetrain()}
            className="px-4 py-2 text-xs font-semibold rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isTraining ? 'animate-spin' : ''}`} />
            <span>{isTraining ? 'Training...' : 'Retrain Model'}</span>
          </button>
        </div>
      </header>

      {/* Live Cockpit Audio Alert Toast Banner */}
      {activeSoundToast && (
        <div
          role="status"
          aria-live="polite"
          className={`px-5 py-2 border-b text-xs flex items-center justify-between gap-4 shrink-0 ${
            activeSoundToast.level === 'severe'
              ? 'bg-red-950/80 border-red-700/80 text-red-100'
              : 'bg-amber-950/75 border-amber-700/75 text-amber-100'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2
              className={`w-4 h-4 shrink-0 animate-pulse ${
                activeSoundToast.level === 'severe' ? 'text-red-400' : 'text-amber-400'
              }`}
            />
            <span className="font-mono-tabular font-bold tracking-wide shrink-0">
              {activeSoundToast.title}
            </span>
            <span className="text-slate-200 truncate">{activeSoundToast.detail}</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveSoundToast(null)}
            className="p-1 rounded hover:bg-black/25 text-slate-300 hover:text-white shrink-0"
            aria-label="Dismiss audio alert banner"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="px-5 py-2.5 bg-red-950/70 border-b border-red-800/80 text-red-200 text-xs flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadForecast()}
            className="px-3 py-1 rounded bg-red-900/70 hover:bg-red-800 text-red-100 font-medium whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !data ? (
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          <div className="w-full lg:w-[356px] p-4 border-r border-slate-800 bg-[#0B0F17] space-y-4">
            <div className="h-24 bg-slate-800/40 rounded animate-pulse" />
            <div className="h-28 bg-slate-800/40 rounded animate-pulse" />
            <div className="h-64 bg-slate-800/40 rounded animate-pulse" />
          </div>
          <div className="flex-1 bg-[#07090E] flex items-center justify-center">
            <div className="text-center space-y-2">
              <div className="font-display text-sm font-semibold text-slate-200">
                Ingesting 5-Year UK Weather Archive & Next-Day Forecast
              </div>
              <div className="text-xs font-mono-tabular text-slate-400">
                Fitting Ridge Regression on historical UK meteorology vs. ADS-B baseline...
              </div>
            </div>
          </div>
        </div>
      ) : data ? (
        <>
          {activeTab === 'map' && (
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
              <LeftBriefingPanel
                sectors={data.sectors}
                sectorForecasts={data.sectorForecasts}
                selectedSectorId={selectedSectorId}
                onSelectSector={setSelectedSectorId}
                selectedHourUtc={selectedHourUtc}
                altitudeBand={altitudeBand}
                onChangeAltitudeBand={setAltitudeBand}
                showHeatmap={showHeatmap}
                onToggleHeatmap={() => setShowHeatmap((v) => !v)}
                showAirfields={showAirfields}
                onToggleAirfields={() => setShowAirfields((v) => !v)}
                showChokepoints={showChokepoints}
                onToggleChokepoints={() => setShowChokepoints((v) => !v)}
                onCenterSelectedSector={handleCenterSelectedSector}
                soundAlertsEnabled={soundAlertsEnabled}
                onToggleSoundAlerts={handleToggleSoundAlerts}
                onTestSoundAlert={handleTestSoundAlert}
                calendarStatus={data.calendarStatus}
                activeTargetDateEvents={data.activeTargetDateEvents}
                upcomingUkEvents={data.upcomingUkEvents}
                onAddCustomEvent={handleAddCustomEvent}
                onDeleteCustomEvent={handleDeleteCustomEvent}
                isUpdatingEvents={isTraining}
              />

              <main className="flex-1 flex flex-col min-w-0 min-h-0">
                <div className="flex-1 min-h-[360px] relative overflow-hidden bg-[#07090E]">
                  <UkMapStage
                    sectors={data.sectors}
                    sectorForecasts={data.sectorForecasts}
                    selectedHourUtc={selectedHourUtc}
                    altitudeBand={altitudeBand}
                    showHeatmap={showHeatmap}
                    showAirfields={showAirfields}
                    showChokepoints={showChokepoints}
                    selectedSectorId={selectedSectorId}
                    onSelectSector={setSelectedSectorId}
                    focusTrigger={focusTrigger}
                  />
                </div>

                <BottomTrajectoryTray
                  targetDateIso={data.targetDateIso}
                  targetDayName={data.targetDayName}
                  isTargetWeekend={data.isTargetWeekend}
                  calendarStatus={data.calendarStatus}
                  activeEventCount={data.activeTargetDateEvents.length}
                  hourlySummary={data.hourlyUkSummary[altitudeBand]}
                  selectedHourUtc={selectedHourUtc}
                  onChangeHourUtc={(h) => {
                    setIsPlaying(false);
                    setSelectedHourUtc(h);
                  }}
                  isPlaying={isPlaying}
                  onTogglePlay={() => setIsPlaying((p) => !p)}
                />
              </main>
            </div>
          )}

          {activeTab === 'corridors' && (
            <CorridorBreakdownView
              sectors={data.sectors}
              sectorForecasts={data.sectorForecasts}
              selectedHourUtc={selectedHourUtc}
              onChangeHourUtc={setSelectedHourUtc}
              altitudeBand={altitudeBand}
              onChangeAltitudeBand={setAltitudeBand}
              onInspectSectorOnMap={handleInspectSectorOnMap}
              targetDateIso={data.targetDateIso}
              targetDayName={data.targetDayName}
            />
          )}

          {activeTab === 'model' && (
            <ModelTrainingView
              metrics={data.modelMetrics}
              isTraining={isTraining}
              onRetrain={(cfg) => void handleRetrain(cfg)}
              onUploadAdsbDataset={handleUploadAdsbDataset}
              onClearAdsbDataset={(cfg) => void handleClearAdsbDataset(cfg)}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
