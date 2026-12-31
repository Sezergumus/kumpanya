import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  CornerDownLeft,
  MessageSquare,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type Bot,
  type CliUsageSummary,
  type CommitSummary,
  type DetectedCli,
  type EffortLevel,
  type Issue,
  type PermissionMode,
  type Project,
  type ProviderId,
  type RunCommand,
  type SkillInfo,
  type Task,
} from '@kumpanya/protocol';
import { useFileLinks } from '../lib/fileLinks';
import {
  applyComposerTrigger,
  detectComposerTrigger,
  filterBotsForQuery,
  filterFilesForQuery,
  filterSkillsForQuery,
  findActiveMentions,
  insertTriggerChar,
  getBotMentionToken,
  getFileMentionToken,
  type ComposerTrigger,
} from '../lib/mentions';
import { AttachmentChips, useAttachments, type SavePastedFile } from './Attachments';
import { BrandMark } from './BrandMark';
import { Button } from './Button';
import { ComposerAddMenu } from './ComposerAddMenu';
import { Select } from './Select';
import { QuotaHintRow } from './QuotaHintRow';
import { IssuePicker } from './IssuePicker';
import { ActiveContextChips, ComposerSuggestPopover } from './ComposerSuggestPopover';
import { useDraft } from '../lib/drafts';
import { formatShortcut } from '../lib/shortcuts';
import { getNeedsYouReason, getTaskBucket } from '../lib/taskGrouping';
import { formatCompactAge } from '../lib/time';
import type { KumpanyaPlatform } from '../env';

import { ModelMenu } from './ModelMenu';
import { PermissionMenu } from './PermissionMenu';
import { ProviderIcon } from './ProviderIcon';
import {
  filterCommands,
  modeOf,
  takeCommand,
  toRunCommand,
  type ActionName,
  type AppCommand,
  type ComposerMode,
} from '../lib/commands';
import { ModeChip } from './ModeChip';
import { getWorktreeHint } from '../lib/worktreeHint';
import { ErrorStrip, type Notify } from './Messages';

interface NoProjectEmptyStateProps {
  clis: DetectedCli[];
  canPickDirectory: boolean;
  onPickDirectory: () => void;
  onOpenPath: (path: string) => void;
  onStartChat: () => void;
  loading?: boolean;
  error?: string | null;
}

export function NoProjectEmptyState({
  clis,
  canPickDirectory,
  onPickDirectory,
  onOpenPath,
  onStartChat,
  loading,
  error,
}: NoProjectEmptyStateProps) {
  const [showPathInput, setShowPathInput] = useState(!canPickDirectory);
  const [manualPath, setManualPath] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualPath.trim();
    if (trimmed) {
      onOpenPath(trimmed);
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center px-6">
      <div className="kumpanya-glass kumpanya-glass-card w-full max-w-[420px]">
        <div className="mb-5">
          <BrandMark size={32} withWordmark />
        </div>
        <h1
          className="text-[22px] font-semibold tracking-[-0.025em] leading-[1.25]"
          style={{ color: 'var(--text-primary)' }}
        >
          Open a Git repository to begin
        </h1>
        <p className="mt-2 text-[14px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
          Run local coding CLIs in isolated worktrees and let them review each other.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <Button
            variant="primary"
            disabled={loading}
            onClick={() => {
              if (canPickDirectory) {
                onPickDirectory();
              } else {
                setShowPathInput(true);
              }
            }}
          >
            <FolderOpen size={16} strokeWidth={1.7} />
            <span>Open repository…</span>
          </Button>

          <Button variant="secondary" onClick={onStartChat}>
            <MessageSquare size={14} strokeWidth={1.7} />
            <span>Start a chat</span>
          </Button>
        </div>

        {!canPickDirectory && showPathInput && (
          <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
            <input
              type="text"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="C:\path\to\repository"
              className="no-ligatures h-8 flex-1 rounded-[8px] border px-3 font-mono text-[12px] outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={!manualPath.trim() || loading}
            >
              <span>Open</span>
              <ArrowRight size={14} strokeWidth={1.7} />
            </Button>
          </form>
        )}

        {error && (
          <p className="mt-3 text-[12px]" style={{ color: 'var(--status-error)' }}>
            {error}
          </p>
        )}

        <div
          className="mt-8 border-t pt-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Detected local CLIs
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px]">
            {PROVIDER_ORDER.map((id) => {
              const cli = clis.find((c) => c.id === id);
              const installed = Boolean(cli?.installed);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1.5"
                  style={{ color: installed ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                >
                  <span
                    className="inline-block h-[6px] w-[6px] rounded-full"
                    style={{
                      backgroundColor: installed ? 'var(--status-verified)' : 'transparent',
                      border: installed ? 'none' : '1px solid var(--status-idle)',
                    }}
                  />
                  <span>{PROVIDER_SHORT_LABELS[id]}</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface NewTaskEmptyStateProps {
  projectId: string;
  projects: readonly Project[];
  onProjectChange: (projectId: string) => void;
  platform: KumpanyaPlatform;
  baseBranch: string;
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
  permissionMode: PermissionMode;
  useWorktree: boolean;
  clis: DetectedCli[];
  bots: Bot[];
  skills: SkillInfo[];
  onRefreshClis?: () => void;
  onProviderModelChange: (provider: ProviderId, model: string | null) => void;
  onEffortChange: (effort: EffortLevel | null) => void;
  onPermissionChange: (mode: PermissionMode) => void;
  onWorktreeChange: (v: boolean) => void;
  onStartTask: (prompt: string, files: readonly string[], command?: RunCommand) => void;
  commands: readonly AppCommand[];
  onAction: (name: ActionName, text: string) => void;
  /** How the first message is sent. With `orchestrate` it is a plan for several bots. */
  mode: ComposerMode | null;
  onModeChange: (mode: ComposerMode | null) => void;
  canUseCrew: boolean;
  onStartPlan: (goal: string, files: readonly string[]) => void;
  /** Unfinished tasks of this project, the most urgent first. */
  openTasks: readonly Task[];
  tasks: readonly Task[];
  commits: readonly CommitSummary[];
  onSelectTask: (taskId: string) => void;
  onSelectCommit: (hash: string) => void;
  onSavePastedFile: SavePastedFile;
  onNotify: Notify;
  usage: readonly CliUsageSummary[];
  onLoadIssues: () => Promise<Issue[]>;
  /** Gives the issue as the first message of a task. */
  onReadIssue: (number: number) => Promise<string>;
  error?: string | null;
  onCloseError: () => void;
  busy?: boolean;
}

const RECENT_ROWS = 3;

const MODE_PLACEHOLDERS: Partial<Record<ComposerMode['name'], string>> = {
  orchestrate: 'What should the crew get done? The planner picks a bot, CLI and model for each part.',
  plan: 'What should the plan be about? Nothing is changed yet.',
  goal: 'What should be true at the end? For example: all tests pass.',
  versions: 'Which page or picture should there be several versions of?',
};

function RecentRow({
  icon,
  label,
  detail,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[32px] w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] transition-colors hover:bg-[var(--hv)]"
    >
      <span className="shrink-0" style={{ color: 'var(--fa)' }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--ink)' }}>
        {label}
      </span>
      <span className="shrink-0 whitespace-nowrap text-[12px]" style={{ color: 'var(--fa)' }}>
        {detail}
      </span>
    </button>
  );
}

function RecentHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-5 mb-1 px-2.5 text-[12px] font-medium" style={{ color: 'var(--mu)' }}>
      {children}
    </div>
  );
}

export function NewTaskEmptyState({
  projectId,
  projects,
  onProjectChange,
  platform,
  baseBranch,
  provider,
  model,
  effort,
  permissionMode,
  useWorktree,
  clis,
  bots,
  skills,
  onRefreshClis,
  onProviderModelChange,
  onEffortChange,
  onPermissionChange,
  onWorktreeChange,
  onStartTask,
  commands,
  onAction,
  mode: wantedMode,
  onModeChange: setMode,
  canUseCrew,
  onStartPlan,
  openTasks,
  tasks,
  commits,
  onSelectTask,
  onSelectCommit,
  onSavePastedFile,
  onNotify,
  usage,
  onLoadIssues,
  onReadIssue,
  error,
  onCloseError,
  busy,
}: NewTaskEmptyStateProps) {
  const [prompt, setPrompt] = useDraft(`new:${projectId}`);
  const mode = wantedMode?.name === 'orchestrate' && !canUseCrew ? null : wantedMode;
  const crew = mode?.name === 'orchestrate';
  const setCrew = (on: boolean) => setMode(on ? { name: 'orchestrate' } : null);
  const attachments = useAttachments(`new:${projectId}`, onSavePastedFile, onNotify);
  const [cursorPos, setCursorPos] = useState(0);
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const [pickingIssue, setPickingIssue] = useState(false);
  const composerCardRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const detectedTrigger: ComposerTrigger | null = useMemo(
    () => detectComposerTrigger(prompt, cursorPos),
    [prompt, cursorPos],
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

  const filteredSkills = useMemo(
    () => (activeTrigger?.kind === 'skill' ? filterSkillsForQuery(skills, activeTrigger.query) : []),
    [activeTrigger, skills],
  );
  const filteredCommands =
    activeTrigger?.kind === 'skill' ? filterCommands(commands, activeTrigger.query) : [];
  /** A skill with the name of a command stays a skill when it was picked from the list. */
  const pickedSkill = useRef<string | null>(null);
  const readTyped = (text: string) => {
    const typed = takeCommand(text, commands);
    return typed?.command.name === pickedSkill.current ? null : typed;
  };

  const activeMentions = useMemo(
    () => findActiveMentions(prompt, bots, skills),
    [prompt, bots, skills],
  );

  useEffect(() => {
    setSuggestIdx(0);
    setSuggestDismissed(false);
  }, [detectedTrigger?.kind, detectedTrigger?.start, detectedTrigger?.query]);

  const handleInsertTrigger = (char: '@' | '/') => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? prompt.length;
    const { nextText, nextCursor } = insertTriggerChar(prompt, start, char);
    setPrompt(nextText);
    setCursorPos(nextCursor);
    setSuggestDismissed(false);
    window.requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleSelectMention = (token: string) => {
    if (!activeTrigger) return;
    const { nextText, nextCursor } = applyComposerTrigger(prompt, activeTrigger, token);
    setPrompt(nextText);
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

  const handleSelectCommand = (command: AppCommand) => {
    if (!activeTrigger) return;
    setSuggestIdx(0);
    const rest = prompt.slice(0, activeTrigger.start) + prompt.slice(activeTrigger.end);
    setPrompt(rest);
    setCursorPos(activeTrigger.start);
    const next = modeOf(command.name);
    if (next) setMode(next);
    else onAction(command.name as ActionName, '');
  };

  const handleSelectSkillSuggestion = (skill: SkillInfo) => {
    if (!activeTrigger) return;
    setSuggestIdx(0);
    pickedSkill.current = skill.name.toLowerCase();
    const { nextText, nextCursor } = applyComposerTrigger(prompt, activeTrigger, `/${skill.name}`);
    setPrompt(nextText);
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

  const worktreeHint = useWorktree || crew ? null : getWorktreeHint(prompt, projectId, tasks);

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    const typed = readTyped(trimmed);
    if (typed?.command.blocked) return onNotify(typed.command.blocked, 'info');
    const next = typed ? modeOf(typed.command.name, typed.count) : mode;
    const text = typed ? typed.text.trim() : trimmed;
    if (typed && (!next || !text)) {
      setPrompt(text);
      if (next) setMode(next);
      else onAction(typed.command.name as ActionName, text);
      return;
    }
    if (next?.name === 'orchestrate') return onStartPlan(text, attachments.files);
    const command = toRunCommand(next);
    if (command && command.name !== 'plan' && permissionMode === 'plan') {
      return onNotify('With the permission Plan the bot cannot write files. Choose Auto first.', 'info');
    }
    onStartTask(text, attachments.files, command);
  };

  return (
    <div className="kumpanya-start flex h-full w-full flex-col items-center justify-center px-6 pb-10">
      <div className="w-full max-w-[760px]">
        <div className="kumpanya-glass mb-2 flex w-fit items-center gap-2 px-2.5 py-1 text-[15px] font-medium" style={{ color: 'var(--ink)' }}>
          <span>{crew ? 'New plan in' : 'New task in'}</span>
          <Select
            ariaLabel="Project"
            value={projectId}
            onChange={onProjectChange}
            minMenuWidth={200}
            options={projects.map((project) => ({ value: project.id, label: project.name }))}
          />
        </div>
        {error && <ErrorStrip message={error} onClose={onCloseError} className="mx-3" />}
        <div
          ref={composerCardRef}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if (e.dataTransfer.files.length === 0) return;
            e.preventDefault();
            void attachments.addFiles(Array.from(e.dataTransfer.files));
          }}
          data-part="start"
          className="overflow-hidden rounded-[12px] border"
          style={{
            backgroundColor: 'var(--in)',
            borderColor: 'var(--l2)',
            boxShadow: 'var(--shadow-composer)',
          }}
        >
          <ActiveContextChips bots={activeMentions.bots} skills={activeMentions.skills} />

          <AttachmentChips
            files={attachments.files}
            onRemove={attachments.remove}
            className="px-4 pt-3"
          />

          <textarea
            ref={textareaRef}
            onPaste={attachments.onPaste}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              setCursorPos(e.target.selectionStart ?? e.target.value.length);
            }}
            onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? prompt.length)}
            onSelect={(e) => setCursorPos(e.currentTarget.selectionStart ?? prompt.length)}
            onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? prompt.length)}
            onKeyDown={(e) => {
              if (activeTrigger) {
                const count =
                  activeTrigger.kind === 'bot'
                    ? filteredBots.length + filteredFiles.length
                    : filteredCommands.length + filteredSkills.length;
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
                    const at = Math.min(suggestIdx, count - 1);
                    const command = filteredCommands[at];
                    const skill = filteredSkills[at - filteredCommands.length];
                    if (command) handleSelectCommand(command);
                    else if (skill) handleSelectSkillSuggestion(skill);
                  }
                  return;
                }
              }
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
            rows={4}
            autoFocus
            placeholder={(mode && MODE_PLACEHOLDERS[mode.name]) ?? `Describe a task for ${PROVIDER_LABELS[provider]}… (@ for bots and files, / for actions)`}
            className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[14px] leading-[1.55] outline-none placeholder:text-[var(--fa)]"
            style={{ color: 'var(--ink)' }}
          />

          {activeTrigger && (
            <ComposerSuggestPopover
              kind={activeTrigger.kind}
              bots={filteredBots}
              files={filteredFiles}
              commands={filteredCommands}
              skills={filteredSkills}
              activeIndex={suggestIdx}
              anchorRef={composerCardRef}
              onHoverIndex={setSuggestIdx}
              onSelectBot={(bot) => handleSelectMention(`@${getBotMentionToken(bot)}`)}
              onSelectFile={(file) => handleSelectMention(getFileMentionToken(file))}
              onSelectCommand={handleSelectCommand}
              onSelectSkill={handleSelectSkillSuggestion}
              onClose={() => setSuggestDismissed(true)}
            />
          )}

          <div
            data-new-task-toolbar=""
            className="@container px-2.5 pb-2"
          >
            <div className="flex items-center gap-1">
              <ComposerAddMenu
                onFiles={(files) => void attachments.addFiles(files)}
                onInsertTrigger={handleInsertTrigger}
                onPickIssue={() => setPickingIssue(true)}
                crew={crew}
                onCrewChange={canUseCrew ? setCrew : undefined}
              />
              {mode && <ModeChip mode={mode} onChange={setMode} />}
              {!crew && (
              <button
                type="button"
                onClick={() => onWorktreeChange(!useWorktree)}
                title={
                  useWorktree
                    ? `Works in its own folder and branch, made from ${baseBranch}. Click to work in the project itself.`
                    : `Works in the project itself, on ${baseBranch}. Click for a folder and branch of its own.`
                }
                className="kumpanya-press inline-flex h-7 min-w-7 items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium whitespace-nowrap hover:bg-[var(--hv)]"
                style={{ color: useWorktree ? 'var(--ac-fg)' : 'var(--mu)' }}
              >
                <GitBranch size={14} strokeWidth={1.7} className="shrink-0" />
                <span className="max-w-[160px] truncate @max-[600px]:hidden">{useWorktree ? 'Own branch' : `On ${baseBranch}`}</span>
              </button>
              )}
              <div className="ml-auto flex min-w-0 items-center gap-1">
              <ModelMenu
                provider={provider}
                model={model}
                effort={effort}
                clis={clis}
                prefix={crew ? 'Planner' : undefined}
                onChange={onProviderModelChange}
                onEffortChange={crew ? undefined : onEffortChange}
                onRefresh={onRefreshClis}
              />
              {!crew && mode?.name !== 'plan' && <PermissionMenu value={permissionMode} onChange={onPermissionChange} />}
            <Button
              variant="primary"
              size="sm"
              disabled={!prompt.trim() || busy}
              title={`Start (${formatShortcut(platform, 'Mod+Enter')})`}
              onClick={submit}
              className="ml-1 shrink-0"
            >
              <span>{crew ? 'Make a plan' : 'Start'}</span>
              <CornerDownLeft size={12} strokeWidth={1.7} />
            </Button>
              </div>
            </div>
          </div>
        </div>

        {pickingIssue && (
          <IssuePicker
            onLoad={onLoadIssues}
            onPick={async (issue) => {
              const message = await onReadIssue(issue.number);
              setPrompt(prompt.trim() ? `${message}\n\n${prompt.trim()}` : message);
              // A pull request needs a branch of its own.
              onWorktreeChange(true);
              setPickingIssue(false);
              window.requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            onClose={() => setPickingIssue(false)}
          />
        )}

        <QuotaHintRow
          provider={provider}
          model={model}
          usage={usage}
          clis={clis}
          hasHistory={false}
          onSwitch={(next) => onProviderModelChange(next, null)}
          className="mt-2"
        />

        {worktreeHint && (
          <div
            role="note"
            className="kumpanya-glass mt-2 flex items-center gap-3 rounded-[8px] py-1 pr-1 pl-4 text-[13px]"
            style={{ color: 'var(--mu)' }}
          >
            <span className="min-w-0 flex-1">{worktreeHint}</span>
            <Button size="sm" className="shrink-0" onClick={() => onWorktreeChange(true)}>
              <GitBranch size={12} strokeWidth={1.7} />
              <span>Use a worktree</span>
            </Button>
          </div>
        )}

        {(openTasks.length > 0 || commits.length > 0) && (
          <div className="kumpanya-glass kumpanya-glass-list">
            {openTasks.length > 0 && (
              <>
                <RecentHeading>Unfinished work</RecentHeading>
                {openTasks.slice(0, RECENT_ROWS).map((task) => (
                  <RecentRow
                    key={task.id}
                    icon={<ProviderIcon provider={task.provider} size={14} decorative />}
                    label={task.title}
                    detail={
                      getTaskBucket(task) === 'needs_you'
                        ? getNeedsYouReason(task).label
                        : getTaskBucket(task) === 'ready'
                          ? 'Ready to review'
                          : 'Answered'
                    }
                    onClick={() => onSelectTask(task.id)}
                  />
                ))}
              </>
            )}

            {commits.length > 0 && (
              <>
                <RecentHeading>Recent commits</RecentHeading>
                {commits.slice(0, RECENT_ROWS).map((commit) => (
                  <RecentRow
                    key={commit.hash}
                    icon={<GitCommitHorizontal size={14} strokeWidth={1.7} />}
                    label={commit.subject}
                    detail={formatCompactAge(commit.date)}
                    onClick={() => onSelectCommit(commit.hash)}
                  />
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyDiffState({
  branchName,
  baseBranch,
  ahead,
  onReturnToStream,
}: {
  branchName: string;
  baseBranch: string;
  ahead: number;
  onReturnToStream: () => void;
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
      <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
        {ahead > 0
          ? `${ahead} ${ahead === 1 ? 'commit' : 'commits'} not in ${baseBranch} yet on `
          : 'No file changes yet in '}
        <span className="no-ligatures font-mono text-[13px]" style={{ color: 'var(--text-primary)' }}>
          {branchName}
        </span>
      </p>
      <Button variant="secondary" onClick={onReturnToStream} className="mt-3">
        Return to Chat
      </Button>
    </div>
  );
}
