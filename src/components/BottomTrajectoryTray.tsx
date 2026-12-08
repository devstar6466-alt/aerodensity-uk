import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { CalendarDayStatus, HourlyUkSummary } from '../shared/ukAirspace';
import { scoreToHex, scoreToTextClass } from '../utils/congestionColor';

interface BottomTrajectoryTrayProps {
  targetDateIso: string;
  targetDayName: string;
  isTargetWeekend: boolean;
  calendarStatus?: CalendarDayStatus;
  activeEventCount?: number;
  hourlySummary: HourlyUkSummary[];
  selectedHourUtc: number;
  onChangeHourUtc: (hour: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
}

export function BottomTrajectoryTray({
  targetDateIso,
  targetDayName,
  isTargetWeekend,
  calendarStatus,
  activeEventCount = 0,
  hourlySummary,
  selectedHourUtc,
  onChangeHourUtc,
  isPlaying,
  onTogglePlay,
}: BottomTrajectoryTrayProps) {
  const current = hourlySummary[selectedHourUtc];
  const maxAc = Math.max(40, ...hourlySummary.map((h) => h.totalProjectedAircraftHigh ?? h.totalProjectedAircraft));

  // Build SVG polyline points for 24 hours across width 0..1000, height 72
  const width = 960;
  const height = 74;
  const padX = 16;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = hourlySummary.map((h, i) => {
    const x = padX + (i / 23) * innerW;
    const y = padY + innerH - (h.totalProjectedAircraft / maxAc) * innerH;
    const yLow = padY + innerH - (h.totalProjectedAircraftLow / maxAc) * innerH;
    const yHigh = padY + innerH - (h.totalProjectedAircraftHigh / maxAc) * innerH;
    return { x, y, yLow, yHigh, summary: h };
  });

  const polylineStr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const ciBandStr =
    points.length > 0
      ? [
          ...points.map((p) => `${p.x.toFixed(1)},${p.yHigh.toFixed(1)}`),
          ...[...points].reverse().map((p) => `${p.x.toFixed(1)},${p.yLow.toFixed(1)}`),
        ].join(' ')
      : '';
  const areaStr =
    points.length > 0
      ? `${points[0].x.toFixed(1)},${height} ${polylineStr} ${points[points.length - 1].x.toFixed(1)},${height}`
      : '';

  const activePt = points[selectedHourUtc];

  return (
    <section className="bg-[#0B0F17] border-t border-slate-800 px-4 py-3 shrink-0">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-2">
        {/* Left: Playback & UTC Clock */}
        <div className="flex items-center gap-3">
          <div className="flex items-center border border-slate-800 rounded bg-[#111827] overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeHourUtc((selectedHourUtc + 23) % 24)}
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors border-r border-slate-800"
              aria-label="Previous UTC hour"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="px-3 py-2 flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 hover:bg-slate-800 transition-colors border-r border-slate-800 whitespace-nowrap"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play 24h'}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeHourUtc((selectedHourUtc + 1) % 24)}
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Next UTC hour"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div>
            <div className="flex items-baseline flex-wrap gap-2">
              <span className="font-mono-tabular text-xl font-semibold text-white">
                {String(selectedHourUtc).padStart(2, '0')}:00 UTC
              </span>
              <span className="text-xs text-slate-400">
                Tomorrow · {targetDayName} {targetDateIso}
                {calendarStatus?.isBankHoliday
                  ? ` · ${calendarStatus.bankHolidayName}`
                  : isTargetWeekend
                  ? ' · Weekend Surge'
                  : calendarStatus?.isSchoolHoliday
                  ? ` · ${calendarStatus.schoolHolidayName}`
                  : ''}
              </span>
              {activeEventCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-mono-tabular font-medium rounded bg-amber-500/15 border border-amber-500/40 text-amber-300">
                  {activeEventCount} Active UK NOTAM{activeEventCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: Synchronized UK Hourly Summary Metrics */}
        {current && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
            <div>
              <span className="text-slate-400 mr-1.5">UK Projected Traffic:</span>
              <span className="font-mono-tabular font-semibold text-slate-100">
                {current.totalProjectedAircraft} ac
              </span>
              <span className="font-mono-tabular text-slate-400 ml-1">
                ({current.totalProjectedAircraftLow}–{current.totalProjectedAircraftHigh} · 90% CI)
              </span>
            </div>
            <div>
              <span className="text-slate-400 mr-1.5">Mean Index:</span>
              <span className={`font-mono-tabular font-semibold ${scoreToTextClass(current.meanCongestion)}`}>
                {current.meanCongestion}/100
              </span>
            </div>
            <div>
              <span className="text-slate-400 mr-1.5">VMC Sectors:</span>
              <span className="font-mono-tabular font-semibold text-emerald-400">
                {current.vmcSharePct}%
              </span>
            </div>
            <div className="hidden xl:block max-w-[260px] truncate">
              <span className="text-slate-400 mr-1.5">Peak Hotspot:</span>
              <span className="font-mono-tabular text-slate-200">
                {current.peakSectorName} ({current.peakScore})
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 24-Hour UK Traffic Trajectory Chart + Scrubber */}
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[68px] overflow-visible"
          preserveAspectRatio="none"
          aria-label="Tomorrow 24-hour UK projected low-altitude traffic curve"
        >
          <defs>
            <linearGradient id="ukTrafficArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal reference line */}
          <line
            x1={padX}
            y1={height / 2}
            x2={width - padX}
            y2={height / 2}
            stroke="#1E293B"
            strokeDasharray="3 4"
            strokeWidth="1"
          />

          {areaStr && <polygon points={areaStr} fill="url(#ukTrafficArea)" />}
          {ciBandStr && <polygon points={ciBandStr} fill="#06B6D4" fillOpacity="0.14" />}
          {polylineStr && (
            <polyline
              points={polylineStr}
              fill="none"
              stroke="#06B6D4"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}

          {/* Color-coded density nodes per hour */}
          {points.map((pt) => {
            const active = pt.summary.hourUtc === selectedHourUtc;
            const nodeColor = scoreToHex(pt.summary.meanCongestion);
            return (
              <g
                key={pt.summary.hourUtc}
                className="cursor-pointer"
                onClick={() => onChangeHourUtc(pt.summary.hourUtc)}
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={active ? 5 : 2.5}
                  fill={active ? '#FFFFFF' : nodeColor}
                  stroke={active ? '#06B6D4' : '#07090E'}
                  strokeWidth={active ? 2 : 1}
                />
              </g>
            );
          })}

          {activePt && (
            <line
              x1={activePt.x}
              y1={0}
              x2={activePt.x}
              y2={height}
              stroke="#06B6D4"
              strokeOpacity="0.65"
              strokeWidth="1.5"
            />
          )}
        </svg>

        <input
          type="range"
          min={0}
          max={23}
          step={1}
          value={selectedHourUtc}
          onChange={(e) => onChangeHourUtc(Number(e.target.value))}
          aria-label="Select forecast UTC hour for tomorrow"
          className="radar-scrubber w-full mt-1"
        />

        <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500 mt-0.5 select-none">
          <span>00:00</span>
          <span>04:00</span>
          <span>08:00</span>
          <span>12:00</span>
          <span>16:00</span>
          <span>20:00</span>
          <span>23:00 UTC</span>
        </div>
      </div>
    </section>
  );
}
