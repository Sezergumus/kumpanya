import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NEW_CHAT_TITLE, type RpcMethod, type RpcParams, type RpcResult } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { DaemonStore } from '../src/db/store.js';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

/** Installs a stand-in for an agent CLI that writes its PID and never exits. */
function writeHangingCli(dir: string, pidFile: string): string {
  const script = path.join(dir, 'hang.js');
  fs.writeFileSync(
    script,
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`,
  );
  if (process.platform !== 'win32') {
    fs.chmodSync(script, 0o755);
    return script;
  }
  const shim = path.join(dir, 'hang.cmd');
  fs.writeFileSync(shim, '@ECHO off\r\n"%_prog%"  "%dp0%\\hang.js" %*\r\n');
  return shim;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition.');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('daemon server', () => {
  let rootDir: string;
  let home: string;
  let pidFile: string;
  let cliPath: string;
  let daemon: RunningDaemon | undefined;

  async function rpc<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
    const res = await fetch(`http://127.0.0.1:${daemon!.port}/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${daemon!.token}` },
      body: JSON.stringify({ id: 'test', method, params }),
    });
    const payload = (await res.json()) as { ok: boolean; result: RpcResult<M>; error?: { message: string } };
    if (!payload.ok) throw new Error(payload.error?.message);
    return payload.result;
  }

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-srv-${crypto.randomUUID()}-`));
    home = path.join(rootDir, 'home');
    pidFile = path.join(rootDir, 'pid.txt');
    cliPath = writeHangingCli(rootDir, pidFile);
  });

  afterEach(async () => {
    await daemon?.close();
    daemon = undefined;
    fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('reports active runs and stops agent processes on close', async () => {
    daemon = await startDaemon({ kumpanyaHome: home });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    expect((await rpc('health', {})).activeRuns).toBe(0);

    const task = await rpc('task.create', { projectId: null, title: 'Hang', provider: 'claude' });
    await rpc('task.run', { taskId: task.id, prompt: 'hello' });
    await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8') !== '');
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    expect(isAlive(pid)).toBe(true);
    expect((await rpc('health', {})).activeRuns).toBe(1);

    await daemon.close();
    daemon = undefined;
    await waitFor(() => !isAlive(pid));

    const store = new DaemonStore(home);
    const runs = store.listRuns(task.id);
    store.close();
    expect(runs.map((r) => r.status)).toEqual(['cancelled']);
  });

  it('rolls back an orchestration launch when a worktree cannot be created', async () => {
    const repoDir = path.join(rootDir, 'repo');
    fs.mkdirSync(repoDir);
    git(repoDir, ['init', '-b', 'main']);
    git(repoDir, ['config', 'user.name', 'Kumpanya Test']);
    git(repoDir, ['config', 'user.email', 'test@kumpanya.local']);
    git(repoDir, ['commit', '--allow-empty', '-m', 'initial commit']);
    // A nested ref makes Git refuse to create "kumpanya/plan".
    git(repoDir, ['branch', 'kumpanya/plan/nested']);

    const store = new DaemonStore(home);
    store.updateSettings({ cliOverrides: { claude: cliPath } });
    const project = store.addProject({ name: 'repo', path: repoDir, baseBranch: 'main' });
    const orch = store.createOrchestration({
      projectId: project.id,
      title: 'Plan',
      goal: 'Plan',
      plannerProvider: 'claude',
      status: 'awaiting_approval',
      subtasks: ['first', 'second'].map((title) => ({
        id: title,
        title,
        ownedPaths: [],
        prompt: title,
        provider: 'claude' as const,
        permissionMode: 'plan' as const,
        status: 'pending' as const,
      })),
    });
    store.close();

    // The real quota of this computer could hold the plan back.
    daemon = await startDaemon({ kumpanyaHome: home, readUsage: async () => [] });
    await expect(rpc('orchestration.execute', { orchestrationId: orch.id })).rejects.toThrow();
    expect(await rpc('task.list', {})).toEqual([]);
    expect((await rpc('orchestration.list', {}))[0]?.status).toBe('awaiting_approval');
    expect(git(repoDir, ['branch', '--list', 'kumpanya/plan'])).toBe('');
    expect(git(repoDir, ['worktree', 'list']).split('\n')).toHaveLength(1);

    git(repoDir, ['branch', '-D', 'kumpanya/plan/nested']);
    const [launch, duplicate] = await Promise.allSettled([
      rpc('orchestration.execute', { orchestrationId: orch.id }),
      rpc('orchestration.execute', { orchestrationId: orch.id }),
    ]);
    const outcomes = [launch, duplicate].map((r) => r?.status).sort();
    expect(outcomes).toEqual(['fulfilled', 'rejected']);
    await waitFor(() => fs.existsSync(pidFile));
    const deadline = Date.now() + 10_000;
    while ((await rpc('task.list', {})).length < 3 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const tasks = await rpc('task.list', {});
    expect(tasks.map((t) => t.title).sort()).toEqual(['Plan', 'first', 'second']);
    const linked = (await rpc('orchestration.list', {}))[0]!;
    expect(linked.status).toBe('running');
    expect(linked.subtasks.every((s) => tasks.some((t) => t.id === s.taskId))).toBe(true);
  });

  it('accepts file:// origin with a valid token and rejects wrong tokens or other origins', async () => {
    daemon = await startDaemon({ kumpanyaHome: home });
    const baseWs = `ws://127.0.0.1:${daemon.port}/ws`;

    const attemptConnect = (url: string, origin: string) =>
      new Promise<{ opened: boolean; statusCode?: number }>((resolve) => {
        const ws = new WebSocket(url, { headers: { Origin: origin } });
        let settled = false;
        const done = (result: { opened: boolean; statusCode?: number }) => {
          if (settled) return;
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve(result);
        };
        ws.once('open', () => done({ opened: true }));
        ws.once('unexpected-response', (_req, res) => {
          res.resume();
          done({ opened: false, statusCode: res.statusCode });
        });
        ws.once('error', () => done({ opened: false }));
      });

    const valid = await attemptConnect(`${baseWs}?token=${encodeURIComponent(daemon.token)}`, 'file://');
    expect(valid.opened).toBe(true);

    const wrongToken = await attemptConnect(`${baseWs}?token=wrong-token`, 'file://');
    expect(wrongToken.opened).toBe(false);
    expect(wrongToken.statusCode).toBe(401);

    const remoteOrigin = await attemptConnect(
      `${baseWs}?token=${encodeURIComponent(daemon.token)}`,
      'https://example.com',
    );
    expect(remoteOrigin.opened).toBe(false);
    expect(remoteOrigin.statusCode).toBe(403);

    const filePathOrigin = await attemptConnect(
      `${baseWs}?token=${encodeURIComponent(daemon.token)}`,
      'file:///C:/app/index.html',
    );
    expect(filePathOrigin.opened).toBe(false);
    expect(filePathOrigin.statusCode).toBe(403);
  });

  it('deletes a no-project chat task on task.discard and broadcasts task.deleted', async () => {
    daemon = await startDaemon({ kumpanyaHome: home });
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws?token=${encodeURIComponent(daemon.token)}`);
    const received: Array<{ type: string; taskId?: string }> = [];
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (data) => {
      try {
        received.push(JSON.parse(String(data)) as { type: string; taskId?: string });
      } catch {
        // ignore
      }
    });

    try {
      const chat = await rpc('task.create', {
        projectId: null,
        kind: 'chat',
        title: 'Disposable chat',
        provider: 'claude',
        useWorktree: false,
      });

      const res = await rpc('task.discard', { taskId: chat.id });
      expect(res).toEqual({ ok: true });

      const tasks = await rpc('task.list', {});
      expect(tasks.some((t) => t.id === chat.id)).toBe(false);

      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && !received.some((m) => m.type === 'task.deleted' && m.taskId === chat.id)) {
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(received.some((m) => m.type === 'task.deleted' && m.taskId === chat.id)).toBe(true);
    } finally {
      ws.close();
    }
  });

  it('asks a small model for the commands of a project once, and again after a failed start', async () => {
    const log = path.join(rootDir, 'prompts.jsonl');
    fs.writeFileSync(
      path.join(rootDir, 'hang.js'),
      `#!${process.execPath}
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  const prompt = input + process.argv.join(' ');
  require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(prompt) + '\\n');
  const failed = prompt.includes('<failed_start>');
  const result = JSON.stringify({ start: failed ? 'make dev' : 'make up', setup: 'make deps', test: 'make check', reason: 'From the Makefile.', cause: 'command' });
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result }));
});
`,
    );
    const repo = path.join(rootDir, 'repo');
    fs.mkdirSync(path.join(repo, 'spec'), { recursive: true });
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'T']);
    git(repo, ['config', 'user.email', 't@example.invalid']);
    fs.writeFileSync(path.join(repo, 'Makefile'), 'up:\n\tserve\n');
    fs.writeFileSync(path.join(repo, 'spec/order_spec.lua'), 'it()');
    fs.writeFileSync(path.join(repo, 'order.test.js'), '');
    git(repo, ['add', '.']);
    git(repo, ['commit', '-m', 'first']);

    daemon = await startDaemon({ kumpanyaHome: home });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    const project = await rpc('project.add', { path: repo });
    // The app also asks the CLI for its version.
    const prompts = () =>
      fs.readFileSync(log, 'utf8').trim().split('\n').filter((prompt) => prompt.includes('Find the commands'));

    const guess = await rpc('project.askCommands', { projectId: project.id });
    expect(guess).toMatchObject({ command: 'make up', setup: 'make deps', test: 'make check', by: expect.stringMatching(/^Claude Code, .*haiku/i) });
    expect(await rpc('project.suggestChecks', { projectId: project.id })).toMatchObject({ test: 'make check' });
    expect(prompts()).toHaveLength(1);

    const task = await rpc('task.create', { projectId: project.id, title: 'T', provider: 'claude', useWorktree: false });
    const failure = { taskId: task.id, command: 'make up', setup: '', output: 'port 80 is taken, API_KEY=abc123' };
    const fix = await rpc('project.askCommands', { projectId: project.id, failure });
    expect(fix.command).toBe('make dev');
    expect(prompts()[1]).toContain('port 80 is taken');
    expect(prompts()[1]).not.toContain('abc123');

    await rpc('settings.update', { aiCommands: false });
    await expect(rpc('project.askCommands', { projectId: project.id })).rejects.toThrow('off');
    expect(await rpc('project.suggestChecks', { projectId: project.id })).toMatchObject({ test: '' });
  }, 30_000);

  it('names a new chat after its topic and keeps a title the user typed', async () => {
    const release = path.join(rootDir, 'release.txt');
    // Title requests name a small model and wait for the release file. Other runs end at once.
    fs.writeFileSync(
      path.join(rootDir, 'hang.js'),
      `#!${process.execPath}
const fs = require('node:fs');
const done = (result) => console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result }));
if (!process.argv.some((arg) => arg.includes('haiku'))) done('Hello');
else {
  const timer = setInterval(() => {
    if (!fs.existsSync(${JSON.stringify(release)})) return;
    clearInterval(timer);
    done('"Login page colours."');
  }, 20);
}
`,
    );
    daemon = await startDaemon({ kumpanyaHome: home });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    const newChat = () =>
      rpc('task.create', { projectId: null, kind: 'chat', title: NEW_CHAT_TITLE, provider: 'claude' });
    const titleOf = async (id: string) => (await rpc('task.list', {})).find((t) => t.id === id)?.title;

    const [named, renamed] = [await newChat(), await newChat()];
    for (const chat of [named, renamed]) {
      await rpc('task.run', { taskId: chat.id, prompt: 'Which colours fit a login page?' });
      expect(await titleOf(chat.id)).toBe('Which colours fit a login page?');
    }
    await rpc('task.rename', { taskId: renamed.id, title: 'Mine' });
    fs.writeFileSync(release, '');

    const deadline = Date.now() + 15_000;
    while ((await titleOf(named.id)) !== 'Login page colours' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(await titleOf(named.id)).toBe('Login page colours');
    await new Promise((r) => setTimeout(r, 500));
    expect(await titleOf(renamed.id)).toBe('Mine');

    await rpc('settings.update', { autoTitles: false });
    const plain = await newChat();
    await rpc('task.run', { taskId: plain.id, prompt: 'Plain title' });
    await new Promise((r) => setTimeout(r, 1000));
    expect(await titleOf(plain.id)).toBe('Plain title');
  }, 30_000);

  it('archives tasks, finds them by message text and brings them back when they run', async () => {
    daemon = await startDaemon({ kumpanyaHome: home });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    const task = await rpc('task.create', { projectId: null, title: 'Colours', provider: 'claude' });
    await rpc('task.run', { taskId: task.id, prompt: 'Pick a shade of\nTEAL for the header' });
    await expect(rpc('task.archive', { taskIds: [task.id], archived: true })).rejects.toThrow();
    await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8') !== '');
    await rpc('task.cancel', { taskId: task.id });
    await waitFor(() => !isAlive(Number(fs.readFileSync(pidFile, 'utf8'))));
    while ((await rpc('health', {})).activeRuns > 0) await new Promise((r) => setTimeout(r, 25));

    await rpc('task.archive', { taskIds: [task.id], archived: true });
    expect((await rpc('task.list', {}))[0]?.archived).toBe(true);
    const found = await rpc('message.search', { query: 'of teal' });
    expect(found.map((m) => m.taskId)).toEqual([task.id]);
    expect(await rpc('message.search', { query: 'magenta' })).toEqual([]);

    await rpc('task.run', { taskId: task.id, prompt: 'again' });
    expect((await rpc('task.list', {}))[0]?.archived).toBeUndefined();
  });

  it('copies attached files that live outside the working directory', async () => {
    daemon = await startDaemon({ kumpanyaHome: home });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    const outside = path.join(rootDir, 'private', 'notes.txt');
    fs.mkdirSync(path.dirname(outside));
    fs.writeFileSync(outside, 'hello');
    const pasted = await rpc('attachment.save', {
      name: '../../evil:name.png',
      dataBase64: Buffer.from('png').toString('base64'),
    });
    expect(path.relative(path.join(home, 'attachments'), pasted.path).startsWith('..')).toBe(false);

    const task = await rpc('task.create', { projectId: null, title: 'Files', provider: 'claude' });
    const run = await rpc('task.run', {
      taskId: task.id,
      prompt: 'Read these',
      attachments: [outside, pasted.path],
    });
    expect(run.prompt).toContain('Attached files:');
    expect(run.prompt).toContain('evil_name.png');
    expect(run.prompt).not.toContain(outside);
    const copied = /- (.*notes\.txt)/.exec(run.prompt)![1]!;
    expect(fs.readFileSync(copied, 'utf8')).toBe('hello');
  });

  it('commits and pushes a task branch', async () => {
    const repoDir = path.join(rootDir, 'repo');
    const remoteDir = path.join(rootDir, 'remote.git');
    fs.mkdirSync(repoDir);
    git(rootDir, ['init', '--bare', remoteDir]);
    git(repoDir, ['init', '-b', 'main']);
    git(repoDir, ['config', 'user.name', 'Kumpanya Test']);
    git(repoDir, ['config', 'user.email', 'test@kumpanya.local']);
    git(repoDir, ['commit', '--allow-empty', '-m', 'initial commit']);

    daemon = await startDaemon({ kumpanyaHome: home });
    const project = await rpc('project.add', { path: repoDir });
    const task = await rpc('task.create', { projectId: project.id, title: 'Add file', provider: 'claude' });
    await expect(rpc('task.push', { taskId: task.id, title: 'Add file' })).rejects.toThrow('origin');

    git(repoDir, ['remote', 'add', 'origin', remoteDir]);
    await expect(rpc('task.push', { taskId: task.id, title: 'Add file' })).rejects.toThrow('no commits');
    fs.writeFileSync(path.join(task.worktreePath, 'a.txt'), 'a');
    expect(await rpc('task.push', { taskId: task.id, title: 'Add file' })).toEqual({ pushed: true });
    expect(git(remoteDir, ['log', '-1', '--format=%s', task.branchName])).toBe('Add file');
    expect(await rpc('task.branchInfo', { taskId: task.id })).toEqual({
      ahead: 1,
      hasRemote: true,
      isGithub: false,
      unpushed: 0,
    });
  });

  it('starts a bot whose scheduled time passed while the app was closed', async () => {
    daemon = await startDaemon({ kumpanyaHome: home });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    const bot = await rpc('bot.create', {
      name: 'Nightly',
      instructions: '',
      provider: 'claude',
      schedule: { enabled: true, days: [0, 1, 2, 3, 4, 5, 6], time: '00:00', prompt: 'Check mail', catchUp: true },
    });
    expect(bot.schedule?.time).toBe('00:00');
    await daemon.close();

    const store = new DaemonStore(home);
    expect(store.listRuns(bot.taskId)).toEqual([]);
    store.markScheduleHandled(bot.id, new Date(Date.now() - 3 * 24 * 3600_000));
    store.close();

    daemon = await startDaemon({ kumpanyaHome: home });
    const runs = await rpc('run.list', { taskId: bot.taskId });
    expect(runs.map((r) => r.prompt)).toEqual(['Check mail']);
  });

  it('gives the browser to agents that may edit, without exposing its token', async () => {
    const argsFile = path.join(rootDir, 'args.json');
    fs.writeFileSync(
      path.join(rootDir, 'hang.js'),
      `const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(argsFile)} + '.tmp', JSON.stringify({ args: process.argv.slice(2), token: process.env.KUMPANYA_BROWSER_TOKEN }));
fs.renameSync(${JSON.stringify(argsFile)} + '.tmp', ${JSON.stringify(argsFile)});`,
    );
    daemon = await startDaemon({
      kumpanyaHome: home,
      browser: { url: 'http://127.0.0.1:1/mcp', token: 'browser-secret' },
    });
    await rpc('settings.update', { cliOverrides: { claude: cliPath } });
    const start = async (permissionMode: 'plan' | 'auto') => {
      fs.rmSync(argsFile, { force: true });
      const task = await rpc('task.create', { projectId: null, title: 'Web', provider: 'claude' });
      await rpc('task.run', { taskId: task.id, prompt: 'go', permissionMode });
      await waitFor(() => fs.existsSync(argsFile));
      return { task, ...(JSON.parse(fs.readFileSync(argsFile, 'utf8')) as { args: string[]; token?: string }) };
    };

    const editing = await start('auto');
    expect(editing.args.join(' ')).toContain(`/mcp/${editing.task.id}`);
    expect(editing.args.join(' ')).not.toContain('browser-secret');
    expect(editing.token).toBe('browser-secret');

    const planning = await start('plan');
    expect(planning.args).not.toContain('--mcp-config');
    expect(planning.token).toBeUndefined();
  });
});
