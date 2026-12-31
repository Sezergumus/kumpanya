import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { StorageUsage, StoredWorktree, WorktreeRef } from '@kumpanya/protocol';
import type { DaemonStore } from '../db/store.js';
import { getWorktreeRoot, removeWorktree, runGit } from '../git/worktree.js';

const TRASH_PREFIX = '.kumpanya-trash-';
const PACKAGES = 'node_modules';
const SETUP_MARKER = 'kumpanya-setup-';

interface Deps {
  store: DaemonStore;
  /** A bot, a check or a side question works in the folder of this task. */
  isTaskBusy: (taskId: string) => boolean;
  /** The task belongs to a plan that still needs its folder. */
  isHeldByPlan: (taskId: string) => boolean;
  isAnyPlanRunning: () => boolean;
  /** The folder of the task is gone. */
  onRemoved: (taskId: string) => void;
}

/** Runs the work for all items, a few at a time. */
async function mapSome<T, R>(items: readonly T[], work: (item: T) => Promise<R>, limit = 4): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]!);
      }
    }),
  );
  return results;
}

/**
 * Bytes that come free when the folder goes. Links are not followed, and files that also live in a
 * shared package store are not counted.
 */
async function measure(folder: string): Promise<{ packages: number; other: number }> {
  const total = { packages: 0, other: 0 };
  const queue = [{ dir: folder, isPackages: false }];
  while (queue.length > 0) {
    const batch = queue.splice(-16);
    await Promise.all(
      batch.map(async ({ dir, isPackages }) => {
        const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
        const files: string[] = [];
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) queue.push({ dir: full, isPackages: isPackages || entry.name === PACKAGES });
          else if (entry.isFile()) files.push(full);
        }
        const stats = await Promise.all(files.map((file) => fsp.lstat(file).catch(() => null)));
        for (const stat of stats) {
          if (stat && stat.nlink <= 1) total[isPackages ? 'packages' : 'other'] += stat.size;
        }
      }),
    );
  }
  return total;
}

async function sizeOf(...targets: string[]): Promise<number> {
  const sizes = await Promise.all(
    targets.map(async (target) => {
      const stat = await fsp.lstat(target).catch(() => null);
      if (!stat) return 0;
      if (stat.isFile()) return stat.size;
      const { packages, other } = await measure(target);
      return packages + other;
    }),
  );
  return sizes.reduce((sum, size) => sum + size, 0);
}

/** The repository a worktree belongs to, read from its `.git` file. Null for anything else. */
async function findRepo(folder: string): Promise<string | null> {
  const text = await fsp.readFile(path.join(folder, '.git'), 'utf8').catch(() => '');
  const gitDir = /^gitdir: (.+)$/m.exec(text)?.[1]?.trim();
  const match = gitDir ? /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(path.resolve(folder, gitDir)) : null;
  return match?.[1] ?? null;
}

interface WorkInside {
  branch: string;
  files: number;
  commits: number;
  unknown: boolean;
}

/** What would be lost with this folder and its branch. */
async function readWork(folder: string): Promise<WorkInside> {
  const options = { cwd: folder, optionalLocks: false, allowFailure: true };
  const unknown: WorkInside = { branch: '', files: 0, commits: 0, unknown: true };
  try {
    const head = await runGit(['symbolic-ref', '--short', 'HEAD'], options);
    const status = await runGit(['status', '--porcelain', '--untracked-files=all'], options);
    const branch = head.stdout.trim();
    if (head.exitCode !== 0 || status.exitCode !== 0) return unknown;
    // Commits that no other branch has, here or on a server.
    const own = await runGit(
      ['rev-list', '--count', 'HEAD', '--not', `--exclude=${branch}`, '--branches', '--remotes'],
      options,
    );
    if (own.exitCode !== 0) return unknown;
    return {
      branch,
      files: status.stdout.split('\n').filter(Boolean).length,
      commits: Number(own.stdout.trim()) || 0,
      unknown: false,
    };
  } catch {
    return unknown;
  }
}

/** Moves a folder away in one step. It fails as a whole while a program uses something inside. */
async function moveToTrash(folder: string, root: string): Promise<string> {
  const trash = path.join(root, `${TRASH_PREFIX}${crypto.randomUUID()}`);
  await fsp.rename(folder, trash);
  return trash;
}

const removeFolder = (folder: string) =>
  fsp.rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });

/** `node_modules` folders, but not the ones inside of others. */
async function findPackages(folder: string): Promise<string[]> {
  const found: string[] = [];
  const queue = [folder];
  while (queue.length > 0) {
    const dir = queue.pop()!;
    for (const entry of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.name === PACKAGES) found.push(full);
      else queue.push(full);
    }
  }
  return found;
}

/** Shows what Kumpanya keeps on the disk and removes what the user picks. */
export class Storage {
  constructor(private readonly deps: Deps) {}

  private get root(): string {
    const { store } = this.deps;
    return getWorktreeRoot(store.getSettings().worktreeRoot, store.kumpanyaHome);
  }

  /** Folders in the place for worktrees, and those of tasks from before that place was changed. */
  private async findFolders(): Promise<string[]> {
    const folders = new Map<string, string>();
    const add = (folder: string) => folders.set(path.resolve(folder).toLowerCase(), path.resolve(folder));
    const parents = await fsp.readdir(this.root, { withFileTypes: true }).catch(() => []);
    for (const parent of parents) {
      // The place can be a folder of the user, so only what Kumpanya names this way counts.
      if (!parent.isDirectory() || !/^[0-9a-f]{8}$/.test(parent.name)) continue;
      const dir = path.join(this.root, parent.name);
      for (const entry of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (entry.isDirectory()) add(path.join(dir, entry.name));
      }
    }
    for (const task of this.deps.store.listTasks()) {
      if (task.useWorktree && task.projectId && task.status !== 'settled') add(task.worktreePath);
    }
    const found = await mapSome([...folders.values()], async (folder) =>
      (await findRepo(folder)) ? folder : null,
    );
    return found.filter((folder) => folder !== null);
  }

  private async describe(folder: string): Promise<Omit<StoredWorktree, 'packages' | 'code'> & { branch: string }> {
    const { store } = this.deps;
    const task = store
      .listTasks()
      .find((t) => t.useWorktree && path.resolve(t.worktreePath).toLowerCase() === folder.toLowerCase());
    const { branch, ...work } = await readWork(folder);
    const project = task?.projectId ? store.getProject(task.projectId) : undefined;
    const touched = task?.updatedAt ?? (await fsp.stat(folder).catch(() => null))?.mtime.toISOString();
    const isBusy = task
      ? this.deps.isTaskBusy(task.id)
      : // Plans use folders without a task for a moment.
        this.deps.isAnyPlanRunning();
    return {
      path: folder,
      name: task?.title ?? path.basename(folder),
      projectName: project?.name ?? null,
      taskId: task?.id ?? null,
      archived: Boolean(task?.archived),
      usedAt: touched ?? new Date(0).toISOString(),
      held: isBusy ? 'busy' : task && this.deps.isHeldByPlan(task.id) ? 'plan' : null,
      branch,
      ...work,
    };
  }

  async read(): Promise<StorageUsage> {
    const { store } = this.deps;
    await this.emptyTrash();
    const home = store.kumpanyaHome;
    const [folders, attachments, chats] = await Promise.all([
      this.findFolders(),
      sizeOf(store.attachmentsDir),
      sizeOf(
        store.runsDir,
        path.join(home, 'bots'),
        path.join(home, 'scratch'),
        ...['state.db', 'state.db-wal', 'state.db-shm'].map((name) => path.join(home, name)),
      ),
    ]);
    const worktrees = await mapSome(folders, async (folder) => {
      const [{ branch: _, ...about }, size] = await Promise.all([this.describe(folder), measure(folder)]);
      return { ...about, packages: size.packages, code: size.other };
    });
    return { worktrees, chats, attachments };
  }

  /** Removes what can be installed again. The code of the tasks stays. */
  async removePackages(paths: readonly string[]): Promise<string[]> {
    const failed: string[] = [];
    for (const folder of await this.pick(paths, failed)) {
      const { held } = await this.describe(folder);
      if (held === 'busy') {
        failed.push(folder);
        continue;
      }
      try {
        const git = { cwd: folder, allowFailure: true };
        for (const packages of await findPackages(folder)) {
          // Packages that belong to the project itself are code.
          const ignored = await runGit(['check-ignore', '-q', packages], git);
          if (ignored.exitCode !== 0) continue;
          await removeFolder(await moveToTrash(packages, this.rootOf(folder)));
        }
        await this.forgetSetup(folder);
      } catch {
        failed.push(folder);
      }
    }
    return failed;
  }

  /** Removes folders with their branches. Refuses one that holds more than the user has seen. */
  async removeWorktrees(refs: readonly WorktreeRef[]): Promise<string[]> {
    const failed: string[] = [];
    for (const folder of await this.pick(refs.map((ref) => ref.path), failed)) {
      const seen = refs.find((ref) => path.resolve(ref.path) === folder)!;
      const now = await this.describe(folder);
      const hasMore =
        now.files > seen.files || now.commits > seen.commits || (now.unknown && !seen.unknown);
      if (now.held || hasMore) {
        failed.push(folder);
        continue;
      }
      try {
        const repo = await findRepo(folder);
        const trash = await moveToTrash(folder, this.rootOf(folder));
        if (repo && fs.existsSync(repo)) {
          // Only branches Kumpanya made.
          await removeWorktree(repo, folder, now.branch.startsWith('kumpanya/') ? now.branch : '');
        }
        if (now.taskId) this.deps.onRemoved(now.taskId);
        await removeFolder(trash);
      } catch {
        failed.push(folder);
      }
    }
    return failed;
  }

  /** Only folders that are really ours, whatever the caller sends. */
  private async pick(paths: readonly string[], failed: string[]): Promise<string[]> {
    const known = new Set(await this.findFolders());
    const picked = [...new Set(paths.map((p) => path.resolve(p)))];
    failed.push(...picked.filter((p) => !known.has(p)));
    return picked.filter((p) => known.has(p));
  }

  /** A move must stay on the same disk, so the trash lies beside the worktrees. */
  private rootOf(folder: string): string {
    return path.dirname(path.dirname(folder));
  }

  private async forgetSetup(folder: string): Promise<void> {
    const res = await runGit(['rev-parse', '--absolute-git-dir'], { cwd: folder, allowFailure: true });
    const dir = res.stdout.trim();
    if (res.exitCode !== 0 || !dir) return;
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (name.startsWith(SETUP_MARKER)) await fsp.rm(path.join(dir, name), { force: true });
    }
  }

  /** What an interrupted removal left behind. */
  private async emptyTrash(): Promise<void> {
    for (const name of await fsp.readdir(this.root).catch(() => [])) {
      if (name.startsWith(TRASH_PREFIX)) await removeFolder(path.join(this.root, name)).catch(() => undefined);
    }
  }
}
