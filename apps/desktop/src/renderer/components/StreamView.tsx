import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Check,
  Copy,
  Eye,
  FileDiff,
  FilePen,
  FilePlus,
  GitBranch,
  MessagesSquare,
  ListChecks,
  LoaderCircle,
  Redo2,
  Undo2,
  Search,
  Square,
  Terminal,
  Wrench,
  X,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_SHORT_LABELS,
  splitPromptAttachments,
  type AgentEvent,
  type Bot,
  type CliUsageSummary,
  type DetectedCli,
  type EffortLevel,
  type PermissionMode,
  type ProviderId,
  type RunRecord,
  type SkillInfo,
  type Task,
  type VerificationIssue,
  type VerificationRecord,
  FIRST_TESTS_PROMPT,
} from '@kumpanya/protocol';
import { runsToUndo } from '../lib/undo';
import { copyToClipboard } from '../lib/client';
import { askedName, crewToolOf } from '../lib/crew';
import { useFlash } from '../lib/useFlash';
import {
  QueuedMessages,
  SEND_NOW_HINT,
  type QueueHandlers,
  type QueueRow,
} from './QueuedMessages';
import { FileLink, useFileLinks } from '../lib/fileLinks';
import { MarkdownProse } from '../lib/markdown';
import {
  buildRunStream,
  formatDuration,
  summarizeToolInput,
  type RunBodyItem,
  type StreamRunBlock,
  type ToolCallItem,
} from '../lib/stream';
import {
  applyComposerTrigger,
  detectComposerTrigger,
  filterBotsForQuery,
  filterFilesForQuery,
  filterSkillsForQuery,
  findActiveMentions,
  getBotMentionToken,
  getFileMentionToken,
  insertTriggerChar,
  tokenizePrompt,
  type ComposerTrigger,
} from '../lib/mentions';
import { clearDraft, useDraft } from '../lib/drafts';
import { formatCompactAge } from '../lib/time';
import { ORCHESTRATE, takeOrchestrate } from '../lib/crewMode';
import { formatVerificationCardTitle } from '../lib/verification';
import type { KumpanyaPlatform } from '../env';
import { AttachmentChips, useAttachments, type SavePastedFile } from './Attachments';
import { BotAvatar, type BotAvatarMood } from './BotAvatar';
import { QuotaHintRow } from './QuotaHintRow';
import { ComposerAddMenu } from './ComposerAddMenu';
import { Button, IconButton } from './Button';
import { ActiveContextChips, ComposerSuggestPopover } from './ComposerSuggestPopover';
import { EffortSelector } from './EffortSelector';
import { ModelSelector } from './ModelSelector';
import { ProviderIcon } from './ProviderIcon';
import { anchorRect } from '../lib/anchorRect';
import { Collapse } from './Collapse';
import { CrewToggle } from './CrewToggle';
import { findVersions, Versions } from './Versions';
import { ErrorStrip, type Notify } from './Messages';

export interface StreamViewProps {
  platform: KumpanyaPlatform;
  task: Task;
  activeBot?: Bot | null;
  activeBotMood?: BotAvatarMood;
  bots: Bot[];
  /** Bots that only belong to the plan of this task. */
  guests: Bot[];
  /** This task holds the combined work of a plan. */
  isPlanResult: boolean;
  isPlanJob: boolean;
  skills: SkillInfo[];
  runs: RunRecord[];
  eventsByRun: Record<string, AgentEvent[]>;
  latestVerification: VerificationRecord | null;
  verifyRunning: boolean;
  rightPanelOpen: boolean;
  inReviewSplit: boolean;
  clis: DetectedCli[];
  usage: readonly CliUsageSummary[];
  onRefreshClis?: () => void;
  selectedProvider: ProviderId;
  selectedModel?: string;
  selectedEffort?: EffortLevel;
  onProviderModelChange: (provider: ProviderId, model: string | null) => void;
  onEffortChange: (effort: EffortLevel | null) => void;
  selectedPermission: PermissionMode;
  onPermissionChange: (mode: PermissionMode) => void;
  queuedNote: string | null;
  onClearQueuedNote: () => void;
  onSendMessage: (prompt: string, provider: ProviderId, files: readonly string[]) => void;
  /** Messages that wait until the current run has ended. */
  queue: readonly QueueRow[];
  queueHandlers: QueueHandlers;
  /** Sends a message while something runs: after it, or right away when it must stop for it. */
  onQueueMessage: (
    prompt: string,
    provider: ProviderId,
    files: readonly string[],
    now: boolean,
  ) => void;
  onSavePastedFile: SavePastedFile;
  onStopRun: () => void;
  /** Hands the conversation over to a planner for several bots. Resolves to false when it did not start. */
  /** Set when the task changed code that nothing tests. */
  onWriteTests?: () => void;
  onDismissTests?: () => void;
  onStartPlan?: (goal: string, files: readonly string[]) => Promise<boolean>;
  /** The user chose one of several pages or pictures. */
  onUseVersion: (path: string) => void;
  onOpenDiff: (file?: string, line?: number) => void;
  onQuickVerify?: () => void;
  onSendIssueToAuthor?: (issue: VerificationIssue) => void;
  onSendAllIssuesToAuthor?: () => void;
  onRetryAutoMode?: (prompt: string) => void;
  onUndoRun: (runId: string) => void;
  onRedo: () => void;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  onNotify: Notify;
  error?: string | null;
  onCloseError: () => void;
}

function getStepVerbAndIcon(tool: ToolCallItem): { verb: string; icon: React.ReactNode } {
  const name = tool.toolName;
  if (tool.kind === 'shell' || name === 'Bash' || name === 'shell' || name === 'run_shell_command') {
    return { verb: 'Ran', icon: <Terminal size={14} strokeWidth={1.7} /> };
  }
  if (tool.kind === 'search' || name === 'Grep' || name === 'Glob' || name === 'search') {
    return { verb: 'Searched', icon: <Search size={14} strokeWidth={1.7} /> };
  }
  if (tool.kind === 'file_read' || name === 'Read' || name === 'read_file') {
    return { verb: 'Read', icon: <Eye size={14} strokeWidth={1.7} /> };
  }
  const crew = crewToolOf(tool);
  if (crew) {
    return {
      verb: crew === 'ask' ? `Asked ${askedName(tool)}` : 'Waited for the answer',
      icon: <MessagesSquare size={14} strokeWidth={1.7} />,
    };
  }
  if (tool.kind === 'mcp') {
    return { verb: 'Used', icon: <Wrench size={14} strokeWidth={1.7} /> };
  }
  const added = tool.changedFiles?.some((f) => f.kind === 'add');
  if (added || name === 'Write' || name === 'write_file') {
    return { verb: 'Created', icon: <FilePlus size={14} strokeWidth={1.7} /> };
  }
  return { verb: 'Edited', icon: <FilePen size={14} strokeWidth={1.7} /> };
}

/** A step without an end in a run that is over was cut off. */
function ToolStepRow({ tool, isRunLive }: { tool: ToolCallItem; isRunLive: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const summary = summarizeToolInput(tool);
  const { verb, icon } = getStepVerbAndIcon(tool);
  const hasDetails = Boolean(
    tool.output.trim() || tool.error || (tool.changedFiles && tool.changedFiles.length > 0),
  );
  const useMono = tool.kind !== 'web' && !crewToolOf(tool);

  const statusText =
    tool.status === 'running' ? (
      <span>stopped</span>
    ) : tool.status === 'error' ? (
      <span style={{ color: 'var(--rd)' }}>
        {tool.exitCode !== undefined ? `exit ${tool.exitCode}` : 'failed'}
      </span>
    ) : tool.status === 'denied' ? (
      <span style={{ color: 'var(--am)' }}>blocked</span>
    ) : tool.changedFiles && tool.changedFiles.length > 0 ? (
      <span style={{ color: 'var(--gr)' }}>
        {tool.changedFiles.length} {tool.changedFiles.length === 1 ? 'file' : 'files'}
      </span>
    ) : tool.kind === 'shell' && tool.output.trim() && tool.output.trim().length < 24 ? (
      <span style={{ color: 'var(--mu)' }}>{tool.output.trim()}</span>
    ) : null;

  return (
    <div>
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={`-mx-1.5 flex h-[28px] w-full items-center gap-2.5 rounded-[6px] px-1.5 text-left text-[13px] transition-colors ${
          hasDetails ? 'cursor-pointer hover:bg-[var(--hv)] hover:text-[var(--ink)]' : 'cursor-default'
        }`}
        style={{ color: 'var(--mu)' }}
      >
        <span className="shrink-0">{icon}</span>
        <span className="shrink-0">{verb}</span>
        {summary && (
          <span
            className={`min-w-0 flex-1 truncate ${useMono ? 'no-ligatures font-mono text-[12px]' : ''}`}
            style={{ color: 'var(--ink)' }}
          >
            {summary}
          </span>
        )}
        <span className="flex-1" />
        {tool.status === 'running' && isRunLive ? (
          <LoaderCircle
            size={14}
            strokeWidth={1.7}
            className="kumpanya-spin shrink-0"
            style={{ color: 'var(--ac-fg)' }}
          />
        ) : (
          <span className="tabular-nums shrink-0 text-[12px]">{statusText}</span>
        )}
      </button>

      <Collapse open={expanded && Boolean(hasDetails)}>
        <div
          className="mt-1 mb-2 overflow-hidden rounded-[8px] border"
          style={{
            backgroundColor: 'var(--pn)',
            borderColor: 'var(--ln)',
          }}
        >
          {tool.error && (
            <div
              className="border-b px-3 py-2 text-[12px]"
              style={{
                borderColor: 'var(--ln)',
                color: 'var(--rd)',
                backgroundColor: 'var(--ra)',
              }}
            >
              {tool.error}
            </div>
          )}
          {tool.output.trim() && (
            <pre
              className="no-ligatures max-h-[240px] overflow-auto px-3 py-2 font-mono text-[12px] leading-[1.5]"
              style={{ color: 'var(--mu)' }}
            >
              {tool.output}
            </pre>
          )}
        </div>
      </Collapse>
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
        className="-ml-1.5 flex h-[26px] items-center gap-1.5 rounded-[6px] px-1.5 text-[12px] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
        style={{ color: 'var(--fa)' }}
      >
        {expanded ? <ChevronDown size={12} strokeWidth={1.7} /> : <ChevronRight size={12} strokeWidth={1.7} />}
        <span>{completed ? 'Reasoning' : 'Thinking…'}</span>
      </button>
      <Collapse open={expanded}>
        <div
          className="mt-1 mb-2 rounded-[8px] border px-3 py-2 text-[12px] leading-[1.55] whitespace-pre-wrap"
          style={{
            backgroundColor: 'var(--pn)',
            borderColor: 'var(--ln)',
            color: 'var(--mu)',
          }}
        >
          {text}
        </div>
      </Collapse>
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
      className="my-3 rounded-[8px] border p-4"
      style={{
        backgroundColor: 'var(--in)',
        borderColor: 'var(--l2)',
      }}
    >
      <div className="flex items-center gap-2 text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
        <AlertTriangle size={14} strokeWidth={1.7} style={{ color: 'var(--am)' }} />
        <span>Action required permission</span>
      </div>
      <div
        className="no-ligatures mt-2 overflow-x-auto rounded-[6px] px-2.5 py-1.5 font-mono text-[12px]"
        style={{ backgroundColor: 'var(--cd)', color: 'var(--cc)' }}
      >
        {commandSummary}
      </div>
      {tool.error && (
        <p className="mt-2 text-[12px]" style={{ color: 'var(--mu)' }}>
          {tool.error}
        </p>
      )}
      {onRetryAutoMode && (
        <div className="mt-3">
          <Button variant="primary" size="sm" onClick={() => onRetryAutoMode(prompt)}>
            Re-run in turbo mode
          </Button>
        </div>
      )}
    </div>
  );
}

function VerificationCard({
  verification,
  authorLabel,
  onOpenDiff,
  onSendIssue,
  onSendAll,
}: {
  verification: VerificationRecord;
  authorLabel: string;
  onOpenDiff: (file?: string, line?: number) => void;
  onSendIssue?: (issue: VerificationIssue) => void;
  onSendAll?: () => void;
}) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const count = verification.issues.length;
  const reviewerName = PROVIDER_SHORT_LABELS[verification.verifierProvider];

  return (
    <div
      className="mt-4 overflow-hidden rounded-[8px] border text-[13px]"
      style={{ borderColor: 'var(--ln)', backgroundColor: 'var(--bg)' }}
    >
      <div className="flex min-h-[44px] items-center gap-2 px-4 py-2">
        <ProviderIcon provider={verification.verifierProvider} size={16} decorative />
        <span
          style={{
            color: verification.verdict === 'fail' ? 'var(--rd)' : 'var(--ink)',
            fontWeight: verification.verdict === 'fail' ? 550 : 400,
          }}
        >
          {formatVerificationCardTitle(verification, reviewerName)}
        </span>
        <span className="flex-1" />
        {count > 0 && onSendAll && (
          <Button variant="secondary" size="sm" onClick={onSendAll}>
            Send to {authorLabel}
          </Button>
        )}
      </div>

      {verification.summary && (
        <div
          className="border-t px-4 py-2.5 text-[13px]"
          style={{ borderColor: 'var(--ln)', color: 'var(--mu)' }}
        >
          {verification.summary}
        </div>
      )}

      {verification.issues.map((issue, idx) => {
        const isMajor = issue.severity === 'blocker' || issue.severity === 'major';
        const loc = issue.file ? `${issue.file.split(/[/\\]/).pop() ?? issue.file}${issue.line ? `:${issue.line}` : ''}` : '';
        const expanded = expandedIdx === idx;

        return (
          <div
            key={`${issue.title}_${idx}`}
            className="border-t"
            style={{ borderColor: 'var(--ln)' }}
          >
            <button
              type="button"
              onClick={() => {
                if (issue.file) {
                  onOpenDiff(issue.file, issue.line);
                } else {
                  setExpandedIdx(expanded ? null : idx);
                }
              }}
              className="grid w-full grid-cols-[16px_1fr_auto] items-center gap-x-2.5 px-4 py-2 text-left transition-colors hover:bg-[var(--hv)]"
            >
              {isMajor ? (
                <AlertTriangle size={14} strokeWidth={1.7} style={{ color: 'var(--am)' }} />
              ) : (
                <CircleDot size={14} strokeWidth={1.7} style={{ color: 'var(--fa)' }} />
              )}
              <span className="truncate" style={{ color: 'var(--ink)' }}>
                {issue.title}
              </span>
              {loc && (
                <span className="no-ligatures font-mono text-[12px]" style={{ color: 'var(--fa)' }}>
                  {loc}
                </span>
              )}
            </button>
            <Collapse open={expanded}>
              <div className="px-4 pt-0 pb-3 pl-[39px] text-[13px]" style={{ color: 'var(--mu)' }}>
                <p className="m-0">{issue.detail}</p>
                {issue.suggestedFix && (
                  <p className="mt-1.5 mb-0" style={{ color: 'var(--ink)' }}>
                    {issue.suggestedFix}
                  </p>
                )}
                {onSendIssue && (
                  <div className="mt-2">
                    <Button variant="secondary" size="sm" onClick={() => onSendIssue(issue)}>
                      Send to {authorLabel}
                    </Button>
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

function RunBlockView({
  block,
  task,
  activeBot,
  activeBotMood,
  bots,
  skills,
  isLastAuthorRun,
  latestVerification,
  inReviewSplit,
  onOpenDiff,
  onSendIssueToAuthor,
  onSendAllIssuesToAuthor,
  onRetryAutoMode,
  onUseVersion,
  onUndo,
}: {
  block: StreamRunBlock;
  task: Task;
  activeBot?: Bot | null;
  activeBotMood?: BotAvatarMood;
  bots: readonly Bot[];
  skills: readonly SkillInfo[];
  isLastAuthorRun: boolean;
  latestVerification: VerificationRecord | null;
  inReviewSplit: boolean;
  onOpenDiff: (file?: string, line?: number) => void;
  onSendIssueToAuthor?: (issue: VerificationIssue) => void;
  onSendAllIssuesToAuthor?: () => void;
  onRetryAutoMode?: (prompt: string) => void;
  onUseVersion: (path: string) => void;
  onUndo?: () => void;
}) {
  const { run, items, usage } = block;
  const isVerify = run.kind === 'verify';
  const [stepsOpen, setStepsOpen] = useState(run.status === 'running');

  useEffect(() => {
    if (run.status === 'running') {
      setStepsOpen(true);
    }
  }, [run.status]);

  // Verify runs are summarized inline via VerificationCard on the last author run.
  if (isVerify) {
    if (run.status === 'running') {
      return (
        <div
          className="my-3 flex h-8 items-center gap-2 text-[13px]"
          style={{ color: 'var(--mu)' }}
        >
          <LoaderCircle
            size={14}
            strokeWidth={1.7}
            className="kumpanya-spin"
            style={{ color: 'var(--ac-fg)' }}
          />
          <span>Reviewing changes with {PROVIDER_SHORT_LABELS[run.provider]}…</span>
        </div>
      );
    }
    return null;
  }

  const toolCalls: ToolCallItem[] = [];
  const thinkingItems: Extract<RunBodyItem, { type: 'thinking' }>[] = [];
  const textAndErrorItems: RunBodyItem[] = [];

  for (const item of items) {
    if (item.type === 'exploration') {
      toolCalls.push(...item.calls);
    } else if (item.type === 'tool') {
      toolCalls.push(item);
    } else if (item.type === 'thinking') {
      thinkingItems.push(item);
    } else {
      textAndErrorItems.push(item);
    }
  }

  const dur = formatDuration(usage?.durationMs ?? run.durationMs);
  const age = formatCompactAge(run.completedAt ?? run.startedAt);
  const metaParts: string[] = [];
  if (dur) metaParts.push(dur);
  if (age) metaParts.push(age === 'now' ? 'just now' : `${age} ago`);

  const allText = textAndErrorItems
    .filter((i): i is Extract<RunBodyItem, { type: 'assistant_text' }> => i.type === 'assistant_text')
    .map((i) => i.text)
    .join('\n\n');

  const hasChangedFiles = task.changedFilesCount > 0 || task.diffAdded > 0 || task.diffRemoved > 0;
  const isBotThread = task.kind === 'bot' && Boolean(activeBot);
  const runBot = (run.botId ? bots.find((b) => b.id === run.botId) : undefined) ?? (isBotThread ? activeBot ?? undefined : undefined);
  const sent = useMemo(() => splitPromptAttachments(run.prompt), [run.prompt]);
  const links = useFileLinks();
  const promptSegments = useMemo(
    () => tokenizePrompt(sent.text, bots, skills, links),
    [sent.text, bots, skills, links],
  );
  const runBotMood: BotAvatarMood =
    run.status === 'running'
      ? 'work'
      : runBot && activeBot && runBot.id === activeBot.id
        ? (activeBotMood ?? 'open')
        : 'open';

  const versions = findVersions(task.artifacts, run.id);

  const [copied, flashCopied] = useFlash();
  const handleCopyAssistant = async () => {
    if (!allText) return;
    const ok = await copyToClipboard(allText);
    if (ok) flashCopied();
  };

  const [sentCopied, flashSentCopied] = useFlash();
  const handleCopySent = async () => {
    if (await copyToClipboard(sent.text)) flashSentCopied();
  };

  const assistantBody = (
    <div className="min-w-0">
      {/* Collapsible tool steps header */}
      {(toolCalls.length > 0 || run.status === 'running') && (
        <div className="mb-1">
          <button
            type="button"
            aria-expanded={stepsOpen}
            onClick={() => setStepsOpen((v) => !v)}
            className="-ml-1.5 flex h-8 items-center gap-1.5 rounded-[6px] px-1.5 text-[13px] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
            style={{ color: 'var(--mu)' }}
          >
            {run.status === 'running' && (
              <LoaderCircle
                size={14}
                strokeWidth={1.7}
                className="kumpanya-spin"
                style={{ color: 'var(--ac-fg)' }}
              />
            )}
            <span>
              {run.status === 'running'
                ? `Working with ${PROVIDER_SHORT_LABELS[run.provider]}…`
                : dur
                  ? `Worked for ${dur}`
                  : `${toolCalls.length} ${toolCalls.length === 1 ? 'step' : 'steps'}`}
            </span>
            {toolCalls.length > 0 &&
              (stepsOpen ? (
                <ChevronDown size={14} strokeWidth={1.7} />
              ) : (
                <ChevronRight size={14} strokeWidth={1.7} />
              ))}
          </button>

          <Collapse open={stepsOpen && toolCalls.length > 0}>
            <div className="mb-3 pl-5">
              {toolCalls.map((call) => (
                <React.Fragment key={call.id}>
                  <ToolStepRow tool={call} isRunLive={run.status === 'running'} />
                  {call.status === 'denied' && (
                    <DeniedApprovalCard
                      tool={call}
                      prompt={run.prompt}
                      onRetryAutoMode={onRetryAutoMode}
                    />
                  )}
                </React.Fragment>
              ))}
            </div>
          </Collapse>
        </div>
      )}

      {/* Thinking */}
      {thinkingItems.map((th) => (
        <ThinkingRow key={th.id} text={th.text} completed={th.completed} />
      ))}

      {/* Prose & errors */}
      {textAndErrorItems.map((item) => {
        if (item.type === 'assistant_text') {
          return (
            <div key={item.id} className="my-2.5 text-[15px] leading-[1.6]" style={{ color: 'var(--ink)' }}>
              <MarkdownProse content={item.text} folds />
            </div>
          );
        }
        if (item.type === 'error') {
          return (
            <div
              key={item.id}
              className="my-3 rounded-[8px] border px-4 py-2.5 text-[13px] leading-[1.5]"
              style={{
                backgroundColor: item.severity === 'fatal' ? 'var(--ra)' : 'var(--pn)',
                borderColor: item.severity === 'fatal' ? 'color-mix(in srgb, var(--rd), transparent 70%)' : 'var(--ln)',
                color: item.severity === 'fatal' ? 'var(--rd)' : 'var(--ink)',
              }}
            >
              <div className="font-[550]">
                {item.severity === 'fatal' ? 'Run error' : 'Warning'}
                {item.code ? ` (${item.code})` : ''}
              </div>
              <div className="mt-0.5 whitespace-pre-wrap">{item.message}</div>
            </div>
          );
        }
        return null;
      })}

      {versions.length > 0 && (
        <Versions paths={versions} version={task.status === 'running'} onUse={onUseVersion} />
      )}

      {/* Compact changed files card when Review split is open */}
      {isLastAuthorRun && inReviewSplit && task.kind === 'workspace' && hasChangedFiles && (
        <div
          className="mt-4 flex min-h-[44px] items-center gap-2 rounded-[8px] border px-4 py-2 text-[13px]"
          style={{ borderColor: 'var(--ln)', backgroundColor: 'var(--bg)' }}
        >
          <span style={{ color: 'var(--ink)' }}>
            {task.changedFilesCount} {task.changedFilesCount === 1 ? 'file' : 'files'} changed
          </span>
          <span className="tabular-nums font-mono text-[12px]">
            <span style={{ color: 'var(--gr)' }}>+{task.diffAdded}</span>
            {task.diffRemoved > 0 && (
              <span className="ml-1" style={{ color: 'var(--rd)' }}>
                {'\u2212'}
                {task.diffRemoved}
              </span>
            )}
          </span>
          <span className="flex-1" />
          <Button variant="secondary" size="sm" onClick={() => onOpenDiff()}>
            <FileDiff size={14} strokeWidth={1.7} />
            <span>Review</span>
          </Button>
        </div>
      )}

      {/* Inline verification findings card */}
      {isLastAuthorRun && latestVerification && (
        <VerificationCard
          verification={latestVerification}
          authorLabel={PROVIDER_SHORT_LABELS[task.provider]}
          onOpenDiff={onOpenDiff}
          onSendIssue={onSendIssueToAuthor}
          onSendAll={onSendAllIssuesToAuthor}
        />
      )}

      {/* Footer metadata */}
      {run.status !== 'running' && (
        <div
          className={`mt-2 flex flex-wrap items-center gap-1.5 text-[12px] leading-none ${
            allText ? '-ml-[5px]' : ''
          }`}
          style={{ color: 'var(--fa)' }}
        >
          {allText && (
            <IconButton
              size="sm"
              onClick={() => void handleCopyAssistant()}
              title={copied ? 'Copied' : 'Copy'}
              aria-label={copied ? 'Copied' : 'Copy message'}
            >
              {copied ? (
                <Check size={14} strokeWidth={2} style={{ color: 'var(--gr)' }} />
              ) : (
                <Copy size={14} strokeWidth={1.7} />
              )}
            </IconButton>
          )}
          {run.undone && (
            <span className="inline-flex h-[24px] items-center leading-none" style={{ color: 'var(--mu)' }}>
              Taken back
            </span>
          )}
          {run.status === 'cancelled' && (
            <span className="inline-flex h-[24px] items-center leading-none" style={{ color: 'var(--am)' }}>
              Cancelled
            </span>
          )}
          {run.status === 'error' && (
            <span className="inline-flex h-[24px] items-center leading-none" style={{ color: 'var(--rd)' }}>
              Exited{run.exitCode !== undefined && run.exitCode !== null ? ` (${run.exitCode})` : ''}
            </span>
          )}
          {metaParts.length > 0 && (
            <span className="tabular-nums inline-flex h-[24px] items-center leading-none">
              {metaParts.join(' · ')}
            </span>
          )}
        </div>
      )}
    </div>
  );

  return (
    <article className={`mb-7 last:mb-2 ${run.undone ? 'opacity-50' : ''}`}>
      {/* Right-aligned user message bubble */}
      <div className="group/sent mb-1 ml-auto w-fit max-w-[82%]">
        <div
          className="ml-auto w-fit rounded-[12px] px-4 py-2 text-[15px] leading-[1.55] whitespace-pre-wrap"
          style={{ backgroundColor: 'var(--me)', color: 'var(--ink)' }}
        >
          {promptSegments.map((seg, idx) => {
            if (seg.type === 'bot') {
              return (
                <span
                  key={`b_${idx}`}
                  className="mx-0.5 inline-flex items-center gap-1 rounded-[6px] px-1.5 py-px align-bottom text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--ac-fg)',
                  }}
                >
                  <BotAvatar avatar={seg.bot.avatar} size={16} mood="open" />
                  <span>{seg.raw}</span>
                </span>
              );
            }
            if (seg.type === 'skill') {
              return (
                <span
                  key={`s_${idx}`}
                  className="no-ligatures mx-0.5 inline-flex items-center rounded-[6px] px-1.5 py-px align-bottom font-mono text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--cd)',
                    color: 'var(--cc)',
                  }}
                >
                  {seg.raw}
                </span>
              );
            }
            if (seg.type === 'file') {
              return (
                <FileLink key={`f_${idx}`} target={seg.target}>
                  {seg.raw}
                </FileLink>
              );
            }
            return <React.Fragment key={`t_${idx}`}>{seg.text}</React.Fragment>;
          })}
          <AttachmentChips files={sent.files} className="mt-2" />
        </div>
        {/* The row keeps its place, so nothing moves when it shows. */}
        <div
          className="mt-0.5 flex h-[24px] justify-end gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within/sent:opacity-100 group-hover/sent:opacity-100"
          style={{ color: 'var(--fa)' }}
        >
          <IconButton
            size="sm"
            onClick={() => void handleCopySent()}
            title={sentCopied ? 'Copied' : 'Copy'}
            aria-label={sentCopied ? 'Copied' : 'Copy your message'}
          >
            {sentCopied ? (
              <Check size={14} strokeWidth={2} style={{ color: 'var(--gr)' }} />
            ) : (
              <Copy size={14} strokeWidth={1.7} />
            )}
          </IconButton>
          {onUndo && (
            <IconButton
              size="sm"
              onClick={onUndo}
              title="Take back this message and its changes"
              aria-label="Take back this message"
            >
              <Undo2 size={14} strokeWidth={1.7} />
            </IconButton>
          )}
        </div>
      </div>

      {/* Assistant message, with bot avatar/name/role header for bot threads or @bot replies */}
      {runBot ? (
        <div className="grid grid-cols-[32px_1fr] gap-x-3" data-run-bot={runBot.name}>
          <div className="pt-0.5">
            <BotAvatar avatar={runBot.avatar} size={32} mood={runBotMood} />
          </div>
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-1.5 leading-[1.3]">
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                {runBot.name}
              </span>
              {runBot.role && (
                <span className="text-[13px]" style={{ color: 'var(--mu)' }}>
                  {runBot.role}
                </span>
              )}
              <ProviderIcon provider={run.provider} size={14} decorative />
              {age && (
                <span className="text-[12px]" style={{ color: 'var(--fa)' }}>
                  {age === 'now' ? 'now' : `${age} ago`}
                </span>
              )}
            </div>
            {assistantBody}
          </div>
        </div>
      ) : (
        assistantBody
      )}
    </article>
  );
}

export function StreamView({
  task,
  activeBot,
  activeBotMood,
  bots,
  guests,
  isPlanResult,
  isPlanJob,
  skills,
  runs,
  eventsByRun,
  latestVerification,
  verifyRunning,
  rightPanelOpen,
  inReviewSplit,
  clis,
  usage,
  onRefreshClis,
  selectedProvider,
  selectedModel,
  selectedEffort,
  onProviderModelChange,
  onEffortChange,
  selectedPermission,
  onPermissionChange,
  queuedNote,
  onClearQueuedNote,
  onSendMessage,
  queue,
  queueHandlers,
  onQueueMessage,
  onSavePastedFile,
  onStopRun,
  onWriteTests,
  onDismissTests,
  onStartPlan,
  onUseVersion,
  onOpenDiff,
  onQuickVerify,
  onSendIssueToAuthor,
  onSendAllIssuesToAuthor,
  onRetryAutoMode,
  onUndoRun,
  onRedo,
  composerRef,
  onNotify,
  error,
  onCloseError,
}: StreamViewProps) {
  const [draft, setDraft] = useDraft(task.id);
  const [crewFor, setCrewFor] = useState<string | null>(null);
  const crew = Boolean(onStartPlan) && crewFor === task.id;
  const setCrew = (on: boolean) => setCrewFor(on ? task.id : null);
  const attachments = useAttachments(task.id, onSavePastedFile, onNotify);
  const [cursorPos, setCursorPos] = useState(0);
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const [permOpen, setPermOpen] = useState(false);
  const [permPos, setPermPos] = useState<{ right: number; bottom: number; width: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const [showLatest, setShowLatest] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const permBtnRef = useRef<HTMLButtonElement>(null);
  const composerCardRef = useRef<HTMLDivElement>(null);
  const fallbackTextareaRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = composerRef ?? fallbackTextareaRef;

  const detectedTrigger: ComposerTrigger | null = useMemo(
    () => detectComposerTrigger(draft, cursorPos),
    [draft, cursorPos],
  );
  const activeTrigger = suggestDismissed ? null : detectedTrigger;

  const filteredBots = useMemo(
    () => (activeTrigger?.kind === 'bot' ? filterBotsForQuery(bots, activeTrigger.query) : []),
    [activeTrigger, bots],
  );

  const links = useFileLinks();
  const filteredFiles = useMemo(
    () => (activeTrigger?.kind === 'bot' ? filterFilesForQuery(links, activeTrigger.query) : []),
    [activeTrigger, links],
  );

  const actions = useMemo(() => (onStartPlan ? [ORCHESTRATE, ...skills] : skills), [onStartPlan, skills]);
  const filteredSkills = useMemo(
    () => (activeTrigger?.kind === 'skill' ? filterSkillsForQuery(actions, activeTrigger.query) : []),
    [activeTrigger, actions],
  );

  const speakers = useMemo(() => [...bots, ...guests], [bots, guests]);
  const activeMentions = useMemo(
    () => findActiveMentions(draft, bots, skills),
    [draft, bots, skills],
  );

  useEffect(() => {
    setSuggestIdx(0);
    setSuggestDismissed(false);
  }, [detectedTrigger?.kind, detectedTrigger?.start, detectedTrigger?.query]);

  const handleSelectMention = (token: string) => {
    if (!activeTrigger) return;
    const { nextText, nextCursor } = applyComposerTrigger(draft, activeTrigger, token);
    setDraft(nextText);
    setCursorPos(nextCursor);
    setSuggestDismissed(false);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleSelectSkillSuggestion = (skill: SkillInfo) => {
    if (!activeTrigger) return;
    if (skill === ORCHESTRATE) {
      setCrew(true);
      setDraft(draft.slice(0, activeTrigger.start) + draft.slice(activeTrigger.end));
      setCursorPos(activeTrigger.start);
      return;
    }
    const { nextText, nextCursor } = applyComposerTrigger(draft, activeTrigger, `/${skill.name}`);
    setDraft(nextText);
    setCursorPos(nextCursor);
    setSuggestDismissed(false);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleInsertTrigger = (char: '@' | '/') => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? draft.length;
    const { nextText, nextCursor } = insertTriggerChar(draft, start, char);
    setDraft(nextText);
    setCursorPos(nextCursor);
    setSuggestDismissed(false);
    window.requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  useEffect(() => {
    if (!permOpen) {
      setPermPos(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPermOpen(false);
        permBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [permOpen]);

  useLayoutEffect(() => {
    if (!permOpen) return;
    const updatePosition = () => {
      const el = permBtnRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(248, vw - 20);
      const right = Math.max(10, Math.min(vw - rect.right, vw - width - 10));
      const bottom = Math.max(10, vh - rect.top + 6);
      setPermPos({ right, bottom, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [permOpen]);

  const blocks = useMemo<StreamRunBlock[]>(
    () => runs.map((run) => buildRunStream(run, eventsByRun[run.id] ?? [])),
    [runs, eventsByRun],
  );

  const lastAuthorRunId = useMemo(() => {
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      if (blocks[i]?.run.kind === 'author') {
        return blocks[i]?.run.id ?? null;
      }
    }
    return null;
  }, [blocks]);

  // Work that is already part of a plan's result cannot be taken back alone.
  const undoable = useMemo(
    () => (isPlanJob ? new Set<string>() : runsToUndo(task, runs)),
    [isPlanJob, task, runs],
  );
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
    setCursorPos(0);
  }, [task.id, scrollToBottom]);

  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom('auto');
    }
  }, [scrollSignature, scrollToBottom]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(180, Math.max(46, ta.scrollHeight))}px`;
  }, [draft, textareaRef]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 80;
    nearBottomRef.current = near;
    setShowLatest(!near && el.scrollHeight > el.clientHeight + 120);
  };

  const canSend = Boolean(
    draft.trim() || queuedNote?.trim() || attachments.files.length > 0,
  );

  const submit = (now = false) => {
    const body = draft.trim();
    const note = queuedNote?.trim() ?? '';
    if (!canSend) return;

    const typed = takeOrchestrate(body);
    if (onStartPlan && (crew || typed.isCrew)) {
      const goal = [note, typed.text].filter(Boolean).join('\n\n');
      if (!goal) return;
      void onStartPlan(goal, attachments.files).then((started) => {
        if (!started) return;
        clearDraft(task.id);
        if (note) onClearQueuedNote();
        setCrewFor(null);
      });
      return;
    }

    const combined = [note, body].filter(Boolean).join('\n\n') || 'Look at the attached files.';
    clearDraft(task.id);
    if (note) onClearQueuedNote();
    nearBottomRef.current = true;
    if (isRunning) onQueueMessage(combined, selectedProvider, attachments.files, now);
    else onSendMessage(combined, selectedProvider, attachments.files);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);

    textareaRef.current?.focus();
    if (e.dataTransfer.files.length > 0) {
      void attachments.addFiles(Array.from(e.dataTransfer.files));
      return;
    }
    const token = e.dataTransfer.getData('text/plain').trim();
    if (!token) return;
    setDraft((prev) =>
      prev ? `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token} ` : `${token} `,
    );
  };

  const hasChanges = task.changedFilesCount > 0 || task.diffAdded > 0 || task.diffRemoved > 0;
  const issueCount = latestVerification?.issues.length ?? 0;
  const showDockedSummary =
    task.kind === 'workspace' && !rightPanelOpen && !inReviewSplit && (hasChanges || issueCount > 0);

  return (
    <section
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden [anchor-name:--conversation]"
      style={{ backgroundColor: 'var(--main-bg)' }}
    >
      {/* Scrollable conversation */}
      <div ref={scrollRef} onScroll={handleScroll} className="relative flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges]">
        <div
          className={`mx-auto w-[calc(100%-32px)] max-w-[760px] pt-6 pb-5 ${
            blocks.length === 0 ? 'flex min-h-full flex-col items-center justify-center' : ''
          }`}
        >
          {blocks.length === 0 ? (
            <div className="flex max-w-[440px] flex-col items-center text-center">
              {task.kind === 'workspace' && task.branchName ? (
                <>
                  <div
                    className="no-ligatures inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[12px]"
                    style={{
                      backgroundColor: 'var(--pn)',
                      borderColor: 'var(--ln)',
                      color: 'var(--mu)',
                    }}
                  >
                    <GitBranch size={12} strokeWidth={1.7} />
                    <span>{task.branchName}</span>
                  </div>
                  <p className="mt-3 text-[15px] font-medium" style={{ color: 'var(--ink)' }}>
                    {isPlanResult ? 'The combined work of the plan' : 'Start working on this task'}
                  </p>
                  <p className="mt-1 text-[13px]" style={{ color: 'var(--fa)' }}>
                    {isPlanResult
                      ? 'Look at the changes, or write what should be different.'
                      : `Describe what to change, investigate, or test with ${PROVIDER_SHORT_LABELS[selectedProvider]}.`}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    {(isPlanResult ? [] : ['Inspect codebase', 'Fix a bug', 'Add tests']).map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setDraft(`${label}: `);
                          setCursorPos(label.length + 2);
                          textareaRef.current?.focus();
                        }}
                        className="kumpanya-press rounded-full border px-3 py-1 text-[12px] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
                        style={{
                          backgroundColor: 'var(--pn)',
                          borderColor: 'var(--ln)',
                          color: 'var(--mu)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              ) : task.kind === 'bot' ? (
                <div className="flex flex-col items-center gap-2.5">
                  {activeBot && (
                    <BotAvatar avatar={activeBot.avatar} size={56} mood={activeBotMood ?? 'open'} />
                  )}
                  <div className="text-[15px] font-medium" style={{ color: 'var(--ink)' }}>
                    {activeBot ? activeBot.name : 'Start a conversation'}
                  </div>
                  {activeBot?.role && (
                    <div className="-mt-1.5 text-[13px]" style={{ color: 'var(--mu)' }}>
                      {activeBot.role}
                    </div>
                  )}
                  <p className="mt-0.5 text-[13px]" style={{ color: 'var(--fa)' }}>
                    Send a message to begin.
                  </p>
                </div>
              ) : (
                <>
                  <div
                    className="grid h-10 w-10 place-items-center rounded-[12px] border"
                    style={{
                      backgroundColor: 'var(--pn)',
                      borderColor: 'var(--ln)',
                    }}
                  >
                    <ProviderIcon provider={selectedProvider} size={20} decorative />
                  </div>
                  <p className="mt-3 text-[15px] font-medium" style={{ color: 'var(--ink)' }}>
                    Ask anything with {PROVIDER_SHORT_LABELS[selectedProvider]}
                  </p>
                  <p className="mt-1 text-[13px]" style={{ color: 'var(--fa)' }}>
                    Use @ to mention a bot or a file, or / to run an action.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    {['Explain a concept', 'Review a snippet', 'Brainstorm ideas'].map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setDraft(`${label}: `);
                          setCursorPos(label.length + 2);
                          textareaRef.current?.focus();
                        }}
                        className="kumpanya-press rounded-full border px-3 py-1 text-[12px] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
                        style={{
                          backgroundColor: 'var(--pn)',
                          borderColor: 'var(--ln)',
                          color: 'var(--mu)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            blocks.map((block) => (
              <RunBlockView
                key={block.run.id}
                block={block}
                task={task}
                activeBot={activeBot}
                activeBotMood={activeBotMood}
                bots={speakers}
                skills={skills}
                isLastAuthorRun={block.run.id === lastAuthorRunId}
                latestVerification={latestVerification}
                inReviewSplit={inReviewSplit}
                onOpenDiff={onOpenDiff}
                onSendIssueToAuthor={onSendIssueToAuthor}
                onSendAllIssuesToAuthor={onSendAllIssuesToAuthor}
                onRetryAutoMode={onRetryAutoMode}
                onUseVersion={onUseVersion}
                onUndo={undoable.has(block.run.id) ? () => onUndoRun(block.run.id) : undefined}
              />
            ))
          )}
          {task.undo && !isRunning && (
            <div
              className="mt-4 flex items-center gap-2 rounded-[8px] border py-1.5 pr-1.5 pl-4 text-[13px]"
              style={{ borderColor: 'var(--ln)', backgroundColor: 'var(--bg)', color: 'var(--mu)' }}
            >
              <span className="min-w-0 flex-1 truncate" title={task.undo.files.join('\n')}>
                {task.undo.files.length === 0
                  ? 'Taken back, no file had to change'
                  : `Taken back with the changes in ${task.undo.files.length} ${task.undo.files.length === 1 ? 'file' : 'files'}`}
              </span>
              <Button size="sm" onClick={onRedo}>
                <Redo2 size={14} strokeWidth={1.7} />
                <span>Put back</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Latest jump pill */}
      {showLatest && (
        <div className="relative z-10 h-0 shrink-0">
        <div className="absolute right-6 bottom-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => scrollToBottom('smooth')}
            className="rounded-full"
          >
            <ArrowDown size={12} strokeWidth={1.7} />
            <span>Latest</span>
          </Button>
        </div>
        </div>
      )}

      {onWriteTests && (
        <div
          role="note"
          className="kumpanya-glass mx-auto mb-2 flex w-[calc(100%-48px)] max-w-[760px] shrink-0 items-center gap-2.5 rounded-[8px] py-1 pr-1 pl-3 text-[13px]"
          style={{ color: 'var(--mu)' }}
        >
          <ListChecks size={14} strokeWidth={1.7} className="shrink-0" />
          <span className="min-w-0 flex-1">This project has no tests. A bot can write the first ones here.</span>
          <Button size="sm" className="shrink-0" title={FIRST_TESTS_PROMPT} onClick={onWriteTests}>
            Write tests
          </Button>
          <IconButton
            size="sm"
            title="Not for this project"
            aria-label="Do not offer tests for this project"
            onClick={onDismissTests}
          >
            <X size={14} strokeWidth={1.7} />
          </IconButton>
        </div>
      )}

      <QuotaHintRow
        provider={selectedProvider}
        model={selectedModel}
        usage={usage}
        clis={clis}
        hasHistory={runs.length > 0}
        onSwitch={(next) => onProviderModelChange(next, null)}
        className="mx-auto mb-2 w-[calc(100%-48px)] max-w-[760px] shrink-0"
      />

      {error && (
        <ErrorStrip
          message={error}
          onClose={onCloseError}
          className="mx-auto w-[calc(100%-72px)] max-w-[736px] [anchor-name:--composer]"
        />
      )}

      {/* Docked summary strip when right inspector is collapsed */}
      {showDockedSummary && (
        <div
          className={`mx-auto flex w-[calc(100%-48px)] max-w-[760px] shrink-0 items-center gap-2 rounded-t-[12px] border border-b-0 px-4 py-1.5 text-[13px] ${
            error ? '' : '[anchor-name:--composer]'
          }`}
          style={{
            backgroundColor: 'var(--pn)',
            borderColor: 'var(--l2)',
          }}
        >
          <span style={{ color: 'var(--ink)' }}>
            {task.changedFilesCount} {task.changedFilesCount === 1 ? 'file' : 'files'}
          </span>
          {(task.diffAdded > 0 || task.diffRemoved > 0) && (
            <span className="tabular-nums font-mono text-[12px]">
              <span style={{ color: 'var(--gr)' }}>+{task.diffAdded}</span>
              {task.diffRemoved > 0 && (
                <span className="ml-1" style={{ color: 'var(--rd)' }}>
                  {'\u2212'}
                  {task.diffRemoved}
                </span>
              )}
            </span>
          )}
          {issueCount > 0 && (
            <span className="ml-1.5 inline-flex items-center gap-1" style={{ color: 'var(--am)' }}>
              <AlertTriangle size={14} strokeWidth={1.7} />
              <span>
                {issueCount} {issueCount === 1 ? 'issue' : 'issues'}
              </span>
            </span>
          )}
          <span className="flex-1" />
          {onQuickVerify && (
            <Button
              variant="secondary"
              size="sm"
              disabled={isRunning || verifyRunning}
              onClick={onQuickVerify}
            >
              AI review
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => onOpenDiff()}>
            View changes
          </Button>
        </div>
      )}

      {/* Composer */}
      <div className={`shrink-0 pb-4 ${error || showDockedSummary ? '' : '[anchor-name:--composer]'}`}>
        <div
          ref={composerCardRef}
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
          className={`kumpanya-composer mx-auto w-[calc(100%-48px)] max-w-[760px] border ${
            showDockedSummary ? 'rounded-b-[12px]' : 'rounded-[12px]'
          }`}
          style={{
            backgroundColor: 'var(--in)',
            borderColor: dragging ? 'var(--ac)' : 'var(--l2)',
            boxShadow: 'inset 0 1px 0 var(--surface-highlight)',
          }}
        >
          {crew && task.changedFilesCount > 0 && (
            <p className="border-b px-4 py-2 text-[12px]" style={{ borderColor: 'var(--ln)', color: 'var(--mu)' }}>
              The crew starts from {task.baseBranch ?? 'the main branch'}. Commit the open changes of this task first if it should build on them.
            </p>
          )}

          <QueuedMessages rows={queue} isRunning={isRunning} {...queueHandlers} />

          <ActiveContextChips bots={activeMentions.bots} skills={activeMentions.skills} />

          {queuedNote && (
            <div
              className="flex items-start gap-2.5 border-b px-4 py-2"
              style={{
                borderColor: 'var(--ln)',
                backgroundColor: 'var(--pn)',
                borderTopLeftRadius: showDockedSummary ? 0 : '10px',
                borderTopRightRadius: showDockedSummary ? 0 : '10px',
              }}
            >
              <div
                className="min-w-0 flex-1 border-l-2 pl-2.5 text-[12px] leading-[1.45]"
                style={{ borderColor: 'var(--ac)', color: 'var(--mu)' }}
              >
                <div className="mb-0.5 text-[11px] font-[550]" style={{ color: 'var(--ac-fg)' }}>
                  Goes with your next message
                </div>
                <div className="line-clamp-3 whitespace-pre-wrap">{queuedNote}</div>
              </div>
              <IconButton
                size="sm"
                onClick={onClearQueuedNote}
                title="Remove note"
                aria-label="Remove note"
              >
                <X size={14} strokeWidth={1.7} />
              </IconButton>
            </div>
          )}

          <AttachmentChips
            files={attachments.files}
            onRemove={attachments.remove}
            className="px-4 pt-3"
          />

          <textarea
            ref={textareaRef}
            onPaste={attachments.onPaste}
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCursorPos(e.target.selectionStart ?? e.target.value.length);
            }}
            onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? draft.length)}
            onSelect={(e) => setCursorPos(e.currentTarget.selectionStart ?? draft.length)}
            onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? draft.length)}
            onKeyDown={(e) => {
              if (activeTrigger) {
                const count =
                  activeTrigger.kind === 'bot'
                    ? filteredBots.length + filteredFiles.length
                    : filteredSkills.length;
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setSuggestDismissed(true);
                  return;
                }
                if (count > 0 && e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSuggestIdx((prev) => (prev + 1) % count);
                  return;
                }
                if (count > 0 && e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSuggestIdx((prev) => (prev - 1 + count) % count);
                  return;
                }
                if (count > 0 && (e.key === 'Enter' || e.key === 'Tab')) {
                  e.preventDefault();
                  if (activeTrigger.kind === 'bot') {
                    const at = Math.min(suggestIdx, count - 1);
                    const bot = filteredBots[at];
                    const file = filteredFiles[at - filteredBots.length];
                    if (bot) handleSelectMention(`@${getBotMentionToken(bot)}`);
                    else if (file) handleSelectMention(getFileMentionToken(file));
                  } else {
                    const target = filteredSkills[Math.min(suggestIdx, count - 1)];
                    if (target) handleSelectSkillSuggestion(target);
                  }
                  return;
                }
              }
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                submit(e.shiftKey);
              }
            }}
            placeholder={
              crew
                ? 'What should the crew get done? The planner reads this conversation too.'
                : queuedNote
                ? 'Add instructions, or send the note…'
                : 'Write a message… (@ for bots and files, / for actions)'
            }
            aria-label="Message"
            className="block w-full resize-none bg-transparent px-4 pt-3 pb-1.5 text-[15px] leading-[1.5] outline-none placeholder:truncate placeholder:text-[var(--fa)]"
            style={{ color: 'var(--ink)', minHeight: '46px', maxHeight: '180px' }}
          />

          {activeTrigger && (
            <ComposerSuggestPopover
              kind={activeTrigger.kind}
              bots={filteredBots}
              files={filteredFiles}
              skills={filteredSkills}
              activeIndex={suggestIdx}
              anchorRef={composerCardRef}
              onHoverIndex={setSuggestIdx}
              onSelectBot={(bot) => handleSelectMention(`@${getBotMentionToken(bot)}`)}
              onSelectFile={(file) => handleSelectMention(getFileMentionToken(file))}
              onSelectSkill={handleSelectSkillSuggestion}
              onClose={() => setSuggestDismissed(true)}
            />
          )}

          <div className="@container px-2.5 pb-2" data-composer-toolbar="">
            <div className="flex flex-wrap items-center gap-1">
            {/* This side gives way in a narrow window, and then the buttons get a row of their own. */}
            <div className="flex min-w-[196px] flex-1 items-center gap-1 overflow-hidden">
            <ComposerAddMenu
              onFiles={(files) => void attachments.addFiles(files)}
              onInsertTrigger={handleInsertTrigger}
            />

            <span
              aria-hidden="true"
              className="mx-0.5 h-3.5 w-px shrink-0"
              style={{ backgroundColor: 'var(--ln)' }}
            />

            {onStartPlan && <CrewToggle compact on={crew} onChange={setCrew} />}

            <div className="min-w-[52px] shrink overflow-hidden">
              <ModelSelector
                provider={selectedProvider}
                value={selectedModel}
                clis={clis}
                onChange={onProviderModelChange}
                onRefreshModels={onRefreshClis}
                placement="up"
              />
            </div>

            {!crew && (
              <div className="shrink-0">
                <EffortSelector
                  provider={selectedProvider}
                  model={selectedModel}
                  clis={clis}
                  value={selectedEffort}
                  onChange={onEffortChange}
                  placement="up"
                />
              </div>
            )}

            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">

            {/* Permission picker. The jobs of a plan have their own. */}
            {!crew && (
              <button
                ref={permBtnRef}
                type="button"
                aria-haspopup="listbox"
                aria-label={`Permission mode: ${PERMISSION_MODE_LABELS[selectedPermission]}`}
                aria-expanded={permOpen}
                onClick={() => setPermOpen((v) => !v)}
                title={PERMISSION_MODE_DESCRIPTIONS[selectedPermission]}
                className="kumpanya-btn kumpanya-btn-ghost h-[28px] shrink-0 whitespace-nowrap px-2 text-[13px] font-normal"
                style={{
                  color:
                    selectedPermission === 'turbo'
                      ? 'var(--am)'
                      : selectedPermission === 'plan'
                        ? 'var(--ac-fg)'
                        : 'var(--mu)',
                }}
              >
                <ShieldCheck size={14} strokeWidth={1.7} className="hidden @max-[360px]:block" />
                <span className="@max-[360px]:hidden">{PERMISSION_MODE_LABELS[selectedPermission]}</span>
                <ChevronDown size={14} strokeWidth={1.7} />
              </button>
            )}

            {permOpen &&
              permPos &&
              createPortal(
                <>
                  <div className="fixed inset-0 z-[70]" onClick={() => setPermOpen(false)} />
                  <div
                    role="listbox"
                    aria-label="Permission mode"
                    className="kumpanya-popover-up fixed z-[80] rounded-[12px] border p-1"
                    style={
                      {
                        right: `${permPos.right}px`,
                        bottom: `${permPos.bottom}px`,
                        width: `${permPos.width}px`,
                        backgroundColor: 'var(--in)',
                        borderColor: 'var(--l2)',
                        boxShadow: 'var(--shadow-popover)',
                      } as React.CSSProperties
                    }
                  >
                    {PERMISSION_MODE_ORDER.map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        role="option"
                        aria-selected={mode === selectedPermission}
                        onClick={() => {
                          onPermissionChange(mode);
                          setPermOpen(false);
                          permBtnRef.current?.focus();
                        }}
                        className="w-full rounded-[8px] px-2.5 py-1.5 text-left hover:bg-[var(--hv)]"
                      >
                        <div
                          className="text-[13px] font-medium"
                          style={{
                            color: mode === selectedPermission ? 'var(--ac-fg)' : 'var(--ink)',
                          }}
                        >
                          {PERMISSION_MODE_LABELS[mode]}
                        </div>
                        <div className="text-[12px]" style={{ color: 'var(--mu)' }}>
                          {PERMISSION_MODE_DESCRIPTIONS[mode]}
                        </div>
                      </button>
                    ))}
                  </div>
                </>,
                document.body,
              )}

            {isRunning && canSend && !crew && (
              <Button
                size="sm"
                onClick={() => submit(true)}
                aria-label="Send now"
                title={`${SEND_NOW_HINT} (Ctrl+Shift+Enter)`}
                className="ml-1 shrink-0"
              >
                <Zap size={12} strokeWidth={1.7} />
                <span className="@max-[440px]:hidden">Send now</span>
              </Button>
            )}
            {isRunning && (
              <Button
                variant="danger"
                onClick={onStopRun}
                aria-label="Stop"
                title="Stop run"
                className="kumpanya-btn-square ml-1"
              >
                <Square size={12} fill="currentColor" strokeWidth={0} />
              </Button>
            )}
            {(!isRunning || canSend) && (
              <Button
                variant="primary"
                disabled={!canSend}
                onClick={() => submit()}
                aria-label={isRunning ? 'Queue' : 'Send'}
                title={
                  isRunning ? 'Send when the current work is done (Ctrl+Enter)' : 'Send (Ctrl+Enter)'
                }
                className="kumpanya-btn-square ml-1"
              >
                <ArrowUp size={16} strokeWidth={2} />
              </Button>
            )}
            </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
