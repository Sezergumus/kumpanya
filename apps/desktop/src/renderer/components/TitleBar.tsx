import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  PanelLeft,
  Settings,
  ShieldCheck,
  Terminal,
  AlertTriangle,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type Bot,
  type DetectedCli,
  type ProviderId,
  type Task,
  type VerificationRecord,
} from '@pergel/protocol';
import { BotAvatar, type BotAvatarMood } from './BotAvatar';
import { Button } from './Button';
import { copyToClipboard } from '../lib/client';
import { isMac } from '../lib/shortcuts';
import type { PergelPlatform } from '../env';

export type MainView = 'stream' | 'diff' | 'commits' | 'orchestrate' | 'bot';

interface TitleBarProps {
  platform: PergelPlatform;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  task: Task | null;
  activeBot: Bot | null;
  hasActiveProject: boolean;
  activeView: MainView;
  onViewChange: (view: Exclude<MainView, 'bot'>) => void;
  onRenameTask: (taskId: string, title: string) => void;
  onEditBot: (bot: Bot) => void;
  botHeader?: {
    isNew: boolean;
    name: string;
    avatar: Bot['avatar'];
    mood: BotAvatarMood;
    saving: boolean;
    dirty: boolean;
    onSave: () => void;
    onCancel: () => void;
    onOpenChat?: () => void;
  };
  clis: DetectedCli[];
  latestVerification: VerificationRecord | null;
  verifyRunning: boolean;
  onRunVerify: (verifierProvider: ProviderId, includeTests: boolean) => void;
  onToggleVerifyDrawer: () => void;
  onOpenInEditor?: (path: string) => void;
  onOpenInTerminal?: (path: string) => void;
  onRevealFolder?: (path: string) => void;
  onNotify: (msg: string) => void;
}

export function TitleBar({
  platform,
  sidebarOpen,
  onToggleSidebar,
  task,
  activeBot,
  hasActiveProject,
  activeView,
  onViewChange,
  onRenameTask,
  onEditBot,
  botHeader,
  clis,
  latestVerification,
  verifyRunning,
  onRunVerify,
  onToggleVerifyDrawer,
  onOpenInEditor,
  onOpenInTerminal,
  onRevealFolder,
  onNotify,
}: TitleBarProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [includeTests, setIncludeTests] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingTitle]);

  useEffect(() => {
    if (!branchMenuOpen && !verifyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBranchMenuOpen(false);
        setVerifyOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [branchMenuOpen, verifyOpen]);

  const mac = isMac(platform);
  const win = platform === 'win32';
  const leftPad = mac && !sidebarOpen ? 'pl-[76px]' : 'pl-2.5';
  const rightPad = win ? 'pr-[140px]' : 'pr-3';

  const startRename = () => {
    if (!task) return;
    setTitleDraft(task.title);
    setEditingTitle(true);
  };

  const commitRename = () => {
    setEditingTitle(false);
    if (!task) return;
    const next = titleDraft.trim();
    if (next && next !== task.title) {
      onRenameTask(task.id, next);
    }
  };

  const orderedReviewers = task
    ? [
        ...PROVIDER_ORDER.filter((id) => id !== task.provider),
        task.provider,
      ]
    : [...PROVIDER_ORDER];

  const issueCount = latestVerification?.issues.length ?? 0;
  const verifyLabel = verifyRunning
    ? 'Verifying…'
    : latestVerification
      ? latestVerification.verdict === 'pass' && issueCount === 0
        ? `Verified · ${PROVIDER_SHORT_LABELS[latestVerification.verifierProvider]}`
        : `${issueCount} ${issueCount === 1 ? 'finding' : 'findings'} · ${PROVIDER_SHORT_LABELS[latestVerification.verifierProvider]}`
      : 'Verify with…';

  const canVerify = Boolean(task && task.status !== 'running' && !verifyRunning);

  return (
    <header
      className={`app-drag relative z-20 flex h-[40px] w-full shrink-0 items-center justify-between gap-2 border-b ${leftPad} ${rightPad}`}
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: sidebar toggle + task title + branch pill + author CLI */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          title="Toggle sidebar"
          aria-label="Toggle sidebar"
          className="app-no-drag pergel-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <PanelLeft size={15} strokeWidth={1.6} />
        </button>

        {activeView === 'bot' && botHeader ? (
          <div className="flex min-w-0 items-center gap-2">
            <BotAvatar avatar={botHeader.avatar} size={26} mood={botHeader.mood} />
            <span
              className="truncate text-[13.5px] font-[550]"
              style={{ color: 'var(--ink)' }}
            >
              {botHeader.name.trim() || (botHeader.isNew ? 'New bot' : 'Bot')}
            </span>
          </div>
        ) : activeView === 'commits' ? (
          <span
            className="rounded-[5px] px-1.5 py-0.5 text-[13px] font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            Commit reviewer
          </span>
        ) : activeView === 'orchestrate' ? (
          <span
            className="rounded-[5px] px-1.5 py-0.5 text-[13px] font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            Orchestrator
          </span>
        ) : task && (
          <>
            {editingTitle ? (
              <input
                ref={inputRef}
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                className="app-no-drag h-6 max-w-[260px] rounded-[5px] border px-2 text-[13px] font-medium outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-primary)',
                }}
              />
            ) : (
              <button
                type="button"
                onClick={startRename}
                title="Click to rename task"
                className="app-no-drag max-w-[240px] truncate rounded-[5px] px-1.5 py-0.5 text-[13px] font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                {task.title}
              </button>
            )}

            {/* Branch/worktree micro-menu (workspace tasks only) */}
            {task.kind === 'workspace' && task.branchName ? (
              <div className="app-no-drag relative shrink-0">
                <button
                  type="button"
                  onClick={() => setBranchMenuOpen((v) => !v)}
                  className="pergel-press inline-flex h-6 max-w-[280px] items-center gap-1 rounded-[5px] px-1.5 font-mono text-[12px] no-ligatures hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <GitBranch size={11.5} strokeWidth={1.6} className="shrink-0" />
                  <span className="truncate">{task.branchName}</span>
                  <ChevronDown size={11} strokeWidth={1.6} className="shrink-0" />
                </button>

              {branchMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setBranchMenuOpen(false)}
                  />
                  <div
                    className="pergel-popover absolute top-full left-0 z-40 mt-1.5 w-56 rounded-[8px] border p-1"
                    style={{
                      '--popover-origin': 'top left',
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                      boxShadow: 'var(--shadow-popover)',
                    } as React.CSSProperties}
                  >
                    <div
                      className="no-ligatures truncate border-b px-2.5 py-1.5 font-mono text-[11px]"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {task.worktreePath}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setBranchMenuOpen(false);
                        const ok = await copyToClipboard(task.worktreePath);
                        if (ok) onNotify('Copied worktree path');
                      }}
                      className="mt-0.5 flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Copy size={13} strokeWidth={1.5} style={{ color: 'var(--text-muted)' }} />
                      <span>Copy worktree path</span>
                    </button>
                    {onOpenInEditor && (
                      <button
                        type="button"
                        onClick={() => {
                          setBranchMenuOpen(false);
                          onOpenInEditor(task.worktreePath);
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Code2 size={13} strokeWidth={1.5} style={{ color: 'var(--text-muted)' }} />
                        <span>Open in VS Code</span>
                      </button>
                    )}
                    {onOpenInTerminal && (
                      <button
                        type="button"
                        onClick={() => {
                          setBranchMenuOpen(false);
                          onOpenInTerminal(task.worktreePath);
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Terminal size={13} strokeWidth={1.5} style={{ color: 'var(--text-muted)' }} />
                        <span>Open in Terminal</span>
                      </button>
                    )}
                    {onRevealFolder && (
                      <button
                        type="button"
                        onClick={() => {
                          setBranchMenuOpen(false);
                          onRevealFolder(task.worktreePath);
                        }}
                        className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <FolderOpen size={13} strokeWidth={1.5} style={{ color: 'var(--text-muted)' }} />
                        <span>Reveal folder</span>
                      </button>
                    )}
                  </div>
                </>
              )}
              </div>
            ) : (
              <span
                className="shrink-0 rounded-[5px] px-1.5 py-0.5 text-[11.5px]"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                {task.kind === 'bot'
                  ? `Bot${activeBot?.role ? ` · ${activeBot.role}` : ''}`
                  : 'No-project chat'}
              </span>
            )}

            <span
              className="hidden shrink-0 text-[12px] lg:inline"
              style={{ color: 'var(--text-muted)' }}
            >
              {PROVIDER_SHORT_LABELS[task.provider]}
              {task.model ? ` · ${task.model}` : ''}
            </span>
          </>
        )}
      </div>

      {/* Right: context-aware actions */}
      {activeView === 'bot' && botHeader && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          {botHeader.isNew ? (
            <Button variant="secondary" size="sm" onClick={botHeader.onCancel} disabled={botHeader.saving}>
              Cancel
            </Button>
          ) : (
            botHeader.onOpenChat && (
              <Button variant="secondary" size="sm" onClick={botHeader.onOpenChat}>
                Chat
              </Button>
            )
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={botHeader.saving || !botHeader.name.trim() || (!botHeader.isNew && !botHeader.dirty)}
            onClick={botHeader.onSave}
          >
            {botHeader.saving ? 'Saving…' : botHeader.isNew ? 'Create bot' : 'Save changes'}
          </Button>
        </div>
      )}

      {task && activeView !== 'bot' && activeView !== 'commits' && activeView !== 'orchestrate' && task.kind === 'workspace' && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          <div
            className="inline-flex h-7 items-center rounded-[7px] border p-[2px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => onViewChange('stream')}
              className="inline-flex h-full items-center rounded-[5px] px-2.5 text-[12px] font-medium"
              style={{
                backgroundColor: activeView === 'stream' ? 'var(--bg-surface)' : 'transparent',
                color: activeView === 'stream' ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow:
                  activeView === 'stream' ? '0 1px 2px rgba(28, 26, 23, 0.06)' : 'none',
              }}
            >
              Stream
            </button>
            <button
              type="button"
              onClick={() => onViewChange('diff')}
              className="tabular-nums inline-flex h-full items-center gap-1 rounded-[5px] px-2.5 text-[12px] font-medium"
              style={{
                backgroundColor: activeView === 'diff' ? 'var(--bg-surface)' : 'transparent',
                color: activeView === 'diff' ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow:
                  activeView === 'diff' ? '0 1px 2px rgba(28, 26, 23, 0.06)' : 'none',
              }}
            >
              <span>Diff</span>
              {task.changedFilesCount > 0 && (
                <span
                  className="text-[11px]"
                  style={{
                    color:
                      activeView === 'diff' ? 'var(--text-secondary)' : 'var(--text-muted)',
                  }}
                >
                  {task.changedFilesCount}
                </span>
              )}
            </button>
          </div>

          <div className="relative">
            <button
              type="button"
              disabled={!canVerify && !latestVerification}
              onClick={() => {
                if (latestVerification && !verifyRunning) {
                  onToggleVerifyDrawer();
                } else if (canVerify) {
                  setVerifyOpen((v) => !v);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (canVerify) setVerifyOpen((v) => !v);
              }}
              className="pergel-press inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-2.5 text-[12px] font-medium disabled:opacity-45"
              style={{
                backgroundColor: latestVerification
                  ? 'var(--verify-surface)'
                  : 'var(--bg-surface)',
                borderColor: latestVerification
                  ? 'var(--verify-border)'
                  : 'var(--border)',
                color: latestVerification ? 'var(--verify-accent)' : 'var(--text-primary)',
              }}
            >
              {verifyRunning ? (
                <span
                  className="pergel-dot-running inline-block h-[7px] w-[7px] rounded-full"
                  style={{ backgroundColor: 'var(--verify-accent)' }}
                />
              ) : latestVerification?.verdict === 'fail' ? (
                <AlertTriangle size={12.5} strokeWidth={1.7} />
              ) : (
                <ShieldCheck
                  size={13}
                  strokeWidth={1.7}
                  style={{ color: 'var(--verify-accent)' }}
                />
              )}
              <span>{verifyLabel}</span>
              {!latestVerification && !verifyRunning && (
                <ChevronDown size={11} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
              )}
            </button>

            {verifyOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setVerifyOpen(false)} />
                <div
                  className="pergel-popover absolute top-full right-0 z-40 mt-1.5 w-64 rounded-[10px] border p-1.5"
                  style={{
                    '--popover-origin': 'top right',
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                    boxShadow: 'var(--shadow-popover)',
                  } as React.CSSProperties}
                >
                  <div
                    className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cross-verify with another CLI
                  </div>

                  <div className="space-y-0.5">
                    {orderedReviewers.map((id) => {
                      const cli = clis.find((c) => c.id === id);
                      const installed = Boolean(cli?.installed);
                      const isAuthor = id === task.provider;
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={!installed}
                          onClick={() => {
                            setVerifyOpen(false);
                            onRunVerify(id, includeTests);
                          }}
                          className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                          style={{
                            color: isAuthor ? 'var(--text-secondary)' : 'var(--text-primary)',
                          }}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className="inline-block h-[6px] w-[6px] rounded-full"
                              style={{
                                backgroundColor: installed
                                  ? isAuthor
                                    ? 'var(--status-idle)'
                                    : 'var(--verify-accent)'
                                  : 'transparent',
                                border: installed ? 'none' : '1px solid var(--status-idle)',
                              }}
                            />
                            <span className={!isAuthor && installed ? 'font-medium' : ''}>
                              {PROVIDER_LABELS[id]}
                            </span>
                          </span>
                          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {!installed ? 'Missing' : isAuthor ? 'Author' : 'Independent'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="mt-1.5 border-t pt-1.5"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setIncludeTests((v) => !v)}
                      className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-[12px] hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>{includeTests ? 'Diff + run tests' : 'Uncommitted diff only'}</span>
                      <span
                        className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] border"
                        style={{
                          borderColor: includeTests ? 'var(--verify-accent)' : 'var(--border-strong)',
                          backgroundColor: includeTests ? 'var(--verify-accent)' : 'transparent',
                          color: '#ffffff',
                        }}
                      >
                        {includeTests && <Check size={11} strokeWidth={2.5} />}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {task && activeView !== 'bot' && activeView !== 'commits' && activeView !== 'orchestrate' && task.kind === 'bot' && activeBot && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onEditBot(activeBot)}
            className="pergel-press inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-2.5 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <Settings size={12.5} strokeWidth={1.6} />
            <span>Edit bot</span>
          </button>
        </div>
      )}

      {(activeView === 'commits' || activeView === 'orchestrate') && hasActiveProject && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onViewChange('stream')}
            className="pergel-press inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-2.5 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <GitCommitHorizontal size={12.5} strokeWidth={1.6} />
            <span>Back to tasks</span>
          </button>
        </div>
      )}
    </header>
  );
}
