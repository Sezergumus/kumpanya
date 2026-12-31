import {
  getOpenQuestion,
  splitPromptAttachments,
  type Orchestration,
  type OrchestrationSubtask,
  type Task,
} from '@kumpanya/protocol';
import type { QueueRow } from '../components/QueuedMessages';
import { getModeLabel } from './commands';

/** A bot can be stopped for a message, but not between two halves of something. */
export function canInterrupt(job: OrchestrationSubtask): boolean {
  const isChecked = job.checks?.stage === 'test' || job.checks?.stage === 'review';
  return !job.conflict && !getOpenQuestion(job) && !(job.status === 'running' && isChecked);
}

/** The plan that passes on the messages of this task, if it is one of its jobs. */
export function planOfJob(
  plans: readonly Orchestration[],
  taskId: string,
): { plan: Orchestration; job: OrchestrationSubtask } | undefined {
  for (const plan of plans) {
    const job = plan.resultTaskId && plan.subtasks.find((s) => s.taskId === taskId);
    if (job) return { plan, job };
  }
  return undefined;
}

/** What waits to be read in a task, the next one first. */
export function queueOf(task: Task, plans: readonly Orchestration[]): QueueRow[] {
  const planned = planOfJob(plans, task.id);
  if (!planned) {
    return (task.queue ?? []).map(({ id, text, attachments, command }) => ({
      id,
      text,
      mode: command && getModeLabel(command),
      fileCount: attachments.length,
      canSendNow: true,
    }));
  }
  return planned.plan.messages
    .filter((m) => m.unreadBy.includes(planned.job.id))
    .map((m) => {
      const { text, files } = splitPromptAttachments(m.text);
      return {
        id: m.id,
        text,
        fileCount: files.length,
        canSendNow: task.status === 'running' && canInterrupt(planned.job),
      };
    });
}
