/**
 * Internal render resolution. Both modes are fixed low-res pixel grids
 * (≈960×540 or ≈640×360 game pixels), upscaled by a whole number with
 * nearest-neighbour filtering, so world, characters and HUD share one pixel
 * density (no "mixels").
 */
export type Resolution = 'hd' | 'retro';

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

export const RESOLUTIONS: Resolution[] = ['hd', 'retro'];
export const RESOLUTION_LABEL: Record<Resolution, string> = { hd: '960×540', retro: '640×360' };

// v3: new defaults (540p, no dither or scanlines) replace older saved settings.
const KEY = 'abyssal.settings.v3';
const DEFAULTS: Settings = { resolution: 'hd', dither: false, scanlines: false, shadows: true, bloom: true, showFps: false, volume: 0.8 };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
      // Older saves may hold the retired 'crisp' / 'native' modes.
      if (!RESOLUTIONS.includes(s.resolution)) s.resolution = DEFAULTS.resolution;
      return s;
    }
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
