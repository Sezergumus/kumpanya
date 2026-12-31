import { useCallback, useEffect, useState } from 'react';
import type { StorageUsage, StoredWorktree } from '@kumpanya/protocol';
import type { DaemonClient } from './client';

export const GB = 1024 ** 3;

export function formatSize(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return bytes === 0 ? '0 MB' : '< 1 MB';
}

export const sizeOfWorktree = (w: StoredWorktree): number => w.packages + w.code;

export const sumOf = <T,>(items: readonly T[], read: (item: T) => number): number =>
  items.reduce((sum, item) => sum + read(item), 0);

export const totalSize = (usage: StorageUsage): number =>
  sumOf(usage.worktrees, sizeOfWorktree) + usage.chats + usage.attachments;

export const holdsWork = (w: StoredWorktree): boolean => w.unknown || w.files > 0 || w.commits > 0;

/** Finished, and nothing is lost with it. */
export const isSafeToDelete = (w: StoredWorktree): boolean =>
  !w.held && (w.archived || !w.taskId) && !holdsWork(w);

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What would be lost, in words. */
export function describeWork(w: StoredWorktree): string {
  if (w.unknown) return 'Could not be checked';
  return [w.commits > 0 && `${count(w.commits, 'commit')} not merged`, w.files > 0 && `${count(w.files, 'file')} not committed`]
    .filter(Boolean)
    .join(', ');
}

const LIMIT_KEY = 'kumpanya.storageLimit';
const CHECKED_KEY = 'kumpanya.storageChecked';
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 60_000;
export const STORAGE_LIMITS = [0, 2, 5, 10, 20] as const;

/** In GB. 0 turns the hint off. */
export function readStorageLimit(): number {
  const saved = localStorage.getItem(LIMIT_KEY);
  return saved === null ? 5 : Number(saved) || 0;
}

export function saveStorageLimit(limit: number): void {
  localStorage.setItem(LIMIT_KEY, String(limit));
}

/** Measures once a day at most, because it reads every folder. Gives the size once it is too much. */
export function useStorageHint(client: DaemonClient | null): { size: number | null; dismiss: () => void } {
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    if (!client) return;
    const check = async () => {
      const limit = readStorageLimit();
      if (!limit || Date.now() - Number(localStorage.getItem(CHECKED_KEY)) < DAY_MS) return;
      try {
        const total = totalSize(await client.rpc('storage.read', {}));
        localStorage.setItem(CHECKED_KEY, String(Date.now()));
        if (total > limit * GB) setSize(total);
      } catch {
        // The next hour tries again.
      }
    };
    const first = window.setTimeout(() => void check(), FIRST_CHECK_MS);
    const timer = window.setInterval(() => void check(), 60 * 60 * 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [client]);
  return { size, dismiss: useCallback(() => setSize(null), []) };
}
