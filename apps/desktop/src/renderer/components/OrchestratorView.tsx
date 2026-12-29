import React, { useState } from 'react';
import {
  FileDiff,
  GitBranch,
  Layers,
  MessageSquare,
  Play,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import {
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type DetectedCli,
  type Orchestration,
  type OrchestrationSubtask,
  type PermissionMode,
  type Project,
  type ProviderId,
  type Task,
} from '@stave/protocol';
import { ModelSelector } from './ModelSelector';

interface OrchestratorViewProps {
  project: Project;
  orchestration: Orchestration | null;
  tasks: Task[];
  clis: DetectedCli[];
  defaultProvider: ProviderId;
  planningBusy: boolean;
  executingBusy: boolean;
  onPlan: (goal: string, plannerProvider: ProviderId, plannerModel?: string) => void;
  onUpdateSubtask: (
    orchestrationId: string,
    subtaskId: string,
    patch: {
      title?: string;
      prompt?: string;
      provider?: ProviderId;
      model?: string | null;
      permissionMode?: PermissionMode;
    },
  ) => void;
  onExecute: (orchestrationId: string) => void;
  onCancel: (orchestrationId: string) => void;
  onDelete: (orchestrationId: string) => void;
  onNewPlan: () => void;
  onOpenTaskStream: (taskId: string) => void;
  onOpenTaskDiff: (taskId: string) => void;
  onVerifyTask: (taskId: string) => void;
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
          : 'var(--status-idle)';
  return (
    <span
      className={`inline-block h-[7px] w-[7px] shrink-0 rounded-full ${
        status === 'running' ? 'stave-dot-running' : ''
      }`}
      style={{ backgroundColor: color }}
    />
  );
}

export function OrchestratorView({
  project,
  orchestration,
  tasks,
  clis,
  defaultProvider,
  planningBusy,
  executingBusy,
  onPlan,
  onUpdateSubtask,
  onExecute,
  onCancel,
  onDelete,
  onNewPlan,
  onOpenTaskStream,
  onOpenTaskDiff,
  onVerifyTask,
}: OrchestratorViewProps) {
  const [goal, setGoal] = useState('');
  const [plannerProvider, setPlannerProvider] = useState<ProviderId>(defaultProvider);
  const [plannerModel, setPlannerModel] = useState<string | null>(null);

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
            A read-only lead planner inspects the repository and splits your goal into disjoint
            subtasks. You review and assign a CLI and model to each worker before launching parallel
            Git worktrees.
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
              placeholder="Describe a larger goal to split across parallel workers…"
              className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[14px] leading-[1.55] outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: 'var(--text-primary)' }}
            />
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Planner CLI"
                  value={plannerProvider}
                  onChange={(e) => {
                    setPlannerProvider(e.target.value as ProviderId);
                    setPlannerModel(null);
                  }}
                  className="h-7 rounded-[6px] border px-2 text-[12px] font-medium outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {PROVIDER_ORDER.map((id) => {
                    const installed = clis.some((c) => c.id === id && c.installed);
                    return (
                      <option key={id} value={id} disabled={!installed}>
                        {PROVIDER_LABELS[id]}
                        {installed ? '' : ' (missing)'}
                      </option>
                    );
                  })}
                </select>

                <ModelSelector
                  provider={plannerProvider}
                  clis={clis}
                  value={plannerModel ?? undefined}
                  onChange={setPlannerModel}
                  placement="up"
                />

                <span className="px-1.5 text-[11.5px]" style={{ color: 'var(--verify-accent)' }}>
                  Read-only planner
                </span>
              </div>

              <button
                type="button"
                disabled={!goal.trim() || planningBusy}
                onClick={() => onPlan(goal.trim(), plannerProvider, plannerModel ?? undefined)}
                className="stave-press inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3.5 text-[12.5px] font-medium text-white disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Layers size={13} strokeWidth={1.7} />
                <span>{planningBusy ? 'Starting planner…' : 'Generate plan'}</span>
              </button>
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
                className="stave-dot-running inline-block h-[8px] w-[8px] rounded-full"
                style={{ backgroundColor: 'var(--status-running)' }}
              />
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Planning subtasks…
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onCancel(orchestration.id)}
              className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2.5 text-[12px] font-medium hover:bg-[var(--diff-del-bg)]"
              style={{ borderColor: 'rgba(174, 54, 46, 0.3)', color: 'var(--status-error)' }}
            >
              <Square size={10.5} fill="currentColor" />
              <span>Cancel</span>
            </button>
          </div>
          <p className="mt-2 text-[13px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
            {PROVIDER_LABELS[orchestration.plannerProvider]}
            {orchestration.plannerModel ? ` (${orchestration.plannerModel})` : ''} is reading{' '}
            <span className="no-ligatures font-mono text-[12px]">{project.name}</span> in read-only
            mode to propose disjoint parallel subtasks.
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
  const doneCount = orchestration.subtasks.filter((s) => s.status === 'done').length;

  return (
    <div className="flex flex-1 flex-col overflow-y-auto px-8 py-7">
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
                    : orchestration.status}
              </span>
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
                <button
                  type="button"
                  onClick={() => onDelete(orchestration.id)}
                  className="stave-press inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] font-medium hover:bg-[var(--diff-del-bg)]"
                  style={{ color: 'var(--status-error)' }}
                >
                  <Trash2 size={13} strokeWidth={1.6} />
                  <span>Discard plan</span>
                </button>
                <button
                  type="button"
                  disabled={executingBusy || orchestration.subtasks.length === 0}
                  onClick={() => onExecute(orchestration.id)}
                  className="stave-press inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3.5 text-[12.5px] font-medium text-white disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Play size={12} fill="currentColor" />
                  <span>
                    {executingBusy
                      ? 'Launching…'
                      : `Start ${orchestration.subtasks.length} parallel ${
                          orchestration.subtasks.length === 1 ? 'worker' : 'workers'
                        }`}
                  </span>
                </button>
              </>
            )}
            {isRunning && (
              <button
                type="button"
                onClick={() => onCancel(orchestration.id)}
                className="stave-press inline-flex h-8 items-center gap-1.5 rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--diff-del-bg)]"
                style={{ borderColor: 'rgba(174, 54, 46, 0.3)', color: 'var(--status-error)' }}
              >
                <Square size={11} fill="currentColor" />
                <span>Stop all</span>
              </button>
            )}
            {!isApproval && !isRunning && (
              <button
                type="button"
                onClick={onNewPlan}
                className="stave-press inline-flex h-8 items-center gap-1.5 rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              >
                <Layers size={13} strokeWidth={1.6} />
                <span>New plan</span>
              </button>
            )}
          </div>
        </div>

        {/* Subtask cards */}
        <div className="mt-5 space-y-3">
          {orchestration.subtasks.map((sub, idx) => {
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
                    <SubtaskDot status={sub.status} />
                    <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {idx + 1}.
                    </span>
                    <span
                      className="truncate text-[13.5px] font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {sub.title}
                    </span>
                  </div>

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
                        className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                      >
                        <MessageSquare size={11.5} strokeWidth={1.6} />
                        <span>Stream</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenTaskDiff(linkedTask.id)}
                        className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                      >
                        <FileDiff size={11.5} strokeWidth={1.6} />
                        <span>Diff</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onVerifyTask(linkedTask.id)}
                        className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: 'var(--verify-border)',
                          color: 'var(--verify-accent)',
                        }}
                      >
                        <ShieldCheck size={11.5} strokeWidth={1.6} />
                        <span>Verify</span>
                      </button>
                    </div>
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
                      <select
                        aria-label={`Provider for ${sub.title}`}
                        value={sub.provider}
                        onChange={(e) =>
                          onUpdateSubtask(orchestration.id, sub.id, {
                            provider: e.target.value as ProviderId,
                            model: null,
                          })
                        }
                        className="h-7 rounded-[6px] border px-2 text-[12px] outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {PROVIDER_ORDER.map((id) => {
                          const installed = clis.some((c) => c.id === id && c.installed);
                          return (
                            <option key={id} value={id} disabled={!installed}>
                              {PROVIDER_LABELS[id]}
                              {installed ? '' : ' (missing)'}
                            </option>
                          );
                        })}
                      </select>

                      <ModelSelector
                        provider={sub.provider}
                        clis={clis}
                        value={sub.model}
                        onChange={(m) =>
                          onUpdateSubtask(orchestration.id, sub.id, { model: m })
                        }
                        placement="down"
                      />

                      <select
                        aria-label={`Permission for ${sub.title}`}
                        value={sub.permissionMode}
                        onChange={(e) =>
                          onUpdateSubtask(orchestration.id, sub.id, {
                            permissionMode: e.target.value as PermissionMode,
                          })
                        }
                        className="h-7 rounded-[6px] border px-2 text-[12px] outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {PERMISSION_MODE_ORDER.map((mode) => (
                          <option key={mode} value={mode}>
                            {PERMISSION_MODE_LABELS[mode]}
                          </option>
                        ))}
                      </select>

                      <span
                        className="ml-auto inline-flex items-center gap-1 text-[11.5px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <GitBranch size={11.5} strokeWidth={1.6} />
                        <span>Isolated worktree</span>
                      </span>
                    </div>
                  </>
                ) : (
                  <div
                    className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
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
  );
}
