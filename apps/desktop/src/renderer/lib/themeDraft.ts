import { useSyncExternalStore } from 'react';
import type { OwnTheme } from '@kumpanya/protocol';

/** The theme that is open in the editor. It stays here while the user looks at another page. */
export interface ThemeDraft {
  /** `import` only shows the theme and asks if it may stay. */
  kind: 'new' | 'edit' | 'import';
  theme: OwnTheme;
  past: readonly OwnTheme[];
  future: readonly OwnTheme[];
  tab: 'adjust' | 'ask';
  /** The talk with the theme maker. */
  talk: readonly ThemeTalk[];
  /** What the user is writing to it. */
  note: string;
  /** The question it works on. */
  asking: string | null;
}

export interface ThemeTalk {
  /** `you` is the bot, as the bot reads it. */
  by: 'user' | 'you';
  text: string;
  /** Said by the app, so the bot does not hear about it. */
  isError?: boolean;
  changes?: { label: string; value: string; isColor?: boolean }[];
  /** The theme it left, to see if that is still the last step. */
  after?: OwnTheme;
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

export function openDraft(theme: OwnTheme, kind: ThemeDraft['kind'], tab: ThemeDraft['tab'] = 'adjust'): void {
  last = { field: '', at: 0 };
  set({ kind, theme, past: [], future: [], tab, talk: [], note: '', asking: null });
}

export const closeDraft = () => set(null);
export const getDraft = () => draft;

const patch = (values: Partial<ThemeDraft>) => {
  if (draft) set({ ...draft, ...values });
};
export const setDraftTab = (tab: ThemeDraft['tab']) => patch({ tab });
export const setDraftNote = (note: string) => patch({ note });
export const setAsking = (asking: string | null) => patch({ asking });
export const addTalk = (entry: ThemeTalk) => patch({ talk: [...(draft?.talk ?? []), entry] });

export function changeDraft(changes: Partial<OwnTheme>, field = Object.keys(changes).join()): void {
  if (!draft) return;
  const sameStep = field === last.field && Date.now() - last.at < SAME_STEP_MS && draft.past.length > 0;
  last = { field, at: Date.now() };
  const past = sameStep ? draft.past : [...draft.past, draft.theme].slice(-MAX_STEPS);
  set({ ...draft, theme: { ...draft.theme, ...changes }, past, future: [] });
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
