import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { BottomTrajectoryTray } from './components/BottomTrajectoryTray';
import { CorridorBreakdownView } from './components/CorridorBreakdownView';
import { LeftBriefingPanel } from './components/LeftBriefingPanel';
import { ModelTrainingView } from './components/ModelTrainingView';
import { UkMapStage } from './components/UkMapStage';
import type { AltitudeBandId, ForecastResponse, TrainingConfig } from './shared/ukAirspace';

type ActiveTab = 'map' | 'corridors' | 'model';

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

  const handleUploadAdsb = useCallback(async (file: File) => {
    setIsTraining(true);
    setError(null);
    try {
      const content = await file.text();
      const format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
      const res = await fetch('/api/adsb/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, content, fileName: file.name }),
      });
      const payload = (await res.json()) as ForecastResponse & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || `ADS-B upload failed (${res.status})`);
      }
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ingest ADS-B dataset.');
    } finally {
      setIsTraining(false);
    }
  }, []);

  const handleResetAdsb = useCallback(async () => {
    setIsTraining(true);
    setError(null);
    try {
      const res = await fetch('/api/adsb/reset', { method: 'POST' });
      if (!res.ok) {
        throw new Error(`Reset failed (${res.status})`);
      }
      const payload = (await res.json()) as ForecastResponse;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset ADS-B dataset.');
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

        <div className="shrink-0">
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
              onUploadAdsb={(file) => void handleUploadAdsb(file)}
              onResetAdsb={() => void handleResetAdsb()}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
