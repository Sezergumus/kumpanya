import type { AppSettings } from '@pergel/protocol';

const KEY = 'pergel.theme';

/** The theme of the last session, so the window does not flash while settings load. */
export function readLastTheme(): AppSettings['theme'] {
  try {
    return window.localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveLastTheme(theme: AppSettings['theme']): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // Only the first moment of the next start depends on this.
  }
}
