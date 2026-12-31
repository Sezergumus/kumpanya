import { useEffect, useState } from 'react';
import changelog from '../../../../../CHANGELOG.md?raw';
import type { UpdateState } from '../env';

export interface Release {
  version: string;
  intro: string;
  points: string[];
}

/** Reads the `## 1.2.3` sections, the newest first. */
export function readChangelog(text: string): Release[] {
  return text
    .split(/^## +/m)
    .slice(1)
    .map((section) => {
      const [version = '', ...lines] = section.split(/\r?\n/);
      return {
        version: version.trim(),
        intro: lines.filter((line) => line.trim() && !line.startsWith('- ')).join(' ').trim(),
        points: lines.filter((line) => line.startsWith('- ')).map((line) => line.slice(2).trim()),
      };
    });
}

export const RELEASES = readChangelog(changelog);

export function useUpdateState(): UpdateState {
  const [state, setState] = useState<UpdateState>({ status: 'off' });
  useEffect(() => {
    const api = window.kumpanyaHost?.updates;
    if (!api) return;
    let heard = false;
    const unsubscribe = api.onState((next) => {
      heard = true;
      setState(next);
    });
    void api.getState().then((now) => {
      if (!heard) setState(now);
    });
    return () => {
      heard = true;
      unsubscribe();
    };
  }, []);
  return state;
}

const SEEN_KEY = 'kumpanya.seenVersion';

/** The version whose news the user has not seen. Null on the very first start. */
export function readUnseenVersion(): string | null {
  const current = RELEASES[0]?.version;
  if (!current) return null;
  const seen = localStorage.getItem(SEEN_KEY);
  if (!seen) markVersionSeen();
  return seen && seen !== current ? current : null;
}

export function markVersionSeen(): void {
  const current = RELEASES[0]?.version;
  if (current) localStorage.setItem(SEEN_KEY, current);
}
