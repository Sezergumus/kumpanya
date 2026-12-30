import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RpcMethod, RpcParams, RpcResult } from '@pergel/protocol';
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
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `pergel-srv-${crypto.randomUUID()}-`));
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
    daemon = await startDaemon({ pergelHome: home });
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
    git(repoDir, ['config', 'user.name', 'Pergel Test']);
    git(repoDir, ['config', 'user.email', 'test@pergel.local']);
    git(repoDir, ['commit', '--allow-empty', '-m', 'initial commit']);
    // A nested ref makes Git refuse to create "pergel/second".
    git(repoDir, ['branch', 'pergel/second/nested']);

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

    daemon = await startDaemon({ pergelHome: home });
    await expect(rpc('orchestration.execute', { orchestrationId: orch.id })).rejects.toThrow();
    expect(await rpc('task.list', {})).toEqual([]);
    expect((await rpc('orchestration.list', {}))[0]?.status).toBe('awaiting_approval');
    expect(git(repoDir, ['branch', '--list', 'pergel/first'])).toBe('');
    expect(git(repoDir, ['worktree', 'list']).split('\n')).toHaveLength(1);

    git(repoDir, ['branch', '-D', 'pergel/second/nested']);
    const [launch, duplicate] = await Promise.allSettled([
      rpc('orchestration.execute', { orchestrationId: orch.id }),
      rpc('orchestration.execute', { orchestrationId: orch.id }),
    ]);
    const outcomes = [launch, duplicate].map((r) => r?.status).sort();
    expect(outcomes).toEqual(['fulfilled', 'rejected']);
    const tasks = await rpc('task.list', {});
    expect(tasks.map((t) => t.title).sort()).toEqual(['first', 'second']);
    const linked = (await rpc('orchestration.list', {}))[0]!;
    expect(linked.status).toBe('running');
    expect(linked.subtasks.every((s) => tasks.some((t) => t.id === s.taskId))).toBe(true);
  });

  it('accepts file:// origin with a valid token and rejects wrong tokens or other origins', async () => {
    daemon = await startDaemon({ pergelHome: home });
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
    daemon = await startDaemon({ pergelHome: home });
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
});
