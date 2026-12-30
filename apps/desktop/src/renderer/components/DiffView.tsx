import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileDiff,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  PROVIDER_SHORT_LABELS,
  type BranchInfo,
  type DiffResult,
  type MergeStrategy,
  type Task,
  type VerificationIssue,
  type VerificationRecord,
} from '@kumpanya/protocol';
import { copyToClipboard } from '../lib/client';
import {
  buildSplitRows,
  parseUnifiedPatch,
  type ParsedDiffFile,
  type ParsedDiffLine,
} from '../lib/diff';
import { highlightCodeLine } from '../lib/highlight';
import { Button, IconButton } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyDiffState } from './EmptyStates';
import { ProviderIcon } from './ProviderIcon';
import { anchorRect } from '../lib/anchorRect';
import type { Notify } from './Toasts';

export interface JumpTarget {
  file: string;
  line?: number;
  nonce: number;
}

export interface DiffViewProps {
  task: Task;
  diff: DiffResult | null;
  loading: boolean;
  error: string | null;
  jumpTarget: JumpTarget | null;
  latestVerification: VerificationRecord | null;
  asSidePanel?: boolean;
  onRefresh: () => void;
  onReturnToStream: () => void;
  onQueueLineComment: (comment: string) => void;
  onSendIssueToAuthor?: (issue: VerificationIssue) => void;
  onCommitAndMerge: (message: string, strategy: MergeStrategy) => Promise<void>;
  onCommitOnly: (message: string) => Promise<void>;
  branchInfo: BranchInfo | null;
  onPushBranch: (title: string) => void;
  onDiscardWorktree: () => Promise<void>;
  /** Left out when AI review is hidden in the settings. */
  reviewMenu?: React.ReactNode;
  onNotify: Notify;
}

function pathsMatch(a: string, b: string): boolean {
  const normA = a.replace(/\\/g, '/').replace(/^\.\//, '');
  const normB = b.replace(/\\/g, '/').replace(/^\.\//, '');
  return normA === normB || normA.endsWith(`/${normB}`) || normB.endsWith(`/${normA}`);
}

interface InlineCommentState {
  filePath: string;
  lineKey: string;
  lineNum: number;
  lineContent: string;
}

function InlineCommentBox({
  filePath,
  lineNum,
  lineContent,
  onSubmit,
  onCancel,
}: {
  filePath: string;
  lineNum: number;
  lineContent: string;
  onSubmit: (note: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSave = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const formatted = `Note on \`${filePath}:${lineNum}\`:\n> ${lineContent.trim() || '(blank line)'}\n${trimmed}`;
    onSubmit(formatted);
  };

  return (
    <div
      className="mx-3.5 my-2 max-w-[520px] rounded-[9px] border p-3"
      style={{
        backgroundColor: 'var(--in)',
        borderColor: 'var(--l2)',
      }}
    >
      <div className="mb-1.5 flex items-center justify-between text-[12px]">
        <span className="no-ligatures font-mono" style={{ color: 'var(--mu)' }}>
          {filePath}:{lineNum}
        </span>
        <span style={{ color: 'var(--fa)' }}>Queued to composer</span>
      </div>
      <textarea
        ref={inputRef}
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            handleSave();
          }
        }}
        placeholder="Describe what to change on this line…"
        className="w-full resize-none rounded-[7px] border px-2.5 py-2 text-[13px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--l2)',
          color: 'var(--ink)',
        }}
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" disabled={!text.trim()} onClick={handleSave}>
          Queue note
        </Button>
      </div>
    </div>
  );
}

function InlineFindingCard({
  issue,
  verifierProvider,
  authorLabel,
  onDismiss,
  onSendToAuthor,
}: {
  issue: VerificationIssue;
  verifierProvider: VerificationRecord['verifierProvider'];
  authorLabel: string;
  onDismiss: () => void;
  onSendToAuthor?: (issue: VerificationIssue) => void;
}) {
  return (
    <div
      className="my-2 mr-3.5 ml-[60px] max-w-[520px] rounded-[9px] border font-sans text-[13.5px] leading-[1.5] whitespace-normal"
      style={{
        backgroundColor: 'var(--in)',
        borderColor: 'var(--l2)',
      }}
    >
      <div className="flex items-center gap-2 py-2 pr-2 pl-3.5">
        <ProviderIcon provider={verifierProvider} size={15} decorative />
        <b className="min-w-0 flex-1 truncate font-[550]" style={{ color: 'var(--ink)' }}>
          {issue.title}
        </b>
        <IconButton size="sm" onClick={onDismiss} aria-label="Dismiss finding" title="Dismiss">
          <X size={14} strokeWidth={1.7} />
        </IconButton>
      </div>
      <p className="m-0 px-3.5 pb-2.5" style={{ color: 'var(--mu)' }}>
        {issue.detail}
      </p>
      {issue.suggestedFix && (
        <p className="m-0 px-3.5 pb-2.5 text-[13px]" style={{ color: 'var(--ink)' }}>
          {issue.suggestedFix}
        </p>
      )}
      {onSendToAuthor && (
        <div className="px-3 pb-3">
          <Button variant="secondary" size="sm" onClick={() => onSendToAuthor(issue)}>
            Send to {authorLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

function lineBg(kind: ParsedDiffLine['kind']): string {
  if (kind === 'add') return 'var(--ga)';
  if (kind === 'del') return 'var(--ra)';
  return 'transparent';
}

function signChar(kind: ParsedDiffLine['kind']): string {
  if (kind === 'add') return '+';
  if (kind === 'del') return '\u2212';
  return ' ';
}

function signColor(kind: ParsedDiffLine['kind']): string {
  if (kind === 'add') return 'var(--gr)';
  if (kind === 'del') return 'var(--rd)';
  return 'var(--fa)';
}

export function DiffView({
  task,
  diff,
  loading,
  error,
  jumpTarget,
  latestVerification,
  asSidePanel = false,
  onRefresh,
  onReturnToStream,
  onQueueLineComment,
  onSendIssueToAuthor,
  onCommitAndMerge,
  onCommitOnly,
  branchInfo,
  onPushBranch,
  onDiscardWorktree,
  reviewMenu,
  onNotify,
}: DiffViewProps) {
  const [mode, setMode] = useState<'unified' | 'split'>('unified');
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => new Set());
  const [commentTarget, setCommentTarget] = useState<InlineCommentState | null>(null);
  const [highlightedLineId, setHighlightedLineId] = useState<string | null>(null);
  const [commitMsg, setCommitMsg] = useState(task.title);
  const [mergeMenuOpen, setMergeMenuOpen] = useState(false);
  const [mergePos, setMergePos] = useState<{ right: number; bottom: number; width: number } | null>(
    null,
  );
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lineRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const mergeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mergeMenuOpen) {
      setMergePos(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMergeMenuOpen(false);
        mergeBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mergeMenuOpen]);

  useLayoutEffect(() => {
    if (!mergeMenuOpen) return;
    const updatePosition = () => {
      const el = mergeBtnRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(244, vw - 20);
      const right = Math.max(10, Math.min(vw - rect.right, vw - width - 10));
      const bottom = Math.max(10, vh - rect.top + 6);
      setMergePos({ right, bottom, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [mergeMenuOpen]);

  useEffect(() => {
    setCommitMsg(task.title);
    setActionError(null);
    setCommentTarget(null);
    setDiscardDialogOpen(false);
    setDismissedKeys(new Set());
  }, [task.id, task.title]);

  const parsedFiles = useMemo<ParsedDiffFile[]>(
    () => (diff?.patch ? parseUnifiedPatch(diff.patch) : []),
    [diff?.patch],
  );

  const parsedByPath = useMemo(() => {
    const map = new Map<string, ParsedDiffFile>();
    for (const pf of parsedFiles) map.set(pf.path, pf);
    return map;
  }, [parsedFiles]);

  const files = diff?.files ?? [];

  // Map verification findings to specific lines, file headers, or unmatched top list.
  const findingsPlacement = useMemo(() => {
    const byLineId = new Map<string, Array<{ key: string; issue: VerificationIssue }>>();
    const byFilePath = new Map<string, Array<{ key: string; issue: VerificationIssue }>>();
    const unmatched: Array<{ key: string; issue: VerificationIssue }> = [];

    const issues = latestVerification?.issues ?? [];
    for (let idx = 0; idx < issues.length; idx += 1) {
      const issue = issues[idx]!;
      const key = `${latestVerification?.id ?? 'ver'}:${idx}:${issue.title}`;
      if (dismissedKeys.has(key)) continue;

      if (issue.file) {
        const matchedFile = files.find((f) => pathsMatch(f.path, issue.file!));
        const parsed =
          (matchedFile ? parsedByPath.get(matchedFile.path) : undefined) ??
          parsedFiles.find((pf) => pathsMatch(pf.path, issue.file!));
        if (parsed && issue.line) {
          let foundLineId: string | null = null;
          for (const hunk of parsed.hunks) {
            const match = hunk.lines.find(
              (l) => l.newNum === issue.line || l.oldNum === issue.line,
            );
            if (match) {
              foundLineId = match.id;
              break;
            }
          }
          if (foundLineId) {
            const list = byLineId.get(foundLineId) ?? [];
            list.push({ key, issue });
            byLineId.set(foundLineId, list);
            continue;
          }
        }
        if (matchedFile) {
          const list = byFilePath.get(matchedFile.path) ?? [];
          list.push({ key, issue });
          byFilePath.set(matchedFile.path, list);
          continue;
        }
      }
      unmatched.push({ key, issue });
    }

    const totalOpen = issues.filter((issue, idx) => {
      const key = `${latestVerification?.id ?? 'ver'}:${idx}:${issue.title}`;
      return !dismissedKeys.has(key);
    }).length;

    return { byLineId, byFilePath, unmatched, totalOpen };
  }, [latestVerification, dismissedKeys, files, parsedByPath, parsedFiles]);

  // Handle jump-to-file:line from StreamView / TaskInspector
  useEffect(() => {
    if (!jumpTarget || files.length === 0) return;

    const matchedStat = files.find((f) => pathsMatch(f.path, jumpTarget.file));
    const targetPath = matchedStat?.path ?? jumpTarget.file;
    setCollapsedFiles((prev) => ({ ...prev, [targetPath]: false }));

    let matchedLineId: string | null = null;
    if (jumpTarget.line) {
      const parsed =
        parsedByPath.get(targetPath) ??
        parsedFiles.find((pf) => pathsMatch(pf.path, jumpTarget.file));
      if (parsed) {
        for (const hunk of parsed.hunks) {
          const exact = hunk.lines.find(
            (l) => l.newNum === jumpTarget.line || l.oldNum === jumpTarget.line,
          );
          if (exact) {
            matchedLineId = exact.id;
            break;
          }
        }
      }
    }

    const scrollTimer = window.setTimeout(() => {
      if (matchedLineId && lineRefs.current[matchedLineId]) {
        lineRefs.current[matchedLineId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
        setHighlightedLineId(matchedLineId);
      } else if (fileCardRefs.current[targetPath]) {
        fileCardRefs.current[targetPath]?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
    }, 60);

    const clearTimer = matchedLineId
      ? window.setTimeout(() => {
          setHighlightedLineId((prev) => (prev === matchedLineId ? null : prev));
        }, 1400)
      : null;

    return () => {
      window.clearTimeout(scrollTimer);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [jumpTarget, files, parsedByPath, parsedFiles]);

  const dismissFinding = (key: string) => {
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const runMerge = async (strategy: MergeStrategy) => {
    const msg = commitMsg.trim() || task.title;
    setActionError(null);
    setBusyAction('merge');
    try {
      await onCommitAndMerge(msg, strategy);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const runCommitOnly = async () => {
    const msg = commitMsg.trim() || task.title;
    setActionError(null);
    setBusyAction('commit');
    try {
      await onCommitOnly(msg);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const runDiscard = async () => {
    setActionError(null);
    setBusyAction('discard');
    try {
      await onDiscardWorktree();
      setDiscardDialogOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyMergeCmd = async () => {
    const cmd = `git checkout ${task.baseBranch} && git merge --squash ${task.branchName}`;
    const ok = await copyToClipboard(cmd);
    if (ok) onNotify('Copied git merge command');
  };

  const hasChanges = files.length > 0;
  const ahead = branchInfo?.ahead ?? 0;
  const canMerge = hasChanges || ahead > 0;
  const isSettled = task.status === 'settled';
  const authorLabel = PROVIDER_SHORT_LABELS[task.provider];

  return (
    <aside
      className={`flex min-h-0 flex-col overflow-hidden ${
        asSidePanel ? 'w-[54%] shrink-0 border-l' : 'flex-1'
      }`}
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--ln)',
      }}
    >
      {/* Panel header (Review tab only) */}
      <div
        className="flex h-[44px] shrink-0 items-center gap-1 border-b px-2"
        style={{ borderColor: 'var(--ln)' }}
      >
        <div
          className="relative flex h-[44px] items-center gap-[7px] px-2.5 text-[13.5px] font-medium"
          style={{ color: 'var(--ink)' }}
        >
          <FileDiff size={14} strokeWidth={1.7} />
          <span>Review</span>
          <span
            aria-hidden="true"
            className="absolute right-2.5 -bottom-[1px] left-2.5 h-[2px]"
            style={{ backgroundColor: 'var(--ink)' }}
          />
        </div>

        {task.prUrl && (
          <a
            href={task.prUrl}
            target="_blank"
            rel="noreferrer"
            className="ml-1 inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2 text-[12.5px] transition-colors hover:bg-[var(--hv)]"
            style={{ color: 'var(--mu)' }}
          >
            <span>Pull request #{task.prUrl.split('/').pop()}</span>
            <ExternalLink size={12} strokeWidth={1.7} />
          </a>
        )}

        <span className="flex-1" />

        {hasChanges && (
          <div
            className="mr-1 inline-flex h-[26px] items-center rounded-[6px] p-[2px]"
            style={{ backgroundColor: 'var(--sl)' }}
          >
            {(['unified', 'split'] as const).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(m)}
                  className={`h-full rounded-[4px] px-2 text-[12px] capitalize transition-colors ${
                    active ? 'bg-[var(--bb)]' : 'hover:bg-[var(--hv)] hover:text-[var(--ink)]'
                  }`}
                  style={{
                    color: active ? 'var(--ink)' : 'var(--mu)',
                    fontWeight: 500,
                  }}
                >
                  {m}
                </button>
              );
            })}
          </div>
        )}

        {reviewMenu}

        <IconButton
          onClick={onRefresh}
          title="Refresh diff"
          aria-label="Refresh diff"
        >
          <RefreshCw size={14} strokeWidth={1.7} className={loading ? 'kumpanya-spin' : ''} />
        </IconButton>

        <IconButton
          onClick={onReturnToStream}
          title="Close panel"
          aria-label="Close panel"
        >
          <X size={15} strokeWidth={1.7} />
        </IconButton>
      </div>

      {/* Body */}
      {loading && !diff ? (
        <div
          className="flex flex-1 items-center justify-center text-[13px]"
          style={{ color: 'var(--fa)' }}
        >
          Loading diff…
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="text-[13.5px]" style={{ color: 'var(--rd)' }}>
            {error}
          </div>
          <Button variant="secondary" onClick={onRefresh}>
            <RefreshCw size={13} strokeWidth={1.6} />
            <span>Retry</span>
          </Button>
        </div>
      ) : !hasChanges ? (
        <EmptyDiffState
          branchName={task.branchName}
          baseBranch={task.baseBranch}
          ahead={ahead}
          onReturnToStream={onReturnToStream} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Unmatched verification findings */}
          {latestVerification && findingsPlacement.unmatched.length > 0 && (
            <div className="border-b py-2" style={{ borderColor: 'var(--ln)' }}>
              {findingsPlacement.unmatched.map(({ key, issue }) => (
                <InlineFindingCard
                  key={key}
                  issue={issue}
                  verifierProvider={latestVerification.verifierProvider}
                  authorLabel={authorLabel}
                  onDismiss={() => dismissFinding(key)}
                  onSendToAuthor={onSendIssueToAuthor}
                />
              ))}
            </div>
          )}

          {files.map((stat) => {
            const parsed =
              parsedByPath.get(stat.path) ??
              parsedFiles.find((pf) => pathsMatch(pf.path, stat.path));
            const collapsed = Boolean(collapsedFiles[stat.path]);
            const fileIssues = findingsPlacement.byFilePath.get(stat.path) ?? [];

            return (
              <div
                key={stat.path}
                ref={(el) => {
                  fileCardRefs.current[stat.path] = el;
                }}
              >
                {/* Sticky file header */}
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  onClick={() =>
                    setCollapsedFiles((prev) => ({
                      ...prev,
                      [stat.path]: !collapsed,
                    }))
                  }
                  className="sticky top-0 z-10 flex h-[38px] w-full items-center gap-2 border-b bg-[var(--pn)] pr-3 pl-3 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--pn),var(--ink)_5%)]"
                  style={{
                    borderColor: 'var(--ln)',
                  }}
                >
                  {collapsed ? (
                    <ChevronRight size={14} strokeWidth={1.7} style={{ color: 'var(--fa)' }} />
                  ) : (
                    <ChevronDown size={14} strokeWidth={1.7} style={{ color: 'var(--fa)' }} />
                  )}
                  <span
                    className="no-ligatures min-w-0 truncate font-mono text-[13px]"
                    style={{ color: 'var(--ink)' }}
                  >
                    {stat.oldPath ? `${stat.oldPath} → ${stat.path}` : stat.path}
                  </span>
                  <span className="tabular-nums shrink-0 font-mono text-[12px]">
                    {stat.added > 0 && (
                      <span style={{ color: 'var(--gr)' }}>+{stat.added}</span>
                    )}
                    {stat.removed > 0 && (
                      <span className="ml-1" style={{ color: 'var(--rd)' }}>
                        {'\u2212'}
                        {stat.removed}
                      </span>
                    )}
                  </span>
                </button>

                {!collapsed && (
                  <>
                    {latestVerification && fileIssues.length > 0 && (
                      <div className="py-1">
                        {fileIssues.map(({ key, issue }) => (
                          <InlineFindingCard
                            key={key}
                            issue={issue}
                            verifierProvider={latestVerification.verifierProvider}
                            authorLabel={authorLabel}
                            onDismiss={() => dismissFinding(key)}
                            onSendToAuthor={onSendIssueToAuthor}
                          />
                        ))}
                      </div>
                    )}

                    {stat.binary || parsed?.binary ? (
                      <div
                        className="px-4 py-4 text-[13px]"
                        style={{ color: 'var(--fa)' }}
                      >
                        Binary file changed
                      </div>
                    ) : !parsed || parsed.hunks.length === 0 ? (
                      <div
                        className="px-4 py-4 text-[13px]"
                        style={{ color: 'var(--fa)' }}
                      >
                        No textual hunks available for this file.
                      </div>
                    ) : (
                      <div className="overflow-x-auto pt-1 pb-3.5 font-mono text-[12.5px] leading-[20px] no-ligatures tabular-nums">
                        {parsed.hunks.map((hunk, hunkIdx) => (
                          <div key={`${stat.path}_h_${hunkIdx}`}>
                            {parsed.hunks.length > 1 && (
                              <div
                                className="px-3.5 py-0.5 text-[11.5px]"
                                style={{
                                  backgroundColor: 'var(--pn)',
                                  color: 'var(--fa)',
                                }}
                              >
                                {hunk.header}
                              </div>
                            )}

                            {mode === 'unified'
                              ? hunk.lines.map((line) => {
                                  const displayNum = line.newNum ?? line.oldNum ?? '';
                                  const targetLineNum = line.newNum ?? line.oldNum ?? 0;
                                  const isCommentOpen = commentTarget?.lineKey === line.id;
                                  const isHighlighted = highlightedLineId === line.id;
                                  const lineIssues =
                                    findingsPlacement.byLineId.get(line.id) ?? [];

                                  return (
                                    <React.Fragment key={line.id}>
                                      <div
                                        ref={(el) => {
                                          lineRefs.current[line.id] = el;
                                        }}
                                        className={`diff-line-row group relative grid min-w-max grid-cols-[38px_22px_1fr] whitespace-pre ${
                                          isHighlighted ? 'diff-line-jump' : ''
                                        }`}
                                        style={{ backgroundColor: lineBg(line.kind) }}
                                      >
                                        {line.kind !== 'meta' && targetLineNum > 0 && (
                                          <button
                                            type="button"
                                            aria-label={`Add note on line ${targetLineNum}`}
                                            onClick={() =>
                                              setCommentTarget({
                                                filePath: stat.path,
                                                lineKey: line.id,
                                                lineNum: targetLineNum,
                                                lineContent: line.content,
                                              })
                                            }
                                            className="diff-add-comment-btn absolute top-[1px] left-[2px] z-10 inline-flex h-[18px] w-[18px] items-center justify-center rounded-[4px] text-white"
                                            style={{ backgroundColor: 'var(--ac)' }}
                                          >
                                            <Plus size={11} strokeWidth={2.5} />
                                          </button>
                                        )}
                                        <span
                                          className="select-none pr-1 text-right"
                                          style={{ color: 'var(--fa)' }}
                                        >
                                          {displayNum}
                                        </span>
                                        <span
                                          className="select-none text-center"
                                          style={{ color: signColor(line.kind) }}
                                        >
                                          {signChar(line.kind)}
                                        </span>
                                        <span className="pr-4">
                                          {highlightCodeLine(line.content)}
                                        </span>
                                      </div>

                                      {latestVerification &&
                                        lineIssues.map(({ key, issue }) => (
                                          <InlineFindingCard
                                            key={key}
                                            issue={issue}
                                            verifierProvider={latestVerification.verifierProvider}
                                            authorLabel={authorLabel}
                                            onDismiss={() => dismissFinding(key)}
                                            onSendToAuthor={onSendIssueToAuthor}
                                          />
                                        ))}

                                      {isCommentOpen && (
                                        <InlineCommentBox
                                          filePath={stat.path}
                                          lineNum={targetLineNum}
                                          lineContent={line.content}
                                          onCancel={() => setCommentTarget(null)}
                                          onSubmit={(formatted) => {
                                            onQueueLineComment(formatted);
                                            setCommentTarget(null);
                                          }}
                                        />
                                      )}
                                    </React.Fragment>
                                  );
                                })
                              : buildSplitRows(hunk.lines).map((row) => {
                                  const primaryLine = row.right ?? row.left;
                                  const rowId = primaryLine?.id ?? row.id;
                                  const targetLineNum =
                                    row.right?.newNum ?? row.left?.oldNum ?? 0;
                                  const isCommentOpen = commentTarget?.lineKey === rowId;
                                  const isHighlighted =
                                    (row.right && highlightedLineId === row.right.id) ||
                                    (row.left && highlightedLineId === row.left.id);
                                  const lineIssues = [
                                    ...(row.right
                                      ? findingsPlacement.byLineId.get(row.right.id) ?? []
                                      : []),
                                    ...(row.left && row.left.id !== row.right?.id
                                      ? findingsPlacement.byLineId.get(row.left.id) ?? []
                                      : []),
                                  ];

                                  return (
                                    <React.Fragment key={row.id}>
                                      <div
                                        ref={(el) => {
                                          if (row.right) lineRefs.current[row.right.id] = el;
                                          if (row.left) lineRefs.current[row.left.id] = el;
                                        }}
                                        className={`diff-line-row group relative grid grid-cols-2 ${
                                          isHighlighted ? 'diff-line-jump' : ''
                                        }`}
                                      >
                                        <div
                                          className="grid min-w-0 grid-cols-[36px_minmax(0,1fr)] border-r"
                                          style={{
                                            borderColor: 'var(--ln)',
                                            backgroundColor: row.left
                                              ? lineBg(row.left.kind)
                                              : 'var(--pn)',
                                          }}
                                        >
                                          <span
                                            className="select-none pr-1.5 text-right"
                                            style={{ color: 'var(--fa)' }}
                                          >
                                            {row.left?.oldNum ?? ''}
                                          </span>
                                          <span className="overflow-x-auto whitespace-pre px-2">
                                            {row.left ? highlightCodeLine(row.left.content) : ''}
                                          </span>
                                        </div>
                                        <div
                                          className="relative grid min-w-0 grid-cols-[36px_minmax(0,1fr)]"
                                          style={{
                                            backgroundColor: row.right
                                              ? lineBg(row.right.kind)
                                              : 'var(--pn)',
                                          }}
                                        >
                                          {primaryLine &&
                                            primaryLine.kind !== 'meta' &&
                                            targetLineNum > 0 && (
                                              <button
                                                type="button"
                                                aria-label={`Add note on line ${targetLineNum}`}
                                                onClick={() =>
                                                  setCommentTarget({
                                                    filePath: stat.path,
                                                    lineKey: rowId,
                                                    lineNum: targetLineNum,
                                                    lineContent: primaryLine.content,
                                                  })
                                                }
                                                className="diff-add-comment-btn absolute top-[1px] left-[2px] z-10 inline-flex h-[18px] w-[18px] items-center justify-center rounded-[4px] text-white"
                                                style={{ backgroundColor: 'var(--ac)' }}
                                              >
                                                <Plus size={11} strokeWidth={2.5} />
                                              </button>
                                            )}
                                          <span
                                            className="select-none pr-1.5 text-right"
                                            style={{ color: 'var(--fa)' }}
                                          >
                                            {row.right?.newNum ?? ''}
                                          </span>
                                          <span className="overflow-x-auto whitespace-pre px-2">
                                            {row.right ? highlightCodeLine(row.right.content) : ''}
                                          </span>
                                        </div>
                                      </div>

                                      {latestVerification &&
                                        lineIssues.map(({ key, issue }) => (
                                          <InlineFindingCard
                                            key={key}
                                            issue={issue}
                                            verifierProvider={latestVerification.verifierProvider}
                                            authorLabel={authorLabel}
                                            onDismiss={() => dismissFinding(key)}
                                            onSendToAuthor={onSendIssueToAuthor}
                                          />
                                        ))}

                                      {isCommentOpen && primaryLine && (
                                        <InlineCommentBox
                                          filePath={stat.path}
                                          lineNum={targetLineNum}
                                          lineContent={primaryLine.content}
                                          onCancel={() => setCommentTarget(null)}
                                          onSubmit={(formatted) => {
                                            onQueueLineComment(formatted);
                                            setCommentTarget(null);
                                          }}
                                        />
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Action error strip */}
      {actionError && (
        <div
          className="flex shrink-0 items-start justify-between gap-2 border-t px-3 py-2 text-[12.5px]"
          style={{
            backgroundColor: 'var(--ra)',
            borderColor: 'color-mix(in srgb, var(--rd), transparent 70%)',
            color: 'var(--rd)',
          }}
        >
          <span className="whitespace-pre-wrap">{actionError}</span>
          <Button variant="ghost" size="sm" onClick={() => setActionError(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* Bottom dock */}
      <div
        data-diff-footer=""
        className="flex shrink-0 flex-nowrap items-center gap-2 border-t px-3 py-[9px]"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--ln)',
        }}
      >
        {findingsPlacement.totalOpen > 0 ? (
          <>
            <span
              className="inline-flex shrink-0 items-center gap-1.5 text-[13px]"
              style={{ color: 'var(--am)' }}
            >
              <AlertTriangle size={14} strokeWidth={1.7} />
              <span>
                {findingsPlacement.totalOpen} open{' '}
                {findingsPlacement.totalOpen === 1 ? 'issue' : 'issues'}
              </span>
            </span>
            <span className="flex-1" />
          </>
        ) : (
          <input
            type="text"
            value={commitMsg}
            disabled={isSettled}
            onChange={(e) => setCommitMsg(e.target.value)}
            placeholder="Commit message…"
            aria-label="Commit message"
            className="h-[30px] min-w-[120px] flex-1 rounded-[7px] border px-2.5 text-[13px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)] disabled:opacity-50"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--l2)',
              color: 'var(--ink)',
            }}
          />
        )}

        {!isSettled && task.useWorktree && (
          <Button
            variant="danger"
            disabled={busyAction !== null}
            onClick={() => setDiscardDialogOpen(true)}
          >
            Discard
          </Button>
        )}

        <Button
          variant="secondary"
          disabled={isSettled || busyAction !== null || !hasChanges || !commitMsg.trim()}
          onClick={() => void runCommitOnly()}
        >
          {busyAction === 'commit' ? 'Committing…' : 'Commit'}
        </Button>

        <div className="relative inline-flex shrink-0">
          <Button
            variant="primary"
            disabled={isSettled || busyAction !== null || !canMerge || !commitMsg.trim()}
            onClick={() => void runMerge('squash')}
            className="rounded-r-none"
          >
            <GitMerge size={14} strokeWidth={1.7} />
            <span>{busyAction === 'merge' ? 'Merging…' : 'Merge'}</span>
          </Button>
          <Button
            ref={mergeBtnRef}
            variant="primary"
            disabled={isSettled || busyAction !== null || !canMerge}
            onClick={() => setMergeMenuOpen((v) => !v)}
            aria-label="More merge options"
            aria-expanded={mergeMenuOpen}
            style={{ padding: 0 }}
            className="w-[26px] rounded-l-none border-l border-white/25"
          >
            <ChevronDown size={13} strokeWidth={1.8} />
          </Button>

          {mergeMenuOpen &&
            mergePos &&
            createPortal(
              <>
                <div className="fixed inset-0 z-[70]" onClick={() => setMergeMenuOpen(false)} />
                <div
                  role="menu"
                  className="kumpanya-popover-up fixed z-[80] rounded-[11px] border p-1"
                  style={
                    {
                      right: `${mergePos.right}px`,
                      bottom: `${mergePos.bottom}px`,
                      width: `${mergePos.width}px`,
                      backgroundColor: 'var(--in)',
                      borderColor: 'var(--l2)',
                      boxShadow: 'var(--shadow-popover)',
                    } as React.CSSProperties
                  }
                >
                  {branchInfo?.hasRemote && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMergeMenuOpen(false);
                        onPushBranch(commitMsg.trim() || task.title);
                      }}
                      className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                      style={{ color: 'var(--ink)' }}
                    >
                      <GitPullRequest size={14} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
                      <span>
                        {branchInfo.isGithub && !task.prUrl ? 'Open pull request…' : 'Push branch…'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasChanges}
                    onClick={() => {
                      setMergeMenuOpen(false);
                      void runCommitOnly();
                    }}
                    className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)] disabled:opacity-45"
                    style={{ color: 'var(--ink)' }}
                  >
                    <GitCommitHorizontal size={14} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
                    <span>Commit to branch only</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMergeMenuOpen(false);
                      void runMerge('rebase');
                    }}
                    className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                    style={{ color: 'var(--ink)' }}
                  >
                    <GitMerge size={14} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
                    <span>Rebase onto {task.baseBranch}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMergeMenuOpen(false);
                      void runMerge('merge');
                    }}
                    className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                    style={{ color: 'var(--ink)' }}
                  >
                    <GitMerge size={14} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
                    <span>Merge commit</span>
                  </button>
                  <div className="my-1 border-t" style={{ borderColor: 'var(--ln)' }} />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMergeMenuOpen(false);
                      void handleCopyMergeCmd();
                    }}
                    className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)]"
                    style={{ color: 'var(--ink)' }}
                  >
                    <Copy size={13.5} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
                    <span>Copy git merge command</span>
                  </button>
                </div>
              </>,
              document.body,
            )}
        </div>
      </div>

      <ConfirmDialog
        open={discardDialogOpen}
        title="Discard worktree?"
        description={`Are you sure you want to discard "${task.title}"? Its worktree and uncommitted changes will be permanently deleted.`}
        confirmLabel="Discard"
        danger
        busy={busyAction === 'discard'}
        onCancel={() => {
          if (busyAction !== 'discard') setDiscardDialogOpen(false);
        }}
        onConfirm={runDiscard}
      />
    </aside>
  );
}
