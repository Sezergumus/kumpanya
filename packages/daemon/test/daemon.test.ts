import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RpcMethod, RpcParams, RpcResult } from '@pergel/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
});
