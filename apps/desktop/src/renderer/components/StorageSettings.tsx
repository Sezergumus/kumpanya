import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, Check, FolderX, GitBranch, LoaderCircle, Lock, MoreHorizontal, Pencil } from 'lucide-react';
import type { StorageUsage, StoredWorktree } from '@kumpanya/protocol';
import { anchorRect } from '../lib/anchorRect';
import type { DaemonClient } from '../lib/client';
import {
  STORAGE_LIMITS,
  describeWork,
  formatSize,
  holdsWork,
  isSafeToDelete,
  readStorageLimit,
  saveStorageLimit,
  sizeOfWorktree,
  sumOf,
  totalSize,
} from '../lib/storage';
import { formatCompactAge } from '../lib/time';
import { Button, IconButton } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { Select } from './Select';

type Sort = 'size' | 'age' | 'project';

const SORTS: ReadonlyArray<{ value: Sort; label: string }> = [
  { value: 'size', label: 'Size' },
  { value: 'age', label: 'Oldest first' },
  { value: 'project', label: 'Project' },
];

const COMPARE: Record<Sort, (a: StoredWorktree, b: StoredWorktree) => number> = {
  size: (a, b) => sizeOfWorktree(b) - sizeOfWorktree(a),
  age: (a, b) => a.usedAt.localeCompare(b.usedAt),
  project: (a, b) => (a.projectName ?? '~').localeCompare(b.projectName ?? '~'),
};

export interface StorageSettingsProps {
  client: DaemonClient | null;
  /** The footer of the window, which shows what is picked. */
  footer: HTMLElement | null;
  onPicking: (picking: boolean) => void;
  /** Stops the terminals and the program in the folder of a task. */
  onReleaseTask: (taskId: string) => Promise<void>;
  /** Tasks whose program runs. Their packages are in use. */
  runningTaskIds: ReadonlySet<string>;
  onOpenTask: (taskId: string) => void;
}

function State({ worktree }: { worktree: StoredWorktree }) {
  const work = describeWork(worktree);
  const [Icon, label, color] =
    worktree.held === 'busy'
      ? [LoaderCircle, 'Working', 'var(--ac-fg)']
      : worktree.held === 'plan'
        ? [Lock, 'Part of a plan', 'var(--mu)']
        : work
          ? [worktree.commits > 0 ? GitBranch : Pencil, worktree.archived ? `Archived, ${work}` : work, 'var(--am)']
          : worktree.archived
            ? [Archive, 'Archived', 'var(--gr)']
            : worktree.taskId
              ? [Check, 'Nothing open', 'var(--mu)']
              : [FolderX, 'Left behind', 'var(--gr)'];
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[12px]" style={{ color }}>
      <Icon size={14} strokeWidth={1.7} className="shrink-0" />
      <span className="truncate" title={label}>
        {label}
      </span>
    </span>
  );
}

function Action({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-t py-3.5 first:border-t-0" style={{ borderColor: 'var(--ln)' }}>
      <div>
        <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
          {title}
        </div>
        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
          {hint}
        </div>
      </div>
      {children}
    </div>
  );
}

export function StorageSettings({
  client,
  footer,
  onPicking,
  onReleaseTask,
  runningTaskIds,
  onOpenTask,
}: StorageSettingsProps) {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'packages' | 'delete' | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [toDelete, setToDelete] = useState<StoredWorktree[] | null>(null);
  const [sort, setSort] = useState<Sort>('size');
  const [limit, setLimit] = useState(readStorageLimit);
  const [menu, setMenu] = useState<{ worktree: StoredWorktree; x: number; y: number } | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    if (!client) return;
    try {
      const next = await client.rpc('storage.read', {});
      if (alive.current) setUsage(next);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : 'Could not measure the folders');
    }
  }, [client]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const worktrees = useMemo(() => [...(usage?.worktrees ?? [])].sort(COMPARE[sort]), [usage, sort]);
  const chosen = worktrees.filter((w) => picked.has(w.path));
  const isPicking = chosen.length > 0;
  useEffect(() => {
    onPicking(isPicking);
    return () => onPicking(false);
  }, [isPicking, onPicking]);

  const usesPackages = (w: StoredWorktree) =>
    w.held === 'busy' || (w.taskId !== null && runningTaskIds.has(w.taskId));
  const withPackages = worktrees.filter((w) => w.packages > 0 && !usesPackages(w));
  const safe = worktrees.filter(isSafeToDelete);

  const run = async (kind: 'packages' | 'delete', work: () => Promise<{ failed: string[] }>) => {
    setBusy(kind);
    setError(null);
    try {
      const { failed } = await work();
      if (failed.length > 0) {
        const names = failed.map((path) => worktrees.find((w) => w.path === path)?.name ?? path);
        setError(`Left alone, because it is in use or has new work: ${names.join(', ')}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work');
    }
    await load();
    if (alive.current) setBusy(null);
  };

  const removePackages = (targets: readonly StoredWorktree[]) =>
    run('packages', () => client!.rpc('storage.removePackages', { paths: targets.map((w) => w.path) }));

  const removeWorktrees = async (targets: readonly StoredWorktree[]) => {
    await run('delete', async () => {
      for (const { taskId } of targets) if (taskId) await onReleaseTask(taskId);
      return client!.rpc('storage.removeWorktrees', {
        worktrees: targets.map(({ path, files, commits, unknown }) => ({ path, files, commits, unknown })),
      });
    });
    setToDelete(null);
    setPicked(new Set());
  };

  const toggle = (path: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const alert = error && (
    <div role="alert" className="mb-4 text-[12px]" style={{ color: 'var(--rd)' }}>
      {error}
    </div>
  );

  if (!usage) {
    return (
      alert || (
        <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--mu)' }}>
          <LoaderCircle size={14} strokeWidth={1.7} className="kumpanya-spin" />
          Measuring the folders…
        </div>
      )
    );
  }

  const parts = [
    { label: 'Installed packages', size: sumOf(worktrees, (w) => w.packages), color: 'var(--ac)' },
    {
      label: 'Code of tasks',
      size: sumOf(worktrees, (w) => w.code),
      color: 'color-mix(in srgb, var(--ac), var(--in) 45%)',
    },
    { label: 'Chats and bots', size: usage.chats, color: 'var(--gr)' },
    { label: 'Attachments', size: usage.attachments, color: 'var(--am)' },
  ];
  const lost = toDelete?.filter(holdsWork) ?? [];
  const others = toDelete?.filter((w) => !holdsWork(w)) ?? [];

  const menuItems = (w: StoredWorktree): ContextMenuItem[] => [
    ...(w.taskId ? [{ id: 'task', label: 'Open task', onSelect: () => onOpenTask(w.taskId!) }] : []),
    { id: 'folder', label: 'Open folder', onSelect: () => void window.kumpanyaHost?.openPath(w.path) },
    ...(w.packages > 0
      ? [
          {
            id: 'packages',
            label: `Remove packages, ${formatSize(w.packages)}`,
            disabled: usesPackages(w) || busy !== null,
            onSelect: () => void removePackages([w]),
          },
        ]
      : []),
    { type: 'separator', id: 'line' },
    {
      id: 'delete',
      label: 'Delete…',
      danger: true,
      disabled: w.held !== null || busy !== null,
      onSelect: () => setToDelete([w]),
    },
  ];

  return (
    <div>
      {alert}
      <div className="text-[28px] leading-[1.2] font-semibold tracking-[-0.03em] tabular-nums" style={{ color: 'var(--ink)' }}>
        {formatSize(totalSize(usage))}
      </div>
      <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
        used by Kumpanya. Your own project folders are not counted.
      </div>
      <div className="mt-4 mb-3 flex h-3 gap-0.5" aria-hidden="true">
        {parts
          .filter((part) => part.size > 0)
          .map((part) => (
            <span
              key={part.label}
              className="min-w-1 rounded-[4px]"
              style={{ flex: `${part.size} 0 0`, backgroundColor: part.color }}
            />
          ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-[12px]" style={{ color: 'var(--mu)' }}>
        {parts.map((part) => (
          <span key={part.label} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-[4px]" style={{ backgroundColor: part.color }} />
            {part.label}
            <span className="font-medium tabular-nums" style={{ color: 'var(--ink)' }}>
              {formatSize(part.size)}
            </span>
          </span>
        ))}
      </div>

      <section className="mt-9">
        <h4 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Free up space
        </h4>
        <div>
        <Action
          title="Remove installed packages"
          hint="Only from tasks that are not working. All code stays, and the packages can be installed again."
        >
          <Button disabled={withPackages.length === 0 || busy !== null} onClick={() => void removePackages(withPackages)}>
            {busy === 'packages'
              ? 'Removing…'
              : withPackages.length > 0
                ? `Free ${formatSize(sumOf(withPackages, (w) => w.packages))}`
                : 'Nothing to free'}
          </Button>
        </Action>
        <Action
          title="Delete finished worktrees"
          hint={
            safe.length > 0
              ? 'Archived tasks and removed projects, only where no work would be lost.'
              : 'There is no archived or left behind worktree that is safe to delete.'
          }
        >
          <Button
            disabled={safe.length === 0 || busy !== null}
            onClick={() => setPicked(new Set(safe.map((w) => w.path)))}
          >
            {safe.length > 0 ? `Select ${safe.length}` : 'None'}
          </Button>
        </Action>
        <Action title="Tell me when it grows" hint="Kumpanya never deletes anything by itself.">
          <Select
            ariaLabel="Tell me when it grows"
            minMenuWidth={140}
            value={String(limit)}
            onChange={(value) => {
              saveStorageLimit(Number(value));
              setLimit(Number(value));
            }}
            options={STORAGE_LIMITS.map((gb) => ({ value: String(gb), label: gb ? `Past ${gb} GB` : 'Off' }))}
          />
        </Action>
        </div>
      </section>

      <section className="mt-9">
        <div className="mb-2 flex items-center justify-between gap-4">
          <h4 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
            Worktrees
          </h4>
          {worktrees.length > 1 && (
            <Select ariaLabel="Order of the worktrees" minMenuWidth={140} value={sort} onChange={setSort} options={SORTS} />
          )}
        </div>
        {worktrees.length === 0 && (
          <p className="text-[13px]" style={{ color: 'var(--mu)' }}>
            There are none. Tasks that work in the project itself need no worktree.
          </p>
        )}
        {worktrees.map((w) => {
          const isPicked = picked.has(w.path);
          return (
            <div
              key={w.path}
              className={`-mx-2 grid grid-cols-[16px_minmax(0,1fr)_minmax(0,220px)_80px_28px] items-center gap-3 rounded-[8px] px-2 py-2.5 ${
                isPicked ? '' : 'hover:bg-[var(--hv)]'
              }`}
              style={isPicked ? { backgroundColor: 'var(--accent-soft)' } : undefined}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={isPicked}
                aria-label={`Select ${w.name}`}
                disabled={w.held !== null || busy !== null}
                onClick={() => toggle(w.path)}
                className="grid h-4 w-4 place-items-center rounded-[4px] disabled:opacity-30"
                style={isPicked ? { backgroundColor: 'var(--ac)' } : { boxShadow: 'inset 0 0 0 1px var(--fa)' }}
              >
                {isPicked && <Check size={12} strokeWidth={2.5} color="var(--ac-on)" />}
              </button>
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium" style={{ color: 'var(--ink)' }} title={w.path}>
                  {w.name}
                </div>
                <div className="truncate text-[12px]" style={{ color: 'var(--mu)' }}>
                  {w.projectName ?? 'Project was removed'} · {formatCompactAge(w.usedAt)}
                </div>
              </div>
              <div className="flex min-w-0 justify-end">
                <State worktree={w} />
              </div>
              <div className="text-right text-[13px] tabular-nums" style={{ color: 'var(--ink)' }}>
                {formatSize(sizeOfWorktree(w))}
              </div>
              <IconButton
                aria-label={`More for ${w.name}`}
                onClick={(e) => {
                  const rect = anchorRect(e.currentTarget);
                  setMenu({ worktree: w, x: rect.right, y: rect.bottom + 4 });
                }}
              >
                <MoreHorizontal size={16} strokeWidth={1.7} />
              </IconButton>
            </div>
          );
        })}
      </section>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.worktree)} onClose={() => setMenu(null)} />
      )}

      {isPicking &&
        footer &&
        createPortal(
          <>
            <span className="mr-auto text-[13px] tabular-nums" style={{ color: 'var(--ink)' }}>
              {chosen.length} selected, {formatSize(sumOf(chosen, sizeOfWorktree))}
            </span>
            <Button onClick={() => setPicked(new Set())}>Clear</Button>
            <Button variant="danger" disabled={busy !== null} onClick={() => setToDelete(chosen)}>
              Delete…
            </Button>
          </>,
          footer,
        )}

      <ConfirmDialog
        open={toDelete !== null}
        title={toDelete?.length === 1 ? 'Delete this worktree?' : `Delete ${toDelete?.length} worktrees?`}
        description={
          lost.length > 0
            ? 'This work exists only here and cannot be brought back:'
            : 'No work is lost. The chats of the tasks stay.'
        }
        confirmLabel={lost.length > 0 ? 'Delete anyway' : 'Delete'}
        busy={busy === 'delete'}
        onCancel={() => setToDelete(null)}
        onConfirm={() => removeWorktrees(toDelete ?? [])}
        extra={
          lost.length > 0 && others.length > 0 ? (
            <Button disabled={busy !== null} onClick={() => void removeWorktrees(others)}>
              Only the other {others.length}
            </Button>
          ) : undefined
        }
      >
        {lost.length > 0 && (
          <ul className="mt-3 max-h-[200px] overflow-y-auto text-[13px]">
            {lost.map((w) => (
              <li
                key={w.path}
                className="flex justify-between gap-4 border-t py-2"
                style={{ borderColor: 'var(--ln)', color: 'var(--ink)' }}
              >
                <span className="min-w-0 truncate">{w.name}</span>
                <span className="shrink-0" style={{ color: 'var(--am)' }}>
                  {describeWork(w)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
