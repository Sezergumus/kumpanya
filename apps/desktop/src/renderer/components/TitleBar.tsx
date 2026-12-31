import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  PanelLeft,
  PanelRight,
  Settings,
} from 'lucide-react';
import type { Bot, Project, Task } from '@kumpanya/protocol';
import { isMac, withKeys } from '../lib/shortcuts';
import type { KumpanyaPlatform } from '../env';
import { BotAvatar, type BotAvatarMood } from './BotAvatar';
import { Button, IconButton } from './Button';
import { LIBRARY_TABS, type LibraryCounts, type LibraryTab } from '../lib/library';
import { RunButton, type RunButtonProps } from './RunButton';
import { HeaderLine, type HeaderMessage } from './Messages';

export type MainView = 'stream' | 'diff' | 'commits' | 'orchestrate' | 'bot' | 'library' | 'themes';

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const host = window.kumpanyaHost;
    if (!host?.isWindowMaximized) return;
    let active = true;
    void host.isWindowMaximized().then((next) => {
      if (active) setMaximized(next);
    });
    const unsubscribe = host.onWindowMaximizedChange?.((next) => {
      setMaximized(next);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  // Flush with the top right corner, so the pointer cannot miss the close button.
  const button = (label: string, onClick: () => void, icon: React.ReactNode, danger = false) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid h-full w-[46px] place-items-center text-[var(--mu)] transition-colors duration-100 ${
        danger ? 'hover:bg-[#c42b1c] hover:text-white' : 'hover:bg-[var(--sl)] hover:text-[var(--ink)]'
      }`}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true">
        {icon}
      </svg>
    </button>
  );

  return (
    <div className="app-no-drag flex h-[47px] shrink-0 self-start" data-window-controls="">
      {button(
        'Minimize',
        () => void window.kumpanyaHost?.minimizeWindow?.(),
        <path d="M1 6.5h10" />,
      )}
      {button(
        maximized ? 'Restore' : 'Maximize',
        () => void window.kumpanyaHost?.toggleMaximizeWindow?.().then(setMaximized),
        maximized ? (
          <>
            <rect x="1.5" y="3.5" width="7" height="7" rx="1" />
            <path d="M3.5 3.5V2.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" />
          </>
        ) : (
          <rect x="1.5" y="1.5" width="9" height="9" rx="1" />
        ),
      )}
      {button(
        'Close',
        () => void window.kumpanyaHost?.closeWindow?.(),
        <path d="M1.5 1.5l9 9M10.5 1.5l-9 9" strokeLinecap="round" />,
        true,
      )}
    </div>
  );
}

interface TitleBarProps {
  platform: KumpanyaPlatform;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  task: Task | null;
  activeProject: Project | null;
  activeBot: Bot | null;
  activeBotMood?: BotAvatarMood;
  hasActiveProject: boolean;
  activeView: MainView;
  sidePanelOpen: boolean;
  /** Left out when this conversation has nothing to show in the side panel. */
  onToggleSidePanel?: () => void;
  onViewChange: (view: Exclude<MainView, 'bot' | 'library' | 'themes'>) => void;
  onRenameTask: (taskId: string, title: string) => void;
  onEditBot: (bot: Bot) => void;
  botHeader?: {
    isNew: boolean;
    name: string;
    avatar: Bot['avatar'];
    mood: BotAvatarMood;
    saving: boolean;
    saved: boolean;
    dirty: boolean;
    onSave: () => void;
    onCancel: () => void;
    onOpenChat?: () => void;
  };
  /** The tabs of the page with pull requests, issues, artifacts and the archive. */
  library: { tab: LibraryTab; counts: LibraryCounts; onSelect: (tab: LibraryTab) => void };
  onOpenReview: () => void;
  /** Left out where there is no project to start. */
  run?: RunButtonProps;
  /** Title of the plan while its Atelier fills the window. */
  roomTitle?: string;
  /** Holds the buttons of the Atelier. */
  roomSlotRef: React.Ref<HTMLDivElement>;
  /** Shown for a few seconds in the place of the project name. */
  message: HeaderMessage | null;
  onMessageDone: () => void;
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
  sidePanelOpen,
  onToggleSidePanel,
  onViewChange,
  onRenameTask,
  onEditBot,
  botHeader,
  library,
  onOpenReview,
  run,
  roomTitle,
  roomSlotRef,
  message,
  onMessageDone,
}: TitleBarProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingTitle]);

  const mac = isMac(platform);
  const leftPad = mac && !sidebarOpen ? 'pl-[76px]' : 'pl-6';
  const showWindowControls = !mac && Boolean(window.kumpanyaHost?.closeWindow);
  const rightPad = showWindowControls ? '' : 'pr-3';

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

  const isWorkspaceChat = Boolean(
    task && task.kind === 'workspace' && activeView === 'stream',
  );
  const isWorkspaceReview = Boolean(
    task && task.kind === 'workspace' && activeView === 'diff',
  );

  const hasBotActions = activeView === 'bot' && Boolean(botHeader);
  const hasWorkspaceActions = (isWorkspaceChat || isWorkspaceReview) && Boolean(task);
  const hasBotChatActions = Boolean(
    task &&
      activeView !== 'bot' &&
      activeView !== 'library' &&
      activeView !== 'themes' &&
      activeView !== 'commits' &&
      activeView !== 'orchestrate' &&
      task.kind === 'bot' &&
      activeBot,
  );
  const hasBackAction = activeView === 'commits' && hasActiveProject;
  const hasSidePanel =
    isWorkspaceReview || Boolean(task && activeView === 'stream' && onToggleSidePanel);

  return (
    <header
      className={`app-drag relative z-20 flex h-[48px] w-full shrink-0 items-center justify-between gap-2 border-b ${leftPad} ${rightPad}`}
      style={{
        background: 'var(--head-bg)',
        borderColor: 'var(--ln)',
      }}
    >
      {/* Left: optional sidebar toggle (only when collapsed) + title + project name */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {!sidebarOpen && (
          <IconButton
            onClick={onToggleSidebar}
            title={withKeys('Show sidebar', 'sidebar')}
            aria-label="Show sidebar"
            className="app-no-drag -ml-3.5"
          >
            <PanelLeft size={16} strokeWidth={1.7} />
          </IconButton>
        )}

        {activeView === 'bot' && botHeader ? (
          <div className="flex min-w-0 items-center gap-2">
            <BotAvatar avatar={botHeader.avatar} size={26} mood={botHeader.mood} />
            <span
              className="truncate text-[13px] font-[550]"
              style={{ color: 'var(--ink)' }}
            >
              {botHeader.name.trim() || (botHeader.isNew ? 'New bot' : 'Bot')}
            </span>
          </div>
        ) : activeView === 'library' ? (
          <div role="tablist" aria-label="Lists" className="app-no-drag flex min-w-0 items-center gap-6">
            {LIBRARY_TABS.map(({ id, label }) => {
              const selected = library.tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => library.onSelect(id)}
                  className={`-mb-px flex h-12 shrink-0 items-center gap-1.5 border-b-2 pt-0.5 text-[13px] font-[550] transition-colors ${
                    selected
                      ? 'border-[var(--ink)] text-[var(--ink)]'
                      : 'border-transparent text-[var(--mu)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{label}</span>
                  {library.counts[id] !== undefined && (
                    <span className="tabular-nums font-normal" style={{ color: 'var(--fa)' }}>
                      {library.counts[id]}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : activeView === 'themes' ? (
          <span className="truncate text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
            Themes
          </span>
        ) : activeView === 'commits' ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              Commit review
            </span>
            {!message && activeProject && (
              <span className="truncate text-[13px]" style={{ color: 'var(--fa)' }}>
                {activeProject.name}
              </span>
            )}
          </div>
        ) : activeView === 'orchestrate' ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              {roomTitle}
            </span>
            {!message && activeProject && (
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
                className="app-no-drag h-7 max-w-[320px] rounded-[6px] border px-2 text-[13px] font-[550] outline-none"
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
                className="app-no-drag -mx-1.5 min-w-0 truncate rounded-[6px] px-1.5 py-0.5 text-left text-[13px] font-[550] transition-colors hover:bg-[var(--hv)]"
                style={{ color: 'var(--ink)' }}
              >
                {task.title}
              </button>
            )}

            {!message && (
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
            )}
          </div>
        ) : (
          activeProject && (
            <span className="truncate text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              {activeProject.name}
            </span>
          )
        )}
        {message && <HeaderLine message={message} onDone={onMessageDone} />}
      </div>

      {/* Right: context-aware actions + custom window controls */}
      <div className="app-no-drag flex shrink-0 items-center gap-1.5">
        {hasBotActions && botHeader && (
          <div className="flex shrink-0 items-center gap-2">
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
              {botHeader.saved && !botHeader.saving && !botHeader.dirty ? (
                <>
                  <Check size={14} strokeWidth={2} />
                  <span>Saved</span>
                </>
              ) : botHeader.saving ? (
                'Saving…'
              ) : botHeader.isNew ? (
                'Create bot'
              ) : (
                'Save changes'
              )}
            </Button>
          </div>
        )}

        {hasWorkspaceActions && task && (
          <div className="flex shrink-0 items-center gap-1.5">
            {run && <RunButton key={task.id} {...run} />}
            {isWorkspaceChat && (task.diffAdded > 0 || task.diffRemoved > 0) && (
              <Button
                variant="ghost"
                onClick={onOpenReview}
                title="View changes"
                aria-label={`View changes: ${task.diffAdded} added, ${task.diffRemoved} removed`}
                className="tabular-nums font-mono !text-[12px]"
              >
                <span style={{ color: 'var(--gr)' }}>+{task.diffAdded}</span>
                {task.diffRemoved > 0 && (
                  <span style={{ color: 'var(--rd)' }}>
                    {'\u2212'}
                    {task.diffRemoved}
                  </span>
                )}
              </Button>
            )}
          </div>
        )}

        {hasBotChatActions && activeBot && (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="secondary" onClick={() => onEditBot(activeBot)}>
              <Settings size={14} strokeWidth={1.7} />
              <span>Edit bot</span>
            </Button>
          </div>
        )}

        {hasSidePanel && (
          <IconButton
            active={sidePanelOpen || isWorkspaceReview}
            onClick={() => {
              if (isWorkspaceReview) onViewChange('stream');
              else onToggleSidePanel?.();
            }}
            title={withKeys('Right panel', 'sidePanel')}
            aria-label="Toggle side panel"
          >
            <PanelRight size={16} strokeWidth={1.7} />
          </IconButton>
        )}

        {roomTitle && <div ref={roomSlotRef} className="flex shrink-0 items-center gap-1.5" />}

        {hasBackAction && (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="secondary" onClick={() => onViewChange('stream')}>
              <ChevronDown size={14} strokeWidth={1.7} className="rotate-90" />
              <span>Back to tasks</span>
            </Button>
          </div>
        )}

        {showWindowControls && <WindowControls />}
      </div>
    </header>
  );
}
