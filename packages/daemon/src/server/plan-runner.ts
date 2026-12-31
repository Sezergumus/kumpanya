import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  getFinalText,
  getLowQuota,
  getOpenQuestion,
  type CliUsageSummary,
  type LowQuota,
  type JobQuestion,
  type ProjectChecks,
  type Orchestration,
  type OrchestrationSubtask,
  type OrchestrationSubtaskStatus,
  type PlanMessage,
  type Project,
  type RunRecord,
  type Task,
  type VerificationRecord,
  REVIEW_FAILED_START,
  TESTS_FAILED_START,
  TOGETHER_FAILED_START,
  type CheckResult,
  type JobChecks,
  isTestableFile,
  isTestFile,
} from '@kumpanya/protocol';
import type { DaemonStore } from '../db/store.js';
import {
  closeConflict,
  combineSnapshots,
  dropConflict,
  getHead,
  listChangedFiles,
  moveOnto,
  openConflict,
  pinSnapshot,
  restoreWork,
  showSnapshot,
  takeSnapshot,
  treeOf,
} from '../git/plan-merge.js';
import { suggestChecks } from '../git/project-run.js';
import { createWorktree, removeWorktree } from '../git/worktree.js';
import { interruptionNote } from './interruption.js';
import { findUnplannedRisk } from './job-risks.js';
import { runTests } from './job-tests.js';

/** After this many failures of the tests, or of the review, the user decides. */
const MAX_CHECK_FAILS = 2;
/** How often a bot may try to settle a conflict before the user has to look. */
const MAX_CONFLICT_ROUNDS = 2;
const MAX_REPORT_LENGTH = 1500;
/** Files show what happened in the folder. For everything else the bot has to know the limit. */
const STAY_INSIDE =
  'Work only in this folder. Do not change anything outside it, such as a real database, a live site or a remote repository, unless the text above asks for it.';

const KEEP_CHANGES = 'Keep them';
const ACCEPT_WORK = 'Leave it as it is';
const BROKEN_TESTS = 'They also fail without the work of this job';
const NO_TESTS_HERE = 'This job started before the project had tests';
const MAX_SHOWN_OUTPUT = 1200;
const KEEP_TESTS = 'Do not remove or weaken tests to make them pass. Change nothing else.';

type Job = OrchestrationSubtask;

/** The user asked for the first tests of the project as part of this plan. */
const addsFirstTests = (orch: Orchestration) =>
  orch.requests.some((r) => r.kind === 'tests' && !r.error);

/** What still has to happen before the work of a job is in the result. */
type JoinStep = { conflicts: string[] } | { untested: string; folder: string };

export interface PlanHost {
  store: DaemonStore;
  /** Starts the bot of a job. Throws when it cannot start. */
  startRun: (job: Job, taskId: string, prompt: string, runId: string) => void;
  isBusy: (taskId: string) => boolean;
  /** Stops the bot of a job. What it changed stays. */
  stopRun: (taskId: string) => void;
  /** What is left of the CLIs. Null while that is being read, `next` is called again after it. */
  usage: () => readonly CliUsageSummary[] | null;
  isClosing: () => boolean;
  planChanged: (orch: Orchestration) => void;
  taskChanged: (task: Task) => void;
  projectChanged: (project: Project) => void;
  refreshDiff: (task: Task) => Promise<Task>;
  /** Lets another CLI read the work of a job. Null when none could. */
  review: (job: Job, taskId: string, instructions: string) => Promise<VerificationRecord | null>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Runs the jobs of plans in order and combines their work in one result task. */
export class PlanRunner {
  /** Git work in one repository happens one step at a time. */
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly pending = new Set<Promise<unknown>>();
  /** Jobs whose bot was stopped to read a message, not to end its work. */
  private readonly interrupted = new Set<string>();
  /** Jobs whose work is being tested or reviewed. */
  private readonly checking = new Map<string, AbortController>();
  /** Tests run one after another. Several at once would slow each other down until they fail. */
  private testTurn: Promise<unknown> = Promise.resolve();
  /** Plans whose tests fail on what a job started from. */
  private readonly brokenTests = new Set<string>();

  constructor(private readonly host: PlanHost) {}

  /** Resolves when no Git work is left. */
  async settle(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled(this.pending);
  }

  /** Creates the result task and starts the first jobs. */
  async start(orch: Orchestration): Promise<void> {
    const { store } = this.host;
    const project = store.getProject(orch.projectId)!;
    const wt = await this.inTurn(project.id, () =>
      createWorktree(
        project.path,
        orch.title,
        project.baseBranch,
        store.getSettings().worktreeRoot,
        store.kumpanyaHome,
      ),
    );
    const head = await getHead(wt.worktreePath);
    if (store.getOrchestration(orch.id)?.status !== orch.status) {
      await removeWorktree(project.path, wt.worktreePath, wt.branchName);
      throw new Error('The plan changed while it was starting.');
    }
    const task = store.createTask({
      projectId: project.id,
      kind: 'workspace',
      permissionMode: 'auto',
      title: orch.title,
      provider: orch.plannerProvider,
      model: orch.plannerModel ?? null,
      effort: null,
      branchName: wt.branchName,
      worktreePath: wt.worktreePath,
      baseBranch: wt.baseBranch,
      useWorktree: true,
    });
    const { subtasks, guests } = store.getOrchestration(orch.id)!;
    store.updateOrchestration(orch.id, {
      resultTaskId: task.id,
      resultCommit: head,
      guests: guests.filter((guest) => subtasks.some((s) => s.botId === guest.id)),
    });
    this.save(orch.id, subtasks);
    this.host.taskChanged(task);
    this.next();
  }

  /** Runs the jobs that failed or were stopped once more, and the ones behind them. */
  resume(orch: Orchestration): void {
    const task = this.host.store.getTask(orch.resultTaskId ?? '');
    if (!task || !fs.existsSync(task.worktreePath)) {
      throw new Error('The result of this plan was merged or deleted. Make a new plan.');
    }
    this.save(
      orch.id,
      orch.subtasks.map((s) =>
        s.status === 'error' || s.status === 'cancelled'
          ? {
              ...s,
              status: 'pending',
              error: undefined,
              ...(s.checks ? { checks: { ...s.checks, testFails: 0, reviewFails: 0 } } : {}),
            }
          : s,
      ),
    );
    this.next();
  }

  /** Starts jobs of all plans, the oldest plan first, up to the limit in the settings. */
  next(): void {
    const { store } = this.host;
    // While the daemon closes, a stopped job must not make room for the next one.
    if (this.host.isClosing()) return;
    const limit = store.getSettings().maxParallelJobs;
    const active = store
      .listOrchestrations()
      .filter((o) => o.status === 'running')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let room =
      limit - active.flatMap((o) => o.subtasks).filter((s) => s.status === 'running').length;
    for (const orch of active) {
      // Answered questions come first, their bots are in the middle of something.
      const answered = orch.subtasks.filter(isAnswered);
      let hold: LowQuota | undefined;
      for (const job of [...answered, ...orch.subtasks]) {
        if (room <= 0) return;
        const goesOn = isAnswered(job);
        if (!goesOn && (job.status !== 'pending' || !isUnlocked(job, orch.subtasks))) continue;
        if (job.taskId && this.host.isBusy(job.taskId)) continue;
        if (this.read(orch.id, job.id).job.status !== job.status) continue;
        if (!goesOn) {
          // Work that has begun is finished in any case, only new work waits.
          const usage = this.host.usage();
          if (!usage) return;
          const low = getLowQuota(usage, job.provider, job.model);
          if (low && !orch.quotaAccepted.includes(low.id)) {
            hold ??= low;
            continue;
          }
        }
        room -= 1;
        this.patch(orch.id, job.id, { status: 'running' });
        this.track(goesOn ? this.goOn(orch.id, job.id) : this.startJob(orch.id, job.id));
      }
      if (hold?.id !== orch.quotaHold?.id || hold?.left !== orch.quotaHold?.left) {
        const updated = store.updateOrchestration(orch.id, { quotaHold: hold ?? null });
        if (updated) this.host.planChanged(updated);
      }
    }
  }

  /** The user wants the plan to go on although a limit is low. */
  acceptQuota(orch: Orchestration): void {
    if (!orch.quotaHold) return;
    this.host.store.updateOrchestration(orch.id, {
      quotaHold: null,
      quotaAccepted: [...orch.quotaAccepted, orch.quotaHold.id],
    });
    this.next();
  }

  /** Notes down what a bot wants to know. Its run ends, and the answer starts the next one. */
  askUser(planId: string, jobId: string, text: string, options: string[]): void {
    const { job } = this.read(planId, jobId);
    if (getOpenQuestion(job)) {
      throw new Error('Your last question is still open. End your turn, the answer comes to you.');
    }
    const question = {
      id: `q_${crypto.randomUUID()}`,
      at: new Date().toISOString(),
      text,
      options,
    };
    this.patch(planId, jobId, {
      questions: [...(job.questions ?? []), question],
      openQuestionId: question.id,
    });
  }

  /** The app itself needs a decision. The accepting answer needs no further work of the bot. */
  private holdJob(
    planId: string,
    jobId: string,
    question: Pick<JobQuestion, 'text' | 'options' | 'accept' | 'risks' | 'work'>,
  ): void {
    const { job } = this.read(planId, jobId);
    const id = `q_${crypto.randomUUID()}`;
    this.patch(planId, jobId, {
      questions: [...(job.questions ?? []), { ...question, id, at: new Date().toISOString() }],
      openQuestionId: id,
      ...(job.status === 'running' ? { status: 'waiting' } : {}),
    });
  }

  /** Passes on what the user wrote: at once to a bot that is free, else after its current run. */
  sendMessage(
    orch: Orchestration,
    text: string,
    jobIds?: readonly string[],
    now = false,
  ): void {
    const { store } = this.host;
    const result = store.getTask(orch.resultTaskId ?? '');
    if (!result || result.status === 'settled' || !fs.existsSync(result.worktreePath)) {
      throw new Error('This plan is not at work. Its result was merged, deleted or never started.');
    }
    const jobs = orch.subtasks.filter((s) =>
      jobIds ? jobIds.includes(s.id) : s.status !== 'done',
    );
    if (jobs.length === 0) throw new Error('All jobs are done. Pick the bot you want to write to.');
    const ids = jobs.map((s) => s.id);
    const accepted = jobs.filter((s) => jobIds && getOpenQuestion(s)?.accept === text.trim());
    const messageId = `msg_${crypto.randomUUID()}`;
    store.updateOrchestration(orch.id, {
      messages: [
        ...orch.messages,
        {
          id: messageId,
          at: new Date().toISOString(),
          text,
          jobIds: ids,
          toAll: !jobIds,
          unreadBy: ids.filter((id) => !accepted.some((s) => s.id === id)),
        },
      ],
    });
    // A message to everyone does not start stopped jobs again, that is what Continue is for.
    const again = (s: Job) =>
      jobIds?.includes(s.id) && (s.status === 'error' || s.status === 'cancelled');
    this.save(
      orch.id,
      orch.subtasks.map((s) => {
        if (again(s)) return { ...s, status: 'pending', error: undefined };
        // Only words meant for this bot answer it, not a message to everyone.
        const question = jobIds?.includes(s.id) ? getOpenQuestion(s) : undefined;
        if (!question) return s;
        return {
          ...s,
          openQuestionId: undefined,
          ...(accepted.includes(s) && question.risks
            ? { allowedRisks: [...(s.allowedRisks ?? []), ...question.risks] }
            : {}),
          // From here the bot gets its full number of tries again.
          ...(s.checks
            ? {
                checks: {
                  ...s.checks,
                  testFails: 0,
                  reviewFails: 0,
                  ...(accepted.includes(s) && question.work ? { passedWork: question.work } : {}),
                },
              }
            : {}),
          questions: s.questions?.map((q) =>
            q.id === question.id ? { ...q, answerId: messageId } : q,
          ),
        };
      }),
    );
    for (const job of jobs) {
      if (job.status !== 'done') continue;
      if (accepted.includes(job)) this.track(this.finishJob(orch.id, job.id, 'success'));
      else this.deliver(orch.id, job.id);
    }
    this.next();
    if (now) this.sendNow(orch.id, messageId);
  }

  /** Stops the bots that have not read a message, so that their next run starts with it. */
  sendNow(planId: string, messageId: string): void {
    const orch = this.host.store.getOrchestration(planId);
    const message = orch?.messages.find((m) => m.id === messageId);
    for (const job of orch?.subtasks ?? []) {
      if (!message?.unreadBy.includes(job.id) || !job.taskId || !this.host.isBusy(job.taskId)) {
        continue;
      }
      // A half settled conflict would get lost, and an open question needs its answer first.
      if (job.conflict || getOpenQuestion(job) || this.checking.has(job.id)) continue;
      this.interrupted.add(job.id);
      this.host.stopRun(job.taskId);
    }
  }

  /** Takes a message back from everyone who has not read it. */
  unsend(planId: string, messageId: string): void {
    const { store } = this.host;
    const orch = store.getOrchestration(planId);
    const message = orch?.messages.find((m) => m.id === messageId);
    if (!orch || !message || message.unreadBy.length === 0) {
      throw new Error('The bot has already read this message.');
    }
    const { unreadBy } = message;
    const readBy = message.jobIds.filter((id) => !unreadBy.includes(id));
    store.updateOrchestration(planId, {
      messages:
        readBy.length === 0
          ? orch.messages.filter((m) => m !== message)
          : orch.messages.map((m) => (m === message ? { ...m, jobIds: readBy, unreadBy: [] } : m)),
    });
    this.save(
      planId,
      orch.subtasks.map((s) => {
        const question = unreadBy.includes(s.id)
          ? s.questions?.find((q) => q.answerId === messageId)
          : undefined;
        if (!question) return s;
        // Without its answer the question is open again.
        return {
          ...s,
          openQuestionId: question.id,
          questions: s.questions?.map((q) => (q === question ? { ...q, answerId: undefined } : q)),
        };
      }),
    );
  }

  /** The user stopped these jobs for good, also when they were just being interrupted. */
  forgetInterruptions(orch: Orchestration): void {
    for (const job of orch.subtasks) {
      this.interrupted.delete(job.id);
      this.checking.get(job.id)?.abort();
    }
  }

  isChecking(jobId: string): boolean {
    return this.checking.has(jobId);
  }

  stopChecks(): void {
    for (const check of this.checking.values()) check.abort();
  }

  /** Called when any run in the task of a job has ended. */
  jobEnded(taskId: string, status: RunRecord['status']): void {
    const orch = this.host.store.getOrchestrationByTaskId(taskId);
    const job = orch?.subtasks.find((s) => s.taskId === taskId);
    if (!orch?.resultTaskId || !job) return;
    this.track(this.finishJob(orch.id, job.id, status));
  }

  /** Removes the folders of the jobs. What they did is in the result, or no longer wanted. */
  async closeJobs(orch: Orchestration): Promise<void> {
    const { store } = this.host;
    const project = store.getProject(orch.projectId);
    if (!project || !orch.resultTaskId) return;
    await this.inTurn(project.id, async () => {
      for (const { taskId } of orch.subtasks) {
        const task = taskId ? store.getTask(taskId) : undefined;
        if (!task || task.status === 'settled') continue;
        await removeWorktree(project.path, task.worktreePath, task.branchName);
        const updated = store.updateTask(task.id, { status: 'settled' });
        if (updated) this.host.taskChanged(updated);
      }
      await pinSnapshot(project.path, orch.id, null);
    });
  }

  private async startJob(planId: string, jobId: string): Promise<void> {
    try {
      const { orch, job } = this.read(planId, jobId);
      const earlier = job.taskId ? this.host.store.getTask(job.taskId) : undefined;
      if (earlier && job.conflict) {
        // The work itself was finished, only the conflict is still open.
        this.patch(planId, jobId, { conflict: { ...job.conflict, round: 0 } });
        return await this.finishJob(planId, jobId, 'success', true);
      }
      const task =
        earlier && fs.existsSync(earlier.worktreePath) ? earlier : await this.openTask(orch, job);
      if (earlier === task && job.checks?.stage) {
        // The bot was done, only its work was not checked to the end.
        return await this.finishJob(planId, jobId, 'success');
      }
      // The user may have stopped the plan meanwhile.
      if (this.read(planId, jobId).job.status !== 'running' || this.host.isClosing()) return;
      this.takeMessages(planId, jobId);
      this.patch(planId, jobId, { openQuestionId: undefined });
      const written = this.read(planId, jobId).orch.messages.filter((m) =>
        m.jobIds.includes(jobId),
      );
      const wishes =
        written.length > 0
          ? `\n\n## The user added\n${written.map((m) => wordsFor(job, m)).join('\n\n')}`
          : '';
      const prompt = `${job.prompt}${this.reportsBefore(orch, job)}${wishes}\n\n${STAY_INSIDE}`;
      this.startRun(planId, job, task.id, prompt);
    } catch (err) {
      this.patch(planId, jobId, { status: 'error', error: message(err) });
      this.next();
    }
  }

  /** Brings the answer to a bot that waited for it. */
  private async goOn(planId: string, jobId: string): Promise<void> {
    try {
      if (this.deliver(planId, jobId)) return;
      if (wasAccepted(this.read(planId, jobId).job)) {
        return await this.finishJob(planId, jobId, 'success');
      }
      // Its folder or its message is gone, so the job starts from its text.
      await this.startJob(planId, jobId);
    } catch (err) {
      this.patch(planId, jobId, { status: 'error', error: message(err) });
      this.next();
    }
  }

  /** A folder for the job that already holds the work of the jobs before it. */
  private async openTask(orch: Orchestration, job: Job): Promise<Task> {
    const { store } = this.host;
    const project = store.getProject(orch.projectId)!;
    let base = '';
    const wt = await this.inTurn(project.id, async () => {
      const commit = await this.snapshotResult(orch.id);
      base = commit;
      const settings = store.getSettings();
      return createWorktree(
        project.path,
        job.title,
        commit,
        settings.worktreeRoot,
        store.kumpanyaHome,
      );
    });
    const task = store.createTask({
      projectId: project.id,
      kind: 'workspace',
      permissionMode: job.permissionMode,
      title: job.title,
      provider: job.provider,
      model: job.model ?? null,
      effort: job.effort ?? null,
      branchName: wt.branchName,
      worktreePath: wt.worktreePath,
      baseBranch: project.baseBranch,
      useWorktree: true,
    });
    this.patch(orch.id, job.id, { taskId: task.id, base });
    this.host.taskChanged(task);
    return task;
  }

  private async finishJob(
    planId: string,
    jobId: string,
    status: RunRecord['status'],
    /** Take the conflict from the start if it is still not settled. */
    reopen = false,
  ): Promise<void> {
    try {
      const { orch, job } = this.read(planId, jobId);
      const wasInterrupted = this.interrupted.delete(jobId);
      if (status !== 'success') {
        const goesOn = wasInterrupted && ['running', 'done'].includes(job.status);
        if (goesOn && this.deliver(planId, jobId, true)) return;
        // What it did before is still in the result, so a later message cannot undo "done".
        if (job.status === 'done') {
          if (status === 'error') this.deliver(planId, jobId);
          return;
        }
        this.patch(planId, jobId, { status: status === 'cancelled' ? 'cancelled' : 'error' });
        return;
      }
      if (!job.conflict && !(await this.isReady(planId, jobId))) return;
      const { outcome, wasStopped } = await this.join(planId, jobId, reopen);
      if (outcome === 'held') return;
      if (outcome === 'joined') {
        this.patch(planId, jobId, { error: undefined, conflict: undefined });
        // Jobs behind this one wait until its bot has also done what the user wrote meanwhile.
        const now = this.read(planId, jobId).job;
        if (now.status !== 'cancelled' && !wasStopped && this.deliver(planId, jobId)) return;
        const waits = now.status === 'running' && getOpenQuestion(now);
        this.patch(planId, jobId, { status: waits ? 'waiting' : 'done' });
        return;
      }
      const stopped = job.status === 'running' && this.read(planId, jobId).job.status !== 'running';
      if (stopped || wasStopped || this.host.isClosing()) {
        // New work of a finished job is not in the result yet, so "Continue" has to reach it.
        if (job.status === 'done') this.patch(planId, jobId, { status: 'cancelled' });
        return;
      }
      this.patch(planId, jobId, { status: 'running' });
      this.startRun(
        planId,
        job,
        job.taskId!,
        [
          'Other jobs of this plan changed the same lines while you worked. Git has started a merge in this folder.',
          'Resolve the conflict markers so that your change and theirs both work. Do not commit, do not abort the merge and do not change anything else.',
          `Files:\n${outcome.map((file) => `- ${file}`).join('\n')}`,
        ].join('\n\n'),
      );
    } catch (err) {
      this.patch(planId, jobId, { status: 'error', error: message(err) });
    } finally {
      this.next();
    }
  }

  /**
   * True when the work of a job may join the result. Otherwise its bot goes on, or the user has
   * to decide something first. Until then nobody else gets to see the work.
   */
  private async isReady(planId: string, jobId: string): Promise<boolean> {
    const { job } = this.read(planId, jobId);
    if (job.status !== 'running' && job.status !== 'done') return false;
    if (getOpenQuestion(job)) {
      if (job.status === 'running') this.patch(planId, jobId, { status: 'waiting' });
      return false;
    }
    if (this.deliver(planId, jobId)) return false;
    // From here a message waits, so that nobody changes the files while they are checked.
    const check = new AbortController();
    this.checking.set(jobId, check);
    try {
      return await this.passes(planId, job, check.signal);
    } catch (err) {
      if (check.signal.aborted) return false;
      throw err;
    } finally {
      this.checking.delete(jobId);
    }
  }

  /** Checks the finished work of a job. When it does not pass, the next step has been started. */
  private async passes(planId: string, job: Job, signal: AbortSignal): Promise<boolean> {
    const jobId = job.id;
    const folder = this.host.store.getTask(job.taskId ?? '')?.worktreePath;
    if (!folder) throw new Error('The task of this job was deleted.');
    const head = await getHead(folder);
    const work = await takeSnapshot(folder, [head]);
    const risk = await findUnplannedRisk(folder, job, job.base ?? head, work);
    if (!this.isAtWork(planId, jobId)) return false;
    if (risk) {
      this.holdJob(planId, jobId, {
        text: risk.question,
        options: [KEEP_CHANGES, 'Take them out again'],
        accept: KEEP_CHANGES,
        risks: risk.areas,
      });
      return false;
    }

    const tree = await treeOf(folder, work);
    if (job.checks?.passedWork === tree) return true;
    if (tree === (await treeOf(folder, job.base ?? head))) {
      if (!shouldChangeFiles(job)) return true;
      // Without it the accepting answer has no place to be kept.
      this.setChecks(planId, jobId, {});
      const words = this.lastWords(job).slice(0, MAX_REPORT_LENGTH);
      this.holdJob(planId, jobId, {
        text: `The bot stopped without changing a file.${words ? ` Its last words:\n\n${words}` : ''}\n\nHow should this go on?`,
        options: ['Try again', ACCEPT_WORK],
        accept: ACCEPT_WORK,
        work: tree,
      });
      return false;
    }
    const changed = await listChangedFiles(folder, job.base ?? head, work);
    const testFiles = changed.filter(isTestFile).length;
    this.setChecks(planId, jobId, {
      testFiles: testFiles > 0 || changed.some(isTestableFile) ? testFiles : undefined,
    });
    const problem = await this.findProblem(planId, jobId, folder, work, signal);
    if (signal.aborted || !this.isAtWork(planId, jobId)) return false;
    const { checks } = this.read(planId, jobId).job;
    if (problem === null) {
      this.setChecks(planId, jobId, { stage: undefined, testFails: 0, reviewFails: 0, passedWork: tree });
      return true;
    }
    const isReview = checks?.tests?.state !== 'failed';
    if ((isReview ? checks?.reviewFails : checks?.testFails)! >= MAX_CHECK_FAILS) {
      this.setChecks(planId, jobId, { stage: undefined });
      this.holdJob(planId, jobId, {
        text: isReview
          ? `The review still finds problems after a second try:\n\n${problem}\n\nHow should this go on?`
          : `The tests failed twice. The end of their output:\n\n\`\`\`\n${problem.slice(-MAX_SHOWN_OUTPUT)}\n\`\`\`\n\nHow should this go on?`,
        options: ['Try again', ACCEPT_WORK],
        accept: ACCEPT_WORK,
        work: tree,
      });
      return false;
    }
    if (isReview) {
      this.sendBack(
        planId,
        jobId,
        REVIEW_FAILED_START,
        `${problem}\n\nFix what is right about this. If a point is wrong, leave the code and say why in one sentence. Change nothing else.`,
      );
    } else {
      this.sendBack(
        planId,
        jobId,
        TESTS_FAILED_START,
        `\`\`\`\n${problem}\n\`\`\`\n\nFix the cause. ${KEEP_TESTS}`,
      );
    }
    return false;
  }

  /** Lets the bot of a job fix what a check found. */
  private sendBack(planId: string, jobId: string, start: string, problem: string): void {
    this.setChecks(planId, jobId, { stage: 'fix' });
    const { job } = this.read(planId, jobId);
    const task = this.host.store.getTask(job.taskId!)!;
    const intro = task.sessionId ? '' : `\n\nYour job in this folder was:\n${job.prompt}`;
    this.startRun(planId, job, task.id, `${start}.${intro}\n\n${problem}`);
  }

  /**
   * Brings the work of a job into the result. Jobs that pass alone can still break each other, so
   * the tests run on the combined files first, one job at a time. That way the result always works
   * and the next jobs start from something that does.
   */
  private async join(
    planId: string,
    jobId: string,
    reopen: boolean,
  ): Promise<{ outcome: 'joined' | 'held' | string[]; wasStopped: boolean }> {
    const { orch } = this.read(planId, jobId);
    const check = new AbortController();
    this.checking.set(jobId, check);
    const { signal } = check;
    try {
      const outcome = await this.inTurn(`join ${planId}`, async () => {
        for (;;) {
          const step = await this.inTurn(orch.projectId, () =>
            this.addToResult(planId, jobId, reopen),
          );
          if (step === null) {
            const { checks } = this.read(planId, jobId).job;
            if (checks?.tests?.state === 'passed') this.setChecks(planId, jobId, { together: true });
            return 'joined';
          }
          if ('conflicts' in step) return step.conflicts;
          this.setChecks(planId, jobId, { stage: 'test' });
          const { tests, problem } = await this.testJob(planId, jobId, step.folder, step.untested, signal);
          if (!this.isAtWork(planId, jobId)) return 'held';
          if (problem !== undefined) {
            this.sendBack(
              planId,
              jobId,
              TOGETHER_FAILED_START,
              `\`\`\`\n${problem}\n\`\`\`\n\nThis folder now holds the changes of the other jobs too. Fix it so that yours and theirs both work, and do not take theirs back. ${KEEP_TESTS}`,
            );
            return 'held';
          }
          const passedWork = await treeOf(step.folder, step.untested);
          this.setChecks(planId, jobId, { stage: undefined, tests, passedWork });
          // The user may have changed the result meanwhile, so it is combined once more.
        }
      });
      // A stop does not take back finished work, but nothing new may start after it.
      return { outcome, wasStopped: signal.aborted };
    } catch (err) {
      if (signal.aborted) return { outcome: 'held', wasStopped: true };
      throw err;
    } finally {
      this.checking.delete(jobId);
    }
  }

  /** Runs the tests of the project in the folder of a job. The problem is set when they failed. */
  private async testJob(
    planId: string,
    jobId: string,
    folder: string,
    work: string,
    signal: AbortSignal,
  ): Promise<{ tests: CheckResult; problem?: string }> {
    const { orch, job } = this.read(planId, jobId);
    let { checks } = this.host.store.getProject(orch.projectId) ?? {};
    if (addsFirstTests(orch)) {
      const found = await suggestChecks(folder);
      if (!found.test) return { tests: { state: 'skipped', note: NO_TESTS_HERE } };
      if (!checks?.test) {
        // Asking for the tests was the permission to run them.
        checks = found;
        const project = this.host.store.setProjectChecks(orch.projectId, found);
        if (project) this.host.projectChanged(project);
      }
    }
    const broken: CheckResult = { state: 'skipped', note: BROKEN_TESTS };
    if (this.brokenTests.has(planId)) return { tests: broken };
    if (!checks?.test) {
      return { tests: { state: 'skipped', note: 'No test command is set for this project' } };
    }
    const turn = this.testTurn.then(async () => {
      const result = await runTests(folder, checks, signal).finally(() => restoreWork(folder, work));
      if (result.ok || (await this.testsWork(orch, job, checks, signal))) return result;
      this.brokenTests.add(planId);
      return null;
    });
    this.testTurn = turn.catch(() => {});
    const result = await turn;
    if (!result) return { tests: broken };
    if (result.ok) return { tests: { state: 'passed' } };
    const tests: CheckResult = { state: 'failed' };
    const { testFails = 0 } = this.read(planId, jobId).job.checks ?? {};
    this.setChecks(planId, jobId, { tests, testFails: testFails + 1 });
    return { tests, problem: result.output || 'The command failed without any output.' };
  }

  /** Tests first, because they cost nothing, then the review. Returns what is wrong. */
  private async findProblem(
    planId: string,
    jobId: string,
    folder: string,
    work: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    const { store } = this.host;
    const { orch, job } = this.read(planId, jobId);
    this.setChecks(planId, jobId, {
      stage: 'test',
      tests: undefined,
      review: undefined,
      together: undefined,
    });
    const { tests, problem } = await this.testJob(planId, jobId, folder, work, signal);
    if (problem !== undefined) return problem;
    if (!store.getSettings().reviewJobs) {
      this.setChecks(planId, jobId, { tests, review: { state: 'skipped', note: 'Turned off in the settings' } });
      return null;
    }

    this.setChecks(planId, jobId, { tests, stage: 'review' });
    // An answer to the app, such as "Try again", says nothing about what was asked for.
    const isAnswerToApp = (id: string) => job.questions?.some((q) => q.accept && q.answerId === id);
    const wishes = orch.messages
      .filter((m) => m.jobIds.includes(jobId) && !isAnswerToApp(m.id))
      .map((m) => wordsFor(job, m));
    const verification = await this.host
      .review(job, job.taskId!, [job.prompt, ...wishes].join('\n\n'))
      .catch(() => null);
    signal.throwIfAborted();
    await restoreWork(folder, work);
    if (!verification) {
      this.setChecks(planId, jobId, { review: { state: 'skipped', note: 'The reviewer could not finish' } });
      return null;
    }
    const issues = verification.issues.filter((i) => ['blocker', 'major'].includes(i.severity));
    const isBad = verification.verdict === 'fail' || issues.length > 0;
    const { reviewFails = 0 } = this.read(planId, jobId).job.checks ?? {};
    this.setChecks(planId, jobId, {
      review: { state: isBad ? 'failed' : 'passed', note: verification.summary },
      ...(isBad ? { reviewFails: reviewFails + 1 } : { findings: undefined }),
    });
    if (!isBad) return null;
    const points = (issues.length > 0 ? issues : verification.issues).map((i) => {
      const place = i.file ? ` (\`${i.file}${i.line ? `:${i.line}` : ''}\`)` : '';
      return `- **${i.title}**${place}: ${i.detail}${i.suggestedFix ? ` ${i.suggestedFix}` : ''}`;
    });
    this.setChecks(planId, jobId, { findings: points.join('\n') || verification.summary });
    return [verification.summary, points.join('\n')].filter(Boolean).join('\n\n');
  }

  /** Runs the tests on what the job started from. If they fail there too, it is not the bot's fault. */
  private async testsWork(
    orch: Orchestration,
    job: Job,
    checks: ProjectChecks,
    signal: AbortSignal,
  ): Promise<boolean> {
    // After the first failure this is known.
    if ((job.checks?.testFails ?? 0) > 0 || !job.base) return true;
    const { store } = this.host;
    const project = store.getProject(orch.projectId)!;
    const wt = await this.inTurn(project.id, () =>
      createWorktree(project.path, 'test-check', job.base!, store.getSettings().worktreeRoot, store.kumpanyaHome),
    );
    try {
      // The first tests of a project have nothing to be compared with.
      if (addsFirstTests(orch) && !(await suggestChecks(wt.worktreePath)).test) return true;
      return (await runTests(wt.worktreePath, checks, signal)).ok;
    } finally {
      await this.inTurn(project.id, () => removeWorktree(project.path, wt.worktreePath, wt.branchName));
    }
  }

  private setChecks(planId: string, jobId: string, patch: Partial<JobChecks>): void {
    const { checks } = this.read(planId, jobId).job;
    this.patch(planId, jobId, { checks: { testFails: 0, reviewFails: 0, ...checks, ...patch } });
  }

  /** False once the user stopped the job or the app closes. */
  private isAtWork(planId: string, jobId: string): boolean {
    const { status } = this.read(planId, jobId).job;
    return !this.host.isClosing() && (status === 'running' || status === 'done');
  }

  private startRun(planId: string, job: Job, taskId: string, prompt: string): void {
    // Known before it starts, so nobody takes it for a message of the user.
    const runId = `run_${crypto.randomUUID()}`;
    const { runIds = [] } = this.read(planId, job.id).job;
    this.patch(planId, job.id, { runIds: [...runIds, runId] });
    this.host.startRun(job, taskId, prompt, runId);
  }

  /** Starts a run with the messages the bot of a job has not read. False when there is none. */
  private deliver(planId: string, jobId: string, afterInterruption = false): boolean {
    const { job } = this.read(planId, jobId);
    const task = this.host.store.getTask(job.taskId ?? '');
    // Going on without the answer would be the guess the bot did not want to make.
    if (getOpenQuestion(job)) return false;
    if (!task || this.host.isBusy(task.id) || this.host.isClosing()) return false;
    if (this.checking.has(jobId)) return false;
    const texts = this.takeMessages(planId, jobId);
    if (texts.length === 0) return false;
    // Without a session the bot would not know what this is about.
    const intro = afterInterruption
      ? `${interruptionNote(task.sessionId ? undefined : job.prompt)}\n\n`
      : task.sessionId
        ? ''
        : `Your job in this folder was:\n${job.prompt}\n\n`;
    this.startRun(planId, job, task.id, `${intro}${texts.join('\n\n')}`);
    return true;
  }

  /** The unread messages of a job, which count as read from here on. */
  private takeMessages(planId: string, jobId: string): string[] {
    const { store } = this.host;
    const messages = store.getOrchestration(planId)?.messages ?? [];
    const unread = messages.filter((m) => m.unreadBy.includes(jobId));
    if (unread.length === 0) return [];
    const updated = store.updateOrchestration(planId, {
      messages: messages.map((m) => ({ ...m, unreadBy: m.unreadBy.filter((id) => id !== jobId) })),
    });
    if (updated) this.host.planChanged(updated);
    const { job } = this.read(planId, jobId);
    return unread.map((m) => wordsFor(job, m));
  }

  /** Adds the work of a job to the result. Returns what has to happen first, if anything. */
  private async addToResult(
    planId: string,
    jobId: string,
    reopen: boolean,
  ): Promise<JoinStep | null> {
    const { store } = this.host;
    const { orch, job } = this.read(planId, jobId);
    const task = store.getTask(job.taskId ?? '');
    const result = store.getTask(orch.resultTaskId ?? '');
    if (!task || !result || !fs.existsSync(result.worktreePath)) {
      throw new Error('The result of this plan was merged or deleted.');
    }

    let snapshot: string | null = null;
    if (job.conflict) {
      const { mine, theirs, files } = job.conflict;
      snapshot = await closeConflict(task.worktreePath, mine, theirs, files);
      if (!snapshot && !reopen) {
        throw new Error('It could not settle its conflict with the other jobs.');
      }
      if (!snapshot) await dropConflict(task.worktreePath);
      // The folder holds the work of the others now, which is not this job's doing.
      else this.patch(planId, jobId, { base: theirs });
    }
    if (!snapshot) {
      const head = await getHead(task.worktreePath);
      snapshot = await takeSnapshot(task.worktreePath, job.snapshot ? [job.snapshot, head] : [head]);
    }

    const current = await this.snapshotResult(planId);
    const combined = await combineSnapshots(result.worktreePath, current, snapshot);
    if ('conflicts' in combined) {
      const round = (job.conflict?.round ?? 0) + 1;
      if (round > MAX_CONFLICT_ROUNDS) {
        throw new Error('It keeps changing the same lines as other jobs.');
      }
      await openConflict(task.worktreePath, snapshot, current);
      const files = combined.conflicts;
      this.patch(planId, jobId, {
        snapshot,
        conflict: { mine: snapshot, theirs: current, files, round },
      });
      return { conflicts: files };
    }

    const { checks } = job;
    const tree = await treeOf(result.worktreePath, combined.commit);
    // Without tests that passed before, a failure would say nothing about this combination.
    const isNew = tree !== checks?.passedWork && tree !== (await treeOf(result.worktreePath, current));
    if (checks?.tests?.state === 'passed' && isNew) {
      await moveOnto(task.worktreePath, combined.commit, current);
      this.patch(planId, jobId, { snapshot: combined.commit, base: current, conflict: undefined });
      return { untested: combined.commit, folder: task.worktreePath };
    }

    await showSnapshot(result.worktreePath, combined.commit);
    await pinSnapshot(result.worktreePath, planId, combined.commit);
    store.updateOrchestration(planId, { resultCommit: combined.commit });
    this.patch(planId, jobId, { snapshot });
    await this.host.refreshDiff(result);
    return null;
  }

  /** The result as it is now, with anything the user changed in it. */
  private async snapshotResult(planId: string): Promise<string> {
    const { store } = this.host;
    const orch = store.getOrchestration(planId);
    const task = store.getTask(orch?.resultTaskId ?? '');
    if (!orch?.resultCommit || !task) throw new Error('The result of this plan was deleted.');
    const commit = await takeSnapshot(task.worktreePath, [orch.resultCommit]);
    if (commit !== orch.resultCommit) store.updateOrchestration(planId, { resultCommit: commit });
    return commit;
  }

  private lastWords(job: Job): string {
    const { store } = this.host;
    const run = store.listRuns(job.taskId!).findLast((r) => r.kind === 'author');
    return run ? getFinalText(store.runLog.read(run.id)) : '';
  }

  private reportsBefore(orch: Orchestration, job: Job): string {
    const reports = orch.subtasks
      .filter((s) => job.dependsOn?.includes(s.id) && s.taskId)
      .map((s) => {
        const text = this.lastWords(s);
        return `### ${s.title}\n${text.slice(0, MAX_REPORT_LENGTH) || 'Done, without a message.'}`;
      });
    if (reports.length === 0) return '';
    return `\n\n## Finished before you\nTheir changes are already in this folder.\n\n${reports.join('\n\n')}`;
  }

  private read(planId: string, jobId: string): { orch: Orchestration; job: Job } {
    const orch = this.host.store.getOrchestration(planId);
    const job = orch?.subtasks.find((s) => s.id === jobId);
    if (!orch || !job) throw new Error('The plan was deleted.');
    return { orch, job };
  }

  private patch(planId: string, jobId: string, patch: Partial<Job>): void {
    const orch = this.host.store.getOrchestration(planId);
    if (!orch) return;
    this.save(
      planId,
      orch.subtasks.map((s) => (s.id === jobId ? { ...s, ...patch } : s)),
    );
  }

  /** Saves the jobs of a started plan and works out how the plan itself is doing. */
  private save(planId: string, subtasks: Job[]): void {
    const { store } = this.host;
    const has = (status: OrchestrationSubtaskStatus) => subtasks.some((s) => s.status === status);
    const canGoOn = subtasks.some(
      (s) => s.status === 'waiting' || (s.status === 'pending' && isUnlocked(s, subtasks)),
    );
    const status =
      has('running') || canGoOn
        ? 'running'
        : subtasks.every((s) => s.status === 'done')
          ? 'completed'
          : has('error')
            ? 'failed'
            : 'cancelled';
    const updated = store.updateOrchestration(planId, { subtasks, status });
    if (!updated) return;
    const result = store.getTask(updated.resultTaskId ?? '');
    if (result && status !== 'running' && result.status === 'idle' && result.changedFilesCount > 0) {
      const ready = store.updateTask(result.id, { status: 'waiting' });
      if (ready) this.host.taskChanged(ready);
    }
    this.host.planChanged(updated);
  }

  private inTurn<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    const before = this.queues.get(projectId) ?? Promise.resolve();
    const turn = before.then(work, work);
    this.queues.set(
      projectId,
      turn.catch(() => {}),
    );
    return turn;
  }

  private track(work: Promise<unknown>): void {
    this.pending.add(work);
    void work.catch(() => {}).finally(() => this.pending.delete(work));
  }
}

/** The bot asked the user something and has the answer now. */
function isAnswered(job: Job): boolean {
  return job.status === 'waiting' && !job.openQuestionId;
}

/** The planner named files for this job, and nobody has decided to leave them alone. */
function shouldChangeFiles(job: Job): boolean {
  return (
    job.ownedPaths.length > 0 &&
    job.permissionMode !== 'plan' &&
    !job.questions?.some((q) => q.risks && q.answerId)
  );
}

/** The last question came from the app and has its answer. */
function wasAccepted(job: Job): boolean {
  const last = job.questions?.at(-1);
  return Boolean(last?.accept && last.answerId);
}

/** A message as its bot reads it. An answer alone, such as "Yes", would say too little. */
function wordsFor(job: Job, { id, text }: PlanMessage): string {
  const question = job.questions?.find((q) => q.answerId === id);
  if (!question) return text;
  return question.accept
    ? `The user was asked about your work: ${question.text}\nThe answer: ${text}`
    : `You asked the user: ${question.text}\nThe answer: ${text}`;
}

/** Every job it waits for is done. */
function isUnlocked(job: Job, jobs: readonly Job[]): boolean {
  return (job.dependsOn ?? []).every((id) => jobs.find((s) => s.id === id)?.status === 'done');
}
