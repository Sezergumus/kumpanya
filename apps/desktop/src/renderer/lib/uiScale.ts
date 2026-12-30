import { useSyncExternalStore } from 'react';
import { isPrimaryMod } from './shortcuts';

/** Percent. The size belongs to this screen, so it is kept in the window and not in the daemon. */
export const UI_SCALES = [75, 80, 90, 100, 110, 125, 150] as const;
const DEFAULT_SCALE = 100;
const STORAGE_KEY = 'kumpanya.uiScale';

const listeners = new Set<() => void>();
let current = readStored();

function readStored(): number {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return UI_SCALES.find((scale) => scale === stored) ?? DEFAULT_SCALE;
  } catch {
    return DEFAULT_SCALE;
  }
}

function setUiScale(scale: number): void {
  current = scale;
  window.kumpanyaHost?.setZoom(scale / 100);
  try {
    window.localStorage.setItem(STORAGE_KEY, String(scale));
  } catch {
    // The size still applies until the window closes.
  }
  listeners.forEach((listener) => listener());
}

export function resetUiScale(): void {
  setUiScale(DEFAULT_SCALE);
}

export function stepUiScale(direction: 1 | -1): void {
  const index = UI_SCALES.findIndex((scale) => scale === current) + direction;
  const next = UI_SCALES[index];
  if (next !== undefined) setUiScale(next);
}

export function useUiScale(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

/** Applies the saved size and listens for Ctrl or Cmd with +, - and 0. */
export function startUiScale(): void {
  const host = window.kumpanyaHost;
  if (!host) return;
  host.setZoom(current / 100);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey || !isPrimaryMod(e, host.platform)) return;
      if (e.key === '+' || e.key === '=') stepUiScale(1);
      else if (e.key === '-') stepUiScale(-1);
      else if (e.key === '0') resetUiScale();
      else return;
      // Otherwise the terminal gets the key too, and the hidden app menu zooms a second time.
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
