import React, { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentEvent, Bot, Orchestration, RunRecord, Task } from '@kumpanya/protocol';
import {
  BOARD_ROW,
  buildRoom,
  lastWords,
  layoutRoom,
  sideOf,
  type Desk,
  type Point,
  type RoomLayout,
  type Visit,
} from '../lib/atelier';
import { BotAvatar } from './BotAvatar';
import { QuestionAnswers } from './QuestionAnswers';

/** How long the last words of a bot stay over its head. They are in the chat for good. */
const WORDS_MS = 9000;
const PAPER_MS = 900;

interface Words {
  id: string;
  jobId: string;
  text: string;
}

interface Flight {
  id: string;
  from: Point;
  to: Point;
}

const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The bots of a plan at their desks. Whatever moves here is something that just happened. */
export function Atelier({
  plan,
  isOver,
  bots,
  tasks,
  runsByTask,
  eventsByRun,
  selectedJobId,
  onSelectJob,
  onAnswer,
  onWriteAnswer,
}: {
  plan: Orchestration;
  /** Nobody can be written to any more, so nobody waits for the user either. */
  isOver: boolean;
  bots: readonly Bot[];
  tasks: readonly Task[];
  runsByTask: Record<string, RunRecord[]>;
  eventsByRun: Record<string, AgentEvent[]>;
  /** The job whose conversation is open. */
  selectedJobId: string | null;
  onSelectJob: (jobId: string) => void;
  onAnswer: (jobId: string, text: string) => Promise<boolean>;
  onWriteAnswer: (jobId: string) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const room = useMemo(
    () => buildRoom(plan, tasks, runsByTask, eventsByRun, bots, isOver),
    [plan, tasks, runsByTask, eventsByRun, bots, isOver],
  );
  const count = plan.subtasks.length;
  const layout = useMemo(
    () => (size && size.width > 0 ? layoutRoom(size.width, size.height, count) : null),
    [size, count],
  );
  const deskAt = (jobId: string | null): Point | undefined =>
    layout?.desks[plan.subtasks.findIndex((s) => s.id === jobId)];

  // Furniture that moves with the window takes its bots along. Only real walks are shown as walks.
  const shownLayout = useRef(layout);
  const isRearranged = shownLayout.current !== layout;
  useLayoutEffect(() => {
    shownLayout.current = layout;
    // Without this the browser may merge the jump with the next walk.
    frameRef.current?.getBoundingClientRect();
  }, [layout]);

  const { words, flights, land } = useRoomNews(plan, runsByTask, eventsByRun, layout, deskAt);

  // The front of a room that scrolls can be out of sight.
  const questionId = room.question?.question.id;
  useEffect(() => {
    const el = frameRef.current;
    if (questionId && el) el.scrollTo({ top: el.scrollHeight });
  }, [questionId, layout]);

  /** Place in the line of bots that ask at the same desk. */
  const turnOf = (visit: Visit) =>
    visit.hostJobId
      ? room.visits.filter((v) => v.hostJobId === visit.hostJobId).indexOf(visit)
      : 0;

  const placeOf = (desk: Desk, seat: Point): Point => {
    if (layout && room.question?.jobId === desk.job.id) {
      return [layout.width / 2 - 165, layout.height - 24];
    }
    const visit = room.visits.find((v) => v.jobId === desk.job.id);
    const host = visit && deskAt(visit.hostJobId);
    if (visit && layout && host) return besideDesk(layout, host, turnOf(visit));
    return [seat[0] - 58, seat[1]];
  };

  const nameCount = (desk: Desk) => room.desks.filter((d) => d.bot?.id === desk.bot?.id).length;

  return (
    <div
      ref={frameRef}
      className="kumpanya-room min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
    >
      {layout && (
        <svg
          width={layout.width * layout.scale}
          height={Math.floor(layout.height * layout.scale)}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block"
          role="group"
          aria-label={`Atelier of ${plan.title}`}
        >
          <Walls layout={layout} />
          <Board layout={layout} desks={room.desks} />
          {room.desks.map((desk, i) => (
            <DeskView
              key={desk.job.id}
              desk={desk}
              at={layout.desks[i]!}
              title={nameCount(desk) > 1 ? desk.job.title : undefined}
              selected={selectedJobId === desk.job.id}
              onSelect={() => onSelectJob(desk.job.id)}
            />
          ))}
          {room.visits.map((visit) => {
            const home = deskAt(visit.jobId);
            if (visit.hostJobId || !visit.asked || !home) return null;
            const [x, y] = besideDesk(layout, home);
            return (
              <g key={visit.runId} className="kumpanya-room-fade">
                <Figure x={x} y={y}>
                  <BotAvatar avatar={visit.asked.avatar} size={84} mood="work" />
                </Figure>
              </g>
            );
          })}
          {room.desks.map((desk, i) => {
            const [x, y] = placeOf(desk, layout.desks[i]!);
            return (
              desk.bot && (
                <Figure
                  key={desk.job.id}
                  x={x}
                  y={y}
                  walks={!isRearranged}
                  onClick={() => onSelectJob(desk.job.id)}
                >
                  <BotAvatar avatar={desk.bot.avatar} size={84} mood={desk.mood} />
                </Figure>
              )
            );
          })}
          {room.visits.map((visit) => {
            const desk = room.desks.find((d) => d.job.id === visit.jobId);
            const seat = deskAt(visit.jobId);
            const isInFront = room.question?.jobId === visit.jobId;
            // Bubbles of a line of bots would cover each other. The chat has them all.
            if (!desk || !seat || isInFront || turnOf(visit) > 0) return null;
            return (
              <Bubble
                key={visit.runId}
                layout={layout}
                at={placeOf(desk, seat)}
                text={visit.text}
                delayed={Boolean(visit.hostJobId)}
              />
            );
          })}
          {words.map((said) => {
            const seat = deskAt(said.jobId);
            const isBusy =
              room.question?.jobId === said.jobId ||
              room.visits.some((v) => v.jobId === said.jobId);
            if (!seat || isBusy) return null;
            return (
              <Bubble key={said.id} layout={layout} at={[seat[0] - 58, seat[1]]} text={said.text} />
            );
          })}
          {room.question && (
            <Question
              key={room.question.question.id}
              layout={layout}
              name={room.question.bot?.name ?? 'A bot'}
              text={room.question.question.text}
              more={room.question.more}
            >
              <QuestionAnswers
                options={room.question.question.options}
                onAnswer={(text) => onAnswer(room.question!.jobId, text)}
                onWrite={() => onWriteAnswer(room.question!.jobId)}
              />
            </Question>
          )}
          {flights.map((flight) => (
            <FlyingPaper key={flight.id} flight={flight} onLand={land} />
          ))}
        </svg>
      )}
    </div>
  );
}

function besideDesk(layout: RoomLayout, [x, y]: Point, turn = 0): Point {
  return [x + sideOf(layout, [x, y]) * (174 + turn * 54), y + 58 + turn * 16];
}

/** Notices what happened since the last look and shows it for a moment. */
function useRoomNews(
  plan: Orchestration,
  runsByTask: Record<string, RunRecord[]>,
  eventsByRun: Record<string, AgentEvent[]>,
  layout: RoomLayout | null,
  deskAt: (jobId: string | null) => Point | undefined,
) {
  const [words, setWords] = useState<Words[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const seen = useRef<{
    planId: string;
    running: Set<string>;
    messages: number;
    status: Map<string, string>;
  } | null>(null);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    const before = seen.current?.planId === plan.id ? seen.current : null;
    const runsOfJobs = plan.subtasks.map((job) => ({
      job,
      runs: (job.taskId && runsByTask[job.taskId]) || [],
    }));
    seen.current = {
      planId: plan.id,
      running: new Set(
        runsOfJobs.flatMap(({ runs }) =>
          runs.filter((r) => r.status === 'running').map((r) => r.id),
        ),
      ),
      messages: plan.messages.length,
      status: new Map(plan.subtasks.map((s) => [s.id, s.status])),
    };
    // Old news is in the chat.
    if (!before) {
      setWords([]);
      setFlights([]);
      return;
    }

    const said: Words[] = [];
    const sent: Array<{ id: string; from: Point | undefined; to: Point | undefined }> = [];
    for (const { job, runs } of runsOfJobs) {
      for (const run of runs) {
        if (!before.running.has(run.id) || run.status === 'running') continue;
        if ((run.kind !== 'author' && run.kind !== 'ask') || run.status === 'cancelled') continue;
        const text = lastWords(plan, runsByTask, eventsByRun, run.id);
        if (run.kind === 'author') {
          said.push({ id: run.id, jobId: job.id, text });
          continue;
        }
        // The answer goes from the desk of the bot that was asked to the one that asked.
        const host = plan.subtasks.find((s) => s.botId === run.botId && s.id !== job.id);
        if (!host) continue;
        said.push({ id: run.id, jobId: host.id, text });
        sent.push({ id: run.id, from: deskAt(host.id), to: deskAt(job.id) });
      }
      // Finished work goes to the jobs that waited for it.
      if (before.status.get(job.id) === 'pending' && job.status === 'running') {
        for (const id of job.dependsOn ?? []) {
          sent.push({ id: `${id}:${job.id}`, from: deskAt(id), to: deskAt(job.id) });
        }
      }
    }
    const front: Point | undefined = layout ? [layout.width / 2, layout.height] : undefined;
    for (const message of plan.messages.slice(before.messages)) {
      for (const jobId of message.jobIds) {
        sent.push({ id: `${message.id}:${jobId}`, from: front, to: deskAt(jobId) });
      }
    }

    if (said.length > 0) {
      const ids = new Set(said.map((s) => s.id));
      // One bubble for each desk, the newest one.
      setWords((prev) => [
        ...new Map([...prev, ...said].map((w) => [w.jobId, w] as const)).values(),
      ]);
      const timer = window.setTimeout(() => {
        timers.current.delete(timer);
        setWords((prev) => prev.filter((w) => !ids.has(w.id)));
      }, WORDS_MS);
      timers.current.add(timer);
    }
    const flying = sent.flatMap(({ id, from, to }) => (from && to ? [{ id, from, to }] : []));
    if (flying.length > 0 && !prefersStill()) setFlights((prev) => [...prev, ...flying]);
  });

  const [land] = useState(
    () => (id: string) => setFlights((prev) => prev.filter((f) => f.id !== id)),
  );
  return { words, flights, land };
}

function Box({
  fill,
  ...rest
}: { fill: string } & Omit<React.SVGProps<SVGRectElement>, 'fill'>) {
  return <rect {...rest} style={{ fill: fill.startsWith('-') ? `var(${fill})` : fill }} />;
}

const Walls = React.memo(function Walls({ layout }: { layout: RoomLayout }) {
  const { width, height, floor, boardWidth } = layout;
  const planks: number[] = [];
  for (let y = floor + 70; y < height; y += 78) planks.push(y);
  const windowOffset = boardWidth / 2 + 116;
  const hasWindows = width / 2 > windowOffset + 70;
  return (
    <g aria-hidden="true">
      <Box x={0} y={0} width={width} height={floor} fill="--room-wall" />
      <Box x={0} y={floor} width={width} height={height - floor} fill="--room-floor" />
      <Box x={0} y={floor - 8} width={width} height={9} fill="--room-trim" />
      {planks.map((y) => (
        <Box key={y} x={0} y={y} width={width} height={1.5} fill="--room-plank" />
      ))}
      {hasWindows &&
        [width / 2 - windowOffset, width / 2 + windowOffset].map((x) => (
          <g key={x} transform={`translate(${x} ${floor - 186})`}>
            <path d="M-52 160V84a52 52 0 0 1 104 0V160Z" style={{ fill: 'var(--room-trim)' }} />
            <path d="M-43 151V84a43 43 0 0 1 86 0V151Z" style={{ fill: 'var(--room-sky)' }} />
            <path d="M-43 151V126q24-22 46-3t40-6V151Z" style={{ fill: 'var(--room-hill)' }} />
            <Box x={-2.5} y={41} width={5} height={112} fill="--room-trim" />
            <Box x={-43} y={94} width={86} height={4} fill="--room-trim" />
            <Box x={-60} y={158} width={120} height={8} rx={3} fill="--room-trim" />
          </g>
        ))}
    </g>
  );
});

function BoardMark({ desk }: { desk: Desk }) {
  const color =
    desk.tone === 'you'
      ? 'var(--am)'
      : desk.tone === 'bad'
        ? 'var(--rd)'
        : desk.screen === 'done'
          ? 'var(--gr)'
          : desk.mood === 'work'
            ? 'var(--ac-fg)'
            : 'var(--fa)';
  const isFull = desk.screen === 'done';
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
      <circle
        cx={7}
        cy={7}
        r={isFull ? 7 : 5.6}
        fill={isFull ? color : 'none'}
        stroke={isFull ? 'none' : color}
        strokeWidth={1.7}
      />
      {isFull && (
        <path d="M3.8 7l2.3 2.4 4.1-4.7" fill="none" stroke="var(--room-paper)" strokeWidth={1.7} />
      )}
      {!isFull && desk.mood === 'work' && <circle cx={7} cy={7} r={2.5} fill={color} />}
    </svg>
  );
}

function Board({ layout, desks }: { layout: RoomLayout; desks: readonly Desk[] }) {
  const { width, floor, boardWidth, boardColumns } = layout;
  const rows = Math.ceil(desks.length / boardColumns);
  const height = rows * BOARD_ROW + 14;
  const x = width / 2 - boardWidth / 2;
  const y = floor - height - 24;
  return (
    <g>
      <Box x={x - 7} y={y - 7} width={boardWidth + 14} height={height + 14} rx={5} fill="--room-wood-dark" />
      <Box x={x} y={y} width={boardWidth} height={height} rx={2} fill="--room-paper" />
      <foreignObject x={x} y={y} width={boardWidth} height={height}>
        <ul
          aria-label="Jobs"
          className="grid grid-flow-col gap-x-6 px-3 py-[7px] text-[13px]"
          style={{
            gridTemplateRows: `repeat(${rows}, ${BOARD_ROW}px)`,
            gridAutoColumns: 'minmax(0, 1fr)',
          }}
        >
          {desks.map((desk) => (
            <li key={desk.job.id} className="flex min-w-0 items-center gap-2">
              <BoardMark desk={desk} />
              <span className="min-w-0 flex-1 truncate font-semibold" title={desk.job.title}>
                {desk.job.title}
              </span>
              <span className="w-[92px] shrink-0 truncate" style={{ color: 'var(--mu)' }}>
                {desk.bot?.name ?? 'No bot'}
              </span>
              <span className="w-[74px] shrink-0 text-right text-[12px] tabular-nums">
                {desk.added + desk.removed > 0 && (
                  <>
                    <span style={{ color: 'var(--gr)' }}>+{desk.added}</span>{' '}
                    <span style={{ color: 'var(--rd)' }}>-{desk.removed}</span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </foreignObject>
    </g>
  );
}

function DeskView({
  desk,
  at: [x, y],
  title,
  selected,
  onSelect,
}: {
  desk: Desk;
  at: Point;
  /** Job on the plate, for a bot that has more than one desk. */
  title?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const name = desk.bot?.name ?? 'No bot';
  return (
    <g transform={`translate(${x} ${y})`} onClick={onSelect} className="cursor-pointer">
      <Screen kind={desk.screen} />
      <Box x={-130} y={0} width={260} height={13} rx={4} fill="--room-wood-light" />
      <Box x={-120} y={13} width={240} height={54} fill="--room-wood" />
      <Box x={-120} y={13} width={240} height={4} fill="--room-wood-dark" />
      <Box x={-114} y={67} width={13} height={14} fill="--room-wood-dark" />
      <Box x={101} y={67} width={13} height={14} fill="--room-wood-dark" />
      {desk.hasMail && (
        <g transform="translate(-124 -20) rotate(-6)">
          <title>A message from you, not read yet</title>
          <Paper />
        </g>
      )}
      <foreignObject x={-108} y={19} width={216} height={46}>
        <button
          type="button"
          aria-pressed={selected}
          title={`${desk.job.title}: ${desk.label}`}
          className="kumpanya-room-plate"
        >
          <span className="flex max-w-full min-w-0 gap-1.5">
            <span className="shrink-0 font-semibold">{name}</span>
            {title && (
              <span className="min-w-0 truncate" style={{ color: 'var(--mu)' }}>
                {title}
              </span>
            )}
          </span>
          <span
            className="max-w-full truncate text-[12px]"
            style={{
              color:
                desk.tone === 'you'
                  ? 'var(--am)'
                  : desk.tone === 'bad'
                    ? 'var(--rd)'
                    : 'var(--mu)',
              fontWeight: desk.tone === 'you' ? 600 : 400,
            }}
          >
            {desk.label}
          </span>
        </button>
      </foreignObject>
    </g>
  );
}

const LINE = 'var(--room-line)';
const GREEN = '#4c9a69';

/** The kind of work on the screen, told by its shape and not by its text. */
function Screen({ kind }: { kind: Desk['screen'] }) {
  const line = (x: number, y: number, width: number, fill = LINE) => (
    <rect key={`${x}-${y}`} x={x} y={y} width={width} height={4.5} rx={2} style={{ fill }} />
  );
  return (
    <g transform="translate(14 -86)" aria-hidden="true">
      <Box x={38} y={72} width={24} height={14} fill="#4a4f59" />
      <Box x={-5} y={-5} width={110} height={80} rx={7} fill="#4a4f59" />
      <Box x={0} y={0} width={100} height={70} rx={3} fill={kind === 'off' ? '--room-off' : '--room-screen'} />
      {kind === 'code' && (
        <>
          <rect x={4} y={26} width={92} height={20} fill={`${GREEN}33`} />
          {[60, 44, 72, 52, 66, 38].map((w, i) =>
            line(9 + (i % 3) * 5, 9 + i * 10, w - (i % 3) * 5, i === 2 || i === 3 ? GREEN : LINE),
          )}
        </>
      )}
      {kind === 'read' && [78, 64, 82, 50, 74, 60].map((w, i) => line(9, 9 + i * 10, w))}
      {kind === 'shell' && (
        <>
          <Box x={0} y={0} width={100} height={70} rx={3} fill="#23262d" />
          <path
            d="M10 13l6 5-6 5"
            fill="none"
            stroke="#7fd19b"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {line(22, 16, 40, '#d6d9df')}
          {[58, 44, 66].map((w, i) => line(10, 32 + i * 10, w, '#7d828d'))}
        </>
      )}
      {kind === 'web' && (
        <>
          <Box x={7} y={7} width={86} height={10} rx={5} fill="--room-line" />
          <rect x={7} y={24} width={36} height={36} rx={3} fill="#7296d8" />
          {[42, 36, 40, 28].map((w, i) => line(50, 25 + i * 10, w))}
        </>
      )}
      {kind === 'ask' && (
        <text x={50} y={53} textAnchor="middle" fontSize={50} fontWeight={700} fill="var(--am)">
          ?
        </text>
      )}
      {(kind === 'done' || kind === 'failed') && (
        <>
          <circle cx={50} cy={35} r={19} fill={kind === 'done' ? '#1a7f45' : '#c4314b'} />
          <path
            d={kind === 'done' ? 'M41 35l6.5 7 12-14' : 'M43 28l14 14M57 28L43 42'}
            fill="none"
            stroke="#fff"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </g>
  );
}

/** A bot standing at a point. One that walks goes there from where it was. */
function Figure({
  x,
  y,
  walks = false,
  onClick,
  children,
}: {
  x: number;
  y: number;
  walks?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <g
      aria-hidden="true"
      onClick={onClick}
      className={`${walks ? 'kumpanya-room-walks' : ''} ${onClick ? 'cursor-pointer' : ''}`}
      style={{ transform: `translate(${x}px, ${y}px)` }}
    >
      <ellipse cy={-2} rx={30} ry={6} fill="#0003" />
      <g transform="translate(-42 -80)">{children}</g>
    </g>
  );
}

const BUBBLE_WIDTH = 250;

/** What a bot says, over its head. */
function Bubble({
  layout,
  at: [x, y],
  text,
  delayed = false,
}: {
  layout: RoomLayout;
  at: Point;
  text: string;
  /** Appears once the bot has arrived. */
  delayed?: boolean;
}) {
  const left = Math.max(6, Math.min(layout.width - BUBBLE_WIDTH - 6, x - BUBBLE_WIDTH / 2));
  // Rows that stand close leave no room for more without covering the plate behind.
  const lines = layout.rowHeight < 236 ? 'line-clamp-2' : 'line-clamp-3';
  // Marks of Markdown would only be noise in a line or two.
  const plain = text.replace(/[*`#]+/g, '').trim();
  return (
    <foreignObject
      x={left}
      y={Math.max(0, y - 214)}
      width={BUBBLE_WIDTH}
      height={130}
      className={`pointer-events-none kumpanya-room-fade ${delayed ? 'kumpanya-room-late' : ''}`}
    >
      <div className="flex h-full items-end justify-center p-2">
        <div className="kumpanya-room-bubble">
          <p className={lines}>{plain}</p>
        </div>
      </div>
    </foreignObject>
  );
}

function Question({
  layout,
  name,
  text,
  more,
  children,
}: {
  layout: RoomLayout;
  name: string;
  text: string;
  more: number;
  children: React.ReactNode;
}) {
  const x = layout.width / 2 - 114;
  const width = Math.min(430, layout.width - x - 10);
  return (
    <foreignObject
      x={x}
      y={layout.height - 260}
      width={width}
      height={256}
      className="kumpanya-room-fade kumpanya-room-late pointer-events-none"
    >
      <div className="flex h-full items-end p-2.5">
        <div
          role="group"
          aria-label={`${name} asks you`}
          className="kumpanya-room-bubble kumpanya-room-question pointer-events-auto"
        >
          <p className="max-h-[120px] overflow-y-auto font-semibold whitespace-pre-line">
            {text.replaceAll('`', '')}
          </p>
          <div className="mt-2">{children}</div>
          {more > 0 && (
            <p className="mt-2 text-[12px]" style={{ color: 'var(--mu)' }}>
              {more === 1 ? 'One more question after this' : `${more} more questions after this`}
            </p>
          )}
        </div>
      </div>
    </foreignObject>
  );
}

function Paper() {
  return (
    <>
      <rect width={20} height={25} rx={2} fill="#fffdf7" stroke="#b9ae9a" />
      <rect x={4} y={6} width={12} height={2} fill="#b0b3bb" />
      <rect x={4} y={11} width={12} height={2} fill="#b0b3bb" />
      <rect x={4} y={16} width={8} height={2} fill="#b0b3bb" />
    </>
  );
}

function FlyingPaper({ flight, onLand }: { flight: Flight; onLand: (id: string) => void }) {
  const ref = useRef<SVGGElement>(null);
  const { id, from, to } = flight;
  useLayoutEffect(() => {
    const at = (x: number, y: number, turn: number) => ({
      transform: `translate(${x}px, ${y}px) rotate(${turn}deg)`,
    });
    const motion = ref.current?.animate(
      [
        at(from[0] - 10, from[1] - 30, 0),
        at((from[0] + to[0]) / 2, Math.min(from[1], to[1]) - 80, 14),
        at(to[0] - 114, to[1] - 20, -6),
      ],
      { duration: PAPER_MS, easing: 'ease-in-out', fill: 'forwards' },
    );
    if (motion) motion.onfinish = () => onLand(id);
    return () => motion?.cancel();
    // A flight keeps the course it started with, so its points are left out here.
  }, [id]);
  return (
    <g ref={ref} aria-hidden="true" className="pointer-events-none">
      <Paper />
    </g>
  );
}
