import {
  getFinalText,
  splitPromptAttachments,
  type AgentEvent,
  type Bot,
  type RunRecord,
} from '@kumpanya/protocol';
import { buildRunStream, summarizeToolInput, type ToolCallItem } from './stream';

export interface TalkMessage {
  type: 'message';
  id: string;
  /** Null is a bot that was deleted since. 'app' is Kumpanya itself. */
  from: Bot | 'user' | 'app' | null;
  to: Bot | 'user' | 'all' | null;
  text: string;
  failed?: boolean;
  /** What the sender did before writing this, such as "Read 3 files". */
  work?: string;
  /** Title of the job in a plan it is about. */
  job?: string;
  /** In a plan, the task it was written in. */
  taskId?: string;
  /** Who has not read it yet and when that happens. */
  unread?: string;
  /** Set while the user can still take it back. */
  waiting?: { canSendNow: boolean };
  /** Set for a question to the user that has no answer yet. */
  question?: { jobId: string; options: readonly string[] };
}

export interface TalkActivity {
  type: 'activity';
  id: string;
  bot: Bot;
  /** Reads on from "Glorp is". */
  text: string;
}

/** Something that happened, said by nobody. */
export interface TalkNote {
  type: 'note';
  id: string;
  text: string;
}

export type TalkItem = TalkMessage | TalkActivity | TalkNote;

type BotOfRun = (run: RunRecord | undefined) => Bot | null;

/** "ask_teammate" under the different names CLIs give to MCP tools. */
export function crewToolOf(tool: ToolCallItem): 'ask' | 'wait' | null {
  if (tool.toolName.endsWith('ask_teammate')) return 'ask';
  return tool.toolName.endsWith('wait_for_teammate') ? 'wait' : null;
}

export function askedName(tool: ToolCallItem): string {
  const name = (tool.input as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' ? name : 'a teammate';
}

// A list of events never changes, a new event makes a new list.
const toolCache = new WeakMap<AgentEvent[], ToolCallItem[]>();

function toolsOf(run: RunRecord, events: AgentEvent[]): ToolCallItem[] {
  let tools = run.status === 'running' ? undefined : toolCache.get(events);
  if (tools) return tools;
  tools = readTools(run, events);
  if (run.status !== 'running') toolCache.set(events, tools);
  return tools;
}

function readTools(run: RunRecord, events: AgentEvent[]): ToolCallItem[] {
  return buildRunStream(run, events).items.flatMap((item) =>
    item.type === 'tool' ? [item] : item.type === 'exploration' ? item.calls : [],
  );
}

/** Kind of the last tool a run used. It stays while the bot thinks about what to do next. */
export function latestToolKind(
  run: RunRecord,
  events: AgentEvent[],
): ToolCallItem['kind'] | undefined {
  return toolsOf(run, events).at(-1)?.kind;
}

function describeNow(tools: readonly ToolCallItem[]): string {
  const tool = tools.at(-1);
  if (!tool || tool.status !== 'running') return 'thinking';
  if (tool.kind === 'shell') return 'running a command';
  if (tool.kind === 'search') return 'searching';
  if (tool.kind === 'web') return 'reading a web page';
  const file = summarizeToolInput(tool).split(/[/\\]/).pop();
  if (tool.kind === 'file_read') return file ? `reading ${file}` : 'reading';
  if (tool.kind === 'file_write') return file ? `editing ${file}` : 'editing';
  return 'working';
}

function describeWork(tools: readonly ToolCallItem[]): string | undefined {
  const count = (kind: ToolCallItem['kind']) => tools.filter((t) => t.kind === kind).length;
  const files = new Set(
    tools
      .filter((t) => t.kind === 'file_write')
      .flatMap((t) => t.changedFiles?.map((f) => f.path) ?? [summarizeToolInput(t)]),
  ).size;
  const parts: string[] = [];
  const add = (n: number, verb: string, noun: string) => {
    if (n > 0) parts.push(`${verb} ${n} ${noun}${n === 1 ? '' : 's'}`);
  };
  add(count('file_read'), 'read', 'file');
  if (count('search') > 0) parts.push('searched');
  add(files, 'edited', 'file');
  add(count('shell'), 'ran', 'command');
  const text = parts.join(', ');
  return text ? text[0]!.toUpperCase() + text.slice(1) : undefined;
}

/** What a bot is doing in a run right now. */
export function activityOf(
  run: RunRecord,
  runs: readonly RunRecord[],
  events: AgentEvent[],
  botOf: BotOfRun,
): TalkActivity | null {
  const bot = botOf(run);
  if (!bot) return null;
  const waiting = runs
    .filter((r) => r.parentRunId === run.id && r.status === 'running')
    .flatMap((r) => botOf(r)?.name ?? []);
  const text =
    waiting.length > 0
      ? `waiting for ${waiting.join(' and ')}`
      : describeNow(toolsOf(run, events));
  return { type: 'activity', id: `${run.id}:now`, bot, text };
}

/** What a bot said at the end of a run. */
export function answerOf(
  run: RunRecord,
  events: AgentEvent[],
  from: Bot | null,
  to: Bot | 'user' | null,
): TalkMessage {
  const said = getFinalText(events);
  return {
    type: 'message',
    id: `${run.id}:a`,
    from,
    to,
    text:
      run.status === 'success'
        ? said || 'Done.'
        : run.status === 'cancelled'
          ? 'Stopped before it finished.'
          : said || 'Could not finish.',
    failed: run.status !== 'success',
    work: describeWork(toolsOf(run, events)),
  };
}

export function hasTalk(runs: readonly RunRecord[]): boolean {
  return runs.some((run) => run.kind === 'ask');
}

/** Everything bots said to each other in a task, in the order it was said. */
export function buildTalk(
  runs: readonly RunRecord[],
  eventsByRun: Record<string, AgentEvent[]>,
  bots: readonly Bot[],
): TalkItem[] {
  const botOf: BotOfRun = (run) => bots.find((b) => b.id === run?.botId) ?? null;
  const asking = new Set(runs.flatMap((run) => run.parentRunId ?? []));
  const timed: Array<{ at: string; item: TalkItem }> = [];
  const activity: TalkActivity[] = [];

  for (const run of runs) {
    if (run.kind === 'verify' || (run.kind === 'author' && !asking.has(run.id))) continue;
    const parent = runs.find((r) => r.id === run.parentRunId);
    const bot = botOf(run);
    const other = run.kind === 'author' ? 'user' : botOf(parent);
    const events = eventsByRun[run.id] ?? [];
    timed.push({
      at: run.startedAt,
      item: {
        type: 'message',
        id: `${run.id}:q`,
        from: other,
        to: bot,
        text: run.kind === 'author' ? splitPromptAttachments(run.prompt).text : run.prompt,
      },
    });
    if (run.status === 'running') {
      const now = activityOf(run, runs, events, botOf);
      if (now) activity.push(now);
      continue;
    }
    timed.push({
      at: run.completedAt ?? run.startedAt,
      item: answerOf(run, events, bot, other),
    });
  }
  timed.sort((a, b) => a.at.localeCompare(b.at));
  return [...timed.map((t) => t.item), ...activity];
}
