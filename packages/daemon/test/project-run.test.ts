import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Task } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareRun, suggestChecks, suggestRun } from '../src/git/project-run.js';

let root: string;
let repo: string;
let worktree: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, windowsHide: true });
const write = (file: string, text: string) => fs.writeFileSync(path.join(repo, file), text);

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-run-')));
  repo = path.join(root, 'repo');
  worktree = path.join(root, 'wt');
  fs.mkdirSync(repo);
  git('init', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.invalid');
  write('.gitignore', '.env\nnode_modules\n');
  write('package.json', JSON.stringify({ scripts: { dev: 'vite' } }));
  git('add', '.');
  git('commit', '-m', 'first');
  write('.env', 'A=1');
  git('worktree', 'add', worktree, '-b', 'work');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const task = (useWorktree: boolean) =>
  ({ worktreePath: useWorktree ? worktree : repo, useWorktree }) as Task;

describe('suggestRun', () => {
  it('reads the package manager, the script and the ignored env files', async () => {
    fs.mkdirSync(path.join(repo, 'node_modules'));
    write('node_modules/.env', 'no');
    expect(await suggestRun(repo)).toEqual({
      command: 'npm run dev -- --port {port}',
      setup: 'npm install',
      copy: ['.env'],
    });
    write('pnpm-lock.yaml', '');
    write('package.json', JSON.stringify({ scripts: { start: 'next dev' } }));
    expect(await suggestRun(repo)).toMatchObject({ command: 'pnpm run start', setup: 'pnpm install' });
  });

  it('leaves the command empty when nothing is known', async () => {
    fs.rmSync(path.join(repo, 'package.json'));
    expect(await suggestRun(repo)).toMatchObject({ command: '', setup: '' });
  });
});

describe('suggestChecks', () => {
  const guess = async () => (await suggestChecks(repo)).test;

  it('finds the test script, also under another name', async () => {
    expect(await suggestChecks(repo)).toEqual({ test: '', setup: 'npm install' });
    write('package.json', JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }));
    expect(await guess()).toBe('');
    write('package.json', JSON.stringify({ scripts: { 'test:unit': 'vitest run', 'test:e2e': 'playwright test' } }));
    expect(await guess()).toBe('npm run test:unit');
  });

  it('knows other tools, but only once there is a test', async () => {
    fs.rmSync(path.join(repo, 'package.json'));
    write('go.mod', 'module x');
    expect(await guess()).toBe('');
    write('x_test.go', 'package x\nfunc TestX(t *testing.T) {}');
    expect(await guess()).toBe('go test ./...');
    fs.rmSync(path.join(repo, 'go.mod'));
    write('test_x.py', 'import unittest\nclass X(unittest.TestCase):\n  def test_x(self): pass');
    expect(await guess()).toBe('python -m unittest');
    write('requirements-dev.txt', 'pytest');
    expect(await guess()).toBe('python -m pytest');
    fs.rmSync(path.join(repo, 'test_x.py'));
    write('App.sln', '');
    expect(await guess()).toBe('');
    write('App.Tests.csproj', '<PackageReference Include="Microsoft.NET.Test.Sdk" />');
    expect(await guess()).toBe('dotnet test');
    fs.rmSync(path.join(repo, 'App.Tests.csproj'));
    write('Makefile', 'build:\n\tcc\ntest: build\n\t./run');
    expect(await guess()).toBe('make test');
  });
});

describe('prepareRun', () => {
  const run = { command: 'go', setup: 'install', copy: ['.env'] };

  it('sets a worktree up once, and again when its packages change', async () => {
    const first = await prepareRun(task(true), repo, run);
    expect(fs.readFileSync(path.join(worktree, '.env'), 'utf8')).toBe('A=1');
    expect(first).toMatchObject({ folder: worktree, command: 'go', setup: 'install' });
    fs.writeFileSync(first.marker!, '');
    expect(await prepareRun(task(true), repo, run)).toEqual({ folder: worktree, command: 'go' });
    fs.writeFileSync(path.join(worktree, 'package.json'), '{}');
    expect((await prepareRun(task(true), repo, run)).setup).toBe('install');
  });

  it('leaves the project itself alone', async () => {
    expect(await prepareRun(task(false), repo, run)).toEqual({ folder: repo, command: 'go' });
  });

  it('refuses files that would be committed or lie outside', async () => {
    write('secret.txt', 'x');
    await expect(prepareRun(task(true), repo, { ...run, copy: ['secret.txt'] })).rejects.toThrow('.gitignore');
    await expect(prepareRun(task(true), repo, { ...run, copy: ['../x'] })).rejects.toThrow('outside');
    expect(fs.existsSync(path.join(worktree, 'secret.txt'))).toBe(false);
  });
});
