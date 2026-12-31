import { useCallback, useSyncExternalStore } from 'react';

interface Draft {
  text: string;
  /** Absolute paths of attached files. */
  files: readonly string[];
}

const EMPTY: Draft = { text: '', files: [] };
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function writeDraft(key: string, patch: Partial<Draft>): void {
  const next = { ...(drafts.get(key) ?? EMPTY), ...patch };
  if (next.text || next.files.length > 0) drafts.set(key, next);
  else drafts.delete(key);
  for (const listener of listeners) listener();
}

/** Unsent composer text, kept per conversation so it survives switching tasks and views. */
export function useDraft(key: string): [string, (next: string | ((prev: string) => string)) => void] {
  const draft = useSyncExternalStore(subscribe, () => drafts.get(key)?.text ?? '');
  const setDraft = useCallback(
    (next: string | ((prev: string) => string)) => {
      writeDraft(key, {
        text: typeof next === 'function' ? next(drafts.get(key)?.text ?? '') : next,
      });
    },
    [key],
  );
  return [draft, setDraft];
}

export function hasDraft(key: string): boolean {
  return drafts.has(key);
}

export function useDraftFiles(key: string): readonly string[] {
  return useSyncExternalStore(subscribe, () => (drafts.get(key) ?? EMPTY).files);
}

export function addDraftFiles(key: string, files: readonly string[]): void {
  const current = (drafts.get(key) ?? EMPTY).files;
  writeDraft(key, { files: Array.from(new Set([...current, ...files])) });
}

export function removeDraftFile(key: string, file: string): void {
  writeDraft(key, { files: (drafts.get(key) ?? EMPTY).files.filter((f) => f !== file) });
}

export function clearDraft(key: string): void {
  writeDraft(key, EMPTY);
}

/** Puts a message back in front of whatever is being typed. */
export function prependDraft(key: string, text: string, files: readonly string[]): void {
  const current = drafts.get(key) ?? EMPTY;
  writeDraft(key, {
    text: [text, current.text].filter(Boolean).join('\n\n'),
    files: Array.from(new Set([...files, ...current.files])),
  });
}

/** Undoes `prependDraft`, unless the text was changed since. */
export function takeFromDraft(key: string, text: string): void {
  const current = drafts.get(key);
  if (current?.text === text) clearDraft(key);
}

/** Puts back a message that could not be sent, unless something new was typed meanwhile. */
export function restoreDraft(key: string, text: string, files: readonly string[]): void {
  if (!drafts.has(key)) writeDraft(key, { text, files });
}
