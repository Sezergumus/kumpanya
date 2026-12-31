import { MAX_VERSIONS, type RunCommand, type TaskKind } from '@kumpanya/protocol';

export type ActionName = 'usage' | 'new' | 'review' | 'commit' | 'run' | 'test' | 'undo' | 'compact';

/** How the next message is sent. It shows as a chip in the message box. */
export type ComposerMode = { name: 'orchestrate' } | { name: 'btw' } | RunCommand;
type ModeName = ComposerMode['name'];

/** Our own entry in the list behind `/`. It never goes into the message. */
export interface AppCommand {
  name: ModeName | ActionName;
  description: string;
  /** Why it is of no use right now. Such a command is not listed. */
  blocked?: string;
}

const DEFAULT_VERSIONS = 3;
const MODES: ReadonlySet<string> = new Set<ModeName>(['orchestrate', 'btw', 'plan', 'versions', 'goal']);

export function modeOf(name: AppCommand['name'], count = DEFAULT_VERSIONS): ComposerMode | null {
  if (!MODES.has(name)) return null;
  if (name === 'versions') return { name, count: Math.min(MAX_VERSIONS, Math.max(2, count)) };
  if (name === 'goal') return { name, round: 1 };
  return { name } as ComposerMode;
}

/** What the daemon has to know about the mode of a message. */
export function toRunCommand(mode: ComposerMode | null): RunCommand | undefined {
  return mode && mode.name !== 'orchestrate' && mode.name !== 'btw' ? mode : undefined;
}

export function getModeLabel(mode: ComposerMode): string {
  switch (mode.name) {
    case 'orchestrate':
      return 'Orchestrate';
    case 'btw':
      return 'By the way';
    case 'plan':
      return 'Plan first';
    case 'versions':
      return `${mode.count} versions`;
    case 'goal':
      return 'Goal';
  }
}

export interface CommandState {
  /** Left out in the box of a new task. */
  task?: {
    kind: TaskKind;
    isPlanJob: boolean;
    isSettled: boolean;
    isRunning: boolean;
    hasTalk: boolean;
    canCompact: boolean;
    hasChanges: boolean;
    canReview: boolean;
    canRun: boolean;
    canUndo: boolean;
    canUseTerminal: boolean;
  };
  canOrchestrate: boolean;
  hasUsage: boolean;
}

export function listCommands({ task, canOrchestrate, hasUsage }: CommandState): AppCommand[] {
  const isWorkspace = !task || task.kind === 'workspace';
  const inPlan = task?.isPlanJob && 'This does not work in a job of a plan.';
  const needsProject = !isWorkspace && 'This needs a task in a project.';
  const isChat = task?.kind === 'chat' && 'A chat cannot change files. Start a task for this.';
  const isGone = task?.isSettled && 'The work of this task is already merged.';
  const isBusy = task?.isRunning && 'Wait until the bot is done, or stop it first.';
  const noChanges = task && !task.hasChanges && 'There are no changes in this task.';
  const elsewhere = !task && 'This works in a task that has started.';

  const all: Array<[AppCommand['name'], string, ...Array<string | false | undefined>]> = [
    ['plan', 'Read first and answer with a plan, change nothing', inPlan],
    ['goal', 'Keep working until this is reached', inPlan, isChat],
    ['versions', 'Make several pages and compare them', inPlan, isChat],
    ['orchestrate', 'Split the work between several bots', !canOrchestrate && 'This does not work here.'],
    ['btw', 'Ask on the side, the conversation does not notice', elsewhere, inPlan, !task?.hasTalk && 'There is no conversation yet.'],
    ['review', 'Let another CLI look at the changes', elsewhere, needsProject, isGone, noChanges, isBusy, !task?.canReview && 'AI review is turned off in the settings.'],
    ['test', 'Run the tests in the terminal, without tokens', elsewhere, needsProject, isGone, !task?.canUseTerminal && 'There is no terminal here.'],
    ['run', 'Start the project', elsewhere, needsProject, !task?.canRun && 'This task cannot start the project.'],
    ['commit', 'Look at the changes and commit them', elsewhere, needsProject, isGone, inPlan, noChanges, isBusy],
    ['undo', 'Take back the last message and its changes', elsewhere, isBusy, !task?.canUndo && 'There is nothing to take back.'],
    ['compact', 'Go on with a summary of a long conversation', elsewhere, inPlan, isBusy, !task?.canCompact && 'There is nothing new to summarize.'],
    ['new', 'Start a new task, this one stays in the list', elsewhere],
    ['usage', 'Show what is left of the limits', !hasUsage && 'No CLI reports a limit.'],
  ];
  return all.map(([name, description, ...reasons]) => {
    const blocked = reasons.find(Boolean);
    return { name, description, ...(blocked ? { blocked } : {}) };
  });
}

export function filterCommands(commands: readonly AppCommand[], query: string): AppCommand[] {
  const q = query.trim().toLowerCase();
  const usable = commands.filter((c) => !c.blocked);
  return [
    ...usable.filter((c) => c.name.startsWith(q)),
    ...usable.filter((c) => !c.name.startsWith(q) && c.name.includes(q)),
  ];
}

/** Finds a command that was typed out in full at the start of a message. */
export function takeCommand(
  text: string,
  commands: readonly AppCommand[],
): { command: AppCommand; count?: number; text: string } | null {
  const match = /^\s*\/([a-z]+)(?=\s|$)\s*/i.exec(text);
  const command = match && commands.find((c) => c.name === match[1]!.toLowerCase());
  if (!command) return null;
  const rest = text.slice(match[0].length);
  const count = command.name === 'versions' ? /^(\d+)(?:\s+|$)/.exec(rest) : null;
  return count
    ? { command, count: Number(count[1]), text: rest.slice(count[0].length) }
    : { command, text: rest };
}

/** Puts a message back into the box the way it could have been typed. */
export function withCommand(text: string, command: RunCommand | undefined): string {
  if (!command) return text;
  return `/${command.name} ${command.name === 'versions' ? `${command.count} ` : ''}${text}`;
}
