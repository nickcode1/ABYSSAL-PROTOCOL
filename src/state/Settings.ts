/** Internal render resolution: chunky 360p, sharper 540p, or full native res. */
export type Resolution = 'retro' | 'crisp' | 'native';

export interface Settings {
  resolution: Resolution;
  /** Ordered Bayer dithering + colour quantisation post pass. */
  dither: boolean;
  /** CRT scanline overlay. */
  scanlines: boolean;
  /** Real-time shadow maps (blob shadows always remain). */
  shadows: boolean;
  /** Lamp / screen glow (bloom post pass). */
  bloom: boolean;
  showFps: boolean;
  volume: number;
}

export const RESOLUTION_LABEL: Record<Resolution, string> = { retro: 'RETRO 360P', crisp: 'CRISP 540P', native: 'NATIVE' };

const KEY = 'abyssal.settings.v2';
const DEFAULTS: Settings = { resolution: 'retro', dither: true, scanlines: true, shadows: true, bloom: true, showFps: false, volume: 0.8 };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* storage unavailable (private window, file:// quirks) — fall back to defaults */
  }
  return { ...DEFAULTS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* non-fatal */
  }
}
