import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  FileCode2,
  FileDiff,
  GitBranch,
  Search,
  ShieldCheck,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type AgentEvent,
  type DetectedCli,
  type PermissionMode,
  type ProviderId,
  type RunRecord,
  type Task,
} from '@stave/protocol';
import {
  buildRunStream,
  formatDuration,
  formatToolLabel,
  summarizeToolInput,
  type ExplorationGroupItem,
  type RunBodyItem,
  type StreamRunBlock,
  type ToolCallItem,
} from '../lib/stream';
import { MarkdownProse } from '../lib/markdown';
import { formatShortcut } from '../lib/shortcuts';
import type { StavePlatform } from '../env';
import { ModelSelector } from './ModelSelector';

export interface StreamViewProps {
  platform: StavePlatform;
  task: Task;
  runs: RunRecord[];
  eventsByRun: Record<string, AgentEvent[]>;
  clis: DetectedCli[];
  onRefreshClis?: () => void;
  selectedProvider: ProviderId;
  onProviderChange: (provider: ProviderId) => void;
  selectedModel?: string;
  onModelChange: (model: string | null) => void;
  selectedPermission: PermissionMode;
  onPermissionChange: (mode: PermissionMode) => void;
  queuedNote: string | null;
  onClearQueuedNote: () => void;
  onSendMessage: (prompt: string, provider: ProviderId) => void;
  onStopRun: () => void;
  onOpenDiff: () => void;
  onRetryAutoMode?: (prompt: string) => void;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  onNotify: (msg: string) => void;
}

function ToolRow({ tool }: { tool: ToolCallItem }) {
  const [expanded, setExpanded] = useState(false);
  const summary = summarizeToolInput(tool);
  const hasDetails = Boolean(
    tool.output.trim() || tool.error || (tool.changedFiles && tool.changedFiles.length > 0)
  );
  const label = formatToolLabel(tool);

  const icon =
    tool.kind === 'shell' ? (
      <Terminal size={12.5} strokeWidth={1.6} />
    ) : tool.kind === 'search' ? (
      <Search size={12.5} strokeWidth={1.6} />
    ) : (
      <FileCode2 size={12.5} strokeWidth={1.6} />
    );

  return (
    <div className="my-0.5">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={`flex h-[30px] w-full items-center gap-2 rounded-[6px] px-2 text-left text-[12.5px] leading-[18px] ${
          hasDetails ? 'hover:bg-[var(--bg-hover)] cursor-pointer' : 'cursor-default'
        }`}
        style={{ color: 'var(--text-secondary)' }}
      >
        <span
          className="inline-flex w-3 shrink-0 items-center justify-center"
          style={{ color: 'var(--text-muted)' }}
        >
          {hasDetails ? (
            expanded ? (
              <ChevronDown size={11.5} strokeWidth={1.8} />
            ) : (
              <ChevronRight size={11.5} strokeWidth={1.8} />
            )
          ) : null}
        </span>

        <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
          {icon}
        </span>

        <span className="shrink-0 font-medium" style={{ color: 'var(--text-secondary)' }}>
          {label}
        </span>

        {summary && (
          <span
            className="no-ligatures min-w-0 flex-1 truncate font-mono text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {summary}
          </span>
        )}

        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11.5px] tabular-nums">
          {tool.status === 'running' ? (
            <span
              className="stave-dot-running inline-block h-[6px] w-[6px] rounded-full"
              style={{ backgroundColor: 'var(--status-running)' }}
            />
          ) : tool.status === 'error' ? (
            <span style={{ color: 'var(--status-error)' }}>
              {tool.exitCode !== undefined ? `exit ${tool.exitCode}` : 'failed'}
            </span>
          ) : tool.status === 'denied' ? (
            <span style={{ color: 'var(--status-waiting)' }}>blocked</span>
          ) : tool.changedFiles && tool.changedFiles.length > 0 ? (
            <span style={{ color: 'var(--status-verified)' }}>
              {tool.changedFiles.length} {tool.changedFiles.length === 1 ? 'file' : 'files'}
            </span>
          ) : (
            <Check size={12} strokeWidth={1.8} style={{ color: 'var(--text-muted)' }} />
          )}
        </span>
      </button>

      {expanded && hasDetails && (
        <div
          className="mt-1 mb-2 ml-5 overflow-hidden rounded-[8px] border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
          }}
        >
          {tool.changedFiles && tool.changedFiles.length > 0 && (
            <div
              className="border-b px-3 py-1.5 text-[11.5px]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              {tool.changedFiles.map((cf, i) => (
                <div key={`${cf.path}_${i}`} className="no-ligatures font-mono">
                  <span
                    className="mr-2 uppercase"
                    style={{
                      color:
                        cf.kind === 'add'
                          ? 'var(--diff-add-fg)'
                          : cf.kind === 'delete'
                            ? 'var(--diff-del-fg)'
                            : 'var(--status-waiting)',
                    }}
                  >
                    {cf.kind}
                  </span>
                  {cf.path}
                </div>
              ))}
            </div>
          )}
          {tool.error && (
            <div
              className="border-b px-3 py-2 text-[12px]"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--status-error)',
                backgroundColor: 'var(--diff-del-bg)',
              }}
            >
              {tool.error}
            </div>
          )}
          {tool.output.trim() && (
            <pre
              className="no-ligatures max-h-[260px] overflow-auto px-3 py-2 font-mono text-[12px] leading-[1.5]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {tool.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function ExplorationGroupRow({ group }: { group: ExplorationGroupItem }) {
  const [expanded, setExpanded] = useState(false);
  const running = group.calls.some((c) => c.status === 'running');
  const readCount = group.calls.filter((c) => c.kind === 'file_read').length;
  const searchCount = group.calls.filter((c) => c.kind === 'search').length;

  const summaryParts: string[] = [];
  if (readCount > 0) summaryParts.push(`read ${readCount} ${readCount === 1 ? 'file' : 'files'}`);
  if (searchCount > 0) {
    summaryParts.push(`${searchCount} ${searchCount === 1 ? 'search' : 'searches'}`);
  }

  return (
    <div className="my-0.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex h-[30px] w-full items-center gap-2 rounded-[6px] px-2 text-left text-[12.5px] leading-[18px] hover:bg-[var(--bg-hover)]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span
          className="inline-flex w-3 shrink-0 items-center justify-center"
          style={{ color: 'var(--text-muted)' }}
        >
          {expanded ? (
            <ChevronDown size={11.5} strokeWidth={1.8} />
          ) : (
            <ChevronRight size={11.5} strokeWidth={1.8} />
          )}
        </span>
        <span className="font-medium">Explored</span>
        <span className="tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
          {summaryParts.join(', ')}
        </span>
        <span className="ml-auto shrink-0">
          {running ? (
            <span
              className="stave-dot-running inline-block h-[6px] w-[6px] rounded-full"
              style={{ backgroundColor: 'var(--status-running)' }}
            />
          ) : null}
        </span>
      </button>
      {expanded && (
        <div
          className="mt-0.5 ml-3 border-l pl-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {group.calls.map((call) => (
            <ToolRow key={call.id} tool={call} />
          ))}
        </div>
      )}
    </div>
  );
}

function ThinkingRow({ text, completed }: { text: string; completed: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="my-0.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex h-[28px] w-full items-center gap-2 rounded-[6px] px-2 text-left text-[12px] hover:bg-[var(--bg-hover)]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span className="inline-flex w-3 shrink-0 items-center justify-center">
          {expanded ? (
            <ChevronDown size={11} strokeWidth={1.8} />
          ) : (
            <ChevronRight size={11} strokeWidth={1.8} />
          )}
        </span>
        <span>{completed ? 'Reasoning' : 'Thinking…'}</span>
      </button>
      {expanded && (
        <div
          className="mt-1 mb-2 ml-5 rounded-[8px] border px-3 py-2 text-[12.5px] leading-[1.55] whitespace-pre-wrap"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {text}
        </div>
      )}
    </div>
  );
}

function DeniedApprovalCard({
  tool,
  prompt,
  onRetryAutoMode,
}: {
  tool: ToolCallItem;
  prompt: string;
  onRetryAutoMode?: (prompt: string) => void;
}) {
  const commandSummary = summarizeToolInput(tool) || tool.toolName;
  return (
    <div
      className="my-3 rounded-[10px] border p-4"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'rgba(158, 94, 16, 0.28)',
        borderLeftWidth: '3px',
        borderLeftColor: 'var(--status-waiting)',
      }}
    >
      <div
        className="flex items-center gap-2 text-[13px] font-semibold"
        style={{ color: 'var(--text-primary)' }}
      >
        <AlertTriangle size={14} strokeWidth={1.8} style={{ color: 'var(--status-waiting)' }} />
        <span>Action required permission</span>
      </div>
      <div
        className="no-ligatures mt-2.5 overflow-x-auto rounded-[7px] px-3 py-2 font-mono text-[12.5px] leading-[1.5]"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        {commandSummary}
      </div>
      {tool.error && (
        <p className="mt-2 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
          {tool.error}
        </p>
      )}
      {onRetryAutoMode && (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onRetryAutoMode(prompt)}
            className="stave-press inline-flex h-7 items-center rounded-[6px] px-3 text-[12px] font-medium text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Re-run with auto approval
          </button>
        </div>
      )}
    </div>
  );
}

function RunItems({
  items,
  prompt,
  onRetryAutoMode,
}: {
  items: RunBodyItem[];
  prompt: string;
  onRetryAutoMode?: (prompt: string) => void;
}) {
  return (
    <>
      {items.map((item) => {
        switch (item.type) {
          case 'assistant_text':
            return (
              <div key={item.id} className="my-3">
                <MarkdownProse content={item.text} />
              </div>
            );
          case 'thinking':
            return (
              <ThinkingRow
                key={item.id}
                text={item.text}
                completed={item.completed}
              />
            );
          case 'exploration':
            return <ExplorationGroupRow key={item.id} group={item} />;
          case 'tool':
            if (item.status === 'denied') {
              return (
                <React.Fragment key={item.id}>
                  <ToolRow tool={item} />
                  <DeniedApprovalCard
                    tool={item}
                    prompt={prompt}
                    onRetryAutoMode={onRetryAutoMode}
                  />
                </React.Fragment>
              );
            }
            return <ToolRow key={item.id} tool={item} />;
          case 'error':
            return (
              <div
                key={item.id}
                className="my-3 rounded-[8px] border px-3.5 py-2.5 text-[13px] leading-[1.5]"
                style={{
                  backgroundColor:
                    item.severity === 'fatal' ? 'var(--diff-del-bg)' : 'var(--bg-surface)',
                  borderColor:
                    item.severity === 'fatal'
                      ? 'rgba(174, 54, 46, 0.25)'
                      : 'rgba(158, 94, 16, 0.25)',
                  borderLeftWidth: '3px',
                  borderLeftColor:
                    item.severity === 'fatal' ? 'var(--status-error)' : 'var(--status-waiting)',
                  color:
                    item.severity === 'fatal' ? 'var(--status-error)' : 'var(--text-primary)',
                }}
              >
                <div className="font-medium">
                  {item.severity === 'fatal' ? 'Run error' : 'Warning'}
                  {item.code ? ` (${item.code})` : ''}
                </div>
                <div className="mt-0.5 whitespace-pre-wrap">{item.message}</div>
              </div>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

function RunBlockView({
  block,
  isLastAuthorRun,
  changedFilesCount,
  onOpenDiff,
  onRetryAutoMode,
}: {
  block: StreamRunBlock;
  isLastAuthorRun: boolean;
  changedFilesCount: number;
  onOpenDiff: () => void;
  onRetryAutoMode?: (prompt: string) => void;
}) {
  const { run, items, usage } = block;
  const isVerify = run.kind === 'verify';
  const [verifyExpanded, setVerifyExpanded] = useState(run.status === 'running');

  useEffect(() => {
    if (isVerify && run.status === 'running') {
      setVerifyExpanded(true);
    }
  }, [isVerify, run.status]);

  if (isVerify) {
    const dur = formatDuration(usage?.durationMs ?? run.durationMs);
    return (
      <div
        className="my-5 rounded-[8px] border"
        style={{
          backgroundColor: 'var(--verify-surface)',
          borderColor: 'var(--verify-border)',
        }}
      >
        <button
          type="button"
          onClick={() => setVerifyExpanded((v) => !v)}
          className="flex h-[36px] w-full items-center gap-2 px-3 text-left text-[12.5px]"
        >
          <ShieldCheck
            size={13.5}
            strokeWidth={1.8}
            className="shrink-0"
            style={{ color: 'var(--verify-accent)' }}
          />
          <span className="font-medium" style={{ color: 'var(--verify-accent)' }}>
            Verification · {PROVIDER_SHORT_LABELS[run.provider]}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>
            {run.status === 'running'
              ? 'reviewing…'
              : run.status === 'success'
                ? `completed${dur ? ` · ${dur}` : ''}`
                : run.status}
          </span>
          <span className="ml-auto inline-flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
            {run.status === 'running' && (
              <span
                className="stave-dot-running inline-block h-[6px] w-[6px] rounded-full"
                style={{ backgroundColor: 'var(--verify-accent)' }}
              />
            )}
            {verifyExpanded ? (
              <ChevronDown size={13} strokeWidth={1.7} />
            ) : (
              <ChevronRight size={13} strokeWidth={1.7} />
            )}
          </span>
        </button>
        {verifyExpanded && (
          <div
            className="border-t px-3.5 py-2.5"
            style={{ borderColor: 'var(--verify-border)' }}
          >
            {items.length === 0 && run.status === 'running' ? (
              <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                Inspecting uncommitted changes…
              </div>
            ) : (
              <RunItems items={items} prompt={run.prompt} />
            )}
          </div>
        )}
      </div>
    );
  }

  const dur = formatDuration(usage?.durationMs ?? run.durationMs);
  const cost =
    usage?.costUsd !== undefined && Number.isFinite(usage.costUsd)
      ? `$${usage.costUsd.toFixed(usage.costUsd < 0.01 ? 4 : 2)}`
      : '';

  return (
    <article className="mb-8 last:mb-3">
      {/* Editorial user prompt with 2px left rule — no chat bubbles */}
      <div
        className="mb-4 border-l-2 pl-3.5 text-[14px] font-medium leading-[1.58] whitespace-pre-wrap"
        style={{
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        {run.prompt}
      </div>

      {/* Run body */}
      <div className="min-w-0">
        {items.length === 0 && run.status === 'running' && (
          <div
            className="flex h-[30px] items-center gap-2 text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span
              className="stave-dot-running inline-block h-[7px] w-[7px] rounded-full"
              style={{ backgroundColor: 'var(--status-running)' }}
            />
            <span>Working with {PROVIDER_SHORT_LABELS[run.provider]}…</span>
          </div>
        )}

        <RunItems
          items={items}
          prompt={run.prompt}
          onRetryAutoMode={onRetryAutoMode}
        />

        {items.length > 0 && run.status === 'running' && (
          <div
            className="mt-2 flex h-[26px] items-center gap-2 text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span
              className="stave-dot-running inline-block h-[6px] w-[6px] rounded-full"
              style={{ backgroundColor: 'var(--status-running)' }}
            />
            <span>{PROVIDER_SHORT_LABELS[run.provider]} is running…</span>
          </div>
        )}

        {run.status !== 'running' && (
          <div
            className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{PROVIDER_SHORT_LABELS[run.provider]}</span>
            {run.status === 'cancelled' && (
              <span style={{ color: 'var(--status-waiting)' }}>· cancelled</span>
            )}
            {run.status === 'error' && (
              <span style={{ color: 'var(--status-error)' }}>
                · exited{run.exitCode !== undefined && run.exitCode !== null ? ` (${run.exitCode})` : ''}
              </span>
            )}
            {dur && <span>· {dur}</span>}
            {cost && <span>· {cost}</span>}
            {isLastAuthorRun && changedFilesCount > 0 && (
              <>
                <span>·</span>
                <button
                  type="button"
                  onClick={onOpenDiff}
                  className="inline-flex items-center gap-1 font-medium hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  <FileDiff size={12} strokeWidth={1.6} />
                  <span>
                    Review {changedFilesCount} changed{' '}
                    {changedFilesCount === 1 ? 'file' : 'files'}
                  </span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export function StreamView({
  platform,
  task,
  runs,
  eventsByRun,
  clis,
  onRefreshClis,
  selectedProvider,
  onProviderChange,
  selectedModel,
  onModelChange,
  selectedPermission,
  onPermissionChange,
  queuedNote,
  onClearQueuedNote,
  onSendMessage,
  onStopRun,
  onOpenDiff,
  onRetryAutoMode,
  composerRef,
  onNotify,
}: StreamViewProps) {
  const [draft, setDraft] = useState('');
  const [providerOpen, setProviderOpen] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showLatest, setShowLatest] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const fallbackTextareaRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = composerRef ?? fallbackTextareaRef;

  const blocks = useMemo<StreamRunBlock[]>(
    () => runs.map((run) => buildRunStream(run, eventsByRun[run.id] ?? [])),
    [runs, eventsByRun]
  );

  const lastAuthorRunId = useMemo(() => {
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      if (blocks[i]?.run.kind === 'author') {
        return blocks[i]?.run.id ?? null;
      }
    }
    return null;
  }, [blocks]);

  const isRunning = task.status === 'running' || runs.some((r) => r.status === 'running');

  const scrollSignature = useMemo(() => {
    let totalEvents = 0;
    let lastLen = 0;
    for (const run of runs) {
      const evs = eventsByRun[run.id];
      if (evs) {
        totalEvents += evs.length;
        const last = evs[evs.length - 1];
        if (last && 'delta' in last && typeof last.delta === 'string') {
          lastLen += last.delta.length;
        }
      }
    }
    return `${runs.length}:${totalEvents}:${lastLen}`;
  }, [runs, eventsByRun]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    nearBottomRef.current = true;
    setShowLatest(false);
  }, []);

  useEffect(() => {
    scrollToBottom('auto');
  }, [task.id, scrollToBottom]);

  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom('auto');
    }
  }, [scrollSignature, scrollToBottom]);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(200, Math.max(44, ta.scrollHeight))}px`;
  }, [draft, textareaRef]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 80;
    nearBottomRef.current = near;
    setShowLatest(!near && el.scrollHeight > el.clientHeight + 120);
  };

  const canSend = Boolean(draft.trim() || (queuedNote && queuedNote.trim()));

  const submit = () => {
    if (isRunning) return;
    const body = draft.trim();
    const note = queuedNote?.trim() ?? '';
    if (!body && !note) return;

    const combined = note ? (body ? `${note}\n\n${body}` : note) : body;
    setDraft('');
    if (note) onClearQueuedNote();
    nearBottomRef.current = true;
    onSendMessage(combined, selectedProvider);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);

    const inserted: string[] = [];
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      for (const file of Array.from(e.dataTransfer.files)) {
        const electronFile = file as File & { path?: string };
        inserted.push(electronFile.path || file.name);
      }
    } else {
      const plain = e.dataTransfer.getData('text/plain').trim();
      if (plain) inserted.push(plain);
    }

    if (inserted.length === 0) return;
    const token = inserted.join(' ');
    setDraft((prev) => (prev ? `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token} ` : `${token} `));
    textareaRef.current?.focus();
    onNotify(`Inserted ${inserted.length === 1 ? 'path' : `${inserted.length} paths`}`);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Scrollable reading stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-[780px] px-8 pt-6 pb-8">
          {blocks.length === 0 ? (
            <div className="py-12 text-center text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
              {task.kind === 'workspace' && task.branchName ? (
                <>
                  Send a prompt below to start working in{' '}
                  <span className="no-ligatures font-mono text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {task.branchName}
                  </span>
                  .
                </>
              ) : task.kind === 'bot' ? (
                'Send a message below. This bot applies its BOT.md instructions on a new session.'
              ) : (
                'Start a conversation using your local CLI. No repository required.'
              )}
            </div>
          ) : (
            blocks.map((block) => (
              <RunBlockView
                key={block.run.id}
                block={block}
                isLastAuthorRun={block.run.id === lastAuthorRunId}
                changedFilesCount={task.changedFilesCount}
                onOpenDiff={onOpenDiff}
                onRetryAutoMode={onRetryAutoMode}
              />
            ))
          )}
        </div>
      </div>

      {/* Latest pill when scrolled up */}
      {showLatest && (
        <div className="pointer-events-none absolute right-8 bottom-[124px] z-10">
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            className="pointer-events-auto stave-press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <ArrowDown size={12.5} strokeWidth={1.8} />
            <span>Latest</span>
          </button>
        </div>
      )}

      {/* Sticky elevated composer */}
      <div
        className="shrink-0 px-8 pt-2 pb-5"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!dragging) setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragging(false);
            }
          }}
          onDrop={handleDrop}
          className="mx-auto w-full max-w-[716px] rounded-[12px] border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
            boxShadow: 'var(--shadow-composer)',
            transition: 'border-color 140ms var(--ease-out)',
          }}
        >
          {queuedNote && (
            <div
              className="flex items-start gap-2.5 border-b px-3.5 py-2.5"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-canvas)',
                borderTopLeftRadius: '11px',
                borderTopRightRadius: '11px',
              }}
            >
              <div
                className="min-w-0 flex-1 border-l-2 pl-2.5 text-[12px] leading-[1.45]"
                style={{
                  borderColor: 'var(--verify-accent)',
                  color: 'var(--text-secondary)',
                }}
              >
                <div
                  className="mb-0.5 text-[11px] font-medium uppercase tracking-[0.03em]"
                  style={{ color: 'var(--verify-accent)' }}
                >
                  Queued review note
                </div>
                <div className="line-clamp-3 whitespace-pre-wrap">{queuedNote}</div>
              </div>
              <button
                type="button"
                onClick={onClearQueuedNote}
                title="Remove queued note"
                aria-label="Remove queued note"
                className="stave-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={13} strokeWidth={1.7} />
              </button>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={
              queuedNote
                ? 'Add instructions, or send the queued note…'
                : 'Follow up, or drop a file…'
            }
            className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-1.5 text-[14px] leading-[1.52] outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: 'var(--text-primary)', minHeight: '44px', maxHeight: '200px' }}
          />

          <div className="flex items-center justify-between gap-2 px-2.5 pt-0.5 pb-2.5">
            <div className="flex min-w-0 items-center gap-1.5">
              {/* CLI selector */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProviderOpen((v) => !v)}
                  className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>{PROVIDER_LABELS[selectedProvider]}</span>
                  <ChevronDown size={11.5} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
                </button>

                {providerOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setProviderOpen(false)} />
                    <div
                      className="stave-popover-up absolute bottom-full left-0 z-30 mb-1.5 w-48 rounded-[8px] border p-1"
                      style={
                        {
                          '--popover-origin': 'bottom left',
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                          boxShadow: 'var(--shadow-popover)',
                        } as React.CSSProperties
                      }
                    >
                      {PROVIDER_ORDER.map((id) => {
                        const info = clis.find((c) => c.id === id);
                        const installed = Boolean(info?.installed);
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              onProviderChange(id);
                              setProviderOpen(false);
                            }}
                            className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                            style={{
                              color:
                                id === selectedProvider
                                  ? 'var(--accent)'
                                  : installed
                                    ? 'var(--text-primary)'
                                    : 'var(--text-muted)',
                            }}
                          >
                            <span className={id === selectedProvider ? 'font-medium' : ''}>
                              {PROVIDER_LABELS[id]}
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {installed ? 'Ready' : 'Missing'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Model selector */}
              <ModelSelector
                provider={selectedProvider}
                clis={clis}
                value={selectedModel}
                onChange={onModelChange}
                onRefreshModels={onRefreshClis}
                placement="up"
              />

              {/* 3-level Permission selector */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setPermOpen((v) => !v)}
                  title={PERMISSION_MODE_DESCRIPTIONS[selectedPermission]}
                  className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
                  style={{
                    color:
                      selectedPermission === 'turbo'
                        ? 'var(--status-waiting)'
                        : selectedPermission === 'plan'
                          ? 'var(--verify-accent)'
                          : 'var(--text-secondary)',
                  }}
                >
                  <span>{PERMISSION_MODE_LABELS[selectedPermission]}</span>
                  <ChevronDown size={11.5} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
                </button>
                {permOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setPermOpen(false)} />
                    <div
                      className="stave-popover-up absolute bottom-full left-0 z-30 mb-1.5 w-60 rounded-[8px] border p-1"
                      style={
                        {
                          '--popover-origin': 'bottom left',
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                          boxShadow: 'var(--shadow-popover)',
                        } as React.CSSProperties
                      }
                    >
                      {PERMISSION_MODE_ORDER.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            onPermissionChange(mode);
                            setPermOpen(false);
                          }}
                          className="w-full rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                        >
                          <div
                            className="text-[12.5px] font-medium"
                            style={{
                              color:
                                mode === selectedPermission ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {PERMISSION_MODE_LABELS[mode]}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {PERMISSION_MODE_DESCRIPTIONS[mode]}
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {task.kind === 'workspace' && (
                <span
                  className="inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={task.worktreePath}
                >
                  <GitBranch size={12} strokeWidth={1.6} />
                  <span className="hidden sm:inline">
                    {task.useWorktree ? 'Isolated worktree' : 'Current repo'}
                  </span>
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!isRunning && (
                <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {formatShortcut(platform, 'Mod+Enter')}
                </span>
              )}
              {isRunning ? (
                <button
                  type="button"
                  onClick={onStopRun}
                  className="stave-press inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--diff-del-bg)]"
                  style={{
                    borderColor: 'rgba(174, 54, 46, 0.35)',
                    color: 'var(--status-error)',
                  }}
                >
                  <Square size={11} strokeWidth={2} fill="currentColor" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canSend}
                  onClick={submit}
                  className="stave-press inline-flex h-7 items-center gap-1 rounded-[7px] px-3 text-[12.5px] font-medium text-white disabled:opacity-40"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <span>Send</span>
                  <CornerDownLeft size={12} strokeWidth={1.8} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
