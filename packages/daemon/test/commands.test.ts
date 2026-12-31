import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CliUsageSummary, RpcMethod, RpcParams, RpcResult } from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';

/** Works until the test lets go of the last word it was given. As the judge of a goal it answers from a file. */
const AGENT = `
const fs = require('node:fs'), path = require('node:path');
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', async () => {
  const say = (o) => console.log(JSON.stringify(o));
  // Asked for its version or models.
  if (!input) process.exit(0);
  if (input.includes('Reply with JSON only')) {
    fs.appendFileSync(path.join(__dirname, 'judged.txt'), JSON.stringify(input) + '\\n');
    const answers = path.join(__dirname, 'verdicts.json');
    const [verdict, ...rest] = JSON.parse(fs.readFileSync(answers, 'utf8'));
    fs.writeFileSync(answers, JSON.stringify(rest));
    say({ type: 'result', subtype: 'success', result: JSON.stringify(verdict) });
    process.exit(0);
  }
  say({ type: 'system', subtype: 'init', session_id: 'session-1' });
  const resumed = process.argv.includes('--resume');
  const mode = process.argv[process.argv.indexOf('--permission-mode') + 1];
  fs.appendFileSync(path.join(__dirname, 'heard.txt'), JSON.stringify({ input, resumed, mode }) + '\\n');
  if (input.includes('Summarize this conversation')) {
    say({ type: 'result', subtype: 'success', result: 'SUMMARY OF ALL' });
    process.exit(0);
  }
  const word = input.trim().split(/\\s+/).pop();
  while (!fs.existsSync(path.join(__dirname, 'go-' + word))) await new Promise((r) => setTimeout(r, 20));
  if (word === 'fail') process.exit(1);
  say({ type: 'result', subtype: 'success', result: 'answer to ' + word });
  process.exit(0);
});`;

describe('commands', () => {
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
          .map((line) => JSON.parse(line) as { input: string; resumed: boolean; mode: string })
      : [];
  const hears = (count: number) => until(() => heard().length === count);
  const idle = () =>
    until(async () => {
      const [{ activeRuns }, tasks] = [await rpc('health', {}), await rpc('task.list', {})];
      return activeRuns === 0 && tasks.every((t) => t.status !== 'running');
    });
  const task = async () => (await rpc('task.list', {})).find((t) => t.id === taskId)!;
  const runs = () => rpc('run.list', { taskId });
  const verdicts = (...list: object[]) =>
    fs.writeFileSync(file('verdicts.json'), JSON.stringify(list));
  const goalIs = (state?: string) => until(async () => (await task()).goal?.state === state);
  let left = 100;

  beforeEach(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-commands-${crypto.randomUUID()}-`));
    fs.writeFileSync(file('agent.js'), `#!${process.execPath}\n${AGENT}`);
    let cli = file('agent.js');
    if (process.platform === 'win32') {
      cli = file('agent.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\agent.js" %*\r\n');
    } else fs.chmodSync(cli, 0o755);
    left = 100;
    daemon = await startDaemon({
      kumpanyaHome: file('home'),
      readUsage: async () => [
        {
          provider: 'claude',
          windows: [{ id: 'five_hour', label: '5h', remainingPercent: left }],
        } as unknown as CliUsageSummary,
      ],
    });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false, aiCommands: false });
    taskId = (await rpc('task.create', { projectId: null, title: 'Chat', provider: 'claude' })).id;
  });

  afterEach(async () => {
    await daemon.close();
    fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('plans with fewer rights for one message only', async () => {
    go('one', 'two', 'three');
    await rpc('task.run', { taskId, prompt: 'one', permissionMode: 'auto', command: { name: 'plan' } });
    await idle();
    expect(heard()[0]).toMatchObject({ mode: 'plan' });
    expect(heard()[0]?.input).toContain('wants a plan');
    expect((await task()).permissionMode).toBe('auto');
    await rpc('task.run', { taskId, prompt: 'two' });
    await idle();
    expect(heard()[1]?.mode).not.toBe('plan');
    expect(heard()[1]?.input).not.toContain('wants a plan');

    await rpc('task.run', { taskId, prompt: 'three', command: { name: 'versions', count: 3 } });
    await idle();
    expect(heard()[2]?.input).toContain('3 versions');
    // The user sees only what they wrote.
    expect((await runs()).map((r) => [r.prompt, r.command?.name])).toEqual([
      ['one', 'plan'],
      ['two', undefined],
      ['three', 'versions'],
    ]);
  }, 40_000);

  it('keeps the command of a message that waits', async () => {
    await rpc('task.run', { taskId, prompt: 'one' });
    await hears(1);
    await rpc('task.queue', { taskId, prompt: 'two', command: { name: 'plan' } });
    go('one', 'two');
    await hears(2);
    await idle();
    expect(heard()[1]).toMatchObject({ mode: 'plan' });
  }, 40_000);

  it('answers a question on the side while the bot works', async () => {
    await rpc('task.run', { taskId, prompt: 'first' });
    await hears(1);
    go('why');
    const side = await rpc('task.btw', { taskId, question: 'but why' });
    await until(async () => (await runs()).some((r) => r.id === side.id && r.status === 'success'));
    expect(heard()[1]).toMatchObject({ mode: 'plan', resumed: false });
    expect(heard()[1]?.input).toMatch(/working on this right now:\nfirst/);
    expect((await runs()).find((r) => r.id !== side.id)?.status).toBe('running');
    expect((await task()).status).toBe('running');

    go('first', 'second');
    await idle();
    expect((await task()).sessionId).toBe('session-1');
    // Another CLI is told the conversation, but not the side question.
    await rpc('task.run', { taskId, prompt: 'second', provider: 'codex' });
    await hears(3);
    await idle();
    expect(heard()[2]?.input).toContain('first');
    expect(heard()[2]?.input).not.toContain('but why');

    // An open question does not keep a task from being deleted.
    await rpc('task.btw', { taskId, question: 'never' });
    await hears(4);
    await rpc('task.discard', { taskId });
    await idle();
  }, 40_000);

  it('goes on in a new session that knows the summary', async () => {
    go('one', 'two', 'three');
    await expect(rpc('task.compact', { taskId })).rejects.toThrow('nothing new');
    await rpc('task.run', { taskId, prompt: 'one' });
    await idle();
    await rpc('task.compact', { taskId });
    await idle();
    expect(heard()[1]).toMatchObject({ mode: 'plan', resumed: true });
    expect((await task()).sessionId).toBeUndefined();
    expect((await task()).status).toBe('waiting');
    await expect(rpc('task.compact', { taskId })).rejects.toThrow('nothing new');

    await rpc('task.run', { taskId, prompt: 'two' });
    await idle();
    expect(heard()[2]).toMatchObject({ resumed: false });
    expect(heard()[2]?.input).toContain('SUMMARY OF ALL');
    expect(heard()[2]?.input).not.toContain('answer to one');
    await rpc('task.run', { taskId, prompt: 'three' });
    await idle();
    expect(heard()[3]).toMatchObject({ resumed: true });
    expect(heard()[3]?.input).not.toContain('SUMMARY OF ALL');
  }, 40_000);

  it('works on a goal until it is reached', async () => {
    go('green');
    verdicts({ met: false, reason: 'two tests fail' }, { met: true, reason: 'all pass' });
    await rpc('task.run', { taskId, prompt: 'tests are green', command: { name: 'goal', round: 1 } });
    await goalIs('met');
    expect((await task()).goal).toMatchObject({ round: 2, reason: 'all pass' });
    expect(heard()).toHaveLength(2);
    expect(heard()[1]?.input).toContain('Not there yet: two tests fail');
    expect((await runs()).map((r) => r.command)).toEqual([
      { name: 'goal', round: 1 },
      { name: 'goal', round: 2, reason: 'two tests fail' },
    ]);
    expect(fs.readFileSync(file('judged.txt'), 'utf8')).toContain('answer to green');
    // The next message is about something else.
    await rpc('task.run', { taskId, prompt: 'thanks green' });
    await idle();
    await goalIs(undefined);
  }, 40_000);

  it('holds a goal when it is stopped, blocked or short of quota', async () => {
    await rpc('task.run', { taskId, prompt: 'reach it', command: { name: 'goal', round: 1 } });
    await hears(1);
    await rpc('task.cancel', { taskId });
    await goalIs('held');
    expect(heard()).toHaveLength(1);

    go('it');
    verdicts({ met: false, blocked: true, reason: 'needs a key' });
    await rpc('task.goal', { taskId, action: 'resume' });
    await until(async () => (await task()).goal?.reason === 'needs a key');
    expect((await task()).goal).toMatchObject({ state: 'held', round: 2 });
    await rpc('task.goal', { taskId, action: 'remove' });
    await goalIs(undefined);
  }, 40_000);

  it('asks before a goal uses up the last of a limit', async () => {
    left = 10;
    go('it');
    verdicts({ met: false, reason: 'no' }, { met: false, reason: 'no' }, { met: true, reason: 'yes' });
    await rpc('task.run', { taskId, prompt: 'reach it', command: { name: 'goal', round: 1 } });
    await goalIs('held');
    expect((await task()).goal?.reason).toContain('10%');
    // Accepted once, the same limit does not stop it again.
    await rpc('task.goal', { taskId, action: 'resume' });
    await goalIs('met');
    expect((await task()).goal?.round).toBe(3);
  }, 40_000);
});
