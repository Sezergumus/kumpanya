import {
  getOpenQuestion,
  INTERRUPTION_START,
  guestAsBot,
  REVIEW_FAILED_START,
  TESTS_FAILED_START,
  TOGETHER_FAILED_START,
  splitPromptAttachments,
  type AgentEvent,
  type Bot,
  type Orchestration,
  type PlanMessage,
  type RunRecord,
} from '@kumpanya/protocol';
import { canInterrupt } from './queue';
import { activityOf, answerOf, type TalkItem } from './crew';

/** An item of the chat and the jobs it belongs to. Without jobs it concerns the whole plan. */
export interface PlanTalkItem {
  item: TalkItem;
  jobIds: readonly string[];
}

/** The crew with the guests of a plan. */
export function botsOfPlan(plan: Orchestration, bots: readonly Bot[]): Bot[] {
  const guests = plan.guests.flatMap((guest) => {
    const job = plan.subtasks.find((s) => s.botId === guest.id);
    // The slug is what the user types after @ when the name has a space in it.
    const slug = guest.name.toLowerCase().replace(/\s+/g, '-');
    return job ? [{ ...guestAsBot(guest, job), slug }] : [];
  });
  return [...bots, ...guests];
}

/** Everything said in a plan by the user and the bots of all its jobs, in order. */
export function buildPlanTalk(
  plan: Orchestration,
  runsByTask: Record<string, RunRecord[]>,
  eventsByRun: Record<string, AgentEvent[]>,
  crew: readonly Bot[],
): PlanTalkItem[] {
  const bots = botsOfPlan(plan, crew);
  const botById = (id: string | undefined | null) => bots.find((b) => b.id === id) ?? null;
  const botOf = (run: RunRecord | undefined) => botById(run?.botId);
  const allJobs = plan.subtasks.map((s) => s.id);
  const timed: Array<PlanTalkItem & { at: string }> = [];
  const activity: PlanTalkItem[] = [];

  timed.push({
    at: plan.createdAt,
    jobIds: allJobs,
    item: { type: 'message', id: 'goal', from: 'user', to: 'all', text: splitPromptAttachments(plan.goal).text },
  });
  for (const { id, at, text, error } of plan.requests) {
    timed.push({
      at,
      jobIds: allJobs,
      item: {
        type: 'message',
        id,
        from: 'user',
        to: 'all',
        text,
        unread: error && `${error} The plan is as it was.`,
      },
    });
  }

  const canSendNow = (message: PlanMessage) =>
    plan.subtasks.some(
      (s) =>
        message.unreadBy.includes(s.id) &&
        canInterrupt(s) &&
        (s.taskId ? runsByTask[s.taskId] : undefined)?.some((r) => r.status === 'running'),
    );

  for (const message of plan.messages) {
    const [first] = plan.subtasks.filter((s) => message.jobIds.includes(s.id));
    timed.push({
      at: message.at,
      jobIds: message.jobIds,
      item: {
        type: 'message',
        id: message.id,
        from: 'user',
        to: message.toAll ? 'all' : botById(first?.botId),
        text: splitPromptAttachments(message.text).text,
        job: !message.toAll && message.jobIds.length === 1 ? first?.title : undefined,
        waiting: message.unreadBy.length > 0 ? { canSendNow: canSendNow(message) } : undefined,
        unread: describeUnread(plan, message, (id) => botById(id)?.name ?? 'the bot'),
      },
    });
  }

  for (const job of plan.subtasks) {
    const open = getOpenQuestion(job);
    for (const { id, at, text, options, accept } of job.questions ?? []) {
      timed.push({
        at,
        jobIds: [job.id],
        item: {
          type: 'message',
          id,
          from: accept ? 'app' : botById(job.botId),
          to: 'user',
          text,
          taskId: job.taskId ?? undefined,
          job: job.title,
          question: id === open?.id ? { jobId: job.id, options } : undefined,
        },
      });
    }
    const runs = (job.taskId && runsByTask[job.taskId]) || [];
    for (const run of runs) {
      if (run.kind !== 'author' && run.kind !== 'ask') continue;
      const events = eventsByRun[run.id] ?? [];
      const bot = botOf(run);
      const isAsk = run.kind === 'ask';
      const other = isAsk ? botOf(runs.find((r) => r.id === run.parentRunId)) : 'user';
      const add = (at: string, item: TalkItem) => timed.push({ at, jobIds: [job.id], item });
      const isOwn = isAsk || (job.runIds && !job.runIds.includes(run.id));
      if (isOwn) {
        const text = isAsk ? run.prompt : splitPromptAttachments(run.prompt).text;
        add(run.startedAt, {
          type: 'message',
          id: `${run.id}:q`,
          from: other,
          to: bot,
          text,
          taskId: job.taskId ?? undefined,
          job: isAsk ? undefined : job.title,
        });
      } else if (run.prompt.startsWith(TOGETHER_FAILED_START)) {
        add(run.startedAt, {
          type: 'note',
          id: `${run.id}:f`,
          text: `${job.title} fails the tests together with the other jobs, ${bot?.name ?? 'the bot'} fixes it`,
        });
      } else if (run.prompt.startsWith(TESTS_FAILED_START) || run.prompt.startsWith(REVIEW_FAILED_START)) {
        const what = run.prompt.startsWith(TESTS_FAILED_START) ? 'The tests failed' : 'The review found problems';
        add(run.startedAt, {
          type: 'note',
          id: `${run.id}:f`,
          text: `${what} in ${job.title}, ${bot?.name ?? 'the bot'} fixes it`,
        });
      } else if (run.prompt.startsWith(job.prompt)) {
        add(run.startedAt, {
          type: 'note',
          id: `${run.id}:s`,
          text: `${bot?.name ?? 'A bot'} started ${job.title}`,
        });
      }
      if (run.status === 'running') {
        const now = activityOf(run, runs, events, botOf);
        if (now) activity.push({ jobIds: [job.id], item: now });
      } else if (run.status === 'cancelled' && wasInterrupted(run, runs)) {
        add(run.completedAt ?? run.startedAt, {
          type: 'note',
          id: `${run.id}:i`,
          text: `${bot?.name ?? 'The bot'} stopped to read your message`,
        });
      } else {
        const answer = answerOf(run, events, bot, other);
        add(run.completedAt ?? run.startedAt, {
          ...answer,
          taskId: job.taskId ?? undefined,
          job: isAsk ? answer.job : job.title,
        });
      }
    }
  }
  timed.sort((a, b) => a.at.localeCompare(b.at));
  return [...timed, ...activity];
}

/** The bot stopped for a message and went on, which is no failure. */
function wasInterrupted(run: RunRecord, runs: readonly RunRecord[]): boolean {
  const next = runs.slice(runs.indexOf(run) + 1).find((r) => r.kind === 'author');
  return run.kind === 'author' && Boolean(next?.prompt.startsWith(INTERRUPTION_START));
}

function describeUnread(
  plan: Orchestration,
  message: PlanMessage,
  nameOf: (botId: string | undefined) => string,
): string | undefined {
  const unread = plan.subtasks.filter((s) => message.unreadBy.includes(s.id));
  if (unread.length === 0) return undefined;
  const names = (jobs: typeof unread) =>
    new Intl.ListFormat('en').format(new Set(jobs.map((s) => nameOf(s.botId))));
  const asking = unread.filter(getOpenQuestion);
  if (asking.length > 0) return `${names(asking)} will read this together with your answer`;
  if (plan.status === 'running') {
    // Whoever is at work now reads it first, the others with their job.
    const working = unread.filter((s) => s.status === 'running');
    if (working.length > 0) return `${names(working)} will read this after the current step`;
    const pending = unread.filter((s) => s.status === 'pending');
    if (pending.length > 0) return `${names(pending)} will read this when the job starts`;
  }
  return `Not read yet by ${names(unread)}`;
}
