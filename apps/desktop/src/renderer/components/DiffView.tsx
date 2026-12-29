import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DiffFileStat, DiffResult, MergeStrategy, Task } from '@pergel/protocol';
import { copyToClipboard } from '../lib/client';
import {
  buildSplitRows,
  parseUnifiedPatch,
  splitFilePath,
  type ParsedDiffFile,
  type ParsedDiffLine,
} from '../lib/diff';
import { EmptyDiffState } from './EmptyStates';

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
  onRefresh: () => void;
  onReturnToStream: () => void;
  onQueueLineComment: (comment: string) => void;
  onCommitAndMerge: (message: string, strategy: MergeStrategy) => Promise<void>;
  onCommitOnly: (message: string) => Promise<void>;
  onDiscardWorktree: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const STATUS_COLOR: Record<DiffFileStat['status'], string> = {
  M: 'var(--status-waiting)',
  A: 'var(--status-verified)',
  D: 'var(--status-error)',
  R: 'var(--accent)',
  U: 'var(--text-muted)',
};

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
      className="border-y px-4 py-3"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
        <span className="no-ligatures font-mono" style={{ color: 'var(--text-secondary)' }}>
          {filePath}:{lineNum}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>Queued to author composer</span>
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
        className="w-full resize-none rounded-[7px] border px-2.5 py-2 text-[13px] outline-none placeholder:text-[var(--text-muted)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="pergel-press h-7 rounded-[6px] px-2.5 text-[12px] hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!text.trim()}
          onClick={handleSave}
          className="pergel-press h-7 rounded-[6px] px-3 text-[12px] font-medium text-white disabled:opacity-40"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          Queue note
        </button>
      </div>
    </div>
  );
}

function lineBg(kind: ParsedDiffLine['kind']): string {
  if (kind === 'add') return 'var(--diff-add-bg)';
  if (kind === 'del') return 'var(--diff-del-bg)';
  if (kind === 'meta') return 'var(--diff-hunk-bg)';
  return 'transparent';
}

function gutterBg(kind: ParsedDiffLine['kind']): string {
  if (kind === 'add') return 'var(--diff-add-gutter)';
  if (kind === 'del') return 'var(--diff-del-gutter)';
  return 'transparent';
}

function gutterFg(kind: ParsedDiffLine['kind']): string {
  if (kind === 'add') return 'var(--diff-add-fg)';
  if (kind === 'del') return 'var(--diff-del-fg)';
  return 'var(--text-muted)';
}

function DiscardHoldButton({
  disabled,
  onDiscard,
}: {
  disabled: boolean;
  onDiscard: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const timerRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  const startHold = () => {
    if (disabled) return;
    completedRef.current = false;
    setHolding(true);
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      completedRef.current = true;
      setHolding(false);
      setConfirmOpen(false);
      onDiscard();
    }, 1400);
  };

  const endHold = (openFallbackOnShortTap: boolean) => {
    clearTimer();
    if (holding) {
      setHolding(false);
      if (openFallbackOnShortTap && !completedRef.current) {
        setConfirmOpen(true);
      }
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        data-holding={holding ? 'true' : 'false'}
        onPointerDown={() => startHold()}
        onPointerUp={() => endHold(false)}
        onPointerLeave={() => endHold(false)}
        onPointerCancel={() => endHold(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setConfirmOpen(true);
          }
        }}
        title="Hold for 1.4s to discard worktree, or press Enter to confirm"
        className="pergel-hold-btn pergel-press inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] font-medium hover:bg-[var(--diff-del-bg)] disabled:opacity-40"
        style={{ color: 'var(--status-error)' }}
      >
        <span className="pergel-hold-fill" aria-hidden="true" />
        <Trash2 size={13} strokeWidth={1.6} className="relative" />
        <span className="relative">
          {holding ? 'Keep holding…' : 'Discard worktree'}
        </span>
      </button>

      {confirmOpen && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setConfirmOpen(false)} />
          <div
            className="pergel-popover-up absolute right-0 bottom-full z-40 mb-2 w-60 rounded-[9px] border p-3"
            style={
              {
                '--popover-origin': 'bottom right',
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
                boxShadow: 'var(--shadow-popover)',
              } as React.CSSProperties
            }
          >
            <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Discard this worktree?
            </div>
            <p className="mt-1 text-[12px] leading-[1.45]" style={{ color: 'var(--text-secondary)' }}>
              Uncommitted changes on this branch will be permanently deleted.
            </p>
            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="h-7 rounded-[6px] px-2.5 text-[12px] hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  onDiscard();
                }}
                className="pergel-press h-7 rounded-[6px] px-2.5 text-[12px] font-medium text-white"
                style={{ backgroundColor: 'var(--status-error)' }}
              >
                Discard
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function DiffView({
  task,
  diff,
  loading,
  error,
  jumpTarget,
  onRefresh,
  onReturnToStream,
  onQueueLineComment,
  onCommitAndMerge,
  onCommitOnly,
  onDiscardWorktree,
  onNotify,
}: DiffViewProps) {
  const [mode, setMode] = useState<'unified' | 'split'>('unified');
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [commentTarget, setCommentTarget] = useState<InlineCommentState | null>(null);
  const [highlightedLineId, setHighlightedLineId] = useState<string | null>(null);
  const [commitMsg, setCommitMsg] = useState(task.title);
  const [mergeMenuOpen, setMergeMenuOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lineRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setCommitMsg(task.title);
    setActionError(null);
    setCommentTarget(null);
  }, [task.id, task.title]);

  const parsedFiles = useMemo<ParsedDiffFile[]>(
    () => (diff?.patch ? parseUnifiedPatch(diff.patch) : []),
    [diff?.patch]
  );

  const parsedByPath = useMemo(() => {
    const map = new Map<string, ParsedDiffFile>();
    for (const pf of parsedFiles) {
      map.set(pf.path, pf);
    }
    return map;
  }, [parsedFiles]);

  const files = diff?.files ?? [];

  useEffect(() => {
    if (files.length > 0 && (!activeFile || !files.some((f) => f.path === activeFile))) {
      setActiveFile(files[0]?.path ?? null);
    }
  }, [files, activeFile]);

  // Handle jump-to-file:line from VerifyDrawer
  useEffect(() => {
    if (!jumpTarget || files.length === 0) return;

    const matchedStat = files.find((f) => pathsMatch(f.path, jumpTarget.file));
    const targetPath = matchedStat?.path ?? jumpTarget.file;
    setActiveFile(targetPath);

    let matchedLineId: string | null = null;
    if (jumpTarget.line) {
      const parsed =
        parsedByPath.get(targetPath) ??
        parsedFiles.find((pf) => pathsMatch(pf.path, jumpTarget.file));
      if (parsed) {
        for (const hunk of parsed.hunks) {
          const exact = hunk.lines.find(
            (l) => l.newNum === jumpTarget.line || l.oldNum === jumpTarget.line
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

  const handleSelectFile = (filePath: string) => {
    setActiveFile(filePath);
    const el = fileCardRefs.current[filePath];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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
  const isSettled = task.status === 'settled';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {loading && !diff ? (
        <div
          className="flex flex-1 items-center justify-center text-[13px]"
          style={{ color: 'var(--text-muted)' }}
        >
          Loading diff…
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="text-[13.5px]" style={{ color: 'var(--status-error)' }}>
            {error}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="pergel-press inline-flex h-8 items-center gap-1.5 rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
          >
            <RefreshCw size={12.5} strokeWidth={1.6} />
            <span>Retry</span>
          </button>
        </div>
      ) : !hasChanges ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <EmptyDiffState branchName={task.branchName} onReturnToStream={onReturnToStream} />
          {!isSettled && task.useWorktree && (
            <div
              className="flex h-[52px] shrink-0 items-center justify-between border-t px-4"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div
                className="no-ligatures inline-flex items-center gap-1.5 font-mono text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <GitBranch size={12} strokeWidth={1.6} />
                <span>{task.branchName}</span>
                <ArrowRight size={11.5} strokeWidth={1.6} />
                <span>{task.baseBranch}</span>
              </div>
              <DiscardHoldButton disabled={busyAction !== null} onDiscard={() => void runDiscard()} />
            </div>
          )}
        </div>
      ) : (
        <>
          {/* 2-pane review stage */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left 220px flat file list */}
            <aside
              className="flex w-[220px] shrink-0 flex-col border-r"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border)',
              }}
            >
              <div
                className="flex h-[36px] shrink-0 items-center justify-between gap-2 border-b px-3 text-[11.5px]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                <span className="tabular-nums truncate">
                  {files.length} {files.length === 1 ? 'file' : 'files'} ·{' '}
                  <span style={{ color: 'var(--diff-add-fg)' }}>+{diff?.totalAdded ?? 0}</span>{' '}
                  <span style={{ color: 'var(--diff-del-fg)' }}>−{diff?.totalRemoved ?? 0}</span>
                </span>
              </div>

              <div
                className="flex shrink-0 items-center justify-between border-b px-2 py-1.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="inline-flex h-6 flex-1 items-center rounded-[6px] border p-[2px]"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(['unified', 'split'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className="h-full flex-1 rounded-[4px] text-[11.5px] font-medium capitalize"
                      style={{
                        backgroundColor: mode === m ? 'var(--bg-surface)' : 'transparent',
                        color: mode === m ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={onRefresh}
                  title="Refresh diff"
                  aria-label="Refresh diff"
                  className="pergel-press ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <RefreshCw size={11.5} strokeWidth={1.6} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-1">
                {files.map((file) => {
                  const { dir, name } = splitFilePath(file.path);
                  const selected = file.path === activeFile;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => handleSelectFile(file.path)}
                      title={file.path}
                      className="flex h-[32px] w-full items-center gap-2 px-3 text-left text-[12px] hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                      }}
                    >
                      <span
                        className="w-3 shrink-0 font-mono text-[11px] font-semibold"
                        style={{ color: STATUS_COLOR[file.status] }}
                      >
                        {file.status}
                      </span>
                      <span className="no-ligatures min-w-0 flex-1 truncate font-mono">
                        <span style={{ color: 'var(--text-primary)' }}>{name}</span>
                        {dir && (
                          <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {dir}
                          </span>
                        )}
                      </span>
                      <span
                        className="tabular-nums shrink-0 text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {file.added > 0 && (
                          <span style={{ color: 'var(--diff-add-fg)' }}>+{file.added}</span>
                        )}
                        {file.removed > 0 && (
                          <span className="ml-1" style={{ color: 'var(--diff-del-fg)' }}>
                            −{file.removed}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Right diff cards scroll area */}
            <div className="min-w-0 flex-1 overflow-auto p-5">
              <div className="space-y-4">
                {files.map((stat) => {
                  const parsed =
                    parsedByPath.get(stat.path) ??
                    parsedFiles.find((pf) => pathsMatch(pf.path, stat.path));
                  return (
                    <div
                      key={stat.path}
                      ref={(el) => {
                        fileCardRefs.current[stat.path] = el;
                      }}
                      className="overflow-hidden rounded-[10px] border"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      {/* Sticky file header */}
                      <div
                        className="sticky top-0 z-10 flex h-[36px] items-center justify-between gap-3 border-b px-3.5 text-[12px]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="font-mono text-[11px] font-semibold"
                            style={{ color: STATUS_COLOR[stat.status] }}
                          >
                            {stat.status}
                          </span>
                          <span
                            className="no-ligatures truncate font-mono"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {stat.oldPath ? `${stat.oldPath} → ${stat.path}` : stat.path}
                          </span>
                        </div>
                        <span
                          className="tabular-nums shrink-0 font-mono text-[11.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span style={{ color: 'var(--diff-add-fg)' }}>+{stat.added}</span>
                          <span className="ml-1.5" style={{ color: 'var(--diff-del-fg)' }}>
                            −{stat.removed}
                          </span>
                        </span>
                      </div>

                      {stat.binary || parsed?.binary ? (
                        <div
                          className="px-4 py-5 text-[12.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Binary file changed
                        </div>
                      ) : !parsed || parsed.hunks.length === 0 ? (
                        <div
                          className="px-4 py-4 text-[12.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          No textual hunks available for this file.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          {parsed.hunks.map((hunk, hunkIdx) => (
                            <div key={`${stat.path}_h_${hunkIdx}`}>
                              <div
                                className="no-ligatures px-3.5 py-1 font-mono text-[11.5px]"
                                style={{
                                  backgroundColor: 'var(--diff-hunk-bg)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                {hunk.header}
                              </div>

                              {mode === 'unified' ? (
                                <div>
                                  {hunk.lines.map((line) => {
                                    const targetLineNum = line.newNum ?? line.oldNum ?? 0;
                                    const isCommentOpen = commentTarget?.lineKey === line.id;
                                    const isHighlighted = highlightedLineId === line.id;
                                    return (
                                      <React.Fragment key={line.id}>
                                        <div
                                          ref={(el) => {
                                            lineRefs.current[line.id] = el;
                                          }}
                                          className={`diff-line-row group relative grid min-w-max grid-cols-[44px_44px_minmax(0,1fr)] font-mono text-[12.5px] leading-[20px] no-ligatures tabular-nums ${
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
                                              className="diff-add-comment-btn absolute top-[1px] left-[4px] z-10 inline-flex h-[18px] w-[18px] items-center justify-center rounded-[4px] text-white"
                                              style={{ backgroundColor: 'var(--accent)' }}
                                            >
                                              <Plus size={11} strokeWidth={2.5} />
                                            </button>
                                          )}

                                          <span
                                            className="select-none pr-2 text-right"
                                            style={{
                                              backgroundColor: gutterBg(line.kind),
                                              color: gutterFg(line.kind),
                                            }}
                                          >
                                            {line.oldNum ?? ''}
                                          </span>
                                          <span
                                            className="select-none pr-2 text-right"
                                            style={{
                                              backgroundColor: gutterBg(line.kind),
                                              color: gutterFg(line.kind),
                                            }}
                                          >
                                            {line.newNum ?? ''}
                                          </span>
                                          <span
                                            className="whitespace-pre px-3.5"
                                            style={{ color: 'var(--text-primary)' }}
                                          >
                                            {line.content || ' '}
                                          </span>
                                        </div>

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
                                  })}
                                </div>
                              ) : (
                                <div>
                                  {buildSplitRows(hunk.lines).map((row) => {
                                    const primaryLine = row.right ?? row.left;
                                    const rowId = primaryLine?.id ?? row.id;
                                    const targetLineNum =
                                      row.right?.newNum ?? row.left?.oldNum ?? 0;
                                    const isCommentOpen = commentTarget?.lineKey === rowId;
                                    const isHighlighted =
                                      (row.right && highlightedLineId === row.right.id) ||
                                      (row.left && highlightedLineId === row.left.id);

                                    return (
                                      <React.Fragment key={row.id}>
                                        <div
                                          ref={(el) => {
                                            if (row.right) lineRefs.current[row.right.id] = el;
                                            if (row.left) lineRefs.current[row.left.id] = el;
                                          }}
                                          className={`diff-line-row group relative grid grid-cols-2 font-mono text-[12px] leading-[20px] no-ligatures tabular-nums ${
                                            isHighlighted ? 'diff-line-jump' : ''
                                          }`}
                                        >
                                          {/* Left side (old) */}
                                          <div
                                            className="grid min-w-0 grid-cols-[40px_minmax(0,1fr)] border-r"
                                            style={{
                                              borderColor: 'var(--border-subtle)',
                                              backgroundColor: row.left
                                                ? lineBg(row.left.kind)
                                                : 'var(--bg-canvas)',
                                            }}
                                          >
                                            <span
                                              className="select-none pr-2 text-right"
                                              style={{
                                                backgroundColor: row.left
                                                  ? gutterBg(row.left.kind)
                                                  : 'transparent',
                                                color: row.left
                                                  ? gutterFg(row.left.kind)
                                                  : 'var(--text-muted)',
                                              }}
                                            >
                                              {row.left?.oldNum ?? ''}
                                            </span>
                                            <span className="overflow-x-auto whitespace-pre px-2.5">
                                              {row.left?.content ?? ''}
                                            </span>
                                          </div>

                                          {/* Right side (new) */}
                                          <div
                                            className="relative grid min-w-0 grid-cols-[40px_minmax(0,1fr)]"
                                            style={{
                                              backgroundColor: row.right
                                                ? lineBg(row.right.kind)
                                                : 'var(--bg-canvas)',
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
                                                  style={{ backgroundColor: 'var(--accent)' }}
                                                >
                                                  <Plus size={11} strokeWidth={2.5} />
                                                </button>
                                              )}
                                            <span
                                              className="select-none pr-2 text-right"
                                              style={{
                                                backgroundColor: row.right
                                                  ? gutterBg(row.right.kind)
                                                  : 'transparent',
                                                color: row.right
                                                  ? gutterFg(row.right.kind)
                                                  : 'var(--text-muted)',
                                              }}
                                            >
                                              {row.right?.newNum ?? ''}
                                            </span>
                                            <span className="overflow-x-auto whitespace-pre px-2.5">
                                              {row.right?.content ?? ''}
                                            </span>
                                          </div>
                                        </div>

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
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Merge conflict / action error strip */}
          {actionError && (
            <div
              className="flex shrink-0 items-start justify-between gap-3 border-t px-4 py-2 text-[12.5px]"
              style={{
                backgroundColor: 'var(--diff-del-bg)',
                borderColor: 'rgba(174, 54, 46, 0.25)',
                color: 'var(--status-error)',
              }}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle size={14} strokeWidth={1.7} className="mt-0.5 shrink-0" />
                <span className="whitespace-pre-wrap">{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="shrink-0 text-[12px] font-medium hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Sticky 52px Review & Merge bar */}
          <div
            className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-t px-4"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <input
                type="text"
                value={commitMsg}
                disabled={isSettled}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder="Commit message…"
                className="h-8 w-full max-w-[400px] min-w-[160px] rounded-[7px] border px-2.5 text-[13px] outline-none placeholder:text-[var(--text-muted)] disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <span
                className="no-ligatures hidden shrink-0 items-center gap-1.5 font-mono text-[12px] md:inline-flex"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>{task.branchName}</span>
                <ArrowRight size={11.5} strokeWidth={1.6} />
                <span>{task.baseBranch}</span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!isSettled && task.useWorktree && (
                <DiscardHoldButton
                  disabled={busyAction !== null}
                  onDiscard={() => void runDiscard()}
                />
              )}

              {/* Split Commit & Merge button */}
              <div className="relative inline-flex">
                <button
                  type="button"
                  disabled={isSettled || busyAction !== null || !commitMsg.trim()}
                  onClick={() => void runMerge('squash')}
                  className="pergel-press inline-flex h-8 items-center gap-1.5 rounded-l-[7px] px-3.5 text-[12.5px] font-medium text-white disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <GitMerge size={13} strokeWidth={1.7} />
                  <span>
                    {busyAction === 'merge'
                      ? 'Merging…'
                      : busyAction === 'commit'
                        ? 'Committing…'
                        : 'Commit & Merge'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isSettled || busyAction !== null}
                  onClick={() => setMergeMenuOpen((v) => !v)}
                  aria-label="More commit and merge actions"
                  className="pergel-press inline-flex h-8 w-7 items-center justify-center rounded-r-[7px] border-l border-white/25 text-white disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <ChevronDown size={13} strokeWidth={1.8} />
                </button>

                {mergeMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setMergeMenuOpen(false)}
                    />
                    <div
                      className="pergel-popover-up absolute right-0 bottom-full z-40 mb-1.5 w-60 rounded-[9px] border p-1"
                      style={
                        {
                          '--popover-origin': 'bottom right',
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                          boxShadow: 'var(--shadow-popover)',
                        } as React.CSSProperties
                      }
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMergeMenuOpen(false);
                          void runCommitOnly();
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <GitCommitHorizontal
                          size={13.5}
                          strokeWidth={1.6}
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <span>Commit to branch only</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMergeMenuOpen(false);
                          void runMerge('rebase');
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <GitMerge
                          size={13.5}
                          strokeWidth={1.6}
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <span>Commit &amp; rebase onto {task.baseBranch}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMergeMenuOpen(false);
                          void runMerge('merge');
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <GitMerge
                          size={13.5}
                          strokeWidth={1.6}
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <span>Commit &amp; merge commit</span>
                      </button>
                      <div
                        className="my-1 border-t"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setMergeMenuOpen(false);
                          void handleCopyMergeCmd();
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Copy
                          size={13}
                          strokeWidth={1.6}
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <span>Copy git merge command</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
