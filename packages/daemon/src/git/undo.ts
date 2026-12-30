import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { commitTree } from './plan-merge.js';
import { hasHeadCommit, runGit } from './worktree.js';

/**
 * Remembers the files of a folder around each run, so a run can be taken back. The snapshots
 * are commits no branch or ref shows, so they stay out of the user's history. Git cleans them
 * up after a while (two weeks by default), and then the run can no longer be taken back.
 */

/** Paths for one Git call. A command line on Windows ends at 32k characters. */
const PATHS_PER_CALL = 60;

/** Saves the files as they are. Gives `previous` back when nothing changed since. */
export async function saveFiles(cwd: string, previous?: string): Promise<string> {
  const index = path.join(os.tmpdir(), `kumpanya-idx-${crypto.randomUUID()}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    const real = (await runGit(['rev-parse', '--git-path', 'index'], { cwd })).stdout.trim();
    const realIndex = path.resolve(cwd, real);
    try {
      // The index knows which files did not change, so Git does not have to read them all. Its
      // date tells Git which entries it must not trust, so the copy needs the same one.
      const { atime, mtime } = await fsp.stat(realIndex);
      await fsp.copyFile(realIndex, index);
      await fsp.utimes(index, atime, mtime);
    } catch {
      await fsp.rm(index, { force: true });
    }
    await runGit(['add', '-A'], { cwd, env });
    const tree = (await runGit(['write-tree'], { cwd, env })).stdout.trim();
    if (previous) {
      const old = await runGit(['rev-parse', `${previous}^{tree}`], { cwd, allowFailure: true });
      if (old.stdout.trim() === tree) return previous;
    }
    return await commitTree(cwd, tree, (await hasHeadCommit(cwd)) ? ['HEAD'] : []);
  } finally {
    await fsp.rm(index, { force: true }).catch(() => {});
  }
}

export async function snapshotExists(cwd: string, commit: string): Promise<boolean> {
  const res = await runGit(['cat-file', '-e', `${commit}^{tree}`], { cwd, allowFailure: true });
  return res.exitCode === 0;
}

async function compare(cwd: string, from: string, to: string) {
  const { stdout } = await runGit(
    ['diff-tree', '-r', '-z', '--no-renames', '--name-status', from, to],
    { cwd },
  );
  const parts = stdout.split('\0').filter(Boolean);
  const changes: { file: string; isGone: boolean }[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    changes.push({ file: parts[i + 1]!, isGone: parts[i] === 'D' });
  }
  return changes;
}

export async function changedFiles(cwd: string, from: string, to: string): Promise<string[]> {
  return from === to ? [] : (await compare(cwd, from, to)).map((c) => c.file);
}

/** Brings the given files from one snapshot to another. The index and the branch stay. */
export async function restoreFiles(
  cwd: string,
  from: string,
  to: string,
  files: ReadonlySet<string>,
): Promise<void> {
  const root = (await runGit(['rev-parse', '--show-toplevel'], { cwd })).stdout.trim();
  const changes = (await compare(root, from, to)).filter((c) => files.has(c.file));
  // First what goes away: a folder may stand where a file comes back.
  for (const { file } of changes.filter((c) => c.isGone)) {
    await fsp.rm(path.join(root, file), { force: true });
    await removeEmptyFolders(root, path.dirname(file));
  }
  const back = changes.filter((c) => !c.isGone).map((c) => c.file);
  for (let i = 0; i < back.length; i += PATHS_PER_CALL) {
    const some = back.slice(i, i + PATHS_PER_CALL);
    await runGit(
      ['--literal-pathspecs', 'restore', `--source=${to}`, '--worktree', '--', ...some],
      { cwd: root },
    );
  }
}

async function removeEmptyFolders(root: string, folder: string): Promise<void> {
  for (let dir = folder; dir !== '.' && dir !== ''; dir = path.dirname(dir)) {
    try {
      await fsp.rmdir(path.join(root, dir));
    } catch {
      return;
    }
  }
}
