import type { RunRecord, Task } from '@kumpanya/protocol';

/** Messages the user can take back: they, or a message after them, changed files. */
export function runsToUndo(task: Task, runs: readonly RunRecord[]): ReadonlySet<string> {
  const ids = new Set<string>();
  if (task.status === 'running' || task.status === 'settled') return ids;
  let hasChanges = false;
  for (const run of [...runs].reverse()) {
    if (run.kind !== 'author' || run.undone || !run.before) continue;
    // Without a snapshot of its end the run was cut off, and may have changed something.
    hasChanges ||= run.after !== run.before;
    if (hasChanges) ids.add(run.id);
  }
  return ids;
}

const SHOWN = 4;

function nameFiles(files: readonly string[]): string {
  const rest = files.length - SHOWN;
  const shown = files.slice(0, SHOWN).join(', ');
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

export function describeUndo(
  { files, editedLater }: { files: readonly string[]; editedLater: readonly string[] },
  hasLaterMessages: boolean,
): string {
  const what = hasLaterMessages ? 'this message and everything after it' : 'this message';
  const lines = [
    files.length > 0
      ? `This takes back ${what}. ${files.length === 1 ? 'One file goes' : `${files.length} files go`} back to how they were before: ${nameFiles(files)}.`
      : `This takes back ${what}. The files are already as they were before it.`,
  ];
  if (editedLater.length > 0) {
    lines.push(`Edits made after the bot was done go too, in ${nameFiles(editedLater)}.`);
  }
  lines.push('You can put it all back until you send the next message.');
  return lines.join(' ');
}
