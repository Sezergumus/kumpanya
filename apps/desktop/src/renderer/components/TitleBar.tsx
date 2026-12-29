import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  GitMerge,
  PanelLeft,
  PanelRight,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type Bot,
  type DetectedCli,
  type Project,
  type ProviderId,
  type Task,
  type VerificationRecord,
} from '@pergel/protocol';
import { isMac } from '../lib/shortcuts';
import type { PergelPlatform } from '../env';
import { BotAvatar, type BotAvatarMood } from './BotAvatar';
import { Button, IconButton } from './Button';
import { ProviderIcon } from './ProviderIcon';

export type MainView = 'stream' | 'diff' | 'commits' | 'orchestrate' | 'bot';

interface TitleBarProps {
  platform: PergelPlatform;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  task: Task | null;
  activeProject: Project | null;
  activeBot: Bot | null;
  activeBotMood?: BotAvatarMood;
  hasActiveProject: boolean;
  activeView: MainView;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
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
  onOpenMerge: () => void;
}

export function TitleBar({
  platform,
  sidebarOpen,
  onToggleSidebar,
  task,
  activeProject,
  activeBot,
  activeBotMood = 'open',
  hasActiveProject,
  activeView,
  rightPanelOpen,
  onToggleRightPanel,
  onViewChange,
  onRenameTask,
  onEditBot,
  botHeader,
  clis,
  latestVerification,
  verifyRunning,
  onRunVerify,
  onOpenMerge,
}: TitleBarProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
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
    if (!verifyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVerifyOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [verifyOpen]);

  const mac = isMac(platform);
  const win = platform === 'win32';
  const leftPad = mac && !sidebarOpen ? 'pl-[76px]' : 'pl-4';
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
    ? [...PROVIDER_ORDER.filter((id) => id !== task.provider), task.provider]
    : [...PROVIDER_ORDER];

  const canVerify = Boolean(task && task.status !== 'running' && !verifyRunning);
  const isWorkspaceChat = Boolean(
    task && task.kind === 'workspace' && activeView === 'stream',
  );
  const isWorkspaceReview = Boolean(
    task && task.kind === 'workspace' && activeView === 'diff',
  );

  return (
    <header
      className={`app-drag relative z-20 flex h-[48px] w-full shrink-0 items-center justify-between gap-2 border-b ${leftPad} ${rightPad}`}
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--ln)',
      }}
    >
      {/* Left: optional sidebar toggle (only when collapsed) + title + project name */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {!sidebarOpen && (
          <IconButton
            onClick={onToggleSidebar}
            title="Show sidebar"
            aria-label="Show sidebar"
            className="app-no-drag -ml-1.5"
          >
            <PanelLeft size={15} strokeWidth={1.7} />
          </IconButton>
        )}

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
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13.5px] font-[550]" style={{ color: 'var(--ink)' }}>
              Commit reviewer
            </span>
            {activeProject && (
              <span className="truncate text-[13px]" style={{ color: 'var(--fa)' }}>
                {activeProject.name}
              </span>
            )}
          </div>
        ) : activeView === 'orchestrate' ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13.5px] font-[550]" style={{ color: 'var(--ink)' }}>
              Orchestrator
            </span>
            {activeProject && (
              <span className="truncate text-[13px]" style={{ color: 'var(--fa)' }}>
                {activeProject.name}
              </span>
            )}
          </div>
        ) : task ? (
          <div className="flex min-w-0 items-center gap-2">
            {task.kind === 'bot' && activeBot && (
              <BotAvatar avatar={activeBot.avatar} size={24} mood={activeBotMood} />
            )}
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
                className="app-no-drag h-7 max-w-[320px] rounded-[6px] border px-2 text-[13.5px] font-[550] outline-none"
                style={{
                  backgroundColor: 'var(--in)',
                  borderColor: 'var(--ac)',
                  color: 'var(--ink)',
                }}
              />
            ) : (
              <button
                type="button"
                onClick={startRename}
                title="Click to rename"
                className="app-no-drag min-w-0 truncate rounded-[5px] py-0.5 text-left text-[13.5px] font-[550] hover:bg-[var(--hv)]"
                style={{ color: 'var(--ink)' }}
              >
                {task.title}
              </button>
            )}

            <span
              className="hidden min-w-0 shrink-0 truncate text-[13px] sm:inline"
              style={{ color: 'var(--fa)' }}
            >
              {task.kind === 'bot'
                ? activeBot?.role || 'Bot'
                : task.kind === 'chat'
                  ? 'Chat'
                  : activeProject?.name ?? ''}
            </span>
          </div>
        ) : (
          activeProject && (
            <span className="truncate text-[13.5px] font-[550]" style={{ color: 'var(--ink)' }}>
              {activeProject.name}
            </span>
          )
        )}
      </div>

      {/* Right: context-aware actions */}
      {activeView === 'bot' && botHeader && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          {botHeader.isNew ? (
            <Button variant="secondary" onClick={botHeader.onCancel} disabled={botHeader.saving}>
              Cancel
            </Button>
          ) : (
            botHeader.onOpenChat && (
              <Button variant="secondary" onClick={botHeader.onOpenChat}>
                Chat
              </Button>
            )
          )}
          <Button
            variant="primary"
            disabled={botHeader.saving || !botHeader.name.trim() || (!botHeader.isNew && !botHeader.dirty)}
            onClick={botHeader.onSave}
          >
            {botHeader.saving ? 'Saving…' : botHeader.isNew ? 'Create bot' : 'Save changes'}
          </Button>
        </div>
      )}

      {(isWorkspaceChat || isWorkspaceReview) && task && (
        <div className="app-no-drag flex shrink-0 items-center gap-1.5">
          {/* Verify popover */}
          <div className="relative">
            <Button
              variant="secondary"
              disabled={!canVerify && !verifyRunning}
              onClick={() => {
                if (canVerify) setVerifyOpen((v) => !v);
              }}
              title={
                latestVerification
                  ? `Last reviewed by ${PROVIDER_LABELS[latestVerification.verifierProvider]}`
                  : 'Verify uncommitted diff with another CLI'
              }
            >
              <ShieldCheck
                size={14}
                strokeWidth={1.7}
                style={{ color: verifyRunning ? 'var(--ac-fg)' : 'var(--ink)' }}
              />
              <span>{verifyRunning ? 'Verifying…' : 'Verify'}</span>
            </Button>

            {verifyOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setVerifyOpen(false)} />
                <div
                  className="pergel-popover absolute top-full right-0 z-40 mt-1.5 w-64 rounded-[11px] border p-1.5"
                  style={
                    {
                      '--popover-origin': 'top right',
                      backgroundColor: 'var(--in)',
                      borderColor: 'var(--l2)',
                      boxShadow: 'var(--shadow-popover)',
                    } as React.CSSProperties
                  }
                >
                  <div
                    className="px-2.5 pt-1 pb-1.5 text-[12px] font-medium"
                    style={{ color: 'var(--mu)' }}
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
                          className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)] disabled:cursor-not-allowed disabled:opacity-45"
                          style={{ color: isAuthor ? 'var(--mu)' : 'var(--ink)' }}
                        >
                          <span className="flex items-center gap-2">
                            <ProviderIcon provider={id} size={14} decorative />
                            <span className={!isAuthor && installed ? 'font-medium' : ''}>
                              {PROVIDER_LABELS[id]}
                            </span>
                          </span>
                          <span className="text-[11.5px]" style={{ color: 'var(--fa)' }}>
                            {!installed ? 'Missing' : isAuthor ? 'Author' : 'Independent'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="mt-1.5 border-t pt-1.5"
                    style={{ borderColor: 'var(--ln)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setIncludeTests((v) => !v)}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--hv)]"
                      style={{ color: 'var(--mu)' }}
                    >
                      <span>{includeTests ? 'Diff + run tests' : 'Uncommitted diff only'}</span>
                      <span
                        className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] border"
                        style={{
                          borderColor: includeTests ? 'var(--ac)' : 'var(--l2)',
                          backgroundColor: includeTests ? 'var(--ac)' : 'transparent',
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

          {isWorkspaceChat && rightPanelOpen && (
            <Button
              variant="primary"
              disabled={task.status === 'settled'}
              onClick={onOpenMerge}
            >
              <GitMerge size={14} strokeWidth={1.7} />
              <span>Merge</span>
            </Button>
          )}

          <IconButton
            active={rightPanelOpen || isWorkspaceReview}
            onClick={() => {
              if (isWorkspaceReview) {
                onViewChange('stream');
              } else {
                onToggleRightPanel();
              }
            }}
            title="Toggle side panel"
            aria-label="Toggle side panel"
          >
            <PanelRight size={15} strokeWidth={1.7} />
          </IconButton>
        </div>
      )}

      {task && activeView !== 'bot' && activeView !== 'commits' && activeView !== 'orchestrate' && task.kind === 'bot' && activeBot && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          <Button variant="secondary" onClick={() => onEditBot(activeBot)}>
            <Settings size={14} strokeWidth={1.6} />
            <span>Edit bot</span>
          </Button>
        </div>
      )}

      {(activeView === 'commits' || activeView === 'orchestrate') && hasActiveProject && (
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          <Button variant="secondary" onClick={() => onViewChange('stream')}>
            <ChevronDown size={13} strokeWidth={1.7} className="rotate-90" />
            <span>Back to tasks</span>
          </Button>
        </div>
      )}
    </header>
  );
}
