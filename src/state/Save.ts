import { SAVE_VERSION, type SaveData } from './GameState';

/** One slot; the version lives inside the data, so old saves are detected rather than misread. */
const KEY = 'abyssal.save.v1';

/** Single checkpoint save slot in localStorage. Failures are non-fatal. */
export function writeSave(d: SaveData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

function readRaw(): { v?: number } | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as { v?: number }) : null;
  } catch {
    return null;
  }
}

/** The current-version save, or null (missing, unreadable, or from an older version). */
export function readSave(): SaveData | null {
  const d = readRaw();
  return d && d.v === SAVE_VERSION ? (d as SaveData) : null;
}

/** A save exists but was written by an older version and can't be continued. */
export function hasLegacySave(): boolean {
  const d = readRaw();
  return !!d && d.v !== SAVE_VERSION;
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
