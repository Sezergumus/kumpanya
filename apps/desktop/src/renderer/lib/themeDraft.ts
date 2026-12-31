import { useSyncExternalStore } from 'react';
import type { OwnTheme } from '@kumpanya/protocol';

/** The theme that is open in the editor. It stays here while the user looks at another page. */
export interface ThemeDraft {
  /** `import` only shows the theme and asks if it may stay. */
  kind: 'new' | 'edit' | 'import';
  theme: OwnTheme;
  past: readonly OwnTheme[];
  future: readonly OwnTheme[];
}

const MAX_STEPS = 80;
/** Changes of the same field in this time are one step. */
const SAME_STEP_MS = 900;

let draft: ThemeDraft | null = null;
let last = { field: '', at: 0 };
const listeners = new Set<() => void>();

function set(next: ThemeDraft | null) {
  draft = next;
  for (const listener of listeners) listener();
}

export function openDraft(theme: OwnTheme, kind: ThemeDraft['kind']): void {
  last = { field: '', at: 0 };
  set({ kind, theme, past: [], future: [] });
}

export const closeDraft = () => set(null);

export function changeDraft(patch: Partial<OwnTheme>, field = Object.keys(patch).join()): void {
  if (!draft) return;
  const sameStep = field === last.field && Date.now() - last.at < SAME_STEP_MS && draft.past.length > 0;
  last = { field, at: Date.now() };
  const past = sameStep ? draft.past : [...draft.past, draft.theme].slice(-MAX_STEPS);
  set({ ...draft, theme: { ...draft.theme, ...patch }, past, future: [] });
}

export function undoDraft(): void {
  const before = draft?.past.at(-1);
  if (!draft || !before) return;
  last.field = '';
  set({ ...draft, theme: before, past: draft.past.slice(0, -1), future: [draft.theme, ...draft.future] });
}

export function redoDraft(): void {
  const after = draft?.future[0];
  if (!draft || !after) return;
  last.field = '';
  set({ ...draft, theme: after, past: [...draft.past, draft.theme], future: draft.future.slice(1) });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useThemeDraft(): ThemeDraft | null {
  return useSyncExternalStore(subscribe, () => draft);
}
