import {
  getOpenQuestion,
  type CheckResult,
  type Orchestration,
  type OrchestrationSubtask,
} from '@kumpanya/protocol';

export type StageState = 'open' | 'now' | 'done' | 'failed' | 'skipped';

export interface JobStages {
  build: StageState;
  test: StageState;
  review: StageState;
}

const ofResult = (result: CheckResult | undefined): StageState =>
  !result ? 'open' : result.state === 'passed' ? 'done' : result.state;

/** How far a job is on its way from the work to the result of the plan. */
export function stagesOf(job: OrchestrationSubtask): JobStages {
  const { status, checks } = job;
  const isAtWork = status === 'running';
  const isTesting = isAtWork && checks?.stage === 'test';
  const isInReview = isAtWork && checks?.stage === 'review';
  if (status === 'done' && !checks) return { build: 'done', test: 'skipped', review: 'skipped' };
  // A question of the app comes after the work, one of the bot in the middle of it.
  const isBuilt = isTesting || isInReview || status === 'done' || Boolean(getOpenQuestion(job)?.accept);
  return {
    build: isBuilt ? 'done' : isAtWork ? 'now' : status === 'error' ? 'failed' : 'open',
    test: isTesting ? 'now' : ofResult(checks?.tests),
    review: isInReview ? 'now' : ofResult(checks?.review),
  };
}

export interface PlanStage {
  id: 'plan' | keyof JobStages;
  label: string;
  state: StageState;
  /** Jobs that are through, out of all. */
  count?: number;
}

/** The way of a whole plan. A stage is over when every job is through it. */
export function stagesOfPlan(plan: Orchestration): PlanStage[] {
  const jobs = plan.subtasks.map(stagesOf);
  const stage = (id: keyof JobStages, label: string): PlanStage => {
    const states = jobs.map((job) => job[id]);
    const count = states.filter((s) => s === 'done' || s === 'skipped').length;
    const state: StageState = states.includes('now')
      ? 'now'
      : states.includes('failed')
        ? 'failed'
        : count < jobs.length
          ? 'open'
          : states.every((s) => s === 'skipped')
            ? 'skipped'
            : 'done';
    return { id, label, state, count };
  };
  return [
    { id: 'plan', label: 'Plan', state: 'done' },
    stage('build', 'Build'),
    stage('test', 'Test'),
    stage('review', 'Review'),
  ];
}

/** What a bot or the app does with a job that is at work. */
export function describeWork(job: OrchestrationSubtask): string {
  if (job.checks?.stage === 'test') return 'Testing';
  if (job.checks?.stage === 'review') return 'In review';
  if (job.checks?.stage === 'fix') return 'Fixing';
  return 'Working';
}
