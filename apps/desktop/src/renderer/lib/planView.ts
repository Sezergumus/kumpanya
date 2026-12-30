import type { Orchestration } from '@kumpanya/protocol';

/** The list of jobs, or the room with a desk for each of them. */
export type PlanView = 'list' | 'atelier';

const KEY = 'kumpanya.planView';

/** The last choice. The Atelier never opens before the user has chosen it once. */
export function readPlanView(): PlanView {
  return window.localStorage.getItem(KEY) === 'atelier' ? 'atelier' : 'list';
}

export function savePlanView(view: PlanView): void {
  window.localStorage.setItem(KEY, view);
}

export function hasPlanStarted(plan: Orchestration): boolean {
  return plan.subtasks.some((s) => s.taskId || s.status !== 'pending');
}
