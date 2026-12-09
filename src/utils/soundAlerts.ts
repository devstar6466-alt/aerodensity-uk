export type AlertSeverity = 'low' | 'moderate' | 'high' | 'severe';

const SOUND_PREF_STORAGE_KEY = 'aerodensity_sound_alerts_enabled';
const MIN_CHIME_COOLDOWN_MS = 380;

let sharedAudioCtx: AudioContext | null = null;
let lastChimeAtMs = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export function unlockAudioContext(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Browser still awaiting user gesture
    });
  }
}

export function loadSoundAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const stored = window.localStorage.getItem(SOUND_PREF_STORAGE_KEY);
    if (stored === null) return true;
    return stored === 'true';
  } catch {
    return true;
  }
}

export function saveSoundAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function severityForScore(score: number): AlertSeverity {
  if (score >= 76) return 'severe';
  if (score >= 52) return 'high';
  if (score >= 28) return 'moderate';
  return 'low';
}

export function severityRank(sev: AlertSeverity): number {
  switch (sev) {
    case 'severe':
      return 3;
    case 'high':
      return 2;
    case 'moderate':
      return 1;
    case 'low':
      return 0;
  }
}

function scheduleTone(
  ctx: AudioContext,
  params: {
    freqHz: number;
    overtoneHz?: number;
    startOffsetSec: number;
    durationSec: number;
    peakGain: number;
    wave?: OscillatorType;
  }
): void {
  const now = ctx.currentTime + params.startOffsetSec;
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.0001, now);
  masterGain.gain.linearRampToValueAtTime(params.peakGain, now + 0.014);
  masterGain.gain.exponentialRampToValueAtTime(0.0001, now + params.durationSec);
  masterGain.connect(ctx.destination);

  const osc = ctx.createOscillator();
  osc.type = params.wave ?? 'sine';
  osc.frequency.setValueAtTime(params.freqHz, now);
  osc.connect(masterGain);
  osc.start(now);
  osc.stop(now + params.durationSec + 0.02);

  if (params.overtoneHz) {
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.32, now);
    subGain.connect(masterGain);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(params.overtoneHz, now);
    overtone.connect(subGain);
    overtone.start(now);
    overtone.stop(now + params.durationSec + 0.02);
  }
}

/**
 * Soft two-note ascending confirmation chime when arming audio alerts.
 */
export function playArmedConfirmationChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  unlockAudioContext();

  scheduleTone(ctx, {
    freqHz: 523.25, // C5
    overtoneHz: 1046.5,
    startOffsetSec: 0,
    durationSec: 0.14,
    peakGain: 0.09,
  });
  scheduleTone(ctx, {
    freqHz: 659.25, // E5
    overtoneHz: 1318.5,
    startOffsetSec: 0.11,
    durationSec: 0.22,
    peakGain: 0.11,
  });
}

/**
 * Amber Cockpit Advisory Chime (High Congestion: 52–75).
 * Warm D5 -> A5 aviation chime.
 */
export function playHighCongestionChime(bypassCooldown = false): boolean {
  const nowMs = Date.now();
  if (!bypassCooldown && nowMs - lastChimeAtMs < MIN_CHIME_COOLDOWN_MS) {
    return false;
  }
  const ctx = getAudioContext();
  if (!ctx) return false;
  unlockAudioContext();
  lastChimeAtMs = nowMs;

  scheduleTone(ctx, {
    freqHz: 587.33, // D5
    overtoneHz: 1174.66,
    startOffsetSec: 0,
    durationSec: 0.18,
    peakGain: 0.13,
  });
  scheduleTone(ctx, {
    freqHz: 880.0, // A5
    overtoneHz: 1760.0,
    startOffsetSec: 0.13,
    durationSec: 0.34,
    peakGain: 0.15,
  });
  return true;
}

/**
 * Red Cockpit Master Caution / Traffic Warning (Severe Congestion: >= 76).
 * Dual-pulse G5 + D6 harmonic alert.
 */
export function playSevereCongestionWarning(bypassCooldown = false): boolean {
  const nowMs = Date.now();
  if (!bypassCooldown && nowMs - lastChimeAtMs < MIN_CHIME_COOLDOWN_MS) {
    return false;
  }
  const ctx = getAudioContext();
  if (!ctx) return false;
  unlockAudioContext();
  lastChimeAtMs = nowMs;

  // Pulse 1
  scheduleTone(ctx, {
    freqHz: 783.99, // G5
    overtoneHz: 1174.66, // D6 fifth harmonic
    startOffsetSec: 0,
    durationSec: 0.16,
    peakGain: 0.18,
  });
  // Pulse 2
  scheduleTone(ctx, {
    freqHz: 987.77, // B5
    overtoneHz: 1479.98,
    startOffsetSec: 0.19,
    durationSec: 0.28,
    peakGain: 0.2,
  });
  return true;
}
