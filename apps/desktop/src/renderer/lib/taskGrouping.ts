import type { RunRecord, Task } from '@kumpanya/protocol';

export type TaskBucket = 'needs_you' | 'running' | 'ready' | 'answered' | 'idle' | 'done';

export type BotStatusTone = 'muted' | 'running' | 'waiting' | 'error' | 'ok';

export interface BotStatusInfo {
  label: string;
  isRunning: boolean;
  tone: BotStatusTone;
}

export function taskHasChanges(task: Task): boolean {
  return task.changedFilesCount > 0 || task.diffAdded > 0 || task.diffRemoved > 0;
}

/**
 * Pure task grouping rules in strict priority order:
 * 1. running -> Running
 * 2. settled -> Done
 * 3. error -> Needs you
 * 4. latest verdict concerns or fail -> Needs you
 * 5. verified -> Ready to review
 * 6. has changes -> Ready to review
 * 7. messages in the queue that wait after a stop or a restart -> Needs you
 * 8. waiting without changes -> Answered: the bot is done and asked for nothing
 * 9. otherwise -> Idle
 */
export function getTaskBucket(task: Task): TaskBucket {
  if (task.status === 'running') return 'running';
  if (task.status === 'settled') return 'done';
  if (task.status === 'error') return 'needs_you';
  if (task.latestVerifyVerdict === 'concerns' || task.latestVerifyVerdict === 'fail') {
    return 'needs_you';
  }
  if (task.status === 'verified') return 'ready';
  if (taskHasChanges(task)) return 'ready';
  if (task.queue?.length) return 'needs_you';
  if (task.status === 'waiting') return task.kind === 'chat' ? 'idle' : 'answered';
  return 'idle';
}

/** Why a task is in the "Needs you" group, in the same priority order as getTaskBucket. */
export function getNeedsYouReason(task: Task): { label: string; tone: 'error' | 'waiting' } {
  if (task.latestVerifyVerdict === 'fail') return { label: 'Review failed', tone: 'error' };
  if (task.status === 'error') return { label: 'Run failed', tone: 'error' };
  if (task.latestVerifyVerdict === 'concerns') {
    return { label: 'Review raised concerns', tone: 'waiting' };
  }
  if (task.queue?.length) return { label: 'Messages not sent yet', tone: 'waiting' };
  return { label: 'Waits for you', tone: 'waiting' };
}

export function getLatestAuthorRun(runs: readonly RunRecord[] | undefined): RunRecord | undefined {
  if (!runs || runs.length === 0) return undefined;
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = runs[i];
    if (run && run.kind === 'author') return run;
  }
  return undefined;
}

/** Bots with a running job, wherever it runs: their own chat, a plan or a teammate's task. */
export function getWorkingBotIds(runsByTask: Record<string, RunRecord[]>): Set<string> {
  const ids = new Set<string>();
  for (const runs of Object.values(runsByTask)) {
    for (const run of runs) {
      if (run.status === 'running' && run.botId) ids.add(run.botId);
    }
  }
  return ids;
}

export function getBotStatusInfo(
  task: Task | undefined,
  latestAuthorRun: RunRecord | undefined,
  working = false,
): BotStatusInfo {
  if (working && task?.status !== 'running') {
    return { label: 'Working in a task', isRunning: true, tone: 'running' };
  }
  if (!task) {
    return { label: 'Has not run yet', isRunning: false, tone: 'muted' };
  }
  if (task.status === 'running') {
    return { label: 'Working', isRunning: true, tone: 'running' };
  }
  if (task.status === 'error') {
    return { label: 'Failed', isRunning: false, tone: 'error' };
  }
  if (task.status === 'waiting') {
    if (latestAuthorRun?.status === 'cancelled') {
      return { label: 'Waiting for you', isRunning: false, tone: 'waiting' };
    }
    if (latestAuthorRun?.status === 'error') {
      return { label: 'Failed', isRunning: false, tone: 'error' };
    }
    return { label: 'Finished', isRunning: false, tone: 'muted' };
  }
  if (task.status === 'verified') {
    return { label: 'Verified', isRunning: false, tone: 'ok' };
  }
  if (task.status === 'settled') {
    return { label: 'Done', isRunning: false, tone: 'muted' };
  }
  const hasRun = Boolean(latestAuthorRun || task.sessionId);
  return {
    label: hasRun ? 'Idle' : 'Has not run yet',
    isRunning: false,
    tone: 'muted',
  };
}
