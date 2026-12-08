import { useRef, useState } from 'react';
import { Download, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import type { ModelMetrics, TrainingConfig } from '../shared/ukAirspace';

interface ModelTrainingViewProps {
  metrics: ModelMetrics;
  isTraining: boolean;
  onRetrain: (config: TrainingConfig) => void;
  onUploadAdsb: (file: File) => void;
  onResetAdsb: () => void;
}

const SAMPLE_ADSB_CSV = [
  'regionKey,dateIso,hourUtc,congestionScore,aircraftCount',
  'South East & London,2026-06-06,12,78,20',
  'South East & London,2026-06-06,15,82,21',
  'Midlands & East,2026-06-06,12,69,17',
  'South & South West,2026-06-06,12,64,15',
  'North & Wales,2026-06-06,12,55,13',
  'Scotland,2026-06-06,12,41,10',
].join('\n');

export function ModelTrainingView({
  metrics,
  isTraining,
  onRetrain,
  onUploadAdsb,
  onResetAdsb,
}: ModelTrainingViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [trainingYears, setTrainingYears] = useState(metrics.trainingYears);
  const [ridgeAlpha, setRidgeAlpha] = useState(metrics.ridgeAlpha);
  const [includeWeekendInteraction, setIncludeWeekendInteraction] = useState(metrics.includeWeekendInteraction);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);

  // Seasonal Validation Dual-Line SVG Geometry
  const chartW = 720;
  const chartH = 210;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const curvePts = metrics.validationCurve.map((pt, i) => {
    const x = padL + (i / Math.max(1, metrics.validationCurve.length - 1)) * innerW;
    const yAct = padT + innerH - (pt.actualMeanCongestion / 100) * innerH;
    const yPred = padT + innerH - (pt.predictedMeanCongestion / 100) * innerH;
    return { x, yAct, yPred, pt };
  });

  const actualLine = curvePts.map((p) => `${p.x.toFixed(1)},${p.yAct.toFixed(1)}`).join(' ');
  const predLine = curvePts.map((p) => `${p.x.toFixed(1)},${p.yPred.toFixed(1)}`).join(' ');

  // Scatter SVG Geometry (Cloud Base ft vs Congestion)
  const scatW = 460;
  const scatH = 210;
  const sPadL = 36;
  const sPadR = 14;
  const sPadT = 16;
  const sPadB = 28;
  const sInnerW = scatW - sPadL - sPadR;
  const sInnerH = scatH - sPadT - sPadB;

  const hoveredCurve = hoveredMonthIdx !== null ? metrics.validationCurve[hoveredMonthIdx] : null;

  return (
    <div className="flex-1 overflow-y-auto bg-[#07090E] p-4 md:p-6">
      <div className="max-w-[1280px] mx-auto space-y-6">
        {/* Top Summary Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
              Pre-2026 Training & 2026 Holdout Validation Model
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Train: {metrics.dateRangeStart} to {metrics.dateRangeEnd} · 2026 Holdout: {metrics.validationDateStart} to{' '}
              {metrics.validationDateEnd} ·{' '}
              {metrics.weatherSource === 'open-meteo-live'
                ? 'Live Open-Meteo UK Reanalysis Archive'
                : 'Calibrated UK Meteorological Baseline'}
            </p>
          </div>
          <div className="text-xs font-mono-tabular text-slate-400">
            Last trained {new Date(metrics.trainedAtIso).toUTCString()}
          </div>
        </div>

        {/* 4-Column Quantitative Validation Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded">
            <div className="text-xs text-slate-400 uppercase tracking-wider">2026 Holdout R² Fit</div>
            <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-cyan-400">
              {(metrics.r2 * 100).toFixed(1)}%
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Out-of-time 2026 ({metrics.validationSamples.toLocaleString()} obs)
            </div>
          </div>

          <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded">
            <div className="text-xs text-slate-400 uppercase tracking-wider">Daytime Error (08–18 UTC)</div>
            <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-100">
              {metrics.daytimeMae.toFixed(2)}{' '}
              <span className="text-xs font-normal text-slate-400">MAE / {metrics.daytimeRmse.toFixed(2)} RMSE</span>
            </div>
            <div className="mt-1 text-xs text-slate-400">
              All-hours: {metrics.mae.toFixed(2)} MAE · {metrics.rmse.toFixed(2)} RMSE
            </div>
          </div>

          <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded">
            <div className="text-xs text-slate-400 uppercase tracking-wider">Hotspot Surge Detection (≥52)</div>
            <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-amber-400">
              {metrics.hotspotRecallPct.toFixed(1)}%{' '}
              <span className="text-xs font-normal text-slate-400">Recall</span>
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Precision {metrics.hotspotPrecisionPct.toFixed(1)}% · Severe (≥76) {metrics.severeRecallPct.toFixed(1)}%
            </div>
          </div>

          <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded">
            <div className="text-xs text-slate-400 uppercase tracking-wider">Weather Skill & Rank Fit</div>
            <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-emerald-400">
              +{(metrics.climatologySkillScore * 100).toFixed(1)}%
            </div>
            <div className="mt-1 text-xs text-slate-400">
              vs. climatology · Spearman ρ = {metrics.rankSpearman.toFixed(3)}
            </div>
          </div>
        </div>

        {/* Main 2-Column Interactive Training + Validation Curves */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Retraining Controls */}
          <div className="lg:col-span-4 bg-[#0B0F17] border border-slate-800 rounded p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">Model Calibration Controls</h2>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Adjust historical lookback depth and L2 regularization, then re-solve Ridge coefficients against the UK archive.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-300">Pre-2026 Training Window</span>
                  <span className="font-mono-tabular text-cyan-400 font-semibold">
                    {trainingYears === 4 ? 'All Pre-2026 (4+ yr)' : `${trainingYears} Prior Yr`}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={1}
                  value={trainingYears}
                  onChange={(e) => setTrainingYears(Number(e.target.value))}
                  className="radar-scrubber w-full"
                />
                <div className="flex justify-between text-[11px] font-mono-tabular text-slate-500 mt-1">
                  <span>2025 (1 yr)</span>
                  <span>2024–25</span>
                  <span>All Pre-2026</span>
                </div>
                <div className="mt-1.5 text-[11px] text-slate-400 font-mono-tabular">
                  {metrics.trainingSamples.toLocaleString()} training obs · λ = {metrics.ridgeAlpha.toFixed(1)}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-300">Ridge Regularization (λ)</span>
                  <span className="font-mono-tabular text-cyan-400 font-semibold">{ridgeAlpha.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={20}
                  step={0.5}
                  value={ridgeAlpha}
                  onChange={(e) => setRidgeAlpha(Number(e.target.value))}
                  className="radar-scrubber w-full"
                />
                <div className="flex justify-between text-[11px] font-mono-tabular text-slate-500 mt-1">
                  <span>0.5 (Loose)</span>
                  <span>10.0</span>
                  <span>20.0 (Strict)</span>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 bg-[#0E131D] border border-slate-800 rounded cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeWeekendInteraction}
                  onChange={(e) => setIncludeWeekendInteraction(e.target.checked)}
                  className="mt-0.5 accent-cyan-500"
                />
                <div className="text-xs">
                  <div className="text-slate-200 font-medium">Fair-Weather Weekend Interaction</div>
                  <div className="text-slate-400 mt-0.5">
                    Models non-linear VFR surge when high cloud bases coincide with Saturday/Sunday fly-ins.
                  </div>
                </div>
              </label>
            </div>

            <button
              type="button"
              disabled={isTraining}
              onClick={() =>
                onRetrain({
                  trainingYears,
                  ridgeAlpha,
                  includeWeekendInteraction,
                })
              }
              className="w-full py-2.5 px-4 rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${isTraining ? 'animate-spin' : ''}`} />
              <span>{isTraining ? 'Training on Archive...' : 'Train & Update Forecast'}</span>
            </button>

            {/* Empirical ADS-B Dataset Ingestion */}
            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-200">Historical ADS-B Target Data</span>
                <span
                  className={`px-2 py-0.5 text-[10px] font-mono-tabular rounded border ${
                    metrics.trafficSource === 'calibrated-baseline'
                      ? 'bg-[#0E131D] border-slate-700 text-slate-300'
                      : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  }`}
                >
                  {metrics.trafficSource === 'calibrated-baseline'
                    ? 'Calibrated Baseline'
                    : metrics.trafficSource === 'empirical-adsb'
                      ? 'Empirical ADS-B'
                      : 'Hybrid ADS-B'}
                </span>
              </div>

              {metrics.empiricalSamplesMatched > 0 ? (
                <div className="text-[11px] font-mono-tabular text-emerald-300/90">
                  Matched {metrics.empiricalSamplesMatched.toLocaleString()} records from{' '}
                  {metrics.empiricalFileName ?? 'upload'}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  Upload a CSV or JSON file with <code className="text-slate-300">regionKey</code> (or ICAO),{' '}
                  <code className="text-slate-300">dateIso</code>, <code className="text-slate-300">hourUtc</code>, and{' '}
                  <code className="text-slate-300">congestionScore</code> or{' '}
                  <code className="text-slate-300">aircraftCount</code>.
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,text/csv,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadAdsb(file);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isTraining}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 py-1.5 px-3 rounded border border-slate-700 bg-[#0E131D] hover:border-cyan-500 text-xs text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload CSV / JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([SAMPLE_ADSB_CSV], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'sample-uk-adsb.csv';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="py-1.5 px-2.5 rounded border border-slate-800 bg-[#0E131D] hover:border-slate-600 text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 transition-colors"
                  title="Download sample CSV template"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template</span>
                </button>

                {metrics.empiricalSamplesMatched > 0 && (
                  <button
                    type="button"
                    disabled={isTraining}
                    onClick={onResetAdsb}
                    className="py-1.5 px-2.5 rounded border border-slate-800 bg-[#0E131D] hover:border-red-500/60 text-xs text-slate-400 hover:text-red-300 inline-flex items-center gap-1 transition-colors"
                    title="Revert to calibrated baseline"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: 12-Month Empirical vs Model Predicted Curve */}
          <div className="lg:col-span-8 bg-[#0B0F17] border border-slate-800 rounded p-5 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Seasonal Holdout Validation (Actual ADS-B vs. Model)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Monthly mean congestion density across out-of-sample UK validation periods
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="w-4 h-0.5 bg-cyan-400 inline-block" />
                  Actual ADS-B
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />
                  Predicted
                </span>
              </div>
            </div>

            <div className="relative">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-[210px]">
                {[0, 25, 50, 75].map((tick) => {
                  const y = padT + innerH - (tick / 100) * innerH;
                  return (
                    <g key={tick}>
                      <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#1E293B" strokeWidth="1" />
                      <text x={padL - 8} y={y + 4} textAnchor="end" fill="#64748B" fontSize="10" fontFamily="JetBrains Mono">
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {actualLine && (
                  <polyline points={actualLine} fill="none" stroke="#06B6D4" strokeWidth="2.2" strokeLinejoin="round" />
                )}
                {predLine && (
                  <polyline
                    points={predLine}
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="2"
                    strokeDasharray="5 4"
                    strokeLinejoin="round"
                  />
                )}

                {curvePts.map((p, idx) => (
                  <g
                    key={p.pt.monthLabel}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredMonthIdx(idx)}
                    onMouseLeave={() => setHoveredMonthIdx(null)}
                  >
                    <line
                      x1={p.x}
                      y1={padT}
                      x2={p.x}
                      y2={chartH - padB}
                      stroke={hoveredMonthIdx === idx ? '#334155' : 'transparent'}
                      strokeWidth="1"
                    />
                    <circle cx={p.x} cy={p.yAct} r={hoveredMonthIdx === idx ? 4.5 : 3} fill="#06B6D4" />
                    <circle cx={p.x} cy={p.yPred} r={hoveredMonthIdx === idx ? 4 : 2.5} fill="#F59E0B" />
                    <text
                      x={p.x}
                      y={chartH - 8}
                      textAnchor="middle"
                      fill={hoveredMonthIdx === idx ? '#F8FAFC' : '#64748B'}
                      fontSize="10"
                      fontFamily="JetBrains Mono"
                    >
                      {p.pt.monthLabel}
                    </text>
                  </g>
                ))}
              </svg>

              {hoveredCurve && (
                <div className="mt-2 px-3 py-1.5 bg-[#0E131D] border border-slate-800 rounded flex flex-wrap items-center gap-4 text-xs font-mono-tabular text-slate-300">
                  <span className="text-white font-semibold">{hoveredCurve.monthLabel}</span>
                  <span>Actual: {hoveredCurve.actualMeanCongestion}/100</span>
                  <span className="text-amber-300">Predicted: {hoveredCurve.predictedMeanCongestion}/100</span>
                  <span className="text-slate-400">Mean Cloud Base: {hoveredCurve.avgCloudBaseFt.toLocaleString()} ft</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom 2-Column: Feature Importance Weights + Weather-vs-ADS-B Scatter */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Learned Feature Weights */}
          <div className="lg:col-span-7 bg-[#0B0F17] border border-slate-800 rounded p-5">
            <h2 className="font-display text-base font-semibold text-white">
              Learned Ridge Feature Weights & Meteorological Drivers
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 mb-4">
              Relative contribution of historical weather and calendar predictors to sub-5,000 ft density
            </p>

            <div className="space-y-3">
              {metrics.featureWeights.map((fw) => (
                <div key={fw.feature} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{fw.label}</span>
                    <div className="font-mono-tabular flex items-center gap-3">
                      <span className="text-slate-400">β = {fw.coefficient >= 0 ? `+${fw.coefficient.toFixed(2)}` : fw.coefficient.toFixed(2)}</span>
                      <span className="text-cyan-400 font-semibold w-12 text-right">{fw.importancePct.toFixed(1)}%</span>
                    </div>
                  </div>
                  <div className="h-2 bg-[#0E131D] border border-slate-800/80 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-cyan-500"
                      style={{ width: `${Math.min(100, fw.importancePct * 2.4)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-400">{fw.description}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Cloud Base vs Historical ADS-B Scatter */}
          <div className="lg:col-span-5 bg-[#0B0F17] border border-slate-800 rounded p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-white">
                  Cloud Base vs. ADS-B Density
                </h2>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="text-cyan-400">● Weekday</span>
                  <span className="text-red-400">● Weekend</span>
                </div>
              </div>
              <p className="text-xs text-slate-400 mt-0.5 mb-3">
                Sampled daytime UK observations showing fair-weather weekend convergence
              </p>
            </div>

            <svg viewBox={`0 0 ${scatW} ${scatH}`} className="w-full h-[220px]">
              {[25, 50, 75].map((yVal) => {
                const y = sPadT + sInnerH - (yVal / 100) * sInnerH;
                return (
                  <g key={yVal}>
                    <line x1={sPadL} y1={y} x2={scatW - sPadR} y2={y} stroke="#1E293B" strokeWidth="1" />
                    <text x={sPadL - 6} y={y + 3} textAnchor="end" fill="#64748B" fontSize="10" fontFamily="JetBrains Mono">
                      {yVal}
                    </text>
                  </g>
                );
              })}

              {[1000, 3000, 5000, 7000].map((cb) => {
                const x = sPadL + (Math.min(8000, cb) / 8000) * sInnerW;
                return (
                  <g key={cb}>
                    <line x1={x} y1={sPadT} x2={x} y2={scatH - sPadB} stroke="#1E293B" strokeDasharray="2 3" strokeWidth="1" />
                    <text x={x} y={scatH - 8} textAnchor="middle" fill="#64748B" fontSize="10" fontFamily="JetBrains Mono">
                      {cb / 1000}k ft
                    </text>
                  </g>
                );
              })}

              {metrics.scatterSample.map((pt, idx) => {
                const x = sPadL + (Math.min(8000, Math.max(200, pt.cloudBaseFt)) / 8000) * sInnerW;
                const y = sPadT + sInnerH - (pt.actualCongestion / 100) * sInnerH;
                return (
                  <circle
                    key={idx}
                    cx={x}
                    cy={y}
                    r={3.2}
                    fill={pt.isWeekend ? '#EF4444' : '#06B6D4'}
                    fillOpacity={0.78}
                  >
                    <title>
                      {pt.region} · {pt.cloudBaseFt} ft · {pt.gustKt} kt gusts · {pt.actualCongestion}/100
                    </title>
                  </circle>
                );
              })}
            </svg>

            <p className="mt-3 text-[11px] text-slate-500 border-t border-slate-800/70 pt-2.5 leading-relaxed">
              Pre-flight situational awareness & historical trend modeling only; not for operational navigation, ATC separation, or certified flight safety decisions.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
