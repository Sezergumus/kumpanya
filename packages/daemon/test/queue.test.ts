import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RpcMethod, RpcParams, RpcResult } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';

/** Writes down what it was told and works until the test lets go of the word it was given. */
const AGENT = `
const fs = require('node:fs'), path = require('node:path');
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', async () => {
  const say = (o) => console.log(JSON.stringify(o));
  if (!input.includes('NOSESSION')) say({ type: 'system', subtype: 'init', session_id: 'session-1' });
  const resumed = process.argv.includes('--resume');
  fs.appendFileSync(path.join(__dirname, 'heard.txt'), JSON.stringify({ input, resumed }) + '\\n');
  const word = input.trim().split(/\\s+/).pop();
  while (!fs.existsSync(path.join(__dirname, 'go-' + word))) await new Promise((r) => setTimeout(r, 20));
  if (word === 'fail') process.exit(1);
  say({ type: 'result', subtype: 'success', result: 'ok' });
  process.exit(0);
});`;

describe('message queue', () => {
  let rootDir: string;
  let daemon: RunningDaemon;
  let taskId: string;
  const file = (name: string) => path.join(rootDir, name);
  const go = (...words: string[]) => words.forEach((w) => fs.writeFileSync(file(`go-${w}`), ''));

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
  const until = async (check: () => boolean | Promise<boolean>) => {
    const deadline = Date.now() + 12_000;
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error('Timed out.');
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  const heard = () =>
    fs.existsSync(file('heard.txt'))
      ? fs
          .readFileSync(file('heard.txt'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as { input: string; resumed: boolean })
      : [];
  const hears = (count: number) => until(() => heard().length === count);
  const idle = () => until(async () => (await rpc('health', {})).activeRuns === 0);
  const waiting = async () =>
    ((await rpc('task.list', {})).find((t) => t.id === taskId)?.queue ?? []).map((m) => m.text);
  const queue = (prompt: string, now?: boolean) => rpc('task.queue', { taskId, prompt, now });
  const idOf = async (text: string) =>
    (await rpc('task.list', {})).find((t) => t.id === taskId)!.queue!.find((m) => m.text === text)!.id;

  beforeEach(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-queue-${crypto.randomUUID()}-`));
    fs.writeFileSync(file('agent.js'), `#!${process.execPath}\n${AGENT}`);
    let cli = file('agent.js');
    if (process.platform === 'win32') {
      cli = file('agent.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\agent.js" %*\r\n');
    } else fs.chmodSync(cli, 0o755);
    daemon = await startDaemon({ kumpanyaHome: file('home') });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false, aiCommands: false });
    taskId = (await rpc('task.create', { projectId: null, title: 'Chat', provider: 'claude' })).id;
  });

  afterEach(async () => {
    await daemon.close();
    fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('sends waiting messages in order and stops at a failed or stopped run', async () => {
    await rpc('task.run', { taskId, prompt: 'one' });
    await hears(1);
    fs.writeFileSync(file('note.txt'), 'x');
    await rpc('task.queue', { taskId, prompt: 'two', attachments: [file('note.txt')] });
    // The file is kept even when the user deletes it before the message is sent.
    fs.rmSync(file('note.txt'));
    for (const word of ['oops', 'fail', 'last']) await queue(word);
    await rpc('task.unqueue', { taskId, messageId: await idOf('oops') });
    expect(await waiting()).toEqual(['two', 'fail', 'last']);
    go('one', 'two');
    await hears(2);
    expect(heard()[1]?.input).toContain('two');
    expect(heard()[1]).toMatchObject({ resumed: true });
    expect(heard()[1]?.input).toContain('note.txt');
    await rpc('task.cancel', { taskId });
    await idle();
    expect(await waiting()).toEqual(['fail', 'last']);

    // Sent by hand it goes on, and a failure holds the rest back again.
    await rpc('task.sendQueued', { taskId, messageId: await idOf('fail') });
    await hears(3);
    expect(await waiting()).toEqual(['last']);
    go('fail');
    await idle();
    expect(await waiting()).toEqual(['last']);
    expect(heard()).toHaveLength(3);
  }, 40_000);

  it('interrupts a run for an urgent message and lets the bot go on after it', async () => {
    await rpc('task.run', { taskId, prompt: 'big work' });
    await hears(1);
    await queue('later');
    await queue('urgent', true);
    await hears(2);
    expect(heard()[1]).toMatchObject({ resumed: true });
    expect(heard()[1]?.input).toMatch(/interrupted your last step[^]*urgent/);
    expect(heard()[1]?.input).not.toContain('big work');
    // What the user sees is only what they wrote.
    const runs = await rpc('run.list', { taskId });
    expect(runs.map((r) => [r.prompt, r.status])).toEqual([
      ['big work', 'cancelled'],
      ['urgent', 'running'],
    ]);
    expect(await waiting()).toEqual(['later']);
    go('urgent', 'later');
    await hears(3);
    await idle();
    expect(await waiting()).toEqual([]);

    // Nothing runs any more, so there is nothing to wait for.
    await queue('NOSESSION direct');
    await hears(4);
    expect(await waiting()).toEqual([]);
  }, 40_000);

  it('repeats the work to a bot that cannot remember it', async () => {
    await rpc('task.run', { taskId, prompt: 'NOSESSION big work' });
    await hears(1);
    await queue('urgent', true);
    await hears(2);
    expect(heard()[1]?.resumed).toBe(false);
    expect(heard()[1]?.input).toMatch(/You were working on:\nNOSESSION big work[^]*urgent/);
  }, 40_000);

  it('tells another CLI what was said before', async () => {
    go('one', 'two', 'three');
    await rpc('task.run', { taskId, prompt: 'Make it blue one' });
    await idle();
    await rpc('task.run', { taskId, prompt: 'Now go on two', provider: 'codex' });
    await idle();
    const told = heard()[1]!.input;
    expect(told).toContain('User:\nMake it blue one\n\nAssistant:\nok');
    expect(told.trim().endsWith('Now go on two')).toBe(true);
    expect(heard()[0]!.input).not.toContain('conversation-so-far');
  });

  it('does not repeat the conversation to a CLI that remembers it', async () => {
    go('one', 'two');
    await rpc('task.run', { taskId, prompt: 'one' });
    await idle();
    await rpc('task.run', { taskId, prompt: 'two' });
    await idle();
    expect(heard()[1]).toMatchObject({ resumed: true });
    expect(heard()[1]!.input).not.toContain('conversation-so-far');
  });
});
