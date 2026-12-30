import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  CommitSummary,
  DiffFileStat,
  DiffResult,
  MergeResult,
  MergeStrategy,
} from '@kumpanya/protocol';
import { getKumpanyaHome } from '../db/store.js';

const EMPTY_TREE_HASH = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
const REMOVE_BACKOFF_MS = [150, 300, 600, 1200, 2400] as const;

let configuredGitBinary = 'git';

export function setGitBinary(binPath: string): void {
  if (binPath.trim()) {
    configuredGitBinary = binPath;
  }
}

export interface GitCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface GitCommandOptions {
  cwd: string;
  env?: Record<string, string | undefined>;
  optionalLocks?: boolean;
  allowFailure?: boolean;
}

export async function runGit(
  args: string[],
  options: GitCommandOptions,
): Promise<GitCommandResult> {
  const finalArgs = ['-c', 'core.longpaths=true', '-c', 'core.quotepath=false'];
  if (options.optionalLocks === false) {
    finalArgs.push('--no-optional-locks');
  }
  finalArgs.push(...args);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...options.env,
  };
  if (options.optionalLocks === false) {
    env.GIT_OPTIONAL_LOCKS = '0';
  }

  return new Promise<GitCommandResult>((resolve, reject) => {
    const child = spawn(configuredGitBinary, finalArgs, {
      cwd: options.cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes + chunk.length <= MAX_OUTPUT_BYTES) {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      } else {
        const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
        if (remaining > 0) {
          stdoutChunks.push(chunk.subarray(0, remaining));
          stdoutBytes += remaining;
        }
        truncated = true;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes + chunk.length <= MAX_OUTPUT_BYTES) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      }
    });

    child.on('error', (error) => {
      reject(new Error(`Failed to execute git: ${error.message}`));
    });

    child.on('close', (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      const exitCode = code ?? 1;
      if (truncated && exitCode === 0) {
        // Output hit buffer limit; return what we collected cleanly.
      }
      if (exitCode !== 0 && !options.allowFailure) {
        const detail = stderr.trim() || stdout.trim() || `git exited with code ${exitCode}`;
        reject(new Error(`git ${args.join(' ')} failed: ${detail}`));
        return;
      }
      resolve({ exitCode, stdout, stderr });
    });
  });
}

function normalizePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

function repoHash(repoPath: string): string {
  const normalized = normalizePath(repoPath);
  const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
}

export function sanitizeSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return cleaned || 'task';
}

export function getWorktreeRoot(customRoot?: string, kumpanyaHome: string = getKumpanyaHome()): string {
  const trimmed = customRoot?.trim();
  return trimmed ? path.resolve(trimmed) : path.join(path.resolve(kumpanyaHome), 'wt');
}

export function buildWorktreeDir(
  repoPath: string,
  slug: string,
  customRoot?: string,
  kumpanyaHome?: string,
): string {
  return path.join(getWorktreeRoot(customRoot, kumpanyaHome), repoHash(repoPath), sanitizeSlug(slug));
}

export interface InspectedRepo {
  name: string;
  path: string;
  baseBranch: string;
}

export async function inspectRepo(repoPath: string): Promise<InspectedRepo> {
  const resolved = path.resolve(repoPath);
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(resolved);
  } catch {
    throw new Error(`Directory does not exist: ${resolved}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${resolved}`);
  }

  const topLevelRes = await runGit(['rev-parse', '--show-toplevel'], {
    cwd: resolved,
    optionalLocks: false,
    allowFailure: true,
  });
  if (topLevelRes.exitCode !== 0 || !topLevelRes.stdout.trim()) {
    throw new Error(`Directory is not a Git repository: ${resolved}`);
  }

  const rootPath = normalizePath(topLevelRes.stdout.trim());

  let baseBranch = '';
  const symRes = await runGit(['symbolic-ref', '--short', 'HEAD'], {
    cwd: rootPath,
    optionalLocks: false,
    allowFailure: true,
  });
  if (symRes.exitCode === 0 && symRes.stdout.trim()) {
    baseBranch = symRes.stdout.trim();
  } else {
    const branchRes = await runGit(['branch', '--show-current'], {
      cwd: rootPath,
      optionalLocks: false,
      allowFailure: true,
    });
    if (branchRes.exitCode === 0 && branchRes.stdout.trim()) {
      baseBranch = branchRes.stdout.trim();
    } else {
      const originHead = await runGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], {
        cwd: rootPath,
        optionalLocks: false,
        allowFailure: true,
      });
      if (originHead.exitCode === 0 && originHead.stdout.trim()) {
        baseBranch = originHead.stdout.trim().replace(/^origin\//, '');
      } else {
        baseBranch = 'main';
      }
    }
  }

  return {
    name: path.basename(rootPath),
    path: rootPath,
    baseBranch,
  };
}

export async function hasHeadCommit(repoPath: string): Promise<boolean> {
  const res = await runGit(['rev-parse', '--verify', 'HEAD'], {
    cwd: repoPath,
    optionalLocks: false,
    allowFailure: true,
  });
  return res.exitCode === 0;
}

async function branchExists(repoPath: string, branchName: string): Promise<boolean> {
  const res = await runGit(['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`], {
    cwd: repoPath,
    optionalLocks: false,
    allowFailure: true,
  });
  return res.exitCode === 0;
}

export interface CreatedWorktree {
  worktreePath: string;
  branchName: string;
  baseBranch: string;
}

export async function createWorktree(
  repoPath: string,
  slug: string,
  baseBranch: string,
  customRoot?: string,
  kumpanyaHome?: string,
): Promise<CreatedWorktree> {
  const rootPath = normalizePath(repoPath);
  if (!(await hasHeadCommit(rootPath))) {
    throw new Error(
      'Repository has no commits yet. Create an initial commit before creating a task worktree.',
    );
  }

  const baseSlug = sanitizeSlug(slug);
  const wtParent = path.join(getWorktreeRoot(customRoot, kumpanyaHome), repoHash(rootPath));
  await fsp.mkdir(wtParent, { recursive: true });

  let chosenSlug = baseSlug;
  let branchName = `kumpanya/${chosenSlug}`;
  let worktreePath = path.join(wtParent, chosenSlug);

  for (let attempt = 0; attempt < 12; attempt++) {
    const dirTaken = fs.existsSync(worktreePath);
    const refTaken = await branchExists(rootPath, branchName);
    if (!dirTaken && !refTaken) {
      break;
    }
    const suffix = crypto.randomBytes(2).toString('hex');
    const prefix = baseSlug.slice(0, Math.max(1, 24 - 1 - suffix.length)).replace(/-+$/g, '');
    chosenSlug = `${prefix}-${suffix}`;
    branchName = `kumpanya/${chosenSlug}`;
    worktreePath = path.join(wtParent, chosenSlug);
  }

  await runGit(['worktree', 'add', '-b', branchName, worktreePath, baseBranch], {
    cwd: rootPath,
  });

  return {
    worktreePath: normalizePath(worktreePath),
    branchName,
    baseBranch,
  };
}

function parseNumstatZ(output: string): Array<{
  path: string;
  oldPath?: string;
  added: number;
  removed: number;
  binary: boolean;
}> {
  if (!output) return [];
  const entries: Array<{
    path: string;
    oldPath?: string;
    added: number;
    removed: number;
    binary: boolean;
  }> = [];
  const tokens = output.split('\0');
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (!token) {
      i += 1;
      continue;
    }
    const parts = token.split('\t');
    if (parts.length < 3) {
      i += 1;
      continue;
    }
    const addedRaw = parts[0] ?? '0';
    const removedRaw = parts[1] ?? '0';
    const pathPart = parts.slice(2).join('\t');
    const binary = addedRaw === '-' || removedRaw === '-';
    const added = binary ? 0 : Number.parseInt(addedRaw, 10) || 0;
    const removed = binary ? 0 : Number.parseInt(removedRaw, 10) || 0;

    if (pathPart === '') {
      // Rename/copy format under -z: "<added>\t<removed>\t\0<oldPath>\0<newPath>\0"
      const oldPath = tokens[i + 1] ?? '';
      const newPath = tokens[i + 2] ?? '';
      i += 3;
      if (newPath) {
        entries.push({ path: newPath, oldPath: oldPath || undefined, added, removed, binary });
      }
    } else {
      i += 1;
      entries.push({ path: pathPart, added, removed, binary });
    }
  }
  return entries;
}

function parseNameStatusZ(output: string): Map<string, { status: DiffFileStat['status']; oldPath?: string }> {
  const map = new Map<string, { status: DiffFileStat['status']; oldPath?: string }>();
  if (!output) return map;
  const tokens = output.split('\0');
  let i = 0;
  while (i < tokens.length) {
    const statusToken = tokens[i];
    if (!statusToken) {
      i += 1;
      continue;
    }
    const code = statusToken[0] ?? 'M';
    if (code === 'R' || code === 'C') {
      const oldPath = tokens[i + 1] ?? '';
      const newPath = tokens[i + 2] ?? '';
      i += 3;
      if (newPath) {
        map.set(newPath, { status: code === 'R' ? 'R' : 'A', oldPath: oldPath || undefined });
      }
    } else {
      const filePath = tokens[i + 1] ?? '';
      i += 2;
      if (filePath) {
        let status: DiffFileStat['status'] = 'M';
        if (code === 'A') status = 'A';
        else if (code === 'D') status = 'D';
        else if (code === 'U') status = 'U';
        map.set(filePath, { status });
      }
    }
  }
  return map;
}

function parsePorcelainStatusZ(output: string): Map<string, DiffFileStat['status']> {
  const map = new Map<string, DiffFileStat['status']>();
  if (!output) return map;
  const tokens = output.split('\0');
  let i = 0;
  while (i < tokens.length) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) {
      i += 1;
      continue;
    }
    const xy = entry.slice(0, 2);
    const filePath = entry.slice(3);
    const x = xy[0] ?? ' ';
    const y = xy[1] ?? ' ';
    let status: DiffFileStat['status'] = 'M';
    if (
      xy === 'DD' ||
      xy === 'AU' ||
      xy === 'UD' ||
      xy === 'UA' ||
      xy === 'DU' ||
      xy === 'AA' ||
      xy === 'UU'
    ) {
      status = 'U';
    } else if (xy === '??' || x === 'A' || y === 'A') {
      status = 'A';
    } else if (x === 'D' || y === 'D') {
      status = 'D';
    } else if (x === 'R' || y === 'R') {
      status = 'R';
    }
    map.set(filePath, status);
    if (x === 'R' || x === 'C') {
      i += 2;
    } else {
      i += 1;
    }
  }
  return map;
}

export async function getWorktreeDiff(worktreePath: string): Promise<DiffResult> {
  const cwd = path.resolve(worktreePath);
  const tmpIndex = path.join(os.tmpdir(), `kumpanya-idx-${crypto.randomUUID()}`);
  const indexEnv = { GIT_INDEX_FILE: tmpIndex };

  try {
    const headExists = await hasHeadCommit(cwd);
    const diffBase = headExists ? 'HEAD' : EMPTY_TREE_HASH;

    if (headExists) {
      await runGit(['read-tree', 'HEAD'], { cwd, env: indexEnv });
    } else {
      await runGit(['read-tree', '--empty'], { cwd, env: indexEnv });
    }

    await runGit(['add', '-A'], { cwd, env: indexEnv });

    const [patchRes, numstatRes, nameStatusRes, statusRes] = await Promise.all([
      runGit(['diff', '--cached', '--no-color', '--find-renames', '--unified=3', diffBase], {
        cwd,
        env: indexEnv,
        optionalLocks: false,
      }),
      runGit(['diff', '--cached', '--numstat', '-z', '--find-renames', diffBase], {
        cwd,
        env: indexEnv,
        optionalLocks: false,
      }),
      runGit(['diff', '--cached', '--name-status', '-z', '--find-renames', diffBase], {
        cwd,
        env: indexEnv,
        optionalLocks: false,
      }),
      runGit(['status', '--porcelain=v1', '-uall', '-z'], {
        cwd,
        optionalLocks: false,
      }),
    ]);

    const numstats = parseNumstatZ(numstatRes.stdout);
    const nameStatuses = parseNameStatusZ(nameStatusRes.stdout);
    const porcelainStatuses = parsePorcelainStatusZ(statusRes.stdout);

    let totalAdded = 0;
    let totalRemoved = 0;
    const files: DiffFileStat[] = [];

    for (const stat of numstats) {
      totalAdded += stat.added;
      totalRemoved += stat.removed;
      const ns = nameStatuses.get(stat.path);
      const porcelainStatus = porcelainStatuses.get(stat.path);
      const status: DiffFileStat['status'] =
        porcelainStatus === 'U' ? 'U' : (ns?.status ?? porcelainStatus ?? 'M');

      const entry: DiffFileStat = {
        path: stat.path,
        status,
        added: stat.added,
        removed: stat.removed,
        binary: stat.binary,
      };
      const oldPath = stat.oldPath ?? ns?.oldPath;
      if (oldPath) {
        entry.oldPath = oldPath;
      }
      files.push(entry);
    }

    const patch = patchRes.stdout;
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${statusRes.stdout}\0${patch}`)
      .digest('hex');

    return {
      files,
      patch,
      totalAdded,
      totalRemoved,
      fingerprint,
    };
  } finally {
    await fsp.unlink(tmpIndex).catch(() => {});
  }
}

export async function hasUncommittedChanges(repoPath: string): Promise<boolean> {
  const res = await runGit(['status', '--porcelain=v1', '-uall'], {
    cwd: repoPath,
    optionalLocks: false,
  });
  return res.stdout.trim().length > 0;
}

export async function commitWorktree(
  worktreePath: string,
  message: string,
): Promise<{ commitHash: string }> {
  const cwd = path.resolve(worktreePath);
  await runGit(['add', '-A'], { cwd });

  const staged = await runGit(['diff', '--cached', '--quiet'], {
    cwd,
    allowFailure: true,
  });
  if (staged.exitCode === 0) {
    throw new Error('Nothing to commit in worktree.');
  }

  await runGit(['commit', '-m', message], { cwd });
  const hashRes = await runGit(['rev-parse', 'HEAD'], { cwd, optionalLocks: false });
  return { commitHash: hashRes.stdout.trim() };
}

export interface DryRunMergeResult {
  clean: boolean;
  treeHash?: string;
  conflictDetails?: string;
}

export async function dryRunMerge(
  repoPath: string,
  baseBranch: string,
  taskBranch: string,
): Promise<DryRunMergeResult> {
  const res = await runGit(['merge-tree', '--write-tree', baseBranch, taskBranch], {
    cwd: repoPath,
    optionalLocks: false,
    allowFailure: true,
  });
  if (res.exitCode === 0) {
    return {
      clean: true,
      treeHash: res.stdout.trim().split(/\r?\n/)[0] ?? '',
    };
  }
  if (res.exitCode === 1) {
    const details = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
    return {
      clean: false,
      conflictDetails: details || 'Merge conflict detected.',
    };
  }
  throw new Error(
    `git merge-tree failed: ${res.stderr.trim() || res.stdout.trim() || `exit ${res.exitCode}`}`,
  );
}

export async function mergeWorktree(
  repoPath: string,
  worktreePath: string,
  taskBranch: string,
  baseBranch: string,
  strategy: MergeStrategy = 'squash',
  message?: string,
  commitFirst = true,
): Promise<MergeResult> {
  const mainRepo = normalizePath(repoPath);
  const wtPath = path.resolve(worktreePath);

  if (await hasUncommittedChanges(mainRepo)) {
    return {
      ok: false,
      strategy,
      conflictDetails:
        'Main repository has uncommitted changes. Commit or stash them before merging.',
    };
  }

  const commitMessage = message?.trim() || `Merge ${taskBranch} into ${baseBranch}`;

  if (commitFirst && fs.existsSync(wtPath) && (await hasUncommittedChanges(wtPath))) {
    await commitWorktree(wtPath, commitMessage);
  }

  const currentBranchRes = await runGit(['branch', '--show-current'], {
    cwd: mainRepo,
    optionalLocks: false,
    allowFailure: true,
  });
  const currentBranch = currentBranchRes.stdout.trim();
  if (currentBranch !== baseBranch) {
    await runGit(['checkout', baseBranch], { cwd: mainRepo });
  }

  const preview = await dryRunMerge(mainRepo, baseBranch, taskBranch);
  if (!preview.clean) {
    return {
      ok: false,
      strategy,
      conflictDetails: preview.conflictDetails,
    };
  }

  if (strategy === 'squash') {
    const mergeRes = await runGit(['merge', '--squash', taskBranch], {
      cwd: mainRepo,
      allowFailure: true,
    });
    if (mergeRes.exitCode !== 0) {
      await runGit(['reset', '--merge'], { cwd: mainRepo, allowFailure: true });
      return {
        ok: false,
        strategy,
        conflictDetails: [mergeRes.stdout.trim(), mergeRes.stderr.trim()].filter(Boolean).join('\n'),
      };
    }

    const staged = await runGit(['diff', '--cached', '--quiet'], {
      cwd: mainRepo,
      allowFailure: true,
    });
    if (staged.exitCode !== 0) {
      await runGit(['commit', '-m', commitMessage], { cwd: mainRepo });
    }
    const hashRes = await runGit(['rev-parse', 'HEAD'], { cwd: mainRepo, optionalLocks: false });
    return {
      ok: true,
      strategy,
      commitHash: hashRes.stdout.trim(),
    };
  }

  if (strategy === 'merge') {
    const mergeRes = await runGit(['merge', '--no-ff', '-m', commitMessage, taskBranch], {
      cwd: mainRepo,
      allowFailure: true,
    });
    if (mergeRes.exitCode !== 0) {
      await runGit(['merge', '--abort'], { cwd: mainRepo, allowFailure: true });
      return {
        ok: false,
        strategy,
        conflictDetails: [mergeRes.stdout.trim(), mergeRes.stderr.trim()].filter(Boolean).join('\n'),
      };
    }
    const hashRes = await runGit(['rev-parse', 'HEAD'], { cwd: mainRepo, optionalLocks: false });
    return {
      ok: true,
      strategy,
      commitHash: hashRes.stdout.trim(),
    };
  }

  // Rebase strategy
  const rebaseRes = await runGit(['rebase', baseBranch], {
    cwd: wtPath,
    allowFailure: true,
  });
  if (rebaseRes.exitCode !== 0) {
    await runGit(['rebase', '--abort'], { cwd: wtPath, allowFailure: true });
    return {
      ok: false,
      strategy,
      conflictDetails: [rebaseRes.stdout.trim(), rebaseRes.stderr.trim()].filter(Boolean).join('\n'),
    };
  }

  const ffRes = await runGit(['merge', '--ff-only', taskBranch], {
    cwd: mainRepo,
    allowFailure: true,
  });
  if (ffRes.exitCode !== 0) {
    return {
      ok: false,
      strategy,
      conflictDetails: [ffRes.stdout.trim(), ffRes.stderr.trim()].filter(Boolean).join('\n'),
    };
  }

  const hashRes = await runGit(['rev-parse', 'HEAD'], { cwd: mainRepo, optionalLocks: false });
  return {
    ok: true,
    strategy,
    commitHash: hashRes.stdout.trim(),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function removeWorktree(
  repoPath: string,
  worktreePath: string,
  branchName: string,
  force = true,
): Promise<void> {
  const mainRepo = normalizePath(repoPath);
  const wtPath = path.resolve(worktreePath);

  if (fs.existsSync(wtPath)) {
    const args = ['worktree', 'remove'];
    if (force) args.push('--force');
    args.push(wtPath);

    let removed = false;
    for (let i = 0; i < REMOVE_BACKOFF_MS.length; i++) {
      const res = await runGit(args, { cwd: mainRepo, allowFailure: true });
      if (res.exitCode === 0) {
        removed = true;
        break;
      }
      await sleep(REMOVE_BACKOFF_MS[i] ?? 300);
    }

    if (!removed && fs.existsSync(wtPath)) {
      await fsp.rm(wtPath, {
        recursive: true,
        force: true,
        maxRetries: 6,
        retryDelay: 250,
      });
    }
  }

  await runGit(['worktree', 'prune'], { cwd: mainRepo, allowFailure: true });

  if (branchName && (await branchExists(mainRepo, branchName))) {
    await runGit(['branch', force ? '-D' : '-d', branchName], {
      cwd: mainRepo,
      allowFailure: true,
    });
  }
}

const COMMIT_HASH_RE = /^[0-9a-fA-F]{4,40}$/;

export async function listCommits(repoPath: string, limit = 25): Promise<CommitSummary[]> {
  const cwd = normalizePath(repoPath);
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const res = await runGit(
    ['log', '-n', String(safeLimit), '--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI'],
    { cwd, optionalLocks: false, allowFailure: true },
  );
  if (res.exitCode !== 0 || !res.stdout.trim()) {
    return [];
  }
  const commits: CommitSummary[] = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\x1f');
    const hash = parts[0]?.trim();
    const shortHash = parts[1]?.trim();
    const subject = parts[2] ?? '';
    const author = parts[3] ?? '';
    const date = parts[4]?.trim() ?? '';
    if (!hash || !shortHash) continue;
    commits.push({ hash, shortHash, subject, author, date });
  }
  return commits;
}

export async function getCommitDiff(repoPath: string, commitHash: string): Promise<DiffResult> {
  if (!COMMIT_HASH_RE.test(commitHash)) {
    throw new Error(`Invalid commit hash: ${commitHash}`);
  }
  const cwd = normalizePath(repoPath);
  const [patchRes, numstatRes, nameStatusRes] = await Promise.all([
    runGit(
      ['show', '--no-color', '--find-renames', '--unified=3', '--format=', commitHash],
      { cwd, optionalLocks: false },
    ),
    runGit(
      ['show', '--numstat', '-z', '--find-renames', '--format=', commitHash],
      { cwd, optionalLocks: false },
    ),
    runGit(
      ['show', '--name-status', '-z', '--find-renames', '--format=', commitHash],
      { cwd, optionalLocks: false },
    ),
  ]);

  const numstats = parseNumstatZ(numstatRes.stdout);
  const nameStatuses = parseNameStatusZ(nameStatusRes.stdout);
  let totalAdded = 0;
  let totalRemoved = 0;
  const files: DiffFileStat[] = [];

  for (const stat of numstats) {
    totalAdded += stat.added;
    totalRemoved += stat.removed;
    const ns = nameStatuses.get(stat.path);
    const entry: DiffFileStat = {
      path: stat.path,
      status: ns?.status ?? 'M',
      added: stat.added,
      removed: stat.removed,
      binary: stat.binary,
    };
    const oldPath = stat.oldPath ?? ns?.oldPath;
    if (oldPath) {
      entry.oldPath = oldPath;
    }
    files.push(entry);
  }

  const patch = patchRes.stdout;
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${commitHash}\0${patch}`)
    .digest('hex');

  return { files, patch, totalAdded, totalRemoved, fingerprint };
}

export async function listTrackedFiles(repoPath: string, limit = 200): Promise<string[]> {
  const cwd = normalizePath(repoPath);
  const res = await runGit(['ls-files'], { cwd, optionalLocks: false, allowFailure: true });
  if (res.exitCode !== 0 || !res.stdout.trim()) {
    return [];
  }
  return res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, Math.max(1, limit));
}
