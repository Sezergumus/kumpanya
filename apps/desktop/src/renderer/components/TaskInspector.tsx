import React, { useState } from 'react';
import {
  AlertTriangle,
  CircleCheck,
  CircleDashed,
  FilePen,
  FilePlus,
  FileMinus,
  FileDiff,
  LoaderCircle,
} from 'lucide-react';
import {
  PROVIDER_SHORT_LABELS,
  type DiffFileStat,
  type DiffResult,
  type Task,
  type VerificationRecord,
} from '@pergel/protocol';
import { copyToClipboard } from '../lib/client';
import {
  formatInspectorCheckStatus,
  isCleanVerificationPass,
} from '../lib/verification';
import { Button } from './Button';

export interface TaskInspectorProps {
  task: Task;
  diff: DiffResult | null;
  verifyRunning: boolean;
  latestVerification: VerificationRecord | null;
  onOpenReview: (file?: string) => void;
  onQuickVerify: () => void;
  onDiscardWorktree: () => Promise<void>;
  onOpenInEditor?: (targetPath: string) => void;
  onNotify: (msg: string) => void;
}

function FileStatusIcon({ status }: { status: DiffFileStat['status'] }) {
  if (status === 'A') {
    return <FilePlus size={15} strokeWidth={1.6} style={{ color: 'var(--gr)' }} className="shrink-0" />;
  }
  if (status === 'D') {
    return <FileMinus size={15} strokeWidth={1.6} style={{ color: 'var(--rd)' }} className="shrink-0" />;
  }
  return <FilePen size={15} strokeWidth={1.6} style={{ color: 'var(--am)' }} className="shrink-0" />;
}

export function TaskInspector({
  task,
  diff,
  verifyRunning,
  latestVerification,
  onOpenReview,
  onQuickVerify,
  onDiscardWorktree,
  onOpenInEditor,
  onNotify,
}: TaskInspectorProps) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const files = diff?.files ?? [];
  const totalAdded = diff ? diff.totalAdded : task.diffAdded;
  const totalRemoved = diff ? diff.totalRemoved : task.diffRemoved;
  const issueCount = latestVerification?.issues.length ?? 0;

  const handleDiscard = async () => {
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setDiscarding(true);
    try {
      await onDiscardWorktree();
      setConfirmDiscard(false);
    } finally {
      setDiscarding(false);
    }
  };

  const handleCopyBranchPath = async () => {
    if (!task.worktreePath) return;
    const ok = await copyToClipboard(task.worktreePath);
    if (ok) onNotify('Copied worktree path');
  };

  return (
    <aside
      className="hidden w-[280px] shrink-0 flex-col overflow-y-auto border-l lg:flex xl:w-[324px]"
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--ln)',
      }}
    >
      {/* Changes */}
      <div className="mt-3.5 mb-0.5 flex h-[28px] shrink-0 items-center justify-between px-3.5 text-[13.5px] font-[550]" style={{ color: 'var(--ink)' }}>
        <span>Changes</span>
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
        <div className="flex h-[30px] shrink-0 items-center px-3.5 text-[13px]" style={{ color: 'var(--fa)' }}>
          No uncommitted changes
        </div>
      ) : (
        <div className="shrink-0">
          {files.map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => onOpenReview(file.path)}
              className="flex h-[30px] w-full items-center gap-[9px] px-3.5 text-left transition-colors hover:bg-[var(--hv)]"
            >
              <FileStatusIcon status={file.status} />
              <span className="no-ligatures min-w-0 flex-1 truncate font-mono text-[12.5px]" style={{ color: 'var(--ink)' }}>
                {file.path}
              </span>
              <span className="tabular-nums shrink-0 font-mono text-[11.5px]">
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
      <div className="mt-4 mb-0.5 flex h-[28px] shrink-0 items-center justify-between px-3.5 text-[13.5px] font-[550]" style={{ color: 'var(--ink)' }}>
        <span>Checks</span>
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
        className="flex h-[30px] w-full shrink-0 items-center gap-[9px] px-3.5 text-left transition-colors hover:bg-[var(--hv)]"
      >
        {verifyRunning ? (
          <LoaderCircle size={15} strokeWidth={1.7} className="pergel-spin shrink-0" style={{ color: 'var(--ac-fg)' }} />
        ) : latestVerification ? (
          isCleanVerificationPass(latestVerification) ? (
            <CircleCheck size={15} strokeWidth={1.7} style={{ color: 'var(--gr)' }} className="shrink-0" />
          ) : (
            <AlertTriangle
              size={15}
              strokeWidth={1.7}
              style={{
                color: latestVerification.verdict === 'fail' ? 'var(--rd)' : 'var(--am)',
              }}
              className="shrink-0"
            />
          )
        ) : (
          <CircleDashed size={15} strokeWidth={1.7} style={{ color: 'var(--fa)' }} className="shrink-0" />
        )}
        <span className="truncate text-[13px]" style={{ color: 'var(--ink)' }}>
          {latestVerification
            ? `${PROVIDER_SHORT_LABELS[latestVerification.verifierProvider]} review`
            : 'Review'}
        </span>
        <span className="flex-1" />
        <span
          className="shrink-0 whitespace-nowrap text-[12.5px]"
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
          className="mx-3.5 mt-1.5 flex items-start gap-2 rounded-[7px] border px-2.5 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--ra)',
            borderColor: 'color-mix(in srgb, var(--rd), transparent 70%)',
            color: 'var(--rd)',
          }}
        >
          <AlertTriangle size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
          <span>Reviewer modified files in the worktree.</span>
        </div>
      )}

      {files.length > 0 && (
        <button
          type="button"
          onClick={() => onOpenReview()}
          className="flex h-[30px] w-full shrink-0 items-center gap-[9px] px-3.5 text-left transition-colors hover:bg-[var(--hv)]"
        >
          <FileDiff size={15} strokeWidth={1.6} style={{ color: 'var(--mu)' }} className="shrink-0" />
          <span className="truncate text-[13px]" style={{ color: 'var(--ink)' }}>
            Review diff
          </span>
          <span className="flex-1" />
          <span className="tabular-nums shrink-0 text-[12.5px]" style={{ color: 'var(--mu)' }}>
            {files.length} {files.length === 1 ? 'file' : 'files'}
          </span>
        </button>
      )}

      <span className="min-h-[16px] flex-1" />

      {/* Footer: branch + Discard + Open in editor */}
      <div className="shrink-0">
        {task.branchName && (
          <button
            type="button"
            onClick={() => void handleCopyBranchPath()}
            title={`Copy worktree path: ${task.worktreePath}`}
            className="no-ligatures flex h-[28px] w-full items-center px-3.5 text-left font-mono text-[12px] hover:bg-[var(--hv)]"
            style={{ color: 'var(--mu)' }}
          >
            <span className="truncate">{task.branchName}</span>
          </button>
        )}

        <div className="flex items-center gap-2 px-3 py-2.5">
          {task.status !== 'settled' && task.useWorktree && (
            <>
              <Button
                variant="danger"
                disabled={discarding}
                onClick={() => void handleDiscard()}
              >
                {confirmDiscard ? 'Confirm' : 'Discard'}
              </Button>
              {confirmDiscard && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={discarding}
                  onClick={() => setConfirmDiscard(false)}
                >
                  Cancel
                </Button>
              )}
            </>
          )}
          <span className="flex-1" />
          {onOpenInEditor && (
            <Button
              variant="secondary"
              onClick={() => onOpenInEditor(task.worktreePath)}
            >
              Open in editor
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
