import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCommitHorizontal,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type CommitSummary,
  type DetectedCli,
  type DiffResult,
  type Project,
  type ProviderId,
  type VerificationIssue,
  type VerificationRecord,
  type VerificationSeverity,
} from '@pergel/protocol';
import { parseUnifiedPatch } from '../lib/diff';
import { highlightCodeLine } from '../lib/highlight';
import {
  formatInspectorCheckStatus,
  formatVerdictLabel,
  isCleanVerificationPass,
} from '../lib/verification';
import { Button, IconButton } from './Button';
import { ProviderIcon } from './ProviderIcon';

interface CommitReviewViewProps {
  project: Project;
  commits: CommitSummary[];
  commitsLoading: boolean;
  selectedCommitHash: string | null;
  diff: DiffResult | null;
  diffLoading: boolean;
  clis: DetectedCli[];
  reviewerProvider: ProviderId;
  reviewRunning: boolean;
  verification: VerificationRecord | null;
  error: string | null;
  onSelectCommit: (hash: string) => void;
  onRefreshCommits: () => void;
  onReviewerChange: (provider: ProviderId) => void;
  onReviewCommit: () => void;
  onCreateFixTask: (commit: CommitSummary, issue: VerificationIssue) => void;
}

const SEVERITY_COLORS: Record<VerificationSeverity, { label: string; color: string; bg: string }> = {
  blocker: { label: 'Blocker', color: 'var(--status-error)', bg: 'var(--diff-del-bg)' },
  major: { label: 'Major', color: 'var(--status-waiting)', bg: 'rgba(158, 94, 16, 0.1)' },
  minor: { label: 'Minor', color: 'var(--verify-accent)', bg: 'var(--verify-surface)' },
  nit: { label: 'Nit', color: 'var(--text-secondary)', bg: 'var(--bg-subtle)' },
};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function CommitReviewView({
  project,
  commits,
  commitsLoading,
  selectedCommitHash,
  diff,
  diffLoading,
  clis,
  reviewerProvider,
  reviewRunning,
  verification,
  error,
  onSelectCommit,
  onRefreshCommits,
  onReviewerChange,
  onReviewCommit,
  onCreateFixTask,
}: CommitReviewViewProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const selectedCommit = useMemo(
    () => commits.find((c) => c.hash === selectedCommitHash) ?? null,
    [commits, selectedCommitHash],
  );

  const parsedFiles = useMemo(
    () => (diff ? parseUnifiedPatch(diff.patch) : []),
    [diff],
  );

  const activeVerification =
    verification && selectedCommit && verification.commitHash === selectedCommit.hash
      ? verification
      : null;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* Commit list rail */}
      <aside
        className="flex w-[260px] shrink-0 flex-col border-r"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="flex h-[40px] shrink-0 items-center justify-between border-b px-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span
            className="text-[11.5px] font-medium uppercase tracking-[0.04em]"
            style={{ color: 'var(--text-muted)' }}
          >
            Commits · {project.baseBranch}
          </span>
          <IconButton
            size="sm"
            disabled={commitsLoading}
            onClick={onRefreshCommits}
            title="Refresh commits"
            aria-label="Refresh commits"
          >
            <RefreshCw size={12.5} strokeWidth={1.6} className={commitsLoading ? 'pergel-spin' : ''} />
          </IconButton>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5">
          {commitsLoading && commits.length === 0 ? (
            <div className="px-2.5 py-4 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              Loading commits…
            </div>
          ) : commits.length === 0 ? (
            <div className="px-2.5 py-4 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              No commits found in this repository.
            </div>
          ) : (
            <div className="space-y-0.5">
              {commits.map((commit) => {
                const selected = commit.hash === selectedCommitHash;
                return (
                  <button
                    key={commit.hash}
                    type="button"
                    onClick={() => onSelectCommit(commit.hash)}
                    className="pergel-press flex w-full flex-col gap-0.5 rounded-[7px] px-2.5 py-2 text-left"
                    style={{
                      backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                    }}
                  >
                    <div
                      className="truncate text-[12.5px] font-medium leading-[1.3]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {commit.subject || '(no subject)'}
                    </div>
                    <div
                      className="tabular-nums flex items-center gap-1.5 text-[11.5px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span className="no-ligatures font-mono">{commit.shortHash}</span>
                      <span>·</span>
                      <span className="truncate">{commit.author}</span>
                      <span className="ml-auto shrink-0">{formatShortDate(commit.date)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main commit diff & review area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div
          className="flex min-h-[48px] shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <GitCommitHorizontal size={15} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
            {selectedCommit ? (
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="no-ligatures font-mono text-[12px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {selectedCommit.shortHash}
                  </span>
                  <span
                    className="truncate text-[13px] font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {selectedCommit.subject}
                  </span>
                </div>
                {diff && (
                  <div className="tabular-nums text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {diff.files.length} {diff.files.length === 1 ? 'file' : 'files'} ·{' '}
                    <span style={{ color: 'var(--diff-add-fg)' }}>+{diff.totalAdded}</span>{' '}
                    <span style={{ color: 'var(--diff-del-fg)' }}>-{diff.totalRemoved}</span>
                  </div>
                )}
              </div>
            ) : (
              <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                Select a commit to inspect
              </span>
            )}
          </div>

          {selectedCommit && (
            <div className="flex items-center gap-2">
              <select
                value={reviewerProvider}
                onChange={(e) => onReviewerChange(e.target.value as ProviderId)}
                aria-label="Reviewer CLI"
                className="h-7 rounded-[6px] border px-2 text-[12px] outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                {PROVIDER_ORDER.map((id) => {
                  const installed = clis.some((c) => c.id === id && c.installed);
                  return (
                    <option key={id} value={id} disabled={!installed}>
                      {PROVIDER_LABELS[id]}
                      {installed ? ' (read-only)' : ' (missing)'}
                    </option>
                  );
                })}
              </select>

              {activeVerification && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen((v) => !v)}
                  className="pergel-press inline-flex h-7 items-center gap-1.5 rounded-[6px] border px-2.5 text-[12px] font-medium"
                  style={{
                    backgroundColor:
                      activeVerification.verdict === 'fail'
                        ? 'var(--ra)'
                        : 'var(--verify-surface)',
                    borderColor:
                      activeVerification.verdict === 'fail'
                        ? 'color-mix(in srgb, var(--rd), transparent 70%)'
                        : 'var(--verify-border)',
                    color:
                      activeVerification.verdict === 'fail'
                        ? 'var(--rd)'
                        : 'var(--verify-accent)',
                  }}
                >
                  <span>{formatInspectorCheckStatus(activeVerification)}</span>
                </button>
              )}

              <Button
                variant="primary"
                size="sm"
                disabled={reviewRunning || !clis.some((c) => c.id === reviewerProvider && c.installed)}
                onClick={() => {
                  setDrawerOpen(true);
                  onReviewCommit();
                }}
              >
                <ShieldCheck size={13} strokeWidth={1.7} />
                <span>{reviewRunning ? 'Reviewing…' : 'Review commit'}</span>
              </Button>
            </div>
          )}
        </div>

        {error && (
          <div
            className="flex items-center gap-2 border-b px-4 py-2 text-[12.5px]"
            style={{
              backgroundColor: 'var(--diff-del-bg)',
              borderColor: 'rgba(174, 54, 46, 0.25)',
              color: 'var(--status-error)',
            }}
          >
            <AlertTriangle size={13.5} strokeWidth={1.7} />
            <span>{error}</span>
          </div>
        )}

        {/* Diff body */}
        <div className="flex-1 overflow-y-auto p-5">
          {diffLoading ? (
            <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Loading commit diff…
            </div>
          ) : !selectedCommit ? (
            <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Pick a commit on the left to view its diff and run a read-only review.
            </div>
          ) : parsedFiles.length === 0 ? (
            <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              This commit has no textual diff.
            </div>
          ) : (
            <div className="mx-auto max-w-[960px] space-y-4">
              {parsedFiles.map((file) => (
                <div
                  key={file.path}
                  className="overflow-hidden rounded-[10px] border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="no-ligatures sticky top-0 z-10 flex h-[36px] items-center justify-between border-b px-3.5 font-mono text-[12px]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="truncate">{file.path}</span>
                  </div>
                  <div className="overflow-x-auto">
                    {file.hunks.map((hunk) => (
                      <div key={hunk.header}>
                        <div
                          className="no-ligatures px-3 py-1 font-mono text-[11.5px]"
                          style={{
                            backgroundColor: 'var(--bg-rail)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {hunk.header}
                        </div>
                        {hunk.lines.map((line) => (
                          <div
                            key={line.id}
                            className="no-ligatures tabular-nums grid grid-cols-[44px_44px_1fr] font-mono text-[12.5px] leading-[20px]"
                            style={{
                              backgroundColor:
                                line.kind === 'add'
                                  ? 'var(--diff-add-bg)'
                                  : line.kind === 'del'
                                    ? 'var(--diff-del-bg)'
                                    : 'transparent',
                            }}
                          >
                            <span
                              className="select-none pr-2 text-right"
                              style={{
                                backgroundColor:
                                  line.kind === 'del' ? 'var(--diff-del-gutter)' : 'transparent',
                                color:
                                  line.kind === 'del' ? 'var(--diff-del-fg)' : 'var(--text-muted)',
                              }}
                            >
                              {line.oldNum ?? ''}
                            </span>
                            <span
                              className="select-none pr-2 text-right"
                              style={{
                                backgroundColor:
                                  line.kind === 'add' ? 'var(--diff-add-gutter)' : 'transparent',
                                color:
                                  line.kind === 'add' ? 'var(--diff-add-fg)' : 'var(--text-muted)',
                              }}
                            >
                              {line.newNum ?? ''}
                            </span>
                            <span className="whitespace-pre px-3">{highlightCodeLine(line.content)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Slide-in findings drawer */}
      {drawerOpen && activeVerification && selectedCommit && (
        <aside
          className="pergel-drawer relative z-20 flex h-full w-[340px] shrink-0 flex-col border-l"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
            borderLeftWidth: '2px',
            borderLeftColor: 'var(--verify-accent)',
            boxShadow: 'var(--shadow-drawer)',
          }}
        >
          <div
            className="flex h-[48px] shrink-0 items-center justify-between border-b px-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--ink)' }}>
              <ProviderIcon provider={activeVerification.verifierProvider} size={14} decorative />
              <span>Commit review · {PROVIDER_SHORT_LABELS[activeVerification.verifierProvider]}</span>
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close findings"
              className="pergel-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={14} strokeWidth={1.6} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <p className="text-[13px] leading-[1.5]" style={{ color: 'var(--text-primary)' }}>
              {activeVerification.summary}
            </p>
            <div className="mt-4 space-y-3 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
              {activeVerification.issues.length === 0 ? (
                isCleanVerificationPass(activeVerification) ? (
                  <div
                    className="flex items-center gap-2 rounded-[8px] px-3 py-3 text-[12.5px]"
                    style={{ backgroundColor: 'var(--verify-surface)', color: 'var(--gr)' }}
                  >
                    <CheckCircle2 size={15} strokeWidth={1.7} />
                    <span>Passed with no issues found in this commit.</span>
                  </div>
                ) : (
                  <div
                    className="flex items-center gap-2 rounded-[8px] px-3 py-3 text-[12.5px]"
                    style={{
                      backgroundColor:
                        activeVerification.verdict === 'fail' ? 'var(--ra)' : 'var(--pn)',
                      color:
                        activeVerification.verdict === 'fail' ? 'var(--rd)' : 'var(--am)',
                    }}
                  >
                    <AlertTriangle size={15} strokeWidth={1.7} />
                    <span>
                      {formatVerdictLabel(activeVerification.verdict)} (no line-level issues reported).
                    </span>
                  </div>
                )
              ) : (
                activeVerification.issues.map((issue, idx) => {
                  const sev = SEVERITY_COLORS[issue.severity];
                  return (
                    <div
                      key={`${issue.title}_${idx}`}
                      className="rounded-[8px] border p-3"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: sev.bg, color: sev.color }}
                        >
                          {sev.label}
                        </span>
                        {issue.file && (
                          <span
                            className="no-ligatures truncate font-mono text-[11px]"
                            style={{ color: 'var(--verify-accent)' }}
                          >
                            {issue.file}
                            {issue.line ? `:${issue.line}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {issue.title}
                      </div>
                      <p className="mt-1 text-[12.5px] leading-[1.45]" style={{ color: 'var(--text-secondary)' }}>
                        {issue.detail}
                      </p>
                      <button
                        type="button"
                        onClick={() => onCreateFixTask(selectedCommit, issue)}
                        className="pergel-press mt-2.5 inline-flex h-6 items-center rounded-[5px] border px-2 text-[11.5px] font-medium hover:bg-[var(--bg-surface)]"
                        style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}
                      >
                        Create fix task
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
