import React from 'react';
import { AlertTriangle, ChevronRight, RefreshCw, ShieldCheck } from 'lucide-react';
import { PROVIDER_SHORT_LABELS, type VerificationRecord } from '@pergel/protocol';

interface VerifyBannerProps {
  verification: VerificationRecord;
  verifyRunning: boolean;
  onInspect: () => void;
  onReverify: () => void;
}

export function VerifyBanner({
  verification,
  verifyRunning,
  onInspect,
  onReverify,
}: VerifyBannerProps) {
  const issueCount = verification.issues.length;
  const verdictText =
    verification.verdict === 'pass'
      ? issueCount === 0
        ? 'No blocking issues found'
        : `${issueCount} minor ${issueCount === 1 ? 'note' : 'notes'}`
      : verification.verdict === 'concerns'
        ? `${issueCount} ${issueCount === 1 ? 'concern' : 'concerns'} flagged`
        : `${issueCount} ${issueCount === 1 ? 'issue' : 'issues'} blocking merge`;

  return (
    <div
      className="flex h-[42px] w-full shrink-0 items-center justify-between gap-3 border-b px-4"
      style={{
        backgroundColor: 'var(--verify-surface)',
        borderColor: 'var(--verify-border)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2.5 text-[12.5px]">
        <ShieldCheck
          size={14}
          strokeWidth={1.8}
          className="shrink-0"
          style={{ color: 'var(--verify-accent)' }}
        />
        <span className="truncate font-medium" style={{ color: 'var(--verify-accent)' }}>
          Reviewed by {PROVIDER_SHORT_LABELS[verification.verifierProvider]}
        </span>
        <span style={{ color: 'var(--border-strong)' }}>·</span>
        <span className="hidden shrink-0 sm:inline" style={{ color: 'var(--text-secondary)' }}>
          Author: {PROVIDER_SHORT_LABELS[verification.authorProvider]}
        </span>
        <span className="hidden sm:inline" style={{ color: 'var(--border-strong)' }}>
          ·
        </span>
        <span className="truncate" style={{ color: 'var(--text-primary)' }}>
          {verdictText}
        </span>

        {verification.mutatedWorktree && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11.5px] font-medium"
            style={{
              backgroundColor: 'var(--diff-del-bg)',
              color: 'var(--status-error)',
            }}
          >
            <AlertTriangle size={11.5} strokeWidth={1.8} />
            <span>Worktree modified</span>
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onInspect}
          className="pergel-press inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium hover:bg-[rgba(31,107,99,0.08)]"
          style={{ color: 'var(--verify-accent)' }}
        >
          <span>Inspect findings</span>
          <ChevronRight size={12.5} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          disabled={verifyRunning}
          onClick={onReverify}
          className="pergel-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] font-medium hover:bg-[var(--bg-surface)] disabled:opacity-45"
          style={{
            borderColor: 'var(--verify-border)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw size={11.5} strokeWidth={1.7} />
          <span>{verifyRunning ? 'Running…' : 'Re-verify'}</span>
        </button>
      </div>
    </div>
  );
}
