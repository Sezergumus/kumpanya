import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RpcMethod, RpcParams, RpcResult } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractFileMentions, listFiles, readFileIn } from '../src/files.js';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';

const AGENT = `
const fs = require('node:fs'), path = require('node:path');
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', () => {
  fs.appendFileSync(path.join(__dirname, 'heard.txt'), input);
  fs.mkdirSync('docs', { recursive: true });
  for (const f of ['alt-designs.html', 'docs/plan.md', 'code.ts', 'README.md']) fs.writeFileSync(f, String(Date.now()));
  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok' }));
});`;

describe('files of a task', () => {
  let dir: string;
  let repo: string;
  let daemon: RunningDaemon | undefined;
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), text);
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, windowsHide: true });
  async function rpc<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
    const res = await fetch(`http://127.0.0.1:${daemon!.port}/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${daemon!.token}` },
      body: JSON.stringify({ id: 'test', method, params }),
    });
    const payload = (await res.json()) as { result: RpcResult<M>; error?: { message: string } };
    if (payload.error) throw new Error(payload.error.message);
    return payload.result;
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-files-'));
    repo = path.join(dir, 'repo');
    fs.mkdirSync(repo);
    git('init', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    write('README.md', 'hello');
    write('old.txt', 'x');
    write('.gitignore', 'secret/\n');
    git('add', '.');
    git('commit', '-m', 'first');
  });

  afterEach(async () => {
    await daemon?.close();
    daemon = undefined;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('lists what is there now, without ignored and deleted files', async () => {
    fs.rmSync(path.join(repo, 'old.txt'));
    write('secret/key.txt', 'k');
    write('şema/taslak 1.md', 'n');
    expect((await listFiles(repo)).sort()).toEqual(['.gitignore', 'README.md', 'şema/taslak 1.md']);
    fs.rmSync(path.join(repo, '.git'), { recursive: true, force: true });
    expect((await listFiles(repo)).sort()).toEqual(['README.md', 'secret/key.txt', 'şema/taslak 1.md']);
  });

  it('reads files only from the given folders', async () => {
    fs.writeFileSync(path.join(dir, 'outside.txt'), 'no');
    fs.writeFileSync(path.join(repo, 'data.bin'), Buffer.from([1, 0, 2]));
    const found = await readFileIn([path.join(dir, 'gone'), repo], 'README.md');
    expect(found).toMatchObject({ kind: 'text', text: 'hello', root: repo, truncated: false });
    expect(await readFileIn([repo], 'README.md', found!.version)).toBeNull();
    expect(await readFileIn([repo], 'data.bin')).toMatchObject({ kind: 'binary' });
    await expect(readFileIn([repo], '../outside.txt')).rejects.toThrow('does not exist');
    await expect(readFileIn([repo], path.join(dir, 'outside.txt'))).rejects.toThrow('does not exist');
  });

  it('finds the files a message points to', () => {
    write('docs/my plan.md', 'p');
    expect(
      extractFileMentions('See @README.md, @"docs/my plan.md" and @../outside.txt @nobody mail@old.txt', repo),
    ).toEqual(['README.md', 'docs/my plan.md']);
  });

  it('keeps new documents of a run as artifacts and tells the CLI about referenced files', async () => {
    fs.writeFileSync(path.join(dir, 'agent.js'), `#!${process.execPath}\n${AGENT}`);
    let cli = path.join(dir, 'agent.js');
    if (process.platform === 'win32') {
      cli = path.join(dir, 'agent.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\agent.js" %*\r\n');
    } else fs.chmodSync(cli, 0o755);
    daemon = await startDaemon({ kumpanyaHome: path.join(dir, 'home') });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false, aiCommands: false });
    const project = await rpc('project.add', { path: repo });
    const task = await rpc('task.create', {
      projectId: project.id,
      title: 'Designs',
      provider: 'claude',
      useWorktree: false,
    });
    const run = async (prompt: string) => {
      const { id } = await rpc('task.run', { taskId: task.id, prompt });
      const isRunning = async () =>
        (await rpc('task.list', {})).find((t) => t.id === task.id)?.status === 'running';
      for (let i = 0; i < 200 && (await isRunning()); i++) await new Promise((r) => setTimeout(r, 40));
      return { id, artifacts: (await rpc('task.list', {})).find((t) => t.id === task.id)?.artifacts };
    };
    const first = await run('Look at @README.md');
    expect(first.artifacts?.map((a) => a.path).sort()).toEqual(['alt-designs.html', 'docs/plan.md']);
    expect(first.artifacts?.[0]?.runId).toBe(first.id);
    expect((await run('Again')).artifacts).toEqual(first.artifacts);
    expect(fs.readFileSync(path.join(dir, 'heard.txt'), 'utf8')).toContain('- README.md\n</referenced-files>');
    expect((await rpc('file.list', { projectId: project.id })).files).toContain('code.ts');
    expect(await rpc('file.read', { taskId: task.id, path: 'docs/plan.md' })).toMatchObject({ kind: 'text' });
  });
});
