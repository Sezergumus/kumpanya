import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileDiff,
  GitBranch,
  LampDesk,
  Layers,
  List,
  MessageSquare,
  MessagesSquare,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_LABELS,
  PROVIDER_SHORT_LABELS,
  getOpenQuestion,
  type Bot,
  type DetectedCli,
  type EffortLevel,
  type Orchestration,
  type OrchestrationSubtask,
  type PermissionMode,
  type AgentEvent,
  type Project,
  type ProviderId,
  type RunRecord,
  type Task,
} from '@kumpanya/protocol';
import { ModelSelector } from './ModelSelector';
import { EffortSelector, getSupportedEfforts } from './EffortSelector';
import { usePresence } from '../lib/usePresence';
import { hasPlanStarted, type PlanView } from '../lib/planView';
import { Atelier } from './Atelier';
import { BotAvatar } from './BotAvatar';
import { Button } from './Button';
import { PlanChat } from './PlanChat';
import { ProviderIcon } from './ProviderIcon';
import { QuestionAnswers } from './QuestionAnswers';
import { Select } from './Select';

const CHAT_KEY = 'kumpanya.planChat';

interface OrchestratorViewProps {
  project: Project;
  orchestration: Orchestration | null;
  tasks: Task[];
  bots: Bot[];
  runsByTask: Record<string, RunRecord[]>;
  eventsByRun: Record<string, AgentEvent[]>;
  clis: DetectedCli[];
  defaultProvider: ProviderId;
  planningBusy: boolean;
  executingBusy: boolean;
  onPlan: (goal: string, plannerProvider: ProviderId, plannerModel?: string) => void;
  onUpdateSubtask: (
    orchestrationId: string,
    subtaskId: string,
    patch: {
      botId?: string;
      title?: string;
      prompt?: string;
      provider?: ProviderId;
      model?: string | null;
      effort?: EffortLevel | null;
      permissionMode?: PermissionMode;
    },
  ) => void;
  onKeepGuest: (orchestrationId: string, guestId: string) => Promise<void>;
  onExecute: (orchestrationId: string) => void;
  onCancel: (orchestrationId: string) => void;
  onDelete: (orchestrationId: string) => void;
  onNewPlan: () => void;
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

function SubtaskDot({ status }: { status: OrchestrationSubtask['status'] }) {
  if (status === 'pending') {
    return (
      <span
        className="inline-block h-[7px] w-[7px] shrink-0 rounded-full"
        style={{ border: '1.25px solid var(--status-idle)' }}
      />
    );
  }
  const color =
    status === 'running'
      ? 'var(--status-running)'
      : status === 'done'
        ? 'var(--status-verified)'
        : status === 'error'
          ? 'var(--status-error)'
          : status === 'waiting'
            ? 'var(--status-waiting)'
            : 'var(--status-idle)';
  return (
    <span
      className={`inline-block h-[7px] w-[7px] shrink-0 rounded-full ${
        status === 'running' ? 'kumpanya-dot-running' : ''
      }`}
      style={{ backgroundColor: color }}
    />
  );
}

export function OrchestratorView({
  project,
  orchestration,
  tasks,
  bots,
  runsByTask,
  eventsByRun,
  clis,
  defaultProvider,
  planningBusy,
  executingBusy,
  onPlan,
  onUpdateSubtask,
  onKeepGuest,
  onExecute,
  onCancel,
  onDelete,
  onNewPlan,
  onSendMessage,
  onQueueAction,
  onOpenTaskStream,
  onOpenTaskDiff,
  onVerifyTask,
  view,
  onViewChange,
  roomSlot,
  onNeedRoom,
}: OrchestratorViewProps) {
  const [goal, setGoal] = useState('');
  const [plannerProvider, setPlannerProvider] = useState<ProviderId>(defaultProvider);
  const [keepingId, setKeepingId] = useState<string | null>(null);
  const [plannerModel, setPlannerModel] = useState<string | null>(null);
  const [chatWanted, setChatWanted] = useState(
    () => window.localStorage.getItem(CHAT_KEY) !== 'closed',
  );
  const [chatJobId, setChatJobId] = useState<string | null>(null);
  const planId = orchestration?.id;
  const [writeRequest, setWriteRequest] = useState(0);
  const hasStarted = Boolean(orchestration && hasPlanStarted(orchestration));
  const inAtelier = hasStarted && view === 'atelier';
  const chatOpen = hasStarted && chatWanted;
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

  // State 1: Compose new orchestration goal
  if (!orchestration) {
    return (
      <div className="flex flex-1 flex-col overflow-y-auto px-8 py-10">
        <div className="mx-auto w-full max-w-[740px]">
          <div className="mb-1 flex items-center gap-2">
            <Layers size={16} strokeWidth={1.7} style={{ color: 'var(--accent)' }} />
            <h1 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Orchestrate in {project.name}
            </h1>
          </div>
          <p className="mb-6 text-[13.5px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
            Say what you want. A read-only planner splits it into jobs and picks a bot, CLI and
            model for each. You can change its choices before the jobs start.
          </p>

          <div
            className="rounded-[12px] border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-composer)',
            }}
          >
            <textarea
              rows={5}
              autoFocus
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Describe what you want to get done…"
              className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[14px] leading-[1.55] outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: 'var(--text-primary)' }}
            />
            <div
              className="flex flex-nowrap items-center justify-between gap-2 border-t px-3 py-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-hidden">
                <ModelSelector
                  provider={plannerProvider}
                  value={plannerModel ?? undefined}
                  clis={clis}
                  onChange={(nextProvider, nextModel) => {
                    setPlannerProvider(nextProvider);
                    setPlannerModel(nextModel);
                  }}
                  placement="up"
                  requireInstalled
                />

                <span className="px-1.5 text-[11.5px]" style={{ color: 'var(--verify-accent)' }}>
                  Read-only planner
                </span>
              </div>

              <Button
                variant="primary"
                disabled={!goal.trim() || planningBusy}
                onClick={() => onPlan(goal.trim(), plannerProvider, plannerModel ?? undefined)}
              >
                <Layers size={13.5} strokeWidth={1.7} />
                <span>{planningBusy ? 'Starting planner…' : 'Generate plan'}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // State 2: Active planner run
  if (orchestration.status === 'planning') {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-8 py-12">
        <div
          className="w-full max-w-[540px] rounded-[12px] border p-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="kumpanya-dot-running inline-block h-[8px] w-[8px] rounded-full"
                style={{ backgroundColor: 'var(--status-running)' }}
              />
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Planning the jobs…
              </h2>
            </div>
            <Button
              variant="danger"
              size="sm"
              onClick={() => onCancel(orchestration.id)}
            >
              <Square size={10.5} fill="currentColor" />
              <span>Cancel</span>
            </Button>
          </div>
          <p className="mt-2 text-[13px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
            {PROVIDER_LABELS[orchestration.plannerProvider]}
            {orchestration.plannerModel ? ` (${orchestration.plannerModel})` : ''} is reading{' '}
            <span className="no-ligatures font-mono text-[12px]">{project.name}</span> in read-only
            mode to split the work and choose who does what.
          </p>
          <div
            className="mt-4 border-l-2 pl-3 text-[12.5px] leading-[1.45]"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            {orchestration.goal}
          </div>
        </div>
      </div>
    );
  }

  const isApproval = orchestration.status === 'awaiting_approval';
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

  const statusBadge = (
    <span
      className="tabular-nums shrink-0 rounded-[5px] px-2 py-0.5 text-[11.5px] font-medium capitalize"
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
          <Square size={11} fill="currentColor" />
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
          <RotateCcw size={13} strokeWidth={1.6} />
          <span>Continue</span>
        </Button>
      )}
      {!isWorking && result && !isMerged && result.changedFilesCount > 0 && (
        <Button variant="primary" onClick={() => onOpenTaskDiff(result.id)}>
          <FileDiff size={13} strokeWidth={1.6} />
          <span>Review changes</span>
        </Button>
      )}
      {!isApproval && !isRunning && (
        <Button variant="secondary" onClick={onNewPlan}>
          <Layers size={13} strokeWidth={1.6} />
          <span>New plan</span>
        </Button>
      )}
    </>
  );
  const chatButton = (
    <Button
      aria-pressed={chatOpen}
      style={chatOpen ? { color: 'var(--ac-fg)' } : undefined}
      onClick={() => showChat(!chatOpen)}
    >
      <MessagesSquare size={13} strokeWidth={1.6} />
      <span>Chat</span>
    </Button>
  );
  const chatPanel = chat.present && (
    <PlanChat
      ref={chat.ref}
      open={chatOpen}
      plan={orchestration}
      bots={bots}
      runsByTask={runsByTask}
      eventsByRun={eventsByRun}
      jobId={orchestration.subtasks.some((s) => s.id === chatJobId) ? chatJobId : null}
      onSelectJob={setChatJobId}
      closedNote={
        isMerged
          ? 'This plan is merged. Make a new plan for more work.'
          : result
            ? null
            : 'The result of this plan is gone, so its bots have nothing to work on.'
      }
      writeRequest={writeRequest}
      onSend={(text, jobIds, now) => onSendMessage(orchestration.id, text, jobIds, now)}
      onQueueAction={(id, action) => onQueueAction(orchestration.id, id, action)}
      onClose={() => showChat(false)}
    />
  );

  if (inAtelier) {
    return (
      <div className="flex min-h-0 flex-1 overflow-clip">
        {roomSlot &&
          createPortal(
            <>
              {statusBadge}
              {planButtons}
              {chatButton}
              <Button onClick={() => onViewChange('list')} title="See the jobs as a list">
                <List size={14} strokeWidth={1.6} />
                <span>List</span>
              </Button>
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
        {chatPanel}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-clip">
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        <div className="mx-auto w-full max-w-[820px]">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1
                  className="truncate text-[16px] font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {orchestration.title}
                </h1>
                {statusBadge}
              </div>
              {orchestration.planSummary && (
                <p
                  className="mt-1.5 text-[13px] leading-[1.5]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {orchestration.planSummary}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {isApproval && (
                <>
                  <Button
                    variant="danger"
                    onClick={() => onDelete(orchestration.id)}
                  >
                    <Trash2 size={13.5} strokeWidth={1.6} />
                    <span>Discard plan</span>
                  </Button>
                  <Button
                    variant="primary"
                    disabled={executingBusy || orchestration.subtasks.length === 0}
                    onClick={() => onExecute(orchestration.id)}
                  >
                    <Play size={12} fill="currentColor" />
                    <span>
                      {executingBusy
                        ? 'Launching…'
                        : `Start ${orchestration.subtasks.length} ${
                            orchestration.subtasks.length === 1 ? 'job' : 'jobs'
                          }`}
                    </span>
                  </Button>
                </>
              )}
              {planButtons}
              {hasStarted && !chatWanted && chatButton}
              {hasStarted && (
                <Button onClick={() => onViewChange('atelier')} title="See the bots at their desks">
                  <LampDesk size={14} strokeWidth={1.6} />
                  <span>Atelier</span>
                </Button>
              )}
            </div>
          </div>

          {/* Subtask cards */}
          <div className="mt-5 space-y-3">
            {orchestration.subtasks.map((sub, idx) => {
              const guest = orchestration.guests.find((g) => g.id === sub.botId);
              const bot = guest ?? bots.find((b) => b.id === sub.botId);
              const isGuestHere =
                guest && orchestration.subtasks.find((s) => s.botId === guest.id)?.id === sub.id;
              const before = orchestration.subtasks.filter((s) => sub.dependsOn?.includes(s.id));
              const openBefore = before.filter((s) => s.status !== 'done');
              const waitsFor = (jobs: OrchestrationSubtask[]) => jobs.map((s) => s.title).join(', ');
              const question = isOver ? undefined : getOpenQuestion(sub);
              const linkedTask = sub.taskId ? tasks.find((t) => t.id === sub.taskId) : undefined;
              return (
                <div
                  key={sub.id}
                  className="rounded-[10px] border p-4"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <SubtaskDot status={isAnswering(sub) ? 'running' : sub.status} />
                      <span className="tabular-nums text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                        {idx + 1}.
                      </span>
                      <span
                        className="truncate text-[13.5px] font-semibold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {sub.title}
                      </span>
                    </div>

                    {sub.status === 'pending' && (before.length > 0 || isRunning) && (
                      <span className="max-w-[50%] shrink-0 truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {isApproval
                          ? `Starts after ${waitsFor(before)}`
                          : openBefore.length > 0
                            ? `Waits for ${waitsFor(openBefore)}`
                            : 'Waiting for its turn'}
                      </span>
                    )}
                    {!isApproval && linkedTask && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {(linkedTask.diffAdded > 0 || linkedTask.diffRemoved > 0) && (
                          <span className="tabular-nums mr-1 text-[12px]">
                            <span style={{ color: 'var(--diff-add-fg)' }}>+{linkedTask.diffAdded}</span>{' '}
                            <span style={{ color: 'var(--diff-del-fg)' }}>-{linkedTask.diffRemoved}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenTaskStream(linkedTask.id)}
                          className="kumpanya-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          <MessageSquare size={11.5} strokeWidth={1.6} />
                          <span>Stream</span>
                        </button>
                        {/* A merged job has no folder to look into any more. */}
                        {linkedTask.status !== 'settled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenTaskDiff(linkedTask.id)}
                              className="kumpanya-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                            >
                              <FileDiff size={11.5} strokeWidth={1.6} />
                              <span>Diff</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onVerifyTask(linkedTask.id)}
                              className="kumpanya-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                              style={{
                                borderColor: 'var(--verify-border)',
                                color: 'var(--verify-accent)',
                              }}
                            >
                              <ShieldCheck size={11.5} strokeWidth={1.6} />
                              <span>AI review</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {isApproval ? (
                      <Select
                        ariaLabel={`Bot for ${sub.title}`}
                        minMenuWidth={280}
                        placeholder="No bot"
                        value={sub.botId ?? ''}
                        onChange={(botId) => onUpdateSubtask(orchestration.id, sub.id, { botId })}
                        options={[...bots, ...orchestration.guests].map((b) => ({
                          value: b.id,
                          label: b.name,
                          description: b.role || undefined,
                          badge: orchestration.guests.some((g) => g.id === b.id)
                            ? 'Guest'
                            : undefined,
                          icon: <BotAvatar avatar={b.avatar} size={22} />,
                        }))}
                      />
                    ) : (
                      bot && (
                        <button
                          type="button"
                          title={`Chat with ${bot.name}`}
                          onClick={() => showChat(true, sub.id)}
                          className="-ml-1.5 flex items-center gap-2 rounded-[7px] px-1.5 py-0.5 text-[13px] transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <BotAvatar
                            avatar={bot.avatar}
                            size={26}
                            mood={
                              sub.status === 'running' || isAnswering(sub)
                                ? 'work'
                                : sub.status === 'done'
                                  ? 'happy'
                                  : 'open'
                            }
                          />
                          {bot.name}
                        </button>
                      )
                    )}
                    {guest && (
                      <span
                        className="min-w-0 truncate text-[12px]"
                        style={{ color: 'var(--text-muted)' }}
                        title={guest.instructions}
                      >
                        Guest for this plan, {guest.role}
                      </span>
                    )}
                    {sub.status === 'running' && sub.conflict && (
                      <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        Settling lines that another job changed too
                      </span>
                    )}
                    {sub.status === 'error' && (
                      <span className="text-[12px]" style={{ color: 'var(--status-error)' }}>
                        {sub.error ?? 'The bot stopped with an error'}
                      </span>
                    )}
                    {isGuestHere && (
                      <Button
                        size="sm"
                        className="ml-auto shrink-0"
                        disabled={keepingId !== null}
                        onClick={() => {
                          setKeepingId(guest.id);
                          void onKeepGuest(orchestration.id, guest.id).finally(() =>
                            setKeepingId(null),
                          );
                        }}
                      >
                        <UserPlus size={12.5} strokeWidth={1.6} />
                        <span>Add to crew</span>
                      </Button>
                    )}
                  </div>

                  {question && (
                    <div className="mt-2.5 text-[13px]" style={{ color: 'var(--text-primary)' }}>
                      <p className="mb-1.5">
                        <span className="font-medium" style={{ color: 'var(--status-waiting)' }}>
                          {bot?.name ?? 'The bot'} asks:
                        </span>{' '}
                        {question.text}
                      </p>
                      <QuestionAnswers
                        key={question.id}
                        options={question.options}
                        onAnswer={(text) => answer(sub.id, text)}
                        onWrite={() => writeTo(sub.id)}
                      />
                    </div>
                  )}

                  {sub.ownedPaths.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sub.ownedPaths.map((p) => (
                        <span
                          key={p}
                          className="no-ligatures rounded-[5px] px-1.5 py-0.5 font-mono text-[11px]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  )}

                  {isApproval ? (
                    <>
                      <textarea
                        rows={2}
                        value={sub.prompt}
                        onChange={(e) =>
                          onUpdateSubtask(orchestration.id, sub.id, { prompt: e.target.value })
                        }
                        className="mt-3 w-full resize-y rounded-[7px] border px-3 py-2 text-[12.5px] leading-[1.5] outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-primary)',
                        }}
                      />

                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <ModelSelector
                          provider={sub.provider}
                          value={sub.model}
                          clis={clis}
                          onChange={(nextProvider, nextModel) => {
                            const supported = getSupportedEfforts(
                              nextProvider,
                              nextModel ?? undefined,
                              clis,
                            );
                            const keepEffort =
                              sub.effort && supported.levels.includes(sub.effort)
                                ? sub.effort
                                : null;
                            onUpdateSubtask(orchestration.id, sub.id, {
                              provider: nextProvider,
                              model: nextModel,
                              effort: keepEffort,
                            });
                          }}
                          placement="down"
                          requireInstalled
                        />

                        <EffortSelector
                          provider={sub.provider}
                          model={sub.model}
                          clis={clis}
                          value={sub.effort}
                          onChange={(effort: EffortLevel | null) =>
                            onUpdateSubtask(orchestration.id, sub.id, { effort })
                          }
                          placement="down"
                        />

                        <Select
                          ariaLabel={`Permission for ${sub.title}`}
                          size="sm"
                          minMenuWidth={220}
                          value={sub.permissionMode}
                          onChange={(mode) =>
                            onUpdateSubtask(orchestration.id, sub.id, {
                              permissionMode: mode,
                            })
                          }
                          options={PERMISSION_MODE_ORDER.map((mode) => ({
                            value: mode,
                            label: PERMISSION_MODE_LABELS[mode],
                            description: PERMISSION_MODE_DESCRIPTIONS[mode],
                          }))}
                        />

                        <span
                          className="ml-auto inline-flex items-center gap-1 text-[11.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <GitBranch size={11.5} strokeWidth={1.6} />
                          <span>Isolated worktree</span>
                        </span>
                      </div>
                      {sub.modelReason && (
                        <p className="mt-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {sub.modelReason}
                        </p>
                      )}
                    </>
                  ) : (
                    <div
                      className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <ProviderIcon provider={sub.provider} size={13} decorative />
                      <span>{PROVIDER_SHORT_LABELS[sub.provider]}</span>
                      {sub.model && (
                        <>
                          <span>·</span>
                          <span className="no-ligatures font-mono text-[11.5px]">{sub.model}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{PERMISSION_MODE_LABELS[sub.permissionMode]}</span>
                      {linkedTask?.branchName && (
                        <>
                          <span>·</span>
                          <span className="no-ligatures font-mono text-[11.5px]">
                            {linkedTask.branchName}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {chatPanel}
    </div>
  );
}
