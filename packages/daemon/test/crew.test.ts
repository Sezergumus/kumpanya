import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RpcMethod, RpcParams, RpcResult } from '@kumpanya/protocol';
import { getFinalText } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_CREW_MESSAGES } from '../src/server/crew.js';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';

/** An agent that asks teammates over MCP when its message says so, and reports what it heard. */
const AGENT = `
const args = process.argv.slice(2);
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', async () => {
  const say = (o) => console.log(JSON.stringify(o));
  const config = args[args.indexOf('--mcp-config') + 1];
  const call = async (name, args) => {
    const { url } = JSON.parse(config).mcpServers.kumpanya_crew;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.KUMPANYA_CREW_TOKEN },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    return (await res.json()).result.content[0].text;
  };
  say({ type: 'system', subtype: 'init', session_id: 'session-' + process.pid });
  let text = 'plain ' + args[args.indexOf('--permission-mode') + 1];
  const message = input.split('Message from').pop();
  if (message.includes('HANG') && !message.includes('ASK')) return setInterval(() => {}, 1000);
  if (message.includes('SLOW') && !message.includes('ASK')) await new Promise((r) => setTimeout(r, 1500));
  if (message.includes('ASK')) {
    const [, name, rest] = /ASK (\\w+) (.*)/.exec(message);
    text = await call('ask_teammate', { name, message: rest });
    const id = /with id (\\S+) to/.exec(text)?.[1];
    if (id) text = 'waited, ' + (await call('wait_for_teammate', { id }));
  }
  if (message.includes('MANY')) {
    for (let i = 0; i < ${MAX_CREW_MESSAGES} + 1; i += 1) text = await call('ask_teammate', { name: 'Mumph', message: 'hi' });
  }
  if (message.includes('RESUMED')) text = String(args.includes('--resume'));
  say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  say({ type: 'result', subtype: 'success', result: text });
  process.exit(0);
});`;

describe('crew', () => {
  let rootDir: string;
  let daemon: RunningDaemon;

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

  const until = async (check: () => Promise<boolean>) => {
    const deadline = Date.now() + 12_000;
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error('Timed out.');
      await new Promise((r) => setTimeout(r, 40));
    }
  };
  const idle = () => until(async () => (await rpc('health', {})).activeRuns === 0);

  /** Sends a message to a bot and returns its last words. */
  async function send(taskId: string, prompt: string): Promise<string> {
    const run = await rpc('task.run', { taskId, prompt });
    await idle();
    return getFinalText(await rpc('run.events', { runId: run.id }));
  }

  beforeEach(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-crew-${crypto.randomUUID()}-`));
    const script = path.join(rootDir, 'agent.js');
    fs.writeFileSync(script, `#!${process.execPath}\n${AGENT}`);
    let cli = script;
    if (process.platform === 'win32') {
      cli = path.join(rootDir, 'agent.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\agent.js" %*\r\n');
    } else fs.chmodSync(script, 0o755);
    daemon = await startDaemon({ kumpanyaHome: path.join(rootDir, 'home'), crewWaitMs: 1000 });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false, aiCommands: false });
  });

  afterEach(async () => {
    await daemon.close();
    fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  const bot = (name: string, permissionMode: 'plan' | 'auto' = 'plan') =>
    rpc('bot.create', { name, instructions: `Be ${name}.`, provider: 'claude', permissionMode });

  it('carries a question to a teammate and its answer back', async () => {
    const glorp = await bot('Glorp');
    const mumph = await bot('Mumph', 'auto');
    // Mumph may edit files on its own, but not when a read-only bot asks.
    expect(await send(glorp.taskId, 'ASK Mumph hello there')).toBe('plain plan');

    const runs = await rpc('run.list', { taskId: glorp.taskId });
    expect(runs.map((r) => [r.kind, r.botId, r.status])).toEqual([
      ['author', glorp.id, 'success'],
      ['ask', mumph.id, 'success'],
    ]);
    expect(runs[1]).toMatchObject({ parentRunId: runs[0]!.id, prompt: 'hello there' });
    expect((await rpc('task.list', {})).find((t) => t.id === glorp.taskId)?.status).toBe('waiting');

    expect(await send(glorp.taskId, 'ASK mumph RESUMED')).toBe('true');
    expect(await send(glorp.taskId, 'ASK Mumph SLOW')).toMatch(/^waited, plain/);
  }, 40_000);

  it('refuses circles, strangers and too many messages', async () => {
    const glorp = await bot('Glorp');
    await bot('Mumph');
    await bot('Snorp');
    expect(await send(glorp.taskId, 'ASK Mumph ASK Glorp hi')).toContain('You cannot ask "glorp"');
    expect(await send(glorp.taskId, 'ASK Nobody hi')).toContain('Teammates: ');
    expect(await send(glorp.taskId, 'MANY')).toContain(`its ${MAX_CREW_MESSAGES} messages`);

    await rpc('settings.update', { botTalk: false });
    const run = await rpc('task.run', { taskId: glorp.taskId, prompt: 'ASK Mumph hi' });
    await idle();
    expect((await rpc('run.list', { taskId: glorp.taskId })).at(-1)?.id).toBe(run.id);

    const res = await fetch(`http://127.0.0.1:${daemon.port}/crew`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${daemon.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
  }, 60_000);

  it('stops teammates together with the bot that asked', async () => {
    const glorp = await bot('Glorp');
    await bot('Mumph');
    const run = await rpc('task.run', { taskId: glorp.taskId, prompt: 'ASK Mumph HANG' });
    await until(async () => (await rpc('health', {})).activeRuns === 2);
    await rpc('task.cancel', { taskId: glorp.taskId, runId: run.id });
    await idle();
    const runs = await rpc('run.list', { taskId: glorp.taskId });
    expect(runs.map((r) => r.status)).toEqual(['cancelled', 'cancelled']);
  }, 40_000);
});
