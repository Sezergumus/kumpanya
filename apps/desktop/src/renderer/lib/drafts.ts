import { useCallback, useSyncExternalStore } from 'react';

const drafts = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function writeDraft(key: string, text: string): void {
  if (text) drafts.set(key, text);
  else drafts.delete(key);
  for (const listener of listeners) listener();
}

/** Unsent composer text, kept per conversation so it survives switching tasks and views. */
export function useDraft(key: string): [string, (next: string | ((prev: string) => string)) => void] {
  const draft = useSyncExternalStore(subscribe, () => drafts.get(key) ?? '');
  const setDraft = useCallback(
    (next: string | ((prev: string) => string)) => {
      writeDraft(key, typeof next === 'function' ? next(drafts.get(key) ?? '') : next);
    },
    [key],
  );
  return [draft, setDraft];
}

export function clearDraft(key: string): void {
  writeDraft(key, '');
}
