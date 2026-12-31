import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CircleHelp,
  FileDiff,
  LampDesk,
  LoaderCircle,
  MessageSquare,
  PanelRight,
  Play,
  RotateCcw,
  Square,
  TriangleAlert,
} from 'lucide-react';
import {
  getApprovalReasons,
  PROVIDER_LABELS,
  RISK_LABELS,
  type AgentEvent,
  type Bot,
  type DetectedCli,
  type Orchestration,
  type OrchestrationSubtask,
  type Project,
  type ProjectChecks,
  type RunRecord,
  type Task,
} from '@kumpanya/protocol';
import { MarkdownProse } from '../lib/markdown';
import { hasPlanStarted, type PlanView } from '../lib/planView';
import { usePresence } from '../lib/usePresence';
import { Atelier } from './Atelier';
import { Button, IconButton } from './Button';
import { PlanChat } from './PlanChat';
import { PlanChecks } from './PlanChecks';
import { PlanJobs, type UpdateJob } from './PlanJobs';
import { PlanProgress } from './PlanProgress';

const CHAT_KEY = 'kumpanya.planChat';

interface PlanPageProps {
  project: Project;
  orchestration: Orchestration;
  tasks: Task[];
  bots: Bot[];
  runsByTask: Record<string, RunRecord[]>;
  eventsByRun: Record<string, AgentEvent[]>;
  clis: DetectedCli[];
  executingBusy: boolean;
  /** Asks the planner for the plan again, changed as the text says. */
  onRevise: (orchestrationId: string, text?: string, kind?: 'tests') => Promise<boolean>;
  onUpdateSubtask: UpdateJob;
  onKeepGuest: (orchestrationId: string, guestId: string) => Promise<void>;
  onExecute: (orchestrationId: string) => void;
  /** Another CLI reads the work of each job. */
  reviews: boolean;
  onSuggestChecks: (projectId: string) => Promise<ProjectChecks | null>;
  /** Resolves to false when it could not be saved. */
  onSaveChecks: (projectId: string, checks: ProjectChecks) => Promise<boolean>;
  onCancel: (orchestrationId: string) => void;
  onDelete: (orchestrationId: string) => void;
  /** Writes to the bots of the plan. Resolves to false when it could not be sent. */
  onSendMessage: (
    orchestrationId: string,
    text: string,
    jobIds?: string[],
    now?: boolean,
  ) => Promise<boolean>;
  onQueueAction: (
    orchestrationId: string,
    messageId: string,
    action: 'sendNow' | 'unsend',
  ) => Promise<boolean>;
  /** Goes on with a plan that waits because a limit is low. */
  onGoOn: (orchestrationId: string) => Promise<void>;
  onOpenTaskStream: (taskId: string) => void;
  onOpenTaskDiff: (taskId: string) => void;
  onVerifyTask: (taskId: string) => void;
  /** How a plan that has started is shown. */
  view: PlanView;
  onViewChange: (view: PlanView) => void;
  /** Place in the title bar for the buttons of the Atelier. */
  roomSlot: HTMLElement | null;
  /** Called when the Atelier and the chat are both open and need the width. */
  onNeedRoom: () => void;
}

const VIEWS = [
  { id: 'chat', label: 'Chat', Icon: MessageSquare },
  { id: 'atelier', label: 'Atelier', Icon: LampDesk },
] as const;

/** What the user should know before starting a plan. */
function ApprovalNote({ plan }: { plan: Orchestration }) {
  const { risks, assumptions } = getApprovalReasons(plan);
  if (risks.length === 0 && assumptions.length === 0) return null;
  const list = new Intl.ListFormat('en');
  return (
    <div className="mt-4 space-y-2.5 text-[13px] leading-[1.5]" style={{ color: 'var(--ink)' }}>
      {risks.map((area) => (
        <p key={area} className="flex gap-2">
          <TriangleAlert size={16} strokeWidth={1.7} className="mt-[3px] shrink-0" style={{ color: 'var(--am)' }} />
          <span>
            Touches {RISK_LABELS[area]}{' '}
            <span style={{ color: 'var(--mu)' }}>
              in {list.format(plan.subtasks.filter((s) => s.risks?.includes(area)).map((s) => s.title))}
            </span>
          </span>
        </p>
      ))}
      {assumptions.length > 0 && (
        <div className="flex gap-2">
          <CircleHelp size={16} strokeWidth={1.7} className="mt-[3px] shrink-0" style={{ color: 'var(--mu)' }} />
          <div>
            The planner had to guess. Write below what is wrong.
            <ul className="list-disc pl-[18px]" style={{ color: 'var(--mu)' }}>
              {assumptions.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/** A plan: one conversation with the planner and then with all its bots, or the Atelier. */
export function PlanPage({
  project,
  orchestration,
  tasks,
  bots,
  runsByTask,
  eventsByRun,
  clis,
  executingBusy,
  onRevise,
  onUpdateSubtask,
  onKeepGuest,
  onExecute,
  reviews,
  onSuggestChecks,
  onSaveChecks,
  onCancel,
  onDelete,
  onSendMessage,
  onQueueAction,
  onGoOn,
  onOpenTaskStream,
  onOpenTaskDiff,
  onVerifyTask,
  view,
  onViewChange,
  roomSlot,
  onNeedRoom,
}: PlanPageProps) {
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const [chatWanted, setChatWanted] = useState(
    () => window.localStorage.getItem(CHAT_KEY) !== 'closed',
  );
  const [chatJobId, setChatJobId] = useState<string | null>(null);
  const planId = orchestration.id;
  const [writeRequest, setWriteRequest] = useState(0);
  const hasStarted = hasPlanStarted(orchestration);
  const inAtelier = hasStarted && view === 'atelier';
  const chatOpen = inAtelier && chatWanted;
  const chat = usePresence<HTMLElement>(chatOpen, 'marginRight', { scope: planId });
  const showChat = (open: boolean, jobId: string | null = null) => {
    setChatWanted(open);
    setChatJobId(jobId);
    window.localStorage.setItem(CHAT_KEY, open ? 'open' : 'closed');
  };
  const writeTo = (jobId: string) => {
    showChat(true, jobId);
    setWriteRequest((n) => n + 1);
  };
  useEffect(() => {
    if (inAtelier && chatOpen) onNeedRoom();
  }, [inAtelier, chatOpen, onNeedRoom]);

  const isApproval = orchestration.status === 'awaiting_approval';
  // Null until a guess for a new project has arrived.
  const [checks, setChecks] = useState<ProjectChecks | null>(project.checks ?? null);
  const [editsChecks, setEditsChecks] = useState(false);
  const needsGuess = isApproval && !project.checks;
  useEffect(() => {
    if (!needsGuess) return;
    let isCurrent = true;
    void onSuggestChecks(project.id)
      .then((guess) => isCurrent && setChecks((known) => known ?? (guess && { test: guess.test, setup: guess.setup })))
      .catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [needsGuess, project.id, onSuggestChecks]);
  const start = async () => {
    const isSaved =
      !checks ||
      // Nothing was found and nothing written, so there is nothing to remember yet.
      (!project.checks && !checks.test && !editsChecks) ||
      (checks.test === project.checks?.test && checks.setup === project.checks.setup) ||
      (await onSaveChecks(project.id, checks));
    if (isSaved) onExecute(orchestration.id);
  };
  const isRunning = orchestration.status === 'running';
  const result = tasks.find((t) => t.id === orchestration.resultTaskId);
  const isMerged = result?.status === 'settled';
  const canContinue =
    result && !isMerged && (orchestration.status === 'failed' || orchestration.status === 'cancelled');
  const isAnswering = (job: OrchestrationSubtask) =>
    tasks.some((t) => t.id === job.taskId && t.status === 'running');
  // A bot that is done can still be answering a message.
  const isWorking = isRunning || orchestration.subtasks.some(isAnswering);
  const isOver = isMerged || !result;
  const answer = (jobId: string, text: string) => onSendMessage(orchestration.id, text, [jobId]);
  const doneCount = orchestration.subtasks.filter((s) => s.status === 'done').length;

  const isAtWork = orchestration.subtasks.some((s) => s.status === 'running');

  const statusBadge = (
    <span
      className="tabular-nums shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-medium capitalize"
      style={{
        backgroundColor:
          orchestration.status === 'completed'
            ? 'var(--diff-add-bg)'
            : orchestration.status === 'running'
              ? 'var(--accent-subtle)'
              : orchestration.status === 'failed'
                ? 'var(--diff-del-bg)'
                : 'var(--bg-subtle)',
        color:
          orchestration.status === 'completed'
            ? 'var(--status-verified)'
            : orchestration.status === 'running'
              ? 'var(--accent)'
              : orchestration.status === 'failed'
                ? 'var(--status-error)'
                : 'var(--text-secondary)',
      }}
    >
      {orchestration.status === 'awaiting_approval'
        ? 'Awaiting approval'
        : isRunning && orchestration.quotaHold && !isAtWork
          ? 'Paused'
          : isRunning
            ? `Running ${doneCount}/${orchestration.subtasks.length}`
          : isMerged
            ? 'Merged'
            : orchestration.status}
    </span>
  );
  // The list shows these above the jobs, the Atelier in the title bar.
  const planButtons = (
    <>
      {isWorking && (
        <Button variant="danger" onClick={() => onCancel(orchestration.id)}>
          <Square size={12} fill="currentColor" />
          <span>Stop all</span>
        </Button>
      )}
      {canContinue && (
        <Button
          variant="secondary"
          disabled={executingBusy}
          title="Run the jobs that failed or were stopped, and the ones behind them"
          onClick={() => onExecute(orchestration.id)}
        >
          <RotateCcw size={14} strokeWidth={1.7} />
          <span>Continue</span>
        </Button>
      )}
      {!isWorking && result && !isMerged && result.changedFilesCount > 0 && (
        <Button variant="primary" onClick={() => onOpenTaskDiff(result.id)}>
          <FileDiff size={14} strokeWidth={1.7} />
          <span>Review changes</span>
        </Button>
      )}
    </>
  );
  const viewSwitch = hasStarted && (
    <div
      role="group"
      aria-label="View"
      className="flex h-8 items-center rounded-[8px] p-[3px]"
      style={{ backgroundColor: 'var(--me)' }}
    >
      {VIEWS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          onClick={() => onViewChange(id)}
          className={`flex h-[24px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors ${
            view === id ? 'bg-[var(--in)] text-[var(--ink)]' : 'text-[var(--mu)] hover:text-[var(--ink)]'
          }`}
        >
          <Icon size={14} strokeWidth={1.7} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
  const chatProps = {
    plan: orchestration,
    bots,
    runsByTask,
    eventsByRun,
    jobId: orchestration.subtasks.some((s) => s.id === chatJobId) ? chatJobId : null,
    onSelectJob: setChatJobId,
    closedNote: !hasStarted
      ? null
      : isMerged
        ? 'This plan is merged. Start a new one for more work.'
        : result
          ? null
          : 'The result of this plan is gone, so its bots have nothing to work on.',
    writeRequest,
    onSend: (text: string, jobIds?: string[], now?: boolean) =>
      onSendMessage(orchestration.id, text, jobIds, now),
    onGoOn: () => onGoOn(orchestration.id),
    onQueueAction: (id: string, action: 'sendNow' | 'unsend') => onQueueAction(orchestration.id, id, action),
  };

  if (inAtelier) {
    return (
      <div className="flex min-h-0 flex-1 overflow-clip">
        {roomSlot &&
          createPortal(
            <>
              {statusBadge}
              {planButtons}
              {viewSwitch}
              <IconButton
                active={chatOpen}
                aria-pressed={chatOpen}
                title={chatOpen ? 'Hide the chat' : 'Show the chat too'}
                aria-label="Chat next to the Atelier"
                onClick={() => showChat(!chatOpen)}
              >
                <PanelRight size={16} strokeWidth={1.7} />
              </IconButton>
            </>,
            roomSlot,
          )}
        <Atelier
          key={orchestration.id}
          plan={orchestration}
          isOver={isOver}
          bots={bots}
          tasks={tasks}
          runsByTask={runsByTask}
          eventsByRun={eventsByRun}
          selectedJobId={chatOpen ? chatJobId : null}
          onSelectJob={(jobId) => showChat(true, chatOpen && chatJobId === jobId ? null : jobId)}
          onAnswer={answer}
          onWriteAnswer={writeTo}
        />
        {chat.present && (
          <PlanChat {...chatProps} ref={chat.ref} open={chatOpen} onClose={() => showChat(false)} />
        )}
      </div>
    );
  }

  const isPlanning = orchestration.status === 'planning';
  const allOpen = orchestration.subtasks.every((job) => openIds.has(job.id));
  const toggleJob = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  /** What the planner answered, which goes on to show how the jobs are doing. */
  const planBlock = isPlanning ? (
    <div className="flex items-center gap-2.5 text-[14px]" style={{ color: 'var(--mu)' }}>
      <LoaderCircle size={16} strokeWidth={1.7} className="kumpanya-spin" style={{ color: 'var(--ac-fg)' }} />
      <span className="min-w-0 flex-1">
        {PROVIDER_LABELS[orchestration.plannerProvider]} reads {project.name} and splits the work
      </span>
      <Button variant="danger" size="sm" onClick={() => onCancel(orchestration.id)}>
        <Square size={12} fill="currentColor" />
        <span>Stop</span>
      </Button>
    </div>
  ) : orchestration.subtasks.length === 0 ? (
    <div className="text-[14px]">
      <p style={{ color: 'var(--ink)' }}>{orchestration.planSummary ?? 'There is no plan.'}</p>
      <div className="mt-3 flex gap-2">
        <Button onClick={() => void onRevise(orchestration.id)}>
          <RotateCcw size={14} strokeWidth={1.7} />
          <span>Try again</span>
        </Button>
        <Button variant="ghost" onClick={() => onDelete(orchestration.id)}>
          Discard
        </Button>
      </div>
    </div>
  ) : (
    <div>
      {orchestration.planSummary && <MarkdownProse content={orchestration.planSummary} />}
      <div className="mt-2">
        <PlanJobs
          plan={orchestration}
          tasks={tasks}
          bots={bots}
          clis={clis}
          openIds={openIds}
          onToggle={toggleJob}
          onUpdateSubtask={onUpdateSubtask}
          onKeepGuest={onKeepGuest}
          onOpenTaskStream={onOpenTaskStream}
          onOpenTaskDiff={onOpenTaskDiff}
          onVerifyTask={onVerifyTask}
        />
      </div>
      {isApproval && <ApprovalNote plan={orchestration} />}
      {isApproval && checks && (
        <PlanChecks
          checks={checks}
          isNew={!project.checks}
          isEditing={editsChecks}
          reviews={reviews}
          addsTests={orchestration.requests.some((r) => r.kind === 'tests' && !r.error)}
          onAddTests={() =>
            void onRevise(orchestration.id, 'This project has no tests. Set them up first.', 'tests')
          }
          onEdit={() => setEditsChecks(true)}
          onChange={(next) => {
            // An emptied field must not close the form.
            setEditsChecks(true);
            setChecks(next);
          }}
        />
      )}
      {isApproval && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={executingBusy} onClick={() => void start()}>
            <Play size={12} fill="currentColor" />
            <span>
              {executingBusy
                ? 'Starting…'
                : `Start ${orchestration.subtasks.length} ${orchestration.subtasks.length === 1 ? 'job' : 'jobs'}`}
            </span>
          </Button>
          <Button
            onClick={() => setOpenIds(allOpen ? new Set() : new Set(orchestration.subtasks.map((job) => job.id)))}
          >
            {allOpen ? 'Close jobs' : 'Edit jobs'}
          </Button>
          <Button variant="ghost" onClick={() => onDelete(orchestration.id)}>
            Discard
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-clip">
      {roomSlot &&
        createPortal(
          <>
            {hasStarted && statusBadge}
            {planButtons}
            {viewSwitch}
          </>,
          roomSlot,
        )}
      <div className="flex min-w-0 flex-1 flex-col">
        {hasStarted && <PlanProgress plan={orchestration} bots={bots} />}
        <PlanChat {...chatProps} open planBlock={planBlock} onRevise={(text) => onRevise(orchestration.id, text)} />
      </div>
    </div>
  );
}
