import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  commitWorktree,
  createWorktree,
  dryRunMerge,
  getCommitDiff,
  getWorktreeDiff,
  inspectRepo,
  listCommits,
  listTrackedFiles,
  mergeWorktree,
  removeWorktree,
  sanitizeSlug,
} from '../src/git/worktree.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'core.longpaths=true', ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function hashFile(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function initRepo(dir: string, withCommit = true): void {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Kumpanya Test']);
  git(dir, ['config', 'user.email', 'test@kumpanya.local']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  if (withCommit) {
    fs.writeFileSync(path.join(dir, 'README.md'), 'line 1\nline 2\n', 'utf8');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.log\n', 'utf8');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-m', 'initial commit']);
  }
}

describe('git worktree utilities', () => {
  let rootDir: string;
  let repoDir: string;
  let wtRoot: string;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-wt-${crypto.randomUUID()}-`));
    repoDir = path.join(rootDir, 'repo');
    wtRoot = path.join(rootDir, 'wt');
    initRepo(repoDir, true);
  });

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('sanitizes branch slugs strictly to [a-z0-9-] max 24 chars', () => {
    expect(sanitizeSlug('Add Auth Middleware!!!')).toBe('add-auth-middleware');
    expect(sanitizeSlug('  ---Hello World 123456789012345--- ')).toBe('hello-world-123456789012');
    expect(sanitizeSlug('!!!')).toBe('task');
  });

  it('inspects valid repositories and handles unborn HEAD', async () => {
    const inspected = await inspectRepo(repoDir);
    expect(inspected.name).toBe('repo');
    expect(inspected.baseBranch).toBe('main');

    const unbornDir = path.join(rootDir, 'unborn');
    initRepo(unbornDir, false);
    const unbornInfo = await inspectRepo(unbornDir);
    expect(unbornInfo.baseBranch).toBe('main');

    await expect(createWorktree(unbornDir, 'first-task', 'main', wtRoot)).rejects.toThrow(
      /no commits/i,
    );
  });

  it('creates isolated worktrees with unique branch names on collision', async () => {
    const first = await createWorktree(repoDir, 'Fix Bug', 'main', wtRoot);
    const second = await createWorktree(repoDir, 'Fix Bug', 'main', wtRoot);

    expect(first.branchName).toBe('kumpanya/fix-bug');
    expect(second.branchName).not.toBe(first.branchName);
    expect(second.branchName).toMatch(/^kumpanya\/fix-bug-[0-9a-f]{4}$/);
    expect(fs.existsSync(first.worktreePath)).toBe(true);
    expect(fs.existsSync(second.worktreePath)).toBe(true);

    await removeWorktree(repoDir, first.worktreePath, first.branchName);
    await removeWorktree(repoDir, second.worktreePath, second.branchName);
    expect(fs.existsSync(first.worktreePath)).toBe(false);
    expect(fs.existsSync(second.worktreePath)).toBe(false);
  });

  it('never deletes what a folder link in the worktree points to', async () => {
    const wt = await createWorktree(repoDir, 'linked', 'main', wtRoot);
    const outside = path.join(repoDir, 'node_modules');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'keep.txt'), 'x');
    fs.symlinkSync(outside, path.join(wt.worktreePath, 'node_modules'), 'junction');
    await removeWorktree(repoDir, wt.worktreePath, wt.branchName);
    expect(fs.existsSync(wt.worktreePath)).toBe(false);
    expect(fs.existsSync(path.join(outside, 'keep.txt'))).toBe(true);
    expect(git(repoDir, ['worktree', 'list']).split('\n')).toHaveLength(1);
  });

  it('computes non-invasive diff including untracked files without mutating real .git/index', async () => {
    const wt = await createWorktree(repoDir, 'diff-check', 'main', wtRoot);
    const gitFile = fs.readFileSync(path.join(wt.worktreePath, '.git'), 'utf8');
    const gitDirMatch = gitFile.match(/^gitdir:\s*(.+)$/m);
    expect(gitDirMatch).not.toBeNull();
    const realIndexPath = path.join(gitDirMatch![1]!.trim(), 'index');
    expect(fs.existsSync(realIndexPath)).toBe(true);

    const indexHashBefore = hashFile(realIndexPath);
    const indexMtimeBefore = fs.statSync(realIndexPath).mtimeMs;

    // Modify tracked file, add untracked file, add ignored file
    fs.writeFileSync(path.join(wt.worktreePath, 'README.md'), 'line 1\nline 2 updated\nline 3\n', 'utf8');
    fs.writeFileSync(path.join(wt.worktreePath, 'new-file.ts'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
    fs.writeFileSync(path.join(wt.worktreePath, 'ignored.log'), 'should be ignored\n', 'utf8');

    const diff = await getWorktreeDiff(wt.worktreePath);

    // Real .git/index must be completely untouched
    expect(hashFile(realIndexPath)).toBe(indexHashBefore);
    expect(fs.statSync(realIndexPath).mtimeMs).toBe(indexMtimeBefore);

    const paths = diff.files.map((f) => f.path).sort();
    expect(paths).toEqual(['README.md', 'new-file.ts']);
    expect(diff.files.find((f) => f.path === 'README.md')?.status).toBe('M');
    expect(diff.files.find((f) => f.path === 'new-file.ts')?.status).toBe('A');
    expect(diff.totalAdded).toBe(4);
    expect(diff.totalRemoved).toBe(1);
    expect(diff.patch).toContain('new-file.ts');
    expect(diff.patch).toContain('line 2 updated');
    expect(diff.patch).not.toContain('ignored.log');
    expect(diff.fingerprint).toMatch(/^[0-9a-f]{64}$/);

    // Verify untracked file was NOT staged into real index
    const stagedCheck = git(wt.worktreePath, ['diff', '--cached', '--name-only']);
    expect(stagedCheck).toBe('');

    // Verify fingerprint stability and mutation detection
    const diffAgain = await getWorktreeDiff(wt.worktreePath);
    expect(diffAgain.fingerprint).toBe(diff.fingerprint);

    fs.appendFileSync(path.join(wt.worktreePath, 'new-file.ts'), 'export const c = 3;\n', 'utf8');
    const diffMutated = await getWorktreeDiff(wt.worktreePath);
    expect(diffMutated.fingerprint).not.toBe(diff.fingerprint);
  });

  it('commits, dry-run checks conflicts, and merges worktrees with squash/merge/rebase', async () => {
    // 1. Squash merge
    const wtSquash = await createWorktree(repoDir, 'squash-feat', 'main', wtRoot);
    fs.writeFileSync(path.join(wtSquash.worktreePath, 'squash.txt'), 'hello squash\n', 'utf8');
    const squashRes = await mergeWorktree(
      repoDir,
      wtSquash.worktreePath,
      wtSquash.branchName,
      'main',
      'squash',
      'feat: squash merge',
      true,
    );
    expect(squashRes.ok).toBe(true);
    expect(squashRes.commitHash).toBeTruthy();
    expect(fs.readFileSync(path.join(repoDir, 'squash.txt'), 'utf8')).toBe('hello squash\n');
    await removeWorktree(repoDir, wtSquash.worktreePath, wtSquash.branchName);

    // 2. Non-FF merge
    const wtMerge = await createWorktree(repoDir, 'merge-feat', 'main', wtRoot);
    fs.writeFileSync(path.join(wtMerge.worktreePath, 'merge.txt'), 'hello merge\n', 'utf8');
    const commitRes = await commitWorktree(wtMerge.worktreePath, 'add merge.txt');
    expect(commitRes.commitHash).toBeTruthy();
    const mergeRes = await mergeWorktree(
      repoDir,
      wtMerge.worktreePath,
      wtMerge.branchName,
      'main',
      'merge',
      'merge: feature',
      false,
    );
    expect(mergeRes.ok).toBe(true);
    expect(fs.readFileSync(path.join(repoDir, 'merge.txt'), 'utf8')).toBe('hello merge\n');
    await removeWorktree(repoDir, wtMerge.worktreePath, wtMerge.branchName);

    // 3. Rebase merge
    const wtRebase = await createWorktree(repoDir, 'rebase-feat', 'main', wtRoot);
    // Advance main so rebase has to replay on top of main
    fs.writeFileSync(path.join(repoDir, 'main-advance.txt'), 'advance\n', 'utf8');
    git(repoDir, ['add', 'main-advance.txt']);
    git(repoDir, ['commit', '-m', 'advance main']);

    fs.writeFileSync(path.join(wtRebase.worktreePath, 'rebase.txt'), 'hello rebase\n', 'utf8');
    await commitWorktree(wtRebase.worktreePath, 'add rebase.txt');
    const rebaseRes = await mergeWorktree(
      repoDir,
      wtRebase.worktreePath,
      wtRebase.branchName,
      'main',
      'rebase',
      undefined,
      false,
    );
    expect(rebaseRes.ok).toBe(true);
    expect(fs.readFileSync(path.join(repoDir, 'rebase.txt'), 'utf8')).toBe('hello rebase\n');
    await removeWorktree(repoDir, wtRebase.worktreePath, wtRebase.branchName);

    // 4. Conflict detection via dryRunMerge
    const wtConflict = await createWorktree(repoDir, 'conflict-feat', 'main', wtRoot);
    fs.writeFileSync(path.join(repoDir, 'README.md'), 'main edit\nline 2\n', 'utf8');
    git(repoDir, ['add', 'README.md']);
    git(repoDir, ['commit', '-m', 'main conflict edit']);

    fs.writeFileSync(path.join(wtConflict.worktreePath, 'README.md'), 'branch edit\nline 2\n', 'utf8');
    await commitWorktree(wtConflict.worktreePath, 'branch conflict edit');

    const preview = await dryRunMerge(repoDir, 'main', wtConflict.branchName);
    expect(preview.clean).toBe(false);
    expect(preview.conflictDetails).toContain('README.md');

    const conflictMerge = await mergeWorktree(
      repoDir,
      wtConflict.worktreePath,
      wtConflict.branchName,
      'main',
      'squash',
      'should fail',
      false,
    );
    expect(conflictMerge.ok).toBe(false);
    expect(conflictMerge.conflictDetails).toContain('README.md');
    await removeWorktree(repoDir, wtConflict.worktreePath, wtConflict.branchName);
  });

  it('lists commits and computes diff for a specific commit hash', async () => {
    fs.writeFileSync(path.join(repoDir, 'feature.ts'), 'export const answer = 42;\n', 'utf8');
    git(repoDir, ['add', 'feature.ts']);
    git(repoDir, ['commit', '-m', 'feat: add answer constant']);

    const commits = await listCommits(repoDir, 10);
    expect(commits.length).toBeGreaterThanOrEqual(2);
    expect(commits[0]?.subject).toBe('feat: add answer constant');

    const diff = await getCommitDiff(repoDir, commits[0]!.hash);
    expect(diff.files).toHaveLength(1);
    expect(diff.files[0]?.path).toBe('feature.ts');
    expect(diff.files[0]?.status).toBe('A');
    expect(diff.totalAdded).toBe(1);
    expect(diff.patch).toContain('export const answer = 42;');

    await expect(getCommitDiff(repoDir, 'not-a-hash!')).rejects.toThrow(/Invalid commit hash/);

    const tracked = await listTrackedFiles(repoDir, 50);
    expect(tracked).toContain('feature.ts');
  });
});
