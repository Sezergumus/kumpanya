import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BOT_DEFAULT_NAMES,
  deriveBotAvatarFromId,
  getAvatarLikeness,
  pickDistinctAvatar,
  pickFreeBotName,
  type Bot,
  type DetectedCli,
  type RpcMethod,
  type RpcParams,
  type RpcResult,
} from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseOrchestrationPlan } from '../src/cli/adapters/index.js';
import { startDaemon, type RunningDaemon } from '../src/server/daemon.js';
import { assignWorkers } from '../src/server/plan-workers.js';

const job = (title: string, more: object = {}) => ({ title, ownedPaths: [], prompt: title, ...more });
const planText = (subtasks: object[], guests: object[] = []) =>
  JSON.stringify({ summary: 'Plan', guests, subtasks });

describe('planner choices', () => {
  const glorp = {
    id: 'glorp',
    name: 'Glorp',
    avatar: deriveBotAvatarFromId('glorp'),
    provider: 'claude',
    model: 'big',
    effort: 'high',
    permissionMode: 'plan',
  } as Bot;
  const clis = [
    { id: 'claude', installed: true, models: [{ id: 'big' }, { id: 'small', effortLevels: ['low'] }] },
    { id: 'codex', installed: false, models: [] },
  ] as unknown as DetectedCli[];
  const assign = (text: string) =>
    assignWorkers(parseOrchestrationPlan(text, 'Goal'), [glorp], clis, { provider: 'claude' });

  it('changes the tool only for the job and only to one that exists', () => {
    const { subtasks, guests } = assign(
      planText([
        job('usual', { bot: 'glorp', modelReason: 'nothing changed' }),
        job('small', { bot: 'Glorp', model: 'small', effort: 'low', modelReason: 'Easy.' }),
        job('invented', { bot: 'Glorp', model: 'gpt-99', effort: 'max' }),
        job('missing', { bot: 'Glorp', provider: 'codex', model: 'gpt-5' }),
      ]),
    );
    expect(guests).toEqual([]);
    expect(subtasks.map((s) => [s.botId, s.provider, s.model, s.effort, s.modelReason])).toEqual([
      ['glorp', 'claude', 'big', 'high', undefined],
      ['glorp', 'claude', 'small', 'low', 'Easy.'],
      ['glorp', 'claude', 'big', 'max', undefined],
      ['glorp', 'claude', 'big', 'high', undefined],
    ]);
    expect(subtasks.every((s) => s.permissionMode === 'plan')).toBe(true);
    expect(glorp.model).toBe('big');
  });

  it('invites guests that look and sound like nobody else', () => {
    const { subtasks, guests } = assign(
      planText(
        [job('a', { bot: 'g1' }), job('b', { bot: 'G1' }), job('c', { bot: 'who?' }), job('d')],
        [
          { key: 'g1', role: 'Database expert', instructions: 'Know SQL.' },
          { key: 'unused', role: 'Nobody', instructions: 'Idle.' },
        ],
      ),
    );
    expect(guests).toHaveLength(3);
    expect(subtasks[0]?.botId).toBe(subtasks[1]?.botId);
    expect(guests[0]).toMatchObject({ role: 'Database expert', instructions: 'Know SQL.' });
    const everyone = [glorp, ...guests];
    expect(new Set(everyone.map((b) => b.name)).size).toBe(4);
    for (const [i, a] of everyone.entries()) {
      for (const b of everyone.slice(i + 1)) {
        expect(getAvatarLikeness(a.avatar, b.avatar)).toBeLessThanOrEqual(3);
      }
    }
  });

  it('still finds a name and a picture when all names are taken', () => {
    expect(pickFreeBotName(BOT_DEFAULT_NAMES)).toBe('Glorp 2');
    const taken = Array.from({ length: 30 }, (_, i) => deriveBotAvatarFromId(`bot-${i}`));
    expect(taken).not.toContainEqual(pickDistinctAvatar('new', taken));
  });
});

/** Answers as the planner, and as a worker waits until the test lets it go. */
const AGENT = `
const fs = require('node:fs'), path = require('node:path');
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', async () => {
  const say = (text) => console.log(JSON.stringify({ type: 'result', subtype: 'success', result: text }));
  if (input.includes('Lead Planner')) {
    fs.writeFileSync(path.join(__dirname, 'planner.txt'), input);
    say(fs.readFileSync(path.join(__dirname, 'plan.json'), 'utf8'));
  } else if (input) {
    fs.appendFileSync(path.join(__dirname, 'workers.txt'), input + '\\n=====\\n');
    const go = path.join(__dirname, 'go-' + /job-\\w/.exec(input)[0]);
    while (!fs.existsSync(go)) await new Promise((r) => setTimeout(r, 20));
    say('done');
  }
  process.exit(0);
});`;

describe('plans', () => {
  let rootDir: string;
  let daemon: RunningDaemon;
  let projectId: string;
  const file = (name: string) => path.join(rootDir, name);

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
  const plan = async () => (await rpc('orchestration.list', {}))[0]!;
  const until = async (check: () => Promise<boolean>) => {
    const deadline = Date.now() + 12_000;
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error(`Timed out: ${JSON.stringify(await plan())}`);
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  const jobs = (statuses: string) =>
    until(async () => (await plan()).subtasks.map((s) => s.status).join(' ') === statuses);
  const makePlan = async (text: string) => {
    fs.writeFileSync(file('plan.json'), text);
    await rpc('orchestration.plan', { projectId, goal: 'Goal', plannerProvider: 'claude' });
    await until(async () => (await plan()).status !== 'planning');
    return plan();
  };

  beforeEach(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-plan-${crypto.randomUUID()}-`));
    fs.writeFileSync(file('agent.js'), `#!${process.execPath}\n${AGENT}`);
    let cli = file('agent.js');
    if (process.platform === 'win32') {
      cli = file('agent.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\agent.js" %*\r\n');
    } else fs.chmodSync(cli, 0o755);
    const repo = file('repo');
    fs.mkdirSync(repo);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
    git('init', '-b', 'main');
    git('config', 'user.name', 'Kumpanya Test');
    git('config', 'user.email', 'test@kumpanya.local');
    git('commit', '--allow-empty', '-m', 'initial commit');
    daemon = await startDaemon({ kumpanyaHome: file('home') });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false });
    projectId = (await rpc('project.add', { path: repo })).id;
  });

  afterEach(async () => {
    await daemon.close();
    fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('runs a few jobs at a time as the chosen bots and keeps a guest on request', async () => {
    const glorp = await rpc('bot.create', {
      name: 'Glorp',
      instructions: 'Be careful with money.',
      provider: 'claude',
      permissionMode: 'auto',
    });
    await rpc('settings.update', { maxParallelJobs: 2 });
    const made = await makePlan(
      planText(
        [
          job('job-a', { bot: 'Glorp', prompt: 'job-a, not for @Mumph' }),
          job('job-b', { bot: 'Glorp' }),
          job('job-c', { bot: 'g' }),
        ],
        [{ key: 'g', role: 'Tester', instructions: 'Break things.' }],
      ),
    );
    expect(fs.readFileSync(file('planner.txt'), 'utf8')).toContain('Be careful with money.');
    expect(made.status).toBe('awaiting_approval');
    const guest = made.guests[0]!;

    // The user takes the guest's name for a bot: the guest gives way.
    await rpc('bot.create', { name: guest.name, instructions: '', provider: 'claude', avatar: guest.avatar });
    const renamed = (await plan()).guests[0]!;
    expect(renamed.name).not.toBe(guest.name);
    expect(getAvatarLikeness(renamed.avatar, guest.avatar)).toBeLessThanOrEqual(5);

    await rpc('orchestration.execute', { orchestrationId: made.id });
    await jobs('running running pending');
    fs.writeFileSync(file('go-job-b'), '');
    await jobs('running done running');

    const kept = await rpc('orchestration.keepGuest', { orchestrationId: made.id, guestId: guest.id });
    expect(kept).toMatchObject({ id: guest.id, name: renamed.name, instructions: 'Break things.' });
    expect((await plan()).guests).toEqual([]);

    fs.writeFileSync(file('go-job-a'), '');
    fs.writeFileSync(file('go-job-c'), '');
    await until(async () => (await plan()).status === 'completed');
    const workers = fs.readFileSync(file('workers.txt'), 'utf8').split('=====');
    expect(workers.find((w) => w.includes('job-a'))).toContain('Be careful with money.');
    expect(workers.find((w) => w.includes('job-c'))).toContain('Break things.');
    const runs = await Promise.all(
      (await plan()).subtasks.map((s) => rpc('run.list', { taskId: s.taskId! })),
    );
    expect(runs.map((r) => r[0]?.botId)).toEqual([glorp.id, glorp.id, guest.id]);
  }, 60_000);

  it('starts by itself when allowed, stops waiting jobs too, and takes a new bot', async () => {
    const mumph = await rpc('bot.create', { name: 'Mumph', instructions: '', provider: 'codex' });
    const first = await makePlan(planText([job('job-a')]));
    await rpc('orchestration.updateSubtasks', {
      orchestrationId: first.id,
      subtasks: [{ id: first.subtasks[0]!.id, botId: mumph.id }],
    });
    expect((await plan()).subtasks[0]).toMatchObject({
      botId: mumph.id,
      provider: 'codex',
      permissionMode: 'plan',
    });
    await rpc('orchestration.delete', { orchestrationId: first.id });

    await rpc('settings.update', { maxParallelJobs: 1, autoStartPlans: true });
    const made = await makePlan(planText([job('job-a'), job('job-b')]));
    await jobs('running pending');
    await rpc('orchestration.cancel', { orchestrationId: made.id });
    await until(async () => (await rpc('health', {})).activeRuns === 0);
    expect(await plan()).toMatchObject({
      status: 'cancelled',
      subtasks: [{ status: 'cancelled' }, { status: 'cancelled' }],
    });

    // An answer nobody can read is never started without the user.
    expect((await makePlan('sorry, no plan')).status).toBe('awaiting_approval');
  }, 60_000);
});
