import {
  getOpenQuestion,
  type AgentEvent,
  type Bot,
  type JobQuestion,
  type Orchestration,
  type OrchestrationSubtask,
  type RunRecord,
  type Task,
} from '@kumpanya/protocol';
import { activityOf, answerOf, latestToolKind } from './crew';
import { botsOfPlan } from './planChat';
import { describeWork } from './planStages';

/** What the screen on a desk shows. */
export type DeskScreen = 'off' | 'code' | 'read' | 'shell' | 'web' | 'ask' | 'done' | 'failed';

export interface Desk {
  job: OrchestrationSubtask;
  bot: Bot | null;
  /** What happens at the desk now, such as "Editing Team.tsx". */
  label: string;
  tone: 'calm' | 'you' | 'bad';
  screen: DeskScreen;
  mood: 'open' | 'work' | 'sleep' | 'happy';
  /** Something the user wrote lies here unread. */
  hasMail: boolean;
  added: number;
  removed: number;
}

/** A bot asking another one, from the question until the answer. */
export interface Visit {
  runId: string;
  /** Desk of the bot that asks. */
  jobId: string;
  /** Desk of the bot that is asked. Without one it comes to the desk of the bot that asks. */
  hostJobId: string | null;
  asked: Bot | null;
  text: string;
}

export interface Room {
  desks: Desk[];
  visits: Visit[];
  /** The question at the front, the oldest one first. */
  question: { jobId: string; bot: Bot | null; question: JobQuestion; more: number } | null;
}

const startsUpper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Everything that can be seen in the room, worked out from the plan and the runs of its jobs. */
export function buildRoom(
  plan: Orchestration,
  tasks: readonly Task[],
  runsByTask: Record<string, RunRecord[]>,
  eventsByRun: Record<string, AgentEvent[]>,
  crew: readonly Bot[],
  isOver: boolean,
): Room {
  const bots = botsOfPlan(plan, crew);
  const botById = (id: string | undefined) => bots.find((b) => b.id === id) ?? null;
  const botOf = (run: RunRecord | undefined) => botById(run?.botId);
  const visits: Visit[] = [];

  const desks = plan.subtasks.map((job): Desk => {
    const bot = botById(job.botId);
    const task = tasks.find((t) => t.id === job.taskId);
    const runs = (job.taskId && runsByTask[job.taskId]) || [];
    const run = runs.findLast((r) => r.kind === 'author' && r.status === 'running');
    const desk = {
      job,
      bot,
      hasMail: !isOver && plan.messages.some((m) => m.unreadBy.includes(job.id)),
      added: task?.diffAdded ?? 0,
      removed: task?.diffRemoved ?? 0,
    };

    if (run) {
      for (const ask of runs) {
        if (ask.kind !== 'ask' || ask.status !== 'running' || ask.parentRunId !== run.id) continue;
        const theirs = plan.subtasks.filter((s) => s.botId === ask.botId && s.id !== job.id);
        const host = theirs.find((s) => s.status === 'running') ?? theirs[0];
        visits.push({
          runId: ask.id,
          jobId: job.id,
          hostJobId: host?.id ?? null,
          asked: botOf(ask),
          text: ask.prompt,
        });
      }
    }

    if (!isOver && getOpenQuestion(job)) {
      return { ...desk, label: 'Waiting for you', tone: 'you', screen: 'ask', mood: 'open' };
    }
    if (run || job.status === 'running') {
      const events = run ? (eventsByRun[run.id] ?? []) : [];
      const now = run && activityOf(run, runs, events, botOf)?.text;
      const kind = run && latestToolKind(run, events);
      const screen: DeskScreen =
        kind === 'file_write'
          ? 'code'
          : kind === 'shell'
            ? 'shell'
            : kind === 'web'
              ? 'web'
              : 'read';
      const label = job.conflict
        ? 'Settling a conflict'
        : !run && job.checks?.stage
          ? describeWork(job)
          : startsUpper(now || (runs.length > 0 ? 'finishing' : 'starting'));
      return { ...desk, label, tone: 'calm', screen, mood: 'work' };
    }
    switch (job.status) {
      case 'done':
        return { ...desk, label: 'Done', tone: 'calm', screen: 'done', mood: 'happy' };
      case 'error':
        return { ...desk, label: 'Failed', tone: 'bad', screen: 'failed', mood: 'open' };
      case 'cancelled':
        return { ...desk, label: 'Stopped', tone: 'calm', screen: 'off', mood: 'sleep' };
      default: {
        const before = plan.subtasks.find(
          (s) => job.dependsOn?.includes(s.id) && s.status !== 'done',
        );
        const label = before ? `Waits for ${before.title}` : 'Waiting for its turn';
        return { ...desk, label, tone: 'calm', screen: 'off', mood: 'sleep' };
      }
    }
  });

  const open = isOver
    ? []
    : plan.subtasks
        .flatMap((job) => {
          const question = getOpenQuestion(job);
          return question ? [{ jobId: job.id, bot: botById(job.botId), question }] : [];
        })
        .sort((a, b) => a.question.at.localeCompare(b.question.at));
  const [first] = open;
  return { desks, visits, question: first ? { ...first, more: open.length - 1 } : null };
}

/** Last words of runs in the plan, by run. Only for runs that have ended. */
export function lastWords(
  plan: Orchestration,
  runsByTask: Record<string, RunRecord[]>,
  eventsByRun: Record<string, AgentEvent[]>,
  runId: string,
): string {
  for (const job of plan.subtasks) {
    const run = (job.taskId ? runsByTask[job.taskId] : undefined)?.find((r) => r.id === runId);
    if (run) return answerOf(run, eventsByRun[run.id] ?? [], null, null).text;
  }
  return '';
}

export type Point = readonly [x: number, y: number];

export interface RoomLayout {
  scale: number;
  width: number;
  height: number;
  /** Where the wall ends and the floor begins. */
  floor: number;
  columns: number;
  columnWidth: number;
  rowHeight: number;
  boardColumns: number;
  boardWidth: number;
  /** Middle of each desk at the height of its top. */
  desks: Point[];
}

const DESK_WIDTH = 370;
const DESK_HEIGHT = 215;
const FRONT_HEIGHT = 112;
const MIN_WIDTH = 450;
export const BOARD_ROW = 24;
const BOARD_TOP = 26;

/** Fits the desks into the room, as large as possible. A room that is too small scrolls. */
export function layoutRoom(roomWidth: number, roomHeight: number, count: number): RoomLayout {
  let best: RoomLayout | undefined;
  for (let columns = 1; columns <= Math.min(count, 4); columns += 1) {
    const rows = Math.ceil(count / columns);
    const minWidth = Math.max(MIN_WIDTH, columns * DESK_WIDTH + 20);
    const boardColumns = count > 4 && minWidth > 740 ? 2 : 1;
    const floor = BOARD_TOP + Math.ceil(count / boardColumns) * BOARD_ROW + 56;
    const minHeight = floor + 20 + rows * DESK_HEIGHT + FRONT_HEIGHT;
    const fits = Math.min(1.3, roomWidth / minWidth, roomHeight / minHeight);
    // Smaller than this, the names on the desks cannot be read.
    const scale = Math.max(fits, Math.min(0.8, roomWidth / minWidth));
    const width = roomWidth / scale;
    const height = Math.max(roomHeight / scale, minHeight);
    const isLarger = !best || scale > best.scale + 0.001;
    // At the same size, the room that scrolls less wins.
    if (best && !isLarger && (scale < best.scale - 0.001 || height >= best.height)) continue;
    const columnWidth = Math.min(width / columns, 560);
    const rowHeight = (height - floor - 20 - FRONT_HEIGHT) / rows;
    best = {
      scale,
      width,
      height,
      floor,
      columns,
      columnWidth,
      rowHeight,
      boardColumns,
      boardWidth: boardColumns === 2 ? 700 : 400,
      desks: Array.from({ length: count }, (_, i) => [
        width / 2 + ((i % columns) - (columns - 1) / 2) * columnWidth,
        floor + 20 + Math.floor(i / columns) * rowHeight + rowHeight / 2 + 22,
      ]),
    };
  }
  return best!;
}

/** Where a visitor stands: on the side of the desk that has more room. */
export function sideOf(layout: RoomLayout, desk: Point): 1 | -1 {
  return layout.columns === 1 || desk[0] < layout.width / 2 ? 1 : -1;
}
