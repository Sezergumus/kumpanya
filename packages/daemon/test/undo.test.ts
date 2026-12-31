import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RpcMethod, RpcParams, RpcResult } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';

/** Runs the last line of its prompt as code, in the folder of the task. */
const AGENT = `
const fs = require('node:fs'), path = require('node:path');
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', () => {
  const say = (o) => console.log(JSON.stringify(o));
  say({ type: 'system', subtype: 'init', session_id: 'session-1' });
  const resumed = process.argv.includes('--resume');
  fs.appendFileSync(path.join(__dirname, 'heard.txt'), JSON.stringify({ input, resumed }) + '\\n');
  eval(input.trim().split('\\n').pop());
  say({ type: 'result', subtype: 'success', result: 'ok' });
  setTimeout(() => process.exit(0), 50);
});`;

describe('taking back messages', () => {
  let rootDir: string;
  let repo: string;
  let daemon: RunningDaemon;
  const file = (name: string) => path.join(rootDir, name);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, windowsHide: true }).toString().trim();

  async function rpc<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
    const res = await fetch(`http://127.0.0.1:${daemon.port}/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${daemon.token}` },
      body: JSON.stringify({ id: 'test', method, params }),
    });
    const payload = (await res.json()) as { result: RpcResult<M>; error?: { message: string } };
    if (payload.error) throw new Error(payload.error.message);
    return payload.result;
  }
  const idle = async () => {
    const deadline = Date.now() + 12_000;
    for (;;) {
      const busy = (await rpc('task.list', {})).some((t) => t.status === 'running');
      if (!busy) return;
      if (Date.now() > deadline) throw new Error('Timed out.');
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  const run = async (taskId: string, prompt: string) => {
    const { id } = await rpc('task.run', { taskId, prompt, permissionMode: 'turbo' });
    await idle();
    return id;
  };
  const newTask = async (useWorktree: boolean) => {
    const project = await rpc('project.add', { path: repo });
    return rpc('task.create', {
      projectId: project.id,
      kind: 'workspace',
      title: 'Undo',
      provider: 'claude',
      useWorktree,
      baseBranch: 'main',
    });
  };
  const lastHeard = () =>
    JSON.parse(fs.readFileSync(file('heard.txt'), 'utf8').trim().split('\n').pop()!) as {
      input: string;
      resumed: boolean;
    };

  beforeEach(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-undo-${crypto.randomUUID()}-`));
    repo = file('repo');
    fs.mkdirSync(repo);
    git('init', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'core.autocrlf', 'false');
    fs.writeFileSync(path.join(repo, 'page.txt'), 'x\n');
    fs.writeFileSync(path.join(repo, 'old.txt'), 'old\n');
    fs.writeFileSync(path.join(repo, 'mine.txt'), 'mine\n');
    git('add', '.');
    git('commit', '-m', 'first');
    fs.writeFileSync(file('agent.js'), `#!${process.execPath}\n${AGENT}`);
    let cli = file('agent.js');
    if (process.platform === 'win32') {
      cli = file('agent.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\agent.js" %*\r\n');
    } else fs.chmodSync(cli, 0o755);
    daemon = await startDaemon({ kumpanyaHome: file('home') });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false, aiCommands: false });
  });

  afterEach(async () => {
    await daemon.close();
    fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('takes back one message, tells the bot and brings the work back', async () => {
    const task = await newTask(true);
    const at = (name: string) => path.join(task.worktreePath, name);
    await run(task.id, "First\nfs.writeFileSync('page.txt', 'y\\n')");
    const second = await run(
      task.id,
      "Second\nfs.writeFileSync('page.txt', 'z\\n'); fs.rmSync('old.txt'); fs.mkdirSync('a/b', { recursive: true }); fs.writeFileSync('a/b/new [1].txt', 'new')",
    );
    fs.writeFileSync(at('mine.txt'), 'edited by hand\n');

    const preview = await rpc('task.undoPreview', { taskId: task.id, runId: second });
    expect(preview.files.sort()).toEqual(['a/b/new [1].txt', 'old.txt', 'page.txt']);
    expect(preview.editedLater).toEqual([]);

    await rpc('task.undo', { taskId: task.id, runId: second });
    expect(fs.readFileSync(at('page.txt'), 'utf8')).toBe('y\n');
    expect(fs.readFileSync(at('old.txt'), 'utf8')).toBe('old\n');
    expect(fs.existsSync(at('a'))).toBe(false);
    expect(fs.readFileSync(at('mine.txt'), 'utf8')).toBe('edited by hand\n');
    expect((await rpc('run.list', { taskId: task.id })).map((r) => Boolean(r.undone))).toEqual([
      false,
      true,
    ]);

    await rpc('task.redo', { taskId: task.id });
    expect(fs.readFileSync(at('page.txt'), 'utf8')).toBe('z\n');
    expect(fs.existsSync(at('old.txt'))).toBe(false);
    expect(fs.readFileSync(at('a/b/new [1].txt'), 'utf8')).toBe('new');

    await rpc('task.undo', { taskId: task.id, runId: second });
    await run(task.id, 'Third\n0');
    expect(lastHeard().resumed).toBe(true);
    expect(lastHeard().input).toContain('took back everything you did from this message on');
    expect(lastHeard().input).toContain('Second');
    expect(lastHeard().input).not.toContain('First');
    await expect(rpc('task.redo', { taskId: task.id })).rejects.toThrow('nothing to put back');
    await run(task.id, 'Fourth\n0');
    expect(lastHeard().input).not.toContain('took back');
  });

  it('starts anew after the first message was taken back, in the repository itself', async () => {
    const task = await newTask(false);
    const at = (name: string) => path.join(repo, name);
    fs.writeFileSync(at('mine.txt'), 'staged\n');
    git('add', 'mine.txt');
    const first = await run(task.id, "First\nfs.writeFileSync('page.txt', 'y\\n')");
    fs.writeFileSync(at('page.txt'), 'y and mine\n');
    expect(await rpc('task.undoPreview', { taskId: task.id, runId: first })).toEqual({
      files: ['page.txt'],
      editedLater: ['page.txt'],
    });

    await rpc('task.undo', { taskId: task.id, runId: first });
    expect(fs.readFileSync(at('page.txt'), 'utf8')).toBe('x\n');
    expect(git('diff', '--cached', '--name-only')).toBe('mine.txt');
    expect(git('log', '--all', '--format=%s')).toBe('first');

    fs.writeFileSync(at('page.txt'), 'something else\n');
    await expect(rpc('task.redo', { taskId: task.id })).rejects.toThrow('page.txt');
    const [project] = await rpc('project.list', {});
    await rpc('project.setGrowTests', { projectId: project!.id, grow: false });
    await run(task.id, 'Again\n0');
    expect(lastHeard()).toEqual({ input: 'Again\n0', resumed: false });
  });

  it('counts only its own files in a shared folder and is done after a commit', async () => {
    fs.writeFileSync(path.join(repo, 'mine.txt'), 'by hand\n');
    const [one, two] = [await newTask(false), await newTask(false)];
    await run(one.id, "One\nfs.writeFileSync('page.txt', 'y\\n')");
    await run(two.id, 'Two\n0');
    const counts = async () =>
      (await rpc('task.list', {}))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((t) => [t.changedFilesCount, t.status]);
    expect(await counts()).toEqual([
      [1, 'waiting'],
      [0, 'waiting'],
    ]);
    await rpc('task.commit', { taskId: one.id, message: 'Change the page' });
    expect((await counts())[0]).toEqual([0, 'idle']);
  });

  it('refuses while a bot works in the folder', async () => {
    const task = await newTask(false);
    const other = await newTask(false);
    const first = await run(task.id, "First\nfs.writeFileSync('page.txt', 'y\\n')");
    await rpc('task.run', {
      taskId: other.id,
      prompt: 'Busy\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)',
    });
    await expect(rpc('task.undo', { taskId: task.id, runId: first })).rejects.toThrow('Stop it first');
    await idle();
  });

  it('can be stopped while the folder is being saved', async () => {
    const task = await newTask(true);
    await rpc('task.run', { taskId: task.id, prompt: "Stop\nfs.writeFileSync('page.txt', 'y\\n')" });
    await rpc('task.cancel', { taskId: task.id });
    await idle();
    expect((await rpc('run.list', { taskId: task.id }))[0]?.status).toBe('cancelled');
    expect(fs.readFileSync(path.join(task.worktreePath, 'page.txt'), 'utf8')).toBe('x\n');
  });
});
