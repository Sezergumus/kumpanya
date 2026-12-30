import React, { useState } from 'react';
import {
  ChevronRight,
  FileDiff,
  GitBranch,
  MessageSquare,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_SHORT_LABELS,
  type Bot,
  type DetectedCli,
  type EffortLevel,
  type Orchestration,
  type OrchestrationSubtask,
  type PermissionMode,
  type ProviderId,
  type Task,
} from '@kumpanya/protocol';
import { describeWork } from '../lib/planStages';
import { BotAvatar } from './BotAvatar';
import { Button } from './Button';
import { Collapse } from './Collapse';
import { EffortSelector, getSupportedEfforts } from './EffortSelector';
import { ModelSelector } from './ModelSelector';
import { ProviderIcon } from './ProviderIcon';
import { Select } from './Select';

export type UpdateJob = (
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

/** The jobs of a plan as rows. A click on one shows how it is done, and lets it be changed before the start. */
export function PlanJobs({
  plan: orchestration,
  tasks,
  bots,
  clis,
  openIds,
  onToggle,
  onUpdateSubtask,
  onKeepGuest,
  onOpenTaskStream,
  onOpenTaskDiff,
  onVerifyTask,
}: {
  plan: Orchestration;
  tasks: Task[];
  bots: Bot[];
  clis: DetectedCli[];
  /** Jobs that show their details. */
  openIds: ReadonlySet<string>;
  onToggle: (jobId: string) => void;
  onUpdateSubtask: UpdateJob;
  onKeepGuest: (orchestrationId: string, guestId: string) => Promise<void>;
  onOpenTaskStream: (taskId: string) => void;
  onOpenTaskDiff: (taskId: string) => void;
  onVerifyTask: (taskId: string) => void;
}) {
  const [keepingId, setKeepingId] = useState<string | null>(null);
  const isApproval = orchestration.status === 'awaiting_approval';
  const isRunning = orchestration.status === 'running';
  const isAnswering = (job: OrchestrationSubtask) =>
    tasks.some((t) => t.id === job.taskId && t.status === 'running');
  const stateOf = (sub: OrchestrationSubtask): string => {
    const before = orchestration.subtasks.filter((s) => sub.dependsOn?.includes(s.id));
    const openBefore = before.filter((s) => s.status !== 'done');
    const names = (jobs: OrchestrationSubtask[]) => jobs.map((s) => s.title).join(', ');
    if (isAnswering(sub) && sub.status === 'done') return 'Answering';
    if (sub.status === 'pending') {
      if (openBefore.length > 0) return `After ${names(openBefore)}`;
      if (isRunning && orchestration.quotaHold?.provider === sub.provider) return 'Waits for quota';
      return isRunning ? 'Waiting for its turn' : '';
    }
    return { running: describeWork(sub), waiting: 'Asks you', done: 'Done', error: 'Failed', cancelled: 'Stopped' }[sub.status];
  };

  return (
    <div>
      {orchestration.subtasks.map((sub) => {
        const guest = orchestration.guests.find((g) => g.id === sub.botId);
        const bot = guest ?? bots.find((b) => b.id === sub.botId);
        const isGuestHere =
          guest && orchestration.subtasks.find((s) => s.botId === guest.id)?.id === sub.id;
        const linkedTask = sub.taskId ? tasks.find((t) => t.id === sub.taskId) : undefined;
        const isOpen = openIds.has(sub.id);
        const isWorking = sub.status === 'running' || isAnswering(sub);
        return (
          <div key={sub.id} className="border-b" style={{ borderColor: 'var(--ln)' }}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => onToggle(sub.id)}
              className="-mx-2 flex min-h-[42px] w-[calc(100%+16px)] items-center gap-2.5 rounded-[8px] px-2 text-left text-[14px] transition-colors hover:bg-[var(--hv)]"
            >
              <SubtaskDot status={isAnswering(sub) ? 'running' : sub.status} />
              <span className="min-w-0 flex-1 truncate font-medium" style={{ color: 'var(--ink)' }}>
                {sub.title}
              </span>
              <span
                className="max-w-[40%] truncate text-[12.5px]"
                style={{
                  color:
                    sub.status === 'error'
                      ? 'var(--rd)'
                      : sub.status === 'waiting'
                        ? 'var(--am)'
                        : 'var(--mu)',
                }}
              >
                {stateOf(sub)}
              </span>
              <span
                className="flex w-[104px] shrink-0 items-center gap-1.5 text-[13px]"
                style={{ color: 'var(--mu)' }}
              >
                {bot && (
                  <BotAvatar
                    avatar={bot.avatar}
                    size={22}
                    mood={isWorking ? 'work' : sub.status === 'done' ? 'happy' : 'open'}
                  />
                )}
                <span className="truncate">{bot?.name ?? 'No bot'}</span>
              </span>
              <ChevronRight
                size={14}
                strokeWidth={1.7}
                className={`shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`}
                style={{ color: 'var(--fa)' }}
              />
            </button>
            <Collapse open={isOpen}>
              <div className="pb-4 pl-[17px]">
                <div className="flex flex-wrap items-center gap-2 empty:hidden">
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
                    {isApproval && (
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
            </Collapse>
          </div>
        );
      })}
    </div>
  );
}
