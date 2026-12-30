import type { Task } from '@kumpanya/protocol';

/** Words of someone who wants more than one try at the same thing, in English and Turkish. */
const SEVERAL_TRIES =
  /\b(alternatives?|variants?|variations?|prototypes?|(two|three|four|several|different|multiple|[2-9]) (versions?|options?|approaches|designs?|ways)|experiment(al)?|try out)\b|alternatif|varyant|prototip|deneme amaçlı|(iki|üç|dört|birkaç|farklı|[2-9]) (ayrı |farklı )?(versiyon|seçenek|tasarım|yaklaşım|yol\b)/i;

/** Why a new task should get its own folder, or null when the project itself is fine. */
export function getWorktreeHint(
  prompt: string,
  projectId: string,
  tasks: readonly Task[],
): string | null {
  const busy = tasks.find(
    (t) =>
      t.projectId === projectId &&
      t.kind === 'workspace' &&
      !t.useWorktree &&
      t.status === 'running',
  );
  if (busy) return `"${busy.title}" is running in this project. Two bots could change the same files.`;
  if (SEVERAL_TRIES.test(prompt)) {
    return 'Trying several versions? In a worktree your project stays as it is until you merge one.';
  }
  return null;
}
