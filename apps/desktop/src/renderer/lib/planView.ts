import type { Orchestration } from '@kumpanya/protocol';

/** The conversation, or the room with a desk for each bot. */
export type PlanView = 'chat' | 'atelier';

const KEY = 'kumpanya.planView';

/** The last choice. The Atelier never opens before the user has chosen it once. */
export function readPlanView(): PlanView {
  return window.localStorage.getItem(KEY) === 'atelier' ? 'atelier' : 'chat';
}

export function savePlanView(view: PlanView): void {
  window.localStorage.setItem(KEY, view);
}

export function hasPlanStarted(plan: Orchestration): boolean {
  return plan.subtasks.some((s) => s.taskId || s.status !== 'pending');
}
