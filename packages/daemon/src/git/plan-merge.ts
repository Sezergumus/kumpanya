import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runGit } from './worktree.js';

/**
 * Combines the work of parallel jobs without committing for the user. Every folder keeps its
 * changes uncommitted, so its diff shows only its own work. The commits made here are
 * snapshots on the side: they give Git the history it needs to merge, and no branch shows them.
 */

const SNAPSHOT_AUTHOR = {
  GIT_AUTHOR_NAME: 'Kumpanya',
  GIT_AUTHOR_EMAIL: 'kumpanya@localhost',
  GIT_COMMITTER_NAME: 'Kumpanya',
  GIT_COMMITTER_EMAIL: 'kumpanya@localhost',
};

async function out(cwd: string, args: string[], env: Record<string, string> = {}): Promise<string> {
  return (await runGit(args, { cwd, env })).stdout.trim();
}

/** The same for the same files, unlike a snapshot, which also has a time. */
export const treeOf = (cwd: string, commit: string) => out(cwd, ['rev-parse', `${commit}^{tree}`]);

export async function commitTree(cwd: string, tree: string, parents: readonly string[]): Promise<string> {
  const flags = [...new Set(parents)].flatMap((parent) => ['-p', parent]);
  return out(cwd, ['commit-tree', tree, ...flags, '-m', 'Kumpanya snapshot'], SNAPSHOT_AUTHOR);
}

export const getHead = (cwd: string) => out(cwd, ['rev-parse', 'HEAD']);

/** Saves everything in a folder as a commit, without touching its branch or index. */
export async function takeSnapshot(cwd: string, parents: readonly string[]): Promise<string> {
  const index = path.join(os.tmpdir(), `kumpanya-idx-${crypto.randomUUID()}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await runGit(['read-tree', parents[0]!], { cwd, env });
    await runGit(['add', '-A'], { cwd, env });
    const tree = await out(cwd, ['write-tree'], env);
    if (parents.length === 1 && tree === (await treeOf(cwd, parents[0]!))) return parents[0]!;
    return await commitTree(cwd, tree, parents);
  } finally {
    await fsp.unlink(index).catch(() => {});
  }
}

/** Files that differ between two snapshots. A moved file counts with both names. */
export async function listChangedFiles(cwd: string, from: string, to: string): Promise<string[]> {
  const res = await runGit(['diff', '--name-only', '--no-renames', '-z', from, to], { cwd });
  return res.stdout.split('\0').filter(Boolean);
}

/** A file as it is in a snapshot, or nothing when it is not there. */
export async function readFileAt(cwd: string, commit: string, file: string): Promise<string> {
  const res = await runGit(['show', `${commit}:${file}`], { cwd, allowFailure: true });
  return res.exitCode === 0 ? res.stdout : '';
}

export type CombineResult = { commit: string } | { conflicts: string[] };

/** Merges two snapshots without a folder. */
export async function combineSnapshots(
  cwd: string,
  ours: string,
  theirs: string,
): Promise<CombineResult> {
  const res = await runGit(
    ['merge-tree', '--write-tree', '--name-only', '--no-messages', ours, theirs],
    { cwd, allowFailure: true },
  );
  const [tree = '', ...files] = res.stdout.split(/\r?\n/).filter(Boolean);
  if (res.exitCode === 1) return { conflicts: [...new Set(files)] };
  if (res.exitCode !== 0) throw new Error(res.stderr.trim() || 'Git could not combine the work.');
  if (tree === (await treeOf(cwd, ours))) return { commit: ours };
  return { commit: await commitTree(cwd, tree, [ours, theirs]) };
}

/** Makes the files of a folder match a snapshot. The branch stays, so they show as changes. */
export async function showSnapshot(cwd: string, commit: string): Promise<void> {
  await runGit(['add', '-A'], { cwd });
  await runGit(['read-tree', '--reset', '-u', commit], { cwd });
}

/** Brings the folder of a job up to the result: it holds both, and its changes are its own work. */
export async function moveOnto(cwd: string, combined: string, result: string): Promise<void> {
  await showSnapshot(cwd, combined);
  await runGit(['reset', '-q', result], { cwd });
}

/** Takes back what a check left in a folder, such as reports or a changed lock file. */
export async function restoreWork(cwd: string, work: string): Promise<void> {
  const now = await takeSnapshot(cwd, [work]);
  if (now === work) return;
  await showSnapshot(cwd, work);
  await runGit(['reset', '-q'], { cwd });
}

/** Keeps the snapshots of a plan from being cleaned up by Git while it is open. */
export async function pinSnapshot(cwd: string, planId: string, commit: string | null): Promise<void> {
  const ref = `refs/kumpanya/${planId}`;
  await runGit(commit ? ['update-ref', ref, commit] : ['update-ref', '-d', ref], {
    cwd,
    allowFailure: commit === null,
  });
}

/** Leaves the conflicting files of two snapshots in the job's folder, for its bot to settle. */
export async function openConflict(cwd: string, job: string, result: string): Promise<void> {
  await runGit(['reset', '-q', job], { cwd });
  await runGit(['merge', '--no-commit', '--no-ff', result], {
    cwd,
    env: SNAPSHOT_AUTHOR,
    allowFailure: true,
  });
}

/**
 * Takes a settled conflict as a snapshot, or returns null when it is not settled. A merge that
 * was given up must not count, because it would throw away the work of the other jobs.
 */
export async function closeConflict(
  cwd: string,
  job: string,
  result: string,
  files: readonly string[],
): Promise<string | null> {
  const mergeHead = await runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], {
    cwd,
    allowFailure: true,
  });
  const merged = await runGit(['merge-base', '--is-ancestor', result, 'HEAD'], {
    cwd,
    allowFailure: true,
  });
  if (mergeHead.stdout.trim() !== result && merged.exitCode !== 0) return null;
  for (const file of files) {
    const text = await fsp.readFile(path.join(cwd, file), 'utf8').catch(() => '');
    if (/^(<{7}|>{7}) /m.test(text)) return null;
  }
  const snapshot = await takeSnapshot(cwd, [job, result]);
  // From here the folder shows what this job adds to the work of the others.
  await runGit(['reset', '-q', result], { cwd });
  return snapshot;
}

/** Goes back to the job's own work. */
export async function dropConflict(cwd: string): Promise<void> {
  await runGit(['merge', '--abort'], { cwd, allowFailure: true });
}
