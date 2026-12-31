import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BOT_DEFAULT_NAMES,
  deriveBotAvatarFromId,
  getAvatarLikeness,
  getOpenQuestion,
  pickDistinctAvatar,
  pickFreeBotName,
  type Bot,
  type CliUsageSummary,
  type DetectedCli,
  type OrchestrationSubtask,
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
  } else if (input.includes('code verification review')) {
    fs.appendFileSync(path.join(__dirname, 'reviews.txt'), input + '\\n=====\\n');
    const bad = input.includes('+sloppy');
    const review = (text) => console.log(JSON.stringify({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text } }));
    if (fs.existsSync(path.join(__dirname, 'mumble'))) return review('I like it.');
    review(JSON.stringify({ verdict: bad ? 'fail' : 'pass', summary: bad ? 'Not good yet.' : 'Fine.', issues: bad ? [{ severity: 'major', file: 'a.txt', title: 'Sloppy', detail: 'Write it well.' }] : [] }));
  } else if (input.includes('they failed') || input.includes('found problems')) {
    fs.appendFileSync(path.join(__dirname, 'fixes.txt'), input + '\\n=====\\n');
    const next = JSON.parse(fs.readFileSync(path.join(__dirname, 'next.json'), 'utf8'));
    fs.writeFileSync('a.txt', next.shift() + '\\n');
    fs.writeFileSync(path.join(__dirname, 'next.json'), JSON.stringify(next));
    say('fixed');
  } else if (input) {
    fs.appendFileSync(path.join(__dirname, 'workers.txt'), input + '\\n=====\\n');
    if (input.includes('conflict markers')) {
      if (fs.existsSync(path.join(__dirname, 'give-up'))) {
        require('node:child_process').execFileSync('git', ['merge', '--abort']);
        return say('gave up');
      }
      fs.writeFileSync('shared.txt', fs.readFileSync('shared.txt', 'utf8').replace(/^[<=>|][^\\n]*\\n/gm, ''));
      return say('settled');
    }
    const go = path.join(__dirname, 'go-' + /job-\\w/.exec(input)[0]);
    while (!fs.existsSync(go)) await new Promise((r) => setTimeout(r, 20));
    if (input.includes('WONDER') && !input.includes('The answer: ')) {
      const config = process.argv[process.argv.indexOf('--mcp-config') + 1];
      const ask = async (question) => {
        const res = await fetch(JSON.parse(config).mcpServers.kumpanya_crew.url, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + process.env.KUMPANYA_CREW_TOKEN },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ask_user', arguments: { question, options: ['Red', 'Blue', 'Red'] } } }),
        });
        return (await res.json()).result.content[0].text;
      };
      await ask('Which color?');
      return say(await ask('And which size?'));
    }
    for (const [, name, text] of input.matchAll(/WRITE (\\S+) (\\S+)/g)) fs.writeFileSync(name, text + '\\n');
    const see = /SEE (\\S+)/.exec(input)?.[1];
    if (input.includes('FAIL') && !fs.existsSync(path.join(__dirname, 'fixed'))) process.exit(1);
    say(see ? 'saw ' + fs.existsSync(see) : 'done');
  }
  process.exit(0);
});`;

describe('plans', () => {
  let rootDir: string;
  let daemon: RunningDaemon;
  let projectId: string;
  let used: Record<string, number>;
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
    const deadline = Date.now() + 30_000;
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
    used = {};
    daemon = await startDaemon({
      kumpanyaHome: file('home'),
      readUsage: async () =>
        Object.entries(used).map(([provider, usedPercent]) => ({
          provider,
          windows: [{ id: 'week', label: 'Week', usedPercent, remainingPercent: 100 - usedPercent }],
        })) as unknown as CliUsageSummary[],
    });
    const cliOverrides = { claude: cli, codex: cli, agy: cli, opencode: cli, copilot: cli };
    await rpc('settings.update', { cliOverrides, autoTitles: false, aiCommands: false, planApproval: 'always', reviewJobs: false });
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

    await rpc('settings.update', { maxParallelJobs: 1, planApproval: 'never' });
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

  const go = (...names: string[]) => names.forEach((n) => fs.writeFileSync(file(`go-job-${n}`), ''));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: file('repo'), encoding: 'utf8' }).trim();
  const finished = () => until(async () => (await plan()).status !== 'running');
  const resultFiles = async () => {
    const diff = await rpc('task.diff', { taskId: (await plan()).resultTaskId! });
    return diff.files.map((f) => f.path).sort();
  };

  it('starts a job on the work of the jobs before it and merges one result', async () => {
    const made = await makePlan(
      planText([
        job('job-a', { prompt: 'job-a WRITE a.txt one' }),
        job('job-b', { prompt: 'job-b WRITE b.txt two' }),
        job('job-c', { prompt: 'job-c SEE a.txt WRITE c.txt three', after: [1, 3, 9] }),
      ]),
    );
    expect(made.subtasks[2]?.dependsOn).toEqual([made.subtasks[0]!.id]);
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await jobs('running running pending');
    go('b');
    await jobs('running done pending');
    const early = await rpc('task.merge', { taskId: (await plan()).resultTaskId! }).catch(String);
    expect(early).toContain('still working');
    go('a', 'c');
    await finished();
    const done = await plan();
    expect(done.status).toBe('completed');
    expect(await resultFiles()).toEqual(['a.txt', 'b.txt', 'c.txt']);

    // The third job saw the first one's file and heard what it said, and its diff is its own.
    const third = done.subtasks[2]!.taskId!;
    const run = (await rpc('run.list', { taskId: third }))[0]!;
    expect(run.prompt).toContain('### job-a\ndone');
    expect(JSON.stringify(await rpc('run.events', { runId: run.id }))).toContain('saw true');
    expect((await rpc('task.diff', { taskId: third })).files.map((f) => f.path)).toEqual(['c.txt']);
    expect(await rpc('task.merge', { taskId: third }).catch(String)).toContain('part of a plan');

    // Nothing reached the project until now, and then only one commit does.
    expect(git('ls-files')).toBe('');
    const before = Number(git('rev-list', '--count', 'main'));
    expect(await rpc('task.merge', { taskId: done.resultTaskId! })).toMatchObject({ ok: true });
    expect(git('ls-files').split('\n')).toEqual(['a.txt', 'b.txt', 'c.txt']);
    expect(Number(git('rev-list', '--count', 'main'))).toBe(before + 1);
    expect(git('log', '--format=%an', 'main')).not.toContain('Kumpanya\n');
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
    expect(git('for-each-ref', '--format=%(refname)')).toBe('refs/heads/main');
  }, 60_000);

  it('lets the bot settle a conflict without losing work', async () => {
    const both = [
      job('job-a', { prompt: 'job-a WRITE shared.txt one' }),
      job('job-b', { prompt: 'job-b WRITE shared.txt two' }),
    ];
    const made = await makePlan(planText(both));
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await jobs('running running');
    go('a');
    await jobs('done running');
    fs.writeFileSync(file('give-up'), '');
    go('b');
    await finished();
    // Giving up on the merge must not replace the first job's line.
    expect(await plan()).toMatchObject({
      status: 'failed',
      subtasks: [{}, { status: 'error', error: expect.stringContaining('conflict') as string }],
    });
    const result = (await rpc('task.list', {})).find((t) => t.title === 'Goal')!;
    const shared = () => fs.readFileSync(path.join(result.worktreePath, 'shared.txt'), 'utf8');
    expect(shared().trim()).toBe('one');

    // What the user writes into the result meanwhile stays.
    fs.writeFileSync(path.join(result.worktreePath, 'mine.txt'), 'mine');
    fs.rmSync(file('give-up'));
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await finished();
    expect(await plan()).toMatchObject({ status: 'completed' });
    expect(shared().split(/\r?\n/).filter(Boolean).sort()).toEqual(['one', 'two']);
    expect(await resultFiles()).toEqual(['mine.txt', 'shared.txt']);

    await rpc('orchestration.delete', { orchestrationId: made.id });
    expect((await rpc('task.list', {})).map((t) => t.id)).toEqual([result.id]);
    expect(shared()).toContain('two');
  }, 60_000);

  it('holds back jobs behind a failed one and goes on from there', async () => {
    const made = await makePlan(
      planText([job('job-a', { prompt: 'job-a FAIL WRITE a.txt x' }), job('job-b', { after: [1] })]),
    );
    go('a', 'b');
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await jobs('error pending');
    expect((await plan()).status).toBe('failed');
    fs.writeFileSync(file('fixed'), '');
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await finished();
    expect((await plan()).status).toBe('completed');

    const { resultTaskId } = await plan();
    await rpc('task.discard', { taskId: resultTaskId! });
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
    expect(await rpc('orchestration.execute', { orchestrationId: made.id }).catch(String)).toContain(
      'merged or deleted',
    );
  }, 60_000);

  it('passes on what the user writes between two runs of a bot', async () => {
    const made = await makePlan(
      planText([
        job('job-a', { prompt: 'job-a WRITE a.txt one' }),
        job('job-b', { prompt: 'job-b SEE more.txt', after: [1] }),
      ]),
    );
    const [a, b] = made.subtasks.map((s) => s.id) as [string, string];
    const write = (text: string, jobIds?: string[]) =>
      rpc('orchestration.message', { orchestrationId: made.id, text, jobIds });
    expect(await write('too early').catch(String)).toContain('not at work');
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await until(async () => (await rpc('health', {})).activeRuns === 1);

    await write('WRITE more.txt two', [a]);
    const all = await write('Keep it short');
    expect(all.messages.map((m) => [m.toAll, m.unreadBy])).toEqual([
      [false, [a]],
      [true, [a, b]],
    ]);
    go('a', 'b');
    await finished();

    // The bot goes on with the messages, and only then the job behind it starts.
    const done = await plan();
    expect(done.status).toBe('completed');
    expect(done.messages.flatMap((m) => m.unreadBy)).toEqual([]);
    expect(await resultFiles()).toEqual(['a.txt', 'more.txt']);
    const runsOf = async (id: string) => {
      const { taskId } = (await plan()).subtasks.find((s) => s.id === id)!;
      return rpc('run.list', { taskId: taskId! });
    };
    const first = await runsOf(a);
    expect(first).toHaveLength(2);
    expect(first[1]?.prompt).toContain('WRITE more.txt two\n\nKeep it short');
    expect(done.subtasks[0]?.runIds).toEqual(first.map((r) => r.id));
    const second = await runsOf(b);
    expect(second).toHaveLength(1);
    expect(second[0]?.prompt).toContain('## The user added\nKeep it short');
    expect(JSON.stringify(await rpc('run.events', { runId: second[0]!.id }))).toContain('saw true');

    // A bot that is done takes a message at once, and its new work reaches the result too.
    expect(await write('hello all').catch(String)).toContain('Pick the bot');
    await write('WRITE late.txt three', [b]);
    await until(async () => (await resultFiles()).includes('late.txt'));
    await until(async () => (await rpc('health', {})).activeRuns === 0);

    // Nothing starts after a stop, also when the work before the message was still on its way.
    fs.rmSync(file('go-job-b'));
    await write('one more', [b]);
    await rpc('orchestration.cancel', { orchestrationId: made.id });
    expect((await rpc('health', {})).activeRuns).toBe(0);

    // Stopping such an answer does not turn the finished plan into a stopped one.
    await write('and another', [b]);
    await until(async () => (await rpc('health', {})).activeRuns === 1);
    await rpc('orchestration.cancel', { orchestrationId: made.id });
    expect((await runsOf(b)).at(-1)?.status).toBe('cancelled');
    expect((await plan()).status).toBe('completed');
    await rpc('task.merge', { taskId: done.resultTaskId! });
    expect(await write('too late', [a]).catch(String)).toContain('not at work');
  }, 60_000);

  it('holds a job back until the user has answered its bot', async () => {
    // Asking the user does not depend on bots asking each other.
    await rpc('settings.update', { botTalk: false, maxParallelJobs: 1 });
    const made = await makePlan(
      planText([
        job('job-a', { prompt: 'job-a WONDER WRITE a.txt one' }),
        job('job-b', { prompt: 'job-b SEE a.txt', after: [1] }),
        job('job-c'),
      ]),
    );
    const [a] = made.subtasks.map((s) => s.id) as [string];
    const write = (text: string, jobIds?: string[]) =>
      rpc('orchestration.message', { orchestrationId: made.id, text, jobIds });
    go('a', 'b');
    await rpc('orchestration.execute', { orchestrationId: made.id });
    // It makes room for another job while it waits, but not for the one behind it.
    await jobs('waiting pending running');
    const asked = (await plan()).subtasks[0]!;
    expect(getOpenQuestion(asked)).toMatchObject({ text: 'Which color?', options: ['Red', 'Blue'] });
    const runsOf = async () => rpc('run.list', { taskId: asked.taskId! });
    const said = await rpc('run.events', { runId: (await runsOf())[0]!.id });
    expect(JSON.stringify(said)).toContain('still open');

    // A message to everyone is no answer, and the answer waits for a free place.
    await write('Be kind');
    expect((await plan()).messages[0]?.unreadBy).toContain(a);
    const answered = (await write('Blue', [a])).subtasks[0]!;
    expect(getOpenQuestion(answered)).toBeUndefined();
    expect(answered.status).toBe('waiting');
    expect(await runsOf()).toHaveLength(1);
    go('c');
    await finished();
    expect((await plan()).status).toBe('completed');
    const last = (await runsOf()).at(-1);
    expect(last?.prompt).toContain(
      'Be kind\n\nYou asked the user: Which color?\nThe answer: Blue',
    );
    expect(await resultFiles()).toEqual(['a.txt']);
  }, 60_000);

  it('asks when a bot that should write files changes none', async () => {
    go('a', 'b');
    const made = await makePlan(
      planText([job('job-a', { ownedPaths: ['a.txt'] }), job('job-b', { after: [1] })]),
    );
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await jobs('waiting pending');
    const a = (await plan()).subtasks[0]!;
    expect(getOpenQuestion(a)).toMatchObject({ options: ['Try again', 'Leave it as it is'] });
    expect(getOpenQuestion(a)?.text).toContain('without changing a file. Its last words:\n\ndone');
    await rpc('orchestration.message', { orchestrationId: made.id, text: 'Leave it as it is', jobIds: [a.id] });
    await jobs('done done');
    expect(await rpc('run.list', { taskId: a.taskId! })).toHaveLength(1);
  }, 60_000);

  it('starts small plans alone and asks about risky work, planned or not', async () => {
    await rpc('settings.update', { planApproval: 'big' });
    go('a', 'b');
    const risky = await makePlan(planText([job('job-a', { ownedPaths: ['db/migrations/**'] })]));
    expect(risky).toMatchObject({ status: 'awaiting_approval', subtasks: [{ risks: ['database'] }] });
    await rpc('orchestration.delete', { orchestrationId: risky.id });

    // The plan says nothing about sign-in, but the bot changes it.
    await makePlan(
      planText([
        job('job-a', { prompt: 'job-a WRITE login.ts one' }),
        job('job-b', { prompt: 'job-b SEE login.ts', after: [1] }),
      ]),
    );
    await jobs('waiting pending');
    const [a, b] = (await plan()).subtasks as [OrchestrationSubtask, OrchestrationSubtask];
    expect(getOpenQuestion(a)).toMatchObject({ risks: ['access'], accept: 'Keep them' });
    expect(getOpenQuestion(a)?.text).toContain('login.ts');
    expect(await resultFiles()).toEqual([]);
    const { id: orchestrationId } = await plan();
    await rpc('orchestration.message', { orchestrationId, text: 'Keep them', jobIds: [a.id] });
    await finished();
    expect((await plan()).status).toBe('completed');
    // Saying yes costs no further run.
    expect(await rpc('run.list', { taskId: a.taskId! })).toHaveLength(1);
    expect(await resultFiles()).toEqual(['login.ts']);

    // Later work in the same area is fine, a new area is not, and a no goes to the bot.
    const tell = (text: string) => rpc('orchestration.message', { orchestrationId, text, jobIds: [b.id] });
    await tell('job-b WRITE app.sql x');
    const open = async () => getOpenQuestion((await plan()).subtasks[1]!);
    await until(async () => Boolean(await open()));
    expect(await open()).toMatchObject({ risks: ['database'] });
    await tell('Take them out again');
    await until(async () => (await rpc('health', {})).activeRuns === 0);
    const runs = await rpc('run.list', { taskId: (await plan()).subtasks[1]!.taskId! });
    expect(runs.at(-1)?.prompt).toContain('The answer: Take them out again');
    expect(await resultFiles()).toEqual(['login.ts']);
  }, 60_000);

  describe('checks', () => {
    // The tests fail for "broken" and leave a report behind.
    const TEST = `require('fs').writeFileSync('report.txt', 'x');
      const bad = require('fs').existsSync('a.txt') && /broken/.test(require('fs').readFileSync('a.txt', 'utf8'));
      if (bad) console.log('expected good, got broken');
      process.exit(bad ? 1 : 0)`;
    const node = `"${process.execPath}"`;
    const start = async (first: string, next: string[], test = `${node} "${'TEST'}"`) => {
      fs.writeFileSync(file('test.cjs'), TEST);
      fs.writeFileSync(file('next.json'), JSON.stringify(next));
      const checks = { test: test.replace('TEST', file('test.cjs')), setup: '' };
      await rpc('project.setChecks', { projectId, checks });
      await rpc('settings.update', { reviewJobs: true });
      go('a', 'b');
      const made = await makePlan(
        planText([job('job-a', { prompt: `job-a WRITE a.txt ${first}` }), job('job-b', { after: [1] })]),
      );
      await rpc('orchestration.execute', { orchestrationId: made.id });
      return made.id;
    };
    const first = async () => (await plan()).subtasks[0]!;
    const kinds = async () => (await rpc('run.list', { taskId: (await first()).taskId! })).map((r) => r.kind);

    it('sends work back once for the tests and once for the review', async () => {
      await start('broken', ['sloppy', 'good']);
      await finished();
      expect((await plan()).status).toBe('completed');
      expect((await first()).checks).toMatchObject({
        tests: { state: 'passed' },
        review: { state: 'passed', note: 'Fine.' },
        testFails: 0,
      });
      expect((await first()).checks?.stage).toBeUndefined();
      // No review for work whose tests fail, and another CLI than the one that wrote it.
      expect(await kinds()).toEqual(['author', 'author', 'verify', 'author', 'verify']);
      const reviewers = (await rpc('run.list', { taskId: (await first()).taskId! })).filter((r) => r.kind === 'verify');
      expect(reviewers.every((r) => r.provider !== 'claude')).toBe(true);
      const fixes = fs.readFileSync(file('fixes.txt'), 'utf8').split('=====');
      expect(fixes[0]).toContain('expected good, got broken');
      expect(fixes[1]).toContain('**Sloppy** (`a.txt`): Write it well.');
      // The second review looks at what the first one found.
      const [one, two] = fs.readFileSync(file('reviews.txt'), 'utf8').split('=====');
      expect(one).not.toContain('Findings of the review before');
      expect(two).toContain('**Sloppy** (`a.txt`): Write it well.');
      expect((await first()).checks?.findings).toBeUndefined();
      // What the tests left behind is not the work of the bot, and a job without changes needs no check.
      expect(await resultFiles()).toEqual(['a.txt']);
      expect((await plan()).subtasks[1]!.checks).toBeUndefined();
    }, 60_000);

    it('asks the user after two failures and lets the work through on request', async () => {
      const orchestrationId = await start('broken', ['broken again', 'broken still', 'broken for good']);
      const asked = async () => getOpenQuestion(await first());
      await until(async () => Boolean(await asked()));
      expect(await asked()).toMatchObject({ options: ['Try again', 'Leave it as it is'] });
      expect((await asked())?.text).toContain('got broken');
      expect((await plan()).subtasks[1]!.status).toBe('pending');
      expect(await kinds()).toEqual(['author', 'author']);

      const answer = async (text: string) => {
        const { id } = (await asked())!;
        await rpc('orchestration.message', { orchestrationId, text, jobIds: [(await first()).id] });
        return id;
      };
      // One more answer gives the bot two more tries.
      const before = await answer('Try again');
      go('fixed');
      await until(async () => Boolean(await asked()) && (await asked())!.id !== before);
      const runs = (await kinds()).length;
      await answer('Leave it as it is');
      await finished();
      expect((await plan()).status).toBe('completed');
      expect(await kinds()).toHaveLength(runs);
      expect(await resultFiles()).toEqual(['a.txt']);
    }, 60_000);

    it('does not blame a bot for tests that fail without it', async () => {
      fs.writeFileSync(file('mumble'), '');
      await start('good', [], `${node} -e "process.exit(1)"`);
      await finished();
      expect((await first()).checks).toMatchObject({
        tests: { state: 'skipped', note: 'They also fail without the work of this job' },
        // An answer nobody can read is not a pass.
        review: { state: 'skipped' },
      });
      expect(await kinds()).toEqual(['author', 'verify']);
      expect(git('worktree', 'list')).not.toContain('test-check');
    }, 60_000);

    /** Two jobs that are fine alone. The tests fail on "one" and "two" together, until a.txt is "good". */
    const startPair = async (a: string, b: string) => {
      fs.writeFileSync(
        file('test.cjs'),
        `const fs = require('fs'), read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
        fs.appendFileSync(${JSON.stringify(file('tests.txt'))}, 'x');
        const all = read('a.txt') + read('b.txt') + read('shared.txt');
        const clash = /one/.test(all) && /two/.test(all) && !/good/.test(all);
        if (clash) console.log('a and b do not fit');
        if (clash && fs.existsSync(${JSON.stringify(file('slow'))})) return void setTimeout(() => {}, 20000);
        process.exit(clash ? 1 : 0)`,
      );
      fs.writeFileSync(file('next.json'), JSON.stringify(['good']));
      await rpc('project.setChecks', { projectId, checks: { test: `${node} "${file('test.cjs')}"`, setup: '' } });
      const made = await makePlan(
        planText([job('job-a', { prompt: `job-a WRITE ${a} one` }), job('job-b', { prompt: `job-b WRITE ${b} two` })]),
      );
      await rpc('orchestration.execute', { orchestrationId: made.id });
      await jobs('running running');
      go('a');
      await jobs('done running');
      go('b');
    };
    const testRuns = () => fs.readFileSync(file('tests.txt'), 'utf8').length;
    const result = async (name: string) => {
      const task = (await rpc('task.list', {})).find((t) => t.title === 'Goal')!;
      return fs.readFileSync(path.join(task.worktreePath, name), 'utf8').trim();
    };

    it('tests jobs together before the second one joins the result', async () => {
      await startPair('a.txt', 'b.txt');
      await finished();
      const { status, subtasks } = await plan();
      expect(status).toBe('completed');
      expect(subtasks.map((s) => s.checks?.together)).toEqual([true, true]);
      const fixes = fs.readFileSync(file('fixes.txt'), 'utf8').split('=====');
      expect(fixes).toHaveLength(2);
      expect(fixes[0]).toContain('Your work passed the tests alone');
      expect(fixes[0]).toContain('a and b do not fit');
      expect([await result('a.txt'), await result('b.txt')]).toEqual(['good', 'two']);
      // a, b, both, the result without b, and the fix. The same files are not tested again.
      expect(testRuns()).toBe(5);
      // The folder of the second job shows only what it did itself.
      const task = (await rpc('task.list', {})).find((t) => t.id === subtasks[1]!.taskId)!;
      const changed = execFileSync('git', ['status', '--porcelain'], { cwd: task.worktreePath }).toString();
      expect(changed.match(/\S+\.txt/g)).toEqual(['a.txt', 'b.txt']);
    }, 60_000);

    it('does not let work join when the plan stops during that test', async () => {
      fs.writeFileSync(file('slow'), '');
      await startPair('a.txt', 'b.txt');
      const second = async () => (await plan()).subtasks[1]!;
      await until(async () => (await second()).checks?.stage === 'test' && testRuns() === 3);
      const { id } = await plan();
      await rpc('orchestration.cancel', { orchestrationId: id });
      expect((await second()).status).toBe('cancelled');
      expect(await resultFiles()).toEqual(['a.txt']);
      fs.rmSync(file('slow'));
      await rpc('orchestration.execute', { orchestrationId: id });
      await finished();
      expect((await plan()).status).toBe('completed');
      expect([await result('a.txt'), await result('b.txt')]).toEqual(['good', 'two']);
      expect(fs.readFileSync(file('workers.txt'), 'utf8').match(/job-b WRITE/g)).toHaveLength(1);
    }, 60_000);

    it('tests again after a conflict was settled', async () => {
      await startPair('shared.txt', 'shared.txt');
      await finished();
      expect((await plan()).status).toBe('completed');
      expect(fs.readFileSync(file('workers.txt'), 'utf8')).toContain('conflict markers');
      expect(fs.readFileSync(file('fixes.txt'), 'utf8')).toContain('a and b do not fit');
      expect((await result('shared.txt')).split(/\s+/).sort()).toEqual(['one', 'two']);
      expect((await plan()).subtasks[1]!.conflict).toBeUndefined();
    }, 60_000);

    it('sets up the first tests on request, runs them from then on and lets them grow', async () => {
      await rpc('settings.update', { reviewJobs: true });
      const made = await makePlan(planText([job('job-b')]));
      expect(fs.readFileSync(file('planner.txt'), 'utf8')).not.toContain('## Tests');
      const script = JSON.stringify({ scripts: { test: 'node a.test.js' } });
      const jobs = [
        job('job-a', { prompt: `job-a WRITE a.test.js process.exit(0) WRITE package.json ${script.replaceAll(' ', '\\u0020')}` }),
        job('job-b', { prompt: 'job-b WRITE b.js 1', after: [1] }),
      ];
      fs.writeFileSync(file('plan.json'), planText(jobs));
      await rpc('orchestration.revise', { orchestrationId: made.id, text: 'Tests first.', kind: 'tests' });
      await until(async () => (await plan()).status !== 'planning');
      expect(fs.readFileSync(file('planner.txt'), 'utf8')).toContain('- Tests first. Subtask 1 sets up');
      go('a', 'b');
      await rpc('orchestration.execute', { orchestrationId: made.id });
      await finished();
      const { subtasks } = await plan();
      expect(subtasks.map((s) => [s.checks?.tests?.state, s.checks?.testFiles])).toEqual([
        ['passed', 1],
        ['passed', 0],
      ]);
      expect((await rpc('project.list', {}))[0]!.checks).toEqual({ test: 'npm run test', setup: 'npm install' });
      expect(fs.readFileSync(file('workers.txt'), 'utf8')).toContain('add or update the tests');
      const reviews = fs.readFileSync(file('reviews.txt'), 'utf8').split('=====');
      expect(reviews[0]).toContain('Test files in this diff: a.test.js');
      expect(reviews[1]).toContain('No test file was added or changed.');
    }, 90_000);

    it('sees code without tests and leaves them alone when told to', async () => {
      const repo = file('repo');
      const task = await rpc('task.create', { projectId, title: 'T', provider: 'claude', useWorktree: false } as never);
      const lacks = async () => (await rpc('task.lacksTests', { taskId: task.id })).lacksTests;
      fs.writeFileSync(path.join(repo, 'page.html'), 'x');
      expect(await lacks()).toBe(false);
      fs.writeFileSync(path.join(repo, 'app.js'), 'x');
      expect(await lacks()).toBe(true);
      fs.writeFileSync(path.join(repo, 'app.test.js'), 'x');
      expect(await lacks()).toBe(false);
      expect((await rpc('project.setGrowTests', { projectId, grow: false })).growTests).toBe(false);
      expect((await rpc('project.setGrowTests', { projectId, grow: true })).growTests).toBeUndefined();
    });

    it('goes on with the checks, not with the job, after a stop', async () => {
      const orchestrationId = await start('good', [], `${node} -e "setTimeout(() => {}, 20000)"`);
      await until(async () => (await first()).checks?.stage === 'test');
      await rpc('orchestration.cancel', { orchestrationId });
      expect((await first()).status).toBe('cancelled');
      await rpc('project.setChecks', { projectId, checks: { test: `${node} -e "0"`, setup: '' } });
      await rpc('orchestration.execute', { orchestrationId });
      await finished();
      expect((await plan()).status).toBe('completed');
      expect(await kinds()).toEqual(['author', 'verify']);
    }, 60_000);
  });

  it('starts nothing new on a low quota until the user goes on, and finishes what runs', async () => {
    await rpc('settings.update', { maxParallelJobs: 1 });
    const made = await makePlan(
      planText([job('job-a'), job('job-b'), job('job-c', { provider: 'codex' })]),
    );
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await jobs('running pending pending');
    used = { claude: 84, codex: 30 };
    await rpc('cli.usage', { refresh: true });
    go('a', 'c');
    // The running job ends, a job on another CLI still starts, the next one on this CLI does not.
    await jobs('done pending done');
    const held = await plan();
    expect(held).toMatchObject({ status: 'running', quotaHold: { provider: 'claude', left: 16 } });
    go('b');
    const goneOn = await rpc('orchestration.goOn', { orchestrationId: made.id });
    expect(goneOn.quotaHold).toBeUndefined();
    await finished();
    expect((await plan()).status).toBe('completed');
  }, 60_000);

  it('plans from a conversation and makes the plan again for a wish of the user', async () => {
    const task = await rpc('task.create', {
      projectId, kind: 'workspace', title: 'Talk', provider: 'claude', useWorktree: false,
    });
    go('t');
    await rpc('task.run', { taskId: task.id, prompt: 'talk about job-t' });
    await until(async () => (await rpc('run.list', { taskId: task.id }))[0]?.status === 'success');
    fs.writeFileSync(file('note.txt'), 'hi');
    const guests = [{ key: 'g', role: 'Tester', instructions: 'Test.' }];
    fs.writeFileSync(file('plan.json'), planText([job('job-a', { bot: 'g' })], guests));
    const { id } = await rpc('orchestration.plan', {
      projectId, goal: 'Goal', plannerProvider: 'claude', fromTaskId: task.id, attachments: [file('note.txt')],
    });
    await until(async () => (await plan()).status === 'awaiting_approval');
    const first = await plan();
    expect(fs.readFileSync(file('planner.txt'), 'utf8')).toMatch(/said before[^]*talk about job-t/);

    const again = [{ ...guests[0]!, key: 'guest-1' }];
    fs.writeFileSync(file('plan.json'), planText([job('job-a', { bot: 'guest-1' }), job('job-b')], again));
    expect((await rpc('orchestration.revise', { orchestrationId: id, text: 'Add b' })).status).toBe('planning');
    await until(async () => (await plan()).status === 'awaiting_approval');
    const prompt = fs.readFileSync(file('planner.txt'), 'utf8');
    expect(prompt).toMatch(/Your plan so far[^]*"bot":"guest-1"[^]*- Add b/);
    const second = await plan();
    expect(second.subtasks).toHaveLength(2);
    expect(second.guests[0]).toEqual(first.guests[0]);

    // An answer nobody can read must not cost the user the plan.
    fs.writeFileSync(file('plan.json'), 'Sorry, no.');
    await rpc('orchestration.revise', { orchestrationId: id, text: 'Nonsense' });
    await until(async () => (await plan()).status === 'awaiting_approval');
    const third = await plan();
    expect(third.subtasks).toEqual(second.subtasks);
    expect(third.requests.map((r) => Boolean(r.error))).toEqual([false, true]);

    go('a', 'b');
    await rpc('orchestration.execute', { orchestrationId: id });
    await finished();
    expect(fs.readFileSync(file('workers.txt'), 'utf8')).toMatch(/job-a[^]*Attached files:\n- .*note\.txt/);
    await expect(rpc('orchestration.revise', { orchestrationId: id, text: 'x' })).rejects.toThrow('already started');
  }, 60_000);

  it('interrupts a bot for an urgent message and takes unread ones back', async () => {
    const made = await makePlan(planText([job('job-a'), job('job-b', { after: [1] })]));
    const [a] = made.subtasks.map((s) => s.id) as [string];
    const { id } = made;
    await rpc('orchestration.execute', { orchestrationId: id });
    await until(async () => (await rpc('health', {})).activeRuns === 1);
    const wrong = await rpc('orchestration.message', { orchestrationId: id, text: 'wrong' });
    await rpc('orchestration.unsend', { orchestrationId: id, messageId: wrong.messages[0]!.id });
    expect((await plan()).messages).toEqual([]);

    const first = await rpc('orchestration.message', { orchestrationId: id, text: 'urgent job-a WRITE a.txt x', jobIds: [a] });
    await rpc('orchestration.sendNow', { orchestrationId: id, messageId: first.messages[0]!.id });
    await until(async () => (await plan()).messages[0]?.unreadBy.length === 0);
    expect((await plan()).subtasks.map((s) => s.status)).toEqual(['running', 'pending']);
    const taken = await rpc('orchestration.unsend', { orchestrationId: id, messageId: first.messages[0]!.id }).catch(String);
    expect(taken).toContain('already read');
    const { taskId } = (await plan()).subtasks[0]!;
    const runs = await rpc('run.list', { taskId: taskId! });
    expect(runs.map((r) => r.status)).toEqual(['cancelled', 'running']);
    expect(runs[1]?.prompt).toMatch(/interrupted your last step[^]*urgent/);
    go('a', 'b');
    await finished();
    expect((await plan()).status).toBe('completed');
    expect(await resultFiles()).toEqual(['a.txt']);
  }, 60_000);

  it('starts nothing for a message to everyone after the user stopped the plan', async () => {
    const made = await makePlan(planText([job('job-a'), job('job-b')]));
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await until(async () => (await rpc('health', {})).activeRuns === 2);
    const write = (text: string, jobIds?: string[]) =>
      rpc('orchestration.message', { orchestrationId: made.id, text, jobIds });
    await write('unread', [made.subtasks[0]!.id]);
    await rpc('orchestration.cancel', { orchestrationId: made.id });
    await write('for later');
    expect(await plan()).toMatchObject({ status: 'cancelled' });
    expect((await rpc('health', {})).activeRuns).toBe(0);

    // Written to one bot, it is a wish to go on.
    go('a', 'b');
    await write('go on', [made.subtasks[1]!.id]);
    await finished();
    expect((await plan()).subtasks.map((s) => s.status)).toEqual(['cancelled', 'done']);
    await rpc('orchestration.execute', { orchestrationId: made.id });
    await finished();
    const { taskId } = (await plan()).subtasks[0]!;
    const last = (await rpc('run.list', { taskId: taskId! })).at(-1);
    expect(last?.prompt).toContain('unread\n\nfor later');
  }, 60_000);
});
