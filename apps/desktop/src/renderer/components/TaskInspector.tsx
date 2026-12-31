import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  FilePen,
  FilePlus,
  FileMinus,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  GitPullRequestArrow,
  LoaderCircle,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  PROVIDER_SHORT_LABELS,
  type BranchInfo,
  type DetectedCli,
  type DiffFileStat,
  type DiffResult,
  type PullRequest,
  type Task,
  type VerificationRecord,
} from '@kumpanya/protocol';
import {
  formatInspectorCheckStatus,
  isCleanVerificationPass,
} from '../lib/verification';
import { getPullRequestState } from '../lib/pullRequests';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { ReviewMenu, type RunReview } from './ReviewMenu';
import { PanelActions, type PanelAction } from './SidePanel';
import { anchorRect } from '../lib/anchorRect';
import { CopyMenuItem } from './CopyMenuItem';

export interface TaskInspectorProps {
  task: Task;
  actions: readonly PanelAction[];
  /** Shown under the actions. */
  artifacts: React.ReactNode;
  diff: DiffResult | null;
  clis: DetectedCli[];
  verifyRunning: boolean;
  latestVerification: VerificationRecord | null;
  onOpenReview: (file?: string) => void;
  onQuickVerify: () => void;
  onRunVerify: RunReview;
  onDiscardWorktree: () => Promise<void>;
  branchInfo: BranchInfo | null;
  onPushBranch: (title: string) => void;
  /** Null while GitHub has not answered. */
  pullRequest: PullRequest | null;
  onFixChecks: () => void;
  onOpenInEditor?: (targetPath: string) => void;
  onOpenInTerminal?: (cwd: string) => void;
  onRevealFolder?: (targetPath: string) => void;
}

function FileStatusIcon({ status }: { status: DiffFileStat['status'] }) {
  if (status === 'A') {
    return <FilePlus size={16} strokeWidth={1.7} style={{ color: 'var(--gr)' }} className="shrink-0" />;
  }
  if (status === 'D') {
    return <FileMinus size={16} strokeWidth={1.7} style={{ color: 'var(--rd)' }} className="shrink-0" />;
  }
  return <FilePen size={16} strokeWidth={1.7} style={{ color: 'var(--am)' }} className="shrink-0" />;
}

export function TaskInspector({
  task,
  actions,
  artifacts,
  diff,
  clis,
  verifyRunning,
  latestVerification,
  onOpenReview,
  onQuickVerify,
  onRunVerify,
  onDiscardWorktree,
  branchInfo,
  onPushBranch,
  pullRequest,
  onFixChecks,
  onOpenInEditor,
  onOpenInTerminal,
  onRevealFolder,
}: TaskInspectorProps) {
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; bottom: number; width: number } | null>(null);
  const branchBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setBranchMenuOpen(false);
    setDiscardDialogOpen(false);
  }, [task.id]);

  useEffect(() => {
    if (!branchMenuOpen) {
      setMenuPos(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setBranchMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [branchMenuOpen]);

  useLayoutEffect(() => {
    if (!branchMenuOpen) return;
    const updatePosition = () => {
      const el = branchBtnRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(248, vw - 24);
      const left = Math.max(12, Math.min(rect.left + 12, vw - width - 12));
      const bottom = Math.max(12, vh - rect.top + 6);
      setMenuPos({ left, bottom, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [branchMenuOpen]);

  const files = diff?.files ?? [];
  const totalAdded = diff ? diff.totalAdded : task.diffAdded;
  const totalRemoved = diff ? diff.totalRemoved : task.diffRemoved;
  const canOpenPr = Boolean(
    branchInfo?.isGithub && (files.length > 0 || branchInfo.ahead > 0) && task.status !== 'running',
  );

  const canPushMore = canOpenPr && (files.length > 0 || (branchInfo?.unpushed ?? 0) > 0);
  const prState = pullRequest && getPullRequestState(pullRequest);

  const handleDiscard = async () => {
    setDiscarding(true);
    try {
      await onDiscardWorktree();
      setDiscardDialogOpen(false);
    } finally {
      setDiscarding(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PanelActions actions={actions} />
      {artifacts}

      {/* Files */}
      <div className="mt-4 mb-0.5 flex h-[28px] shrink-0 items-center justify-between px-4 text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
        <span>Files</span>
        {(totalAdded > 0 || totalRemoved > 0) && (
          <span className="tabular-nums font-mono text-[12px] font-normal">
            <span style={{ color: 'var(--gr)' }}>+{totalAdded}</span>
            {totalRemoved > 0 && (
              <span className="ml-1" style={{ color: 'var(--rd)' }}>
                {'\u2212'}
                {totalRemoved}
              </span>
            )}
          </span>
        )}
      </div>

      {files.length === 0 ? (
        <div className="flex h-8 shrink-0 items-center px-4 text-[13px]" style={{ color: 'var(--fa)' }}>
          No uncommitted changes
        </div>
      ) : (
        <div className="shrink-0">
          {files.map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => onOpenReview(file.path)}
              className="flex h-8 w-full items-center gap-2.5 px-4 text-left transition-colors hover:bg-[var(--hv)]"
            >
              <FileStatusIcon status={file.status} />
              <span className="no-ligatures min-w-0 flex-1 truncate font-mono text-[12px]" style={{ color: 'var(--ink)' }}>
                {file.path}
              </span>
              <span className="tabular-nums shrink-0 font-mono text-[12px]">
                {file.added > 0 && (
                  <span style={{ color: 'var(--gr)' }}>+{file.added}</span>
                )}
                {file.removed > 0 && (
                  <span className="ml-1" style={{ color: 'var(--rd)' }}>
                    {'\u2212'}
                    {file.removed}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Checks */}
      <div className="mt-4 mb-0.5 flex h-[28px] shrink-0 items-center justify-between px-4 text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
        <span>Checks</span>
        <ReviewMenu compact task={task} clis={clis} running={verifyRunning} onRun={onRunVerify} />
      </div>

      <button
        type="button"
        onClick={() => {
          if (latestVerification && files.length > 0) {
            onOpenReview();
          } else if (!verifyRunning && task.status !== 'running') {
            onQuickVerify();
          }
        }}
        className="flex h-8 w-full shrink-0 items-center gap-2.5 px-4 text-left transition-colors hover:bg-[var(--hv)]"
      >
        {verifyRunning ? (
          <LoaderCircle size={16} strokeWidth={1.7} className="kumpanya-spin shrink-0" style={{ color: 'var(--ac-fg)' }} />
        ) : latestVerification ? (
          isCleanVerificationPass(latestVerification) ? (
            <CircleCheck size={16} strokeWidth={1.7} style={{ color: 'var(--gr)' }} className="shrink-0" />
          ) : (
            <AlertTriangle
              size={16}
              strokeWidth={1.7}
              style={{
                color: latestVerification.verdict === 'fail' ? 'var(--rd)' : 'var(--am)',
              }}
              className="shrink-0"
            />
          )
        ) : (
          <CircleDashed size={16} strokeWidth={1.7} style={{ color: 'var(--fa)' }} className="shrink-0" />
        )}
        <span className="truncate text-[13px]" style={{ color: 'var(--ink)' }}>
          {latestVerification
            ? `${PROVIDER_SHORT_LABELS[latestVerification.verifierProvider]} review`
            : 'AI review'}
        </span>
        <span className="flex-1" />
        <span
          className="shrink-0 whitespace-nowrap text-[12px]"
          style={{
            color:
              !verifyRunning && latestVerification?.verdict === 'fail'
                ? 'var(--rd)'
                : 'var(--mu)',
          }}
        >
          {verifyRunning
            ? 'Running…'
            : latestVerification
              ? formatInspectorCheckStatus(latestVerification)
              : 'Not run'}
        </span>
      </button>

      {latestVerification?.mutatedWorktree && (
        <div
          className="mx-4 mt-1.5 flex items-start gap-2 rounded-[8px] border px-2.5 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--ra)',
            borderColor: 'color-mix(in srgb, var(--rd), transparent 70%)',
            color: 'var(--rd)',
          }}
        >
          <AlertTriangle size={14} strokeWidth={1.7} className="mt-0.5 shrink-0" />
          <span>Reviewer modified files in the worktree.</span>
        </div>
      )}

      {(task.prUrl || canOpenPr) && (
        <button
          type="button"
          onClick={() => {
            if (task.prUrl) window.open(task.prUrl, '_blank');
            else onPushBranch(task.title);
          }}
          className="flex h-8 w-full shrink-0 items-center gap-2.5 px-4 text-left transition-colors hover:bg-[var(--hv)]"
        >
          <GitPullRequest size={16} strokeWidth={1.7} style={{ color: 'var(--mu)' }} className="shrink-0" />
          <span className="truncate text-[13px]" style={{ color: 'var(--ink)' }}>
            {task.prUrl ? 'Pull request' : 'Open pull request…'}
          </span>
          <span className="flex-1" />
          {task.prUrl && (
            <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--mu)' }}>
              {prState && <span style={{ color: prState.color }}>{prState.label} </span>}#
              {task.prUrl.split('/').pop()}
            </span>
          )}
        </button>
      )}
      {task.prUrl && pullRequest?.checks === 'failed' && (
        <button
          type="button"
          onClick={onFixChecks}
          className="flex h-8 w-full shrink-0 items-center gap-2.5 px-4 text-left transition-colors hover:bg-[var(--hv)]"
        >
          <Wrench size={16} strokeWidth={1.7} style={{ color: 'var(--mu)' }} className="shrink-0" />
          <span className="truncate text-[13px]">Give the failed checks to the bot</span>
        </button>
      )}
      {task.prUrl && canPushMore && (
        <button
          type="button"
          onClick={() => onPushBranch(task.title)}
          className="flex h-8 w-full shrink-0 items-center gap-2.5 px-4 text-left transition-colors hover:bg-[var(--hv)]"
        >
          <GitPullRequestArrow size={16} strokeWidth={1.7} style={{ color: 'var(--mu)' }} className="shrink-0" />
          <span className="truncate text-[13px]">Push the new changes…</span>
        </button>
      )}

      <span className="min-h-[16px] flex-1" />

      {/* Footer: branch menu, the editor and the next step */}
      <div className="sticky bottom-0 shrink-0" style={{ backgroundColor: 'var(--bg)' }}>
        {task.branchName && (
          <>
            <button
              ref={branchBtnRef}
              type="button"
              aria-expanded={branchMenuOpen}
              aria-haspopup="menu"
              onClick={() => setBranchMenuOpen((v) => !v)}
              title={task.worktreePath}
              className="no-ligatures mb-1 flex h-8 w-full items-center gap-1.5 px-4 text-left font-mono text-[12px] transition-colors hover:bg-[var(--hv)]"
              style={{ color: branchMenuOpen ? 'var(--ink)' : 'var(--mu)' }}
            >
              <GitBranch size={12} strokeWidth={1.7} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{task.branchName}</span>
              <ChevronDown size={12} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--fa)' }} />
            </button>

            {branchMenuOpen &&
              menuPos &&
              createPortal(
                <>
                  <div className="fixed inset-0 z-[70]" onClick={() => setBranchMenuOpen(false)} />
                  <div
                    role="menu"
                    className="kumpanya-popover-up fixed z-[80] rounded-[12px] border p-1"
                    style={
                      {
                        left: `${menuPos.left}px`,
                        bottom: `${menuPos.bottom}px`,
                        width: `${menuPos.width}px`,
                        backgroundColor: 'var(--in)',
                        borderColor: 'var(--l2)',
                        boxShadow: 'var(--shadow-popover)',
                      } as React.CSSProperties
                    }
                  >
                    <div
                      className="no-ligatures truncate border-b px-2.5 py-1.5 font-mono text-[11px]"
                      style={{ borderColor: 'var(--ln)', color: 'var(--fa)' }}
                      title={task.worktreePath}
                    >
                      {task.worktreePath}
                    </div>
                    <CopyMenuItem
                      label="Copy worktree path"
                      text={task.worktreePath}
                      onDone={() => setBranchMenuOpen(false)}
                      className="mt-0.5"
                    />
                    {onOpenInTerminal && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setBranchMenuOpen(false);
                          onOpenInTerminal(task.worktreePath);
                        }}
                        className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                        style={{ color: 'var(--ink)' }}
                      >
                        <Terminal size={14} strokeWidth={1.7} style={{ color: 'var(--mu)' }} />
                        <span>Open in Terminal</span>
                      </button>
                    )}
                    {onRevealFolder && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setBranchMenuOpen(false);
                          onRevealFolder(task.worktreePath);
                        }}
                        className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                        style={{ color: 'var(--ink)' }}
                      >
                        <FolderOpen size={14} strokeWidth={1.7} style={{ color: 'var(--mu)' }} />
                        <span>Reveal folder</span>
                      </button>
                    )}
                    {task.status !== 'settled' && task.useWorktree && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={discarding}
                        onClick={() => {
                          setBranchMenuOpen(false);
                          setDiscardDialogOpen(true);
                        }}
                        className="mt-1 flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                        style={{ color: 'var(--rd)' }}
                      >
                        <Trash2 size={14} strokeWidth={1.7} />
                        <span>Discard the task…</span>
                      </button>
                    )}
                  </div>
                </>,
                document.body,
              )}
          </>
        )}

        <div
          className="flex h-12 items-center gap-2 border-t px-4"
          style={{ borderColor: 'var(--ln)' }}
        >
          {onOpenInEditor && (
            <Button
              variant="secondary"
              onClick={() => onOpenInEditor(task.worktreePath)}
            >
              Open in editor
            </Button>
          )}
          <span className="flex-1" />
          {files.length > 0 && (
            <Button variant="primary" onClick={() => onOpenReview()}>
              Review changes
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={discardDialogOpen}
        title="Discard this task?"
        description={`The folder, the branch and all changes of "${task.title}" are deleted for good.`}
        confirmLabel="Discard"
        danger
        busy={discarding}
        onCancel={() => {
          if (!discarding) setDiscardDialogOpen(false);
        }}
        onConfirm={handleDiscard}
      />
    </div>
  );
}
