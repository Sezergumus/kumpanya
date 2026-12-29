import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  PROVIDER_SHORT_LABELS,
  type VerificationIssue,
  type VerificationRecord,
  type VerificationSeverity,
} from '@pergel/protocol';

interface VerifyDrawerProps {
  open: boolean;
  verification: VerificationRecord | null;
  authorProviderLabel: string;
  onClose: () => void;
  onJumpToLocation: (file: string, line?: number) => void;
  onSendToAuthor: (issue: VerificationIssue) => void;
  onSendAllToAuthor: () => void;
}

const SEVERITY_STYLES: Record<
  VerificationSeverity,
  { label: string; color: string; bg: string }
> = {
  blocker: {
    label: 'Blocker',
    color: 'var(--status-error)',
    bg: 'var(--diff-del-bg)',
  },
  major: {
    label: 'Major',
    color: 'var(--status-waiting)',
    bg: 'rgba(158, 94, 16, 0.1)',
  },
  minor: {
    label: 'Minor',
    color: 'var(--verify-accent)',
    bg: 'var(--verify-surface)',
  },
  nit: {
    label: 'Nit',
    color: 'var(--text-secondary)',
    bg: 'var(--bg-subtle)',
  },
};

export function VerifyDrawer({
  open,
  verification,
  authorProviderLabel,
  onClose,
  onJumpToLocation,
  onSendToAuthor,
  onSendAllToAuthor,
}: VerifyDrawerProps) {
  if (!open || !verification) return null;

  return (
    <aside
      className="pergel-drawer relative z-20 flex h-full w-[360px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
        borderLeftWidth: '2px',
        borderLeftColor: 'var(--verify-accent)',
        boxShadow: 'var(--shadow-drawer)',
      }}
    >
      {/* Header */}
      <div
        className="flex h-[48px] shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck size={15} strokeWidth={1.8} style={{ color: 'var(--verify-accent)' }} />
          <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Verification report
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close verification drawer"
          className="pergel-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X size={15} strokeWidth={1.6} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="flex items-center justify-between text-[12px]">
          <span style={{ color: 'var(--text-secondary)' }}>
            Reviewer:{' '}
            <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
              {PROVIDER_SHORT_LABELS[verification.verifierProvider]}
            </strong>
          </span>
          <span
            className="rounded-[5px] px-2 py-0.5 text-[11.5px] font-medium capitalize"
            style={{
              backgroundColor:
                verification.verdict === 'pass'
                  ? 'var(--diff-add-bg)'
                  : verification.verdict === 'concerns'
                    ? 'rgba(158, 94, 16, 0.1)'
                    : 'var(--diff-del-bg)',
              color:
                verification.verdict === 'pass'
                  ? 'var(--status-verified)'
                  : verification.verdict === 'concerns'
                    ? 'var(--status-waiting)'
                    : 'var(--status-error)',
            }}
          >
            {verification.verdict}
          </span>
        </div>

        {verification.mutatedWorktree && (
          <div
            className="mt-3 flex items-start gap-2 rounded-[8px] border px-3 py-2 text-[12px]"
            style={{
              backgroundColor: 'var(--diff-del-bg)',
              borderColor: 'rgba(174, 54, 46, 0.25)',
              color: 'var(--status-error)',
            }}
          >
            <AlertTriangle size={14} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            <span>
              The reviewer modified files inside the worktree during verification. Inspect the diff
              carefully before merging.
            </span>
          </div>
        )}

        <p
          className="mt-3 text-[13px] leading-[1.55]"
          style={{ color: 'var(--text-primary)' }}
        >
          {verification.summary}
        </p>

        <div
          className="mt-4 border-t pt-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <span
              className="tabular-nums text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Findings ({verification.issues.length})
            </span>
            {verification.issues.length > 1 && (
              <button
                type="button"
                onClick={onSendAllToAuthor}
                className="pergel-press inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11.5px] font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--accent)' }}
              >
                <Send size={11} strokeWidth={1.7} />
                <span>Send all to {authorProviderLabel}</span>
              </button>
            )}
          </div>

          {verification.issues.length === 0 ? (
            <div
              className="flex items-center gap-2 rounded-[8px] px-3 py-3 text-[12.5px]"
              style={{
                backgroundColor: 'var(--verify-surface)',
                color: 'var(--verify-accent)',
              }}
            >
              <CheckCircle2 size={15} strokeWidth={1.7} />
              <span>Clean review with no reported issues.</span>
            </div>
          ) : (
            <div className="space-y-3">
              {verification.issues.map((issue, idx) => {
                const sev = SEVERITY_STYLES[issue.severity];
                return (
                  <div
                    key={`${issue.title}_${idx}`}
                    className="rounded-[8px] border p-3"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className="inline-flex rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: sev.bg, color: sev.color }}
                      >
                        {sev.label}
                      </span>
                      {issue.file && (
                        <button
                          type="button"
                          onClick={() => onJumpToLocation(issue.file!, issue.line)}
                          className="no-ligatures inline-flex max-w-[200px] items-center gap-0.5 truncate rounded px-1 py-0.5 font-mono text-[11.5px] hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--verify-accent)' }}
                          title={`${issue.file}${issue.line ? `:${issue.line}` : ''}`}
                        >
                          <span className="truncate">
                            {issue.file}
                            {issue.line ? `:${issue.line}` : ''}
                          </span>
                          <ArrowUpRight size={11} strokeWidth={1.7} className="shrink-0" />
                        </button>
                      )}
                    </div>

                    <div
                      className="mt-2 text-[13px] font-medium leading-[1.35]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {issue.title}
                    </div>
                    <p
                      className="mt-1 text-[12.5px] leading-[1.5]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {issue.detail}
                    </p>

                    {issue.suggestedFix && (
                      <div
                        className="mt-2 rounded-[6px] border-l-2 px-2.5 py-1.5 text-[12px] leading-[1.45]"
                        style={{
                          borderColor: 'var(--verify-accent)',
                          backgroundColor: 'var(--verify-surface)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {issue.suggestedFix}
                      </div>
                    )}

                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onSendToAuthor(issue)}
                        className="pergel-press inline-flex h-6 items-center gap-1 rounded-[5px] border px-2 text-[11.5px] font-medium hover:bg-[var(--bg-surface)]"
                        style={{
                          borderColor: 'var(--border)',
                          color: 'var(--accent)',
                        }}
                      >
                        <Send size={10.5} strokeWidth={1.7} />
                        <span>Send to author</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
