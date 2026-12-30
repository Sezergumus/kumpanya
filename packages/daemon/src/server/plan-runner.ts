import fs from 'node:fs';
import {
  getFinalText,
  type Orchestration,
  type OrchestrationSubtask,
  type OrchestrationSubtaskStatus,
  type RunRecord,
  type Task,
} from '@kumpanya/protocol';
import type { DaemonStore } from '../db/store.js';
import {
  closeConflict,
  combineSnapshots,
  dropConflict,
  getHead,
  openConflict,
  pinSnapshot,
  showSnapshot,
  takeSnapshot,
} from '../git/plan-merge.js';
import { createWorktree, removeWorktree } from '../git/worktree.js';

/** How often a bot may try to settle a conflict before the user has to look. */
const MAX_CONFLICT_ROUNDS = 2;
const MAX_REPORT_LENGTH = 1500;

type Job = OrchestrationSubtask;

export interface PlanHost {
  store: DaemonStore;
  /** Starts the bot of a job. Throws when it cannot start. */
  startRun: (job: Job, taskId: string, prompt: string) => void;
  isBusy: (taskId: string) => boolean;
  isClosing: () => boolean;
  planChanged: (orch: Orchestration) => void;
  taskChanged: (task: Task) => void;
  refreshDiff: (task: Task) => Promise<Task>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Runs the jobs of plans in order and combines their work in one result task. */
export class PlanRunner {
  /** Git work in one repository happens one step at a time. */
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly pending = new Set<Promise<unknown>>();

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
      await removeWorktree(project.path, wt.worktreePath, wt.branchName, true);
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
          ? { ...s, status: 'pending', error: undefined }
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
      for (const job of orch.subtasks) {
        if (room <= 0) return;
        if (job.status !== 'pending' || !isUnlocked(job, orch.subtasks)) continue;
        if (job.taskId && this.host.isBusy(job.taskId)) continue;
        room -= 1;
        this.patch(orch.id, job.id, { status: 'running' });
        this.track(this.startJob(orch.id, job.id));
      }
    }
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
        await removeWorktree(project.path, task.worktreePath, task.branchName, true);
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
      // The user may have stopped the plan meanwhile.
      if (this.read(planId, jobId).job.status !== 'running' || this.host.isClosing()) return;
      this.host.startRun(job, task.id, job.prompt + this.reportsBefore(orch, job));
    } catch (err) {
      this.patch(planId, jobId, { status: 'error', error: message(err) });
      this.next();
    }
  }

  /** A folder for the job that already holds the work of the jobs before it. */
  private async openTask(orch: Orchestration, job: Job): Promise<Task> {
    const { store } = this.host;
    const project = store.getProject(orch.projectId)!;
    const wt = await this.inTurn(project.id, async () => {
      const commit = await this.snapshotResult(orch.id);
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
    this.patch(orch.id, job.id, { taskId: task.id });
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
      if (status !== 'success') {
        // What it did before is still in the result, so a later message cannot undo "done".
        if (job.status === 'done') return;
        this.patch(planId, jobId, { status: status === 'cancelled' ? 'cancelled' : 'error' });
        return;
      }
      const conflict = await this.inTurn(orch.projectId, () =>
        this.addToResult(planId, jobId, reopen),
      );
      if (!conflict) {
        this.patch(planId, jobId, { status: 'done', error: undefined, conflict: undefined });
        return;
      }
      const stopped = job.status === 'running' && this.read(planId, jobId).job.status !== 'running';
      if (stopped || this.host.isClosing()) return;
      this.patch(planId, jobId, { status: 'running' });
      this.host.startRun(
        job,
        job.taskId!,
        [
          'Other jobs of this plan changed the same lines while you worked. Git has started a merge in this folder.',
          'Resolve the conflict markers so that your change and theirs both work. Do not commit, do not abort the merge and do not change anything else.',
          `Files:\n${conflict.map((file) => `- ${file}`).join('\n')}`,
        ].join('\n\n'),
      );
    } catch (err) {
      this.patch(planId, jobId, { status: 'error', error: message(err) });
    } finally {
      this.next();
    }
  }

  /** Adds the work of a job to the result. Returns the files where that needs a decision. */
  private async addToResult(
    planId: string,
    jobId: string,
    reopen: boolean,
  ): Promise<string[] | null> {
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
      return files;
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

  private reportsBefore(orch: Orchestration, job: Job): string {
    const { store } = this.host;
    const reports = orch.subtasks
      .filter((s) => job.dependsOn?.includes(s.id) && s.taskId)
      .map((s) => {
        const run = store.listRuns(s.taskId!).findLast((r) => r.kind === 'author');
        const text = run ? getFinalText(store.runLog.read(run.id)) : '';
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
    const canGoOn = subtasks.some((s) => s.status === 'pending' && isUnlocked(s, subtasks));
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

/** Every job it waits for is done. */
function isUnlocked(job: Job, jobs: readonly Job[]): boolean {
  return (job.dependsOn ?? []).every((id) => jobs.find((s) => s.id === id)?.status === 'done');
}
