import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { moveOldHome } from '../src/db/move-old-home.js';
import { DaemonStore } from '../src/db/store.js';

let root: string;
beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-move-')));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

it('moves the old data folder and keeps its worktrees working', () => {
  const repo = path.join(root, 'repo');
  const oldHome = path.join(root, '.old');
  const home = path.join(root, '.new');
  fs.mkdirSync(repo);
  git(repo, 'init', '-b', 'main');
  git(repo, '-c', 'user.name=T', '-c', 'user.email=t@t.t', 'commit', '--allow-empty', '-m', 'first');
  const oldTree = path.join(oldHome, 'wt', 'abc', 'fix');
  git(repo, 'worktree', 'add', '-b', 'fix', oldTree);

  let store = new DaemonStore(oldHome);
  const input = { projectId: null, title: 'Fix', provider: 'claude' as const, branchName: '', baseBranch: '', useWorktree: true };
  const inside = store.createTask({ ...input, worktreePath: oldTree });
  const outside = store.createTask({ ...input, worktreePath: repo });
  store.close();

  moveOldHome(oldHome, home);
  moveOldHome(oldHome, home);

  const tree = path.join(home, 'wt', 'abc', 'fix');
  expect(fs.existsSync(oldHome)).toBe(false);
  store = new DaemonStore(home);
  expect(store.getTask(inside.id)?.worktreePath).toBe(tree);
  expect(store.getTask(outside.id)?.worktreePath).toBe(repo);
  store.close();
  expect(git(tree, 'status', '--porcelain')).toBe('');
  git(repo, 'worktree', 'prune');
  expect(git(repo, 'worktree', 'list')).toContain('[fix]');
});

it('never touches the old folder when the new one exists', () => {
  const oldHome = path.join(root, '.old');
  const home = path.join(root, '.new');
  fs.mkdirSync(oldHome);
  fs.mkdirSync(home);
  moveOldHome(oldHome, home);
  expect(fs.existsSync(oldHome)).toBe(true);
});
