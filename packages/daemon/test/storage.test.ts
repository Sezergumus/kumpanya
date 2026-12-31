import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { StoredWorktree } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DaemonStore } from '../src/db/store.js';
import { createWorktree } from '../src/git/worktree.js';
import { Storage } from '../src/server/storage.js';

describe('storage', () => {
  let dir: string;
  let repo: string;
  let store: DaemonStore;
  let projectId: string;
  let busy: Set<string>;
  let held: Set<string>;
  let removed: string[];
  let storage: Storage;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const newTask = async (title: string) => {
    const wt = await createWorktree(repo, title, 'main', undefined, store.kumpanyaHome);
    return store.createTask({ projectId, title, provider: 'claude', useWorktree: true, ...wt });
  };
  const read = async (name: string): Promise<StoredWorktree> =>
    (await storage.read()).worktrees.find((w) => w.name === name)!;

  beforeEach(() => {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-sto-${crypto.randomUUID()}-`)));
    repo = path.join(dir, 'repo');
    fs.mkdirSync(repo);
    git(repo, 'init', '-b', 'main');
    git(repo, 'config', 'user.name', 'Test');
    git(repo, 'config', 'user.email', 'test@example.invalid');
    write(path.join(repo, '.gitignore'), 'node_modules/\n');
    write(path.join(repo, 'a.txt'), 'a\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-m', 'first');
    store = new DaemonStore(path.join(dir, 'home'));
    projectId = store.addProject({ name: 'repo', path: repo, baseBranch: 'main' }).id;
    busy = new Set();
    held = new Set();
    removed = [];
    storage = new Storage({
      store,
      isTaskBusy: (id) => busy.has(id),
      isHeldByPlan: (id) => held.has(id),
      isAnyPlanRunning: () => false,
      onRemoved: (id) => removed.push(id),
    });
  });

  afterEach(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('tells packages, code and work that would be lost apart', async () => {
    const task = await newTask('One');
    write(path.join(task.worktreePath, 'node_modules/x/index.js'), 'x'.repeat(5000));
    write(path.join(task.worktreePath, 'b.txt'), 'b');
    git(task.worktreePath, 'add', 'b.txt');
    git(task.worktreePath, 'commit', '-m', 'work');
    write(path.join(task.worktreePath, 'c.txt'), 'c');
    const one = await read('One');
    expect(one).toMatchObject({ files: 1, commits: 1, unknown: false, projectName: 'repo', held: null });
    expect(one.packages).toBe(5000);
    expect(one.code).toBeLessThan(5000);

    // The same commit on another branch is safe.
    git(repo, 'branch', 'kept', task.branchName);
    expect((await read('One')).commits).toBe(0);
  });

  it('removes packages and keeps code, also packages that belong to the project', async () => {
    const task = await newTask('One');
    const at = (name: string) => path.join(task.worktreePath, name);
    write(at('node_modules/x/index.js'), 'x');
    write(at('app/node_modules/y/index.js'), 'y');
    write(at('own/.gitignore'), '!node_modules/\n');
    write(at('own/node_modules/z.js'), 'z');
    write(at('b.txt'), 'b');
    const marker = path.join(git(task.worktreePath, 'rev-parse', '--absolute-git-dir'), 'kumpanya-setup-1');
    write(marker, '');
    expect(await storage.removePackages([task.worktreePath])).toEqual([]);
    expect(['node_modules', 'app/node_modules'].map((n) => fs.existsSync(at(n)))).toEqual([false, false]);
    expect(['own/node_modules/z.js', 'b.txt', 'a.txt'].map((n) => fs.existsSync(at(n)))).toEqual([true, true, true]);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('refuses folders in use, in a plan, with newer work or from elsewhere', async () => {
    const [one, two, three] = [await newTask('One'), await newTask('Two'), await newTask('Three')];
    busy.add(one.id);
    held.add(two.id);
    const seen = (await storage.read()).worktrees;
    write(path.join(three.worktreePath, 'new.txt'), 'written after the list was read');
    const foreign = { path: repo, files: 0, commits: 0, unknown: false };
    const failed = await storage.removeWorktrees([...seen, foreign]);
    expect(failed).toHaveLength(4);
    expect([one, two, three].every((t) => fs.existsSync(t.worktreePath))).toBe(true);
    expect(fs.existsSync(path.join(repo, 'a.txt'))).toBe(true);
    expect(await storage.removePackages([one.worktreePath, repo])).toHaveLength(2);
    expect(removed).toEqual([]);
  });

  it('removes a folder with its branch, also after its project was removed', async () => {
    const [one, two] = [await newTask('One'), await newTask('Two')];
    write(path.join(one.worktreePath, 'new.txt'), 'the user agreed to lose this');
    const known = await read('One');
    expect(await storage.removeWorktrees([known])).toEqual([]);
    expect(removed).toEqual([one.id]);

    store.removeProject(projectId);
    const left = (await storage.read()).worktrees.find((w) => w.path === path.resolve(two.worktreePath))!;
    expect(left).toMatchObject({ taskId: null, projectName: null, files: 0, commits: 0 });
    expect(await storage.removeWorktrees([left])).toEqual([]);
    expect([one, two].some((t) => fs.existsSync(t.worktreePath))).toBe(false);
    expect(git(repo, 'branch', '--format=%(refname:short)')).toBe('main');
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1);
    expect(fs.readdirSync(path.join(store.kumpanyaHome, 'wt')).some((n) => n.startsWith('.'))).toBe(false);
  });
});
