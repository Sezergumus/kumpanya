import React, { useEffect, useState } from 'react';
import {
  Bot as BotIcon,
  Check,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  GitCommitHorizontal,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type Bot,
  type DetectedCli,
  type Project,
  type Task,
  type TaskStatus,
} from '@stave/protocol';

interface SidebarProps {
  open: boolean;
  projects: Project[];
  activeProject: Project | null;
  tasks: Task[];
  chatTasks: Task[];
  bots: Bot[];
  allTasks: Task[];
  activeTaskId: string | null;
  commitsActive: boolean;
  clis: DetectedCli[];
  theme: 'light' | 'dark';
  canPickDirectory: boolean;
  onSelectProject: (projectId: string) => void;
  onPickDirectory: () => void;
  onOpenProjectPath: (path: string) => void;
  onNewTask: () => void;
  onNewChat: () => void;
  onNewBot: () => void;
  onEditBot: (bot: Bot) => void;
  onOpenCommits: () => void;
  onSelectTask: (taskId: string) => void;
  onRescanClis: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  rescanning?: boolean;
}

function StatusDot({ status }: { status: TaskStatus }) {
  if (status === 'idle') {
    return (
      <span
        className="inline-block h-[7px] w-[7px] shrink-0 rounded-full"
        style={{ border: '1.25px solid var(--status-idle)' }}
      />
    );
  }
  const colorMap: Record<Exclude<TaskStatus, 'idle'>, string> = {
    running: 'var(--status-running)',
    waiting: 'var(--status-waiting)',
    verified: 'var(--status-verified)',
    error: 'var(--status-error)',
    settled: 'var(--status-idle)',
  };
  return (
    <span
      className={`inline-block h-[7px] w-[7px] shrink-0 rounded-full ${
        status === 'running' ? 'stave-dot-running' : ''
      }`}
      style={{ backgroundColor: colorMap[status] }}
    />
  );
}

function TaskRow({
  task,
  selected,
  onSelect,
}: {
  task: Task;
  selected: boolean;
  onSelect: () => void;
}) {
  const hasDiff = task.diffAdded > 0 || task.diffRemoved > 0;
  return (
    <button
      type="button"
      onClick={onSelect}
      className="stave-press group relative flex h-[48px] w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left"
      style={{
        backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
      }}
    >
      <StatusDot status={task.status} />
      <div className="min-w-0 flex-1">
        <div
          className="truncate text-[13px] font-medium leading-[1.28]"
          style={{
            color: task.status === 'settled' ? 'var(--text-secondary)' : 'var(--text-primary)',
          }}
        >
          {task.title}
        </div>
        <div
          className="tabular-nums mt-0.5 flex items-center gap-1.5 truncate text-[12px] leading-[1.2]"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>{PROVIDER_SHORT_LABELS[task.provider]}</span>
          <span>·</span>
          {task.status === 'waiting' ? (
            <span style={{ color: 'var(--status-waiting)' }}>waiting</span>
          ) : task.status === 'running' ? (
            <span style={{ color: 'var(--status-running)' }}>running</span>
          ) : task.status === 'error' ? (
            <span style={{ color: 'var(--status-error)' }}>error</span>
          ) : hasDiff ? (
            <span className="inline-flex items-center gap-1">
              <span style={{ color: 'var(--diff-add-fg)' }}>+{task.diffAdded}</span>
              <span style={{ color: 'var(--diff-del-fg)' }}>-{task.diffRemoved}</span>
            </span>
          ) : task.status === 'verified' ? (
            <span style={{ color: 'var(--status-verified)' }}>verified</span>
          ) : task.status === 'settled' ? (
            <span>settled</span>
          ) : (
            <span>idle</span>
          )}
        </div>
      </div>
    </button>
  );
}

export function Sidebar({
  open,
  projects,
  activeProject,
  tasks,
  chatTasks,
  bots,
  allTasks,
  activeTaskId,
  commitsActive,
  clis,
  theme,
  canPickDirectory,
  onSelectProject,
  onPickDirectory,
  onOpenProjectPath,
  onNewTask,
  onNewChat,
  onNewBot,
  onEditBot,
  onOpenCommits,
  onSelectTask,
  onRescanClis,
  onToggleTheme,
  onOpenSettings,
  rescanning,
}: SidebarProps) {
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [showManualInput, setShowManualInput] = useState(false);
  const [settledExpanded, setSettledExpanded] = useState(false);
  const [cliPopoverOpen, setCliPopoverOpen] = useState(false);

  useEffect(() => {
    if (!projectMenuOpen && !cliPopoverOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProjectMenuOpen(false);
        setShowManualInput(false);
        setCliPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [projectMenuOpen, cliPopoverOpen]);

  if (!open) return null;

  const activeTasks = tasks.filter((t) => t.status !== 'settled');
  const settledTasks = tasks.filter((t) => t.status === 'settled');
  const readyCount = clis.filter((c) => c.installed).length;

  return (
    <aside
      className="stave-sidebar relative z-10 flex h-full w-[240px] shrink-0 flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-rail)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Project switcher + New Task */}
      <div
        className="flex h-[44px] shrink-0 items-center justify-between gap-1 px-2.5"
      >
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setProjectMenuOpen((v) => !v)}
            className="stave-press flex h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-[7px] px-2 text-left text-[13px] font-semibold hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-primary)' }}
          >
            <span className="truncate">{activeProject?.name ?? 'Select repo'}</span>
            <ChevronDown size={13} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
          </button>

          {projectMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => {
                  setProjectMenuOpen(false);
                  setShowManualInput(false);
                }}
              />
              <div
                className="stave-popover absolute top-full left-0 z-40 mt-1 w-60 rounded-[10px] border p-1.5"
                style={{
                  '--popover-origin': 'top left',
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties}
              >
                {projects.length > 0 && (
                  <div className="mb-1 space-y-0.5">
                    {projects.map((project) => (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => {
                          setProjectMenuOpen(false);
                          onSelectProject(project.id);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{project.name}</div>
                          <div
                            className="no-ligatures truncate font-mono text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {project.baseBranch}
                          </div>
                        </div>
                        {project.id === activeProject?.id && (
                          <Check size={13} strokeWidth={2} style={{ color: 'var(--accent)' }} />
                        )}
                      </button>
                    ))}
                  </div>
                )}

                <div
                  className="border-t pt-1"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (canPickDirectory) {
                        setProjectMenuOpen(false);
                        onPickDirectory();
                      } else {
                        setShowManualInput(true);
                      }
                    }}
                    className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--accent)' }}
                  >
                    <FolderOpen size={13} strokeWidth={1.6} />
                    <span>Open repository…</span>
                  </button>
                  {canPickDirectory && !showManualInput && (
                    <button
                      type="button"
                      onClick={() => setShowManualInput(true)}
                      className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1 text-[12px] hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>Enter path manually</span>
                    </button>
                  )}
                  {showManualInput && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = manualPath.trim();
                        if (!trimmed) return;
                        onOpenProjectPath(trimmed);
                        setManualPath('');
                        setShowManualInput(false);
                        setProjectMenuOpen(false);
                      }}
                      className="mt-1 flex items-center gap-1 px-1 pb-0.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={manualPath}
                        onChange={(e) => setManualPath(e.target.value)}
                        placeholder="Path to repo"
                        className="no-ligatures h-7 min-w-0 flex-1 rounded-[5px] border px-2 font-mono text-[11.5px] outline-none"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                        }}
                      />
                      <button
                        type="submit"
                        disabled={!manualPath.trim()}
                        className="h-7 rounded-[5px] px-2 text-[11.5px] font-medium text-white disabled:opacity-40"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Add
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          disabled={!activeProject}
          onClick={onNewTask}
          title="New task"
          aria-label="New task"
          className="stave-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Plus size={15} strokeWidth={1.7} />
        </button>
      </div>

      {/* Scrollable rail sections: Chats, Bots, Repository tasks */}
      <nav className="flex-1 overflow-y-auto px-2 pb-3">
        {/* Quick Chats (no-project) */}
        <div className="mt-1 mb-1 flex items-center justify-between px-2.5">
          <span
            className="text-[11px] font-medium tracking-[0.04em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            Chats
          </span>
          <button
            type="button"
            onClick={onNewChat}
            title="New no-project chat"
            aria-label="New no-project chat"
            className="stave-press inline-flex h-5 w-5 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={12.5} strokeWidth={1.8} />
          </button>
        </div>

        {chatTasks.length === 0 ? (
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2.5 text-left text-[12px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <MessageSquare size={12.5} strokeWidth={1.6} />
            <span>Start a quick chat</span>
          </button>
        ) : (
          <div className="space-y-0.5">
            {chatTasks.map((chat) => (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectTask(chat.id)}
                className="stave-press flex h-[38px] w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: chat.id === activeTaskId ? 'var(--bg-active)' : 'transparent',
                }}
              >
                <StatusDot status={chat.status} />
                <div className="min-w-0 flex-1">
                  <div
                    className="truncate text-[12.5px] font-medium leading-[1.25]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {chat.title}
                  </div>
                </div>
                <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {PROVIDER_SHORT_LABELS[chat.provider]}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Local Bots */}
        <div className="mt-4 mb-1 flex items-center justify-between px-2.5">
          <span
            className="text-[11px] font-medium tracking-[0.04em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            Bots
          </span>
          <button
            type="button"
            onClick={onNewBot}
            title="Create local bot"
            aria-label="Create local bot"
            className="stave-press inline-flex h-5 w-5 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={12.5} strokeWidth={1.8} />
          </button>
        </div>

        {bots.length === 0 ? (
          <button
            type="button"
            onClick={onNewBot}
            className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2.5 text-left text-[12px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <BotIcon size={12.5} strokeWidth={1.6} />
            <span>Create a bot</span>
          </button>
        ) : (
          <div className="space-y-0.5">
            {bots.map((bot) => {
              const botTask = allTasks.find((t) => t.id === bot.taskId);
              const selected = bot.taskId === activeTaskId;
              return (
                <div
                  key={bot.id}
                  className="group flex h-[44px] w-full items-center gap-1 rounded-[7px] pr-1 hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSelectTask(bot.taskId)}
                    className="stave-press flex h-full min-w-0 flex-1 items-center gap-2.5 px-2.5 text-left"
                  >
                    <StatusDot status={botTask?.status ?? 'idle'} />
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-[12.5px] font-medium leading-[1.25]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {bot.name}
                      </div>
                      <div
                        className="truncate text-[11.5px] leading-[1.2]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {PROVIDER_SHORT_LABELS[bot.provider]}
                        {bot.role ? ` · ${bot.role}` : ''}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditBot(bot)}
                    title={`Edit ${bot.name}`}
                    aria-label={`Edit ${bot.name}`}
                    className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-[5px] hover:bg-[var(--bg-subtle)] group-hover:inline-flex"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Settings size={11.5} strokeWidth={1.6} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Repository section */}
        {activeProject && (
          <>
            <div className="mt-4 mb-1 flex items-center justify-between px-2.5">
              <span
                className="text-[11px] font-medium tracking-[0.04em] uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                Active
              </span>
              <button
                type="button"
                onClick={onOpenCommits}
                title="Review repository commits"
                className="stave-press inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: commitsActive ? 'var(--bg-active)' : 'transparent',
                  color: commitsActive ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <GitCommitHorizontal size={11.5} strokeWidth={1.7} />
                <span>Commits</span>
              </button>
            </div>

            {activeTasks.length === 0 ? (
              <div className="px-2.5 py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                No active tasks
              </div>
            ) : (
              <div className="space-y-0.5">
                {activeTasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    selected={task.id === activeTaskId && !commitsActive}
                    onSelect={() => onSelectTask(task.id)}
                  />
                ))}
              </div>
            )}

            {settledTasks.length > 0 && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setSettledExpanded((v) => !v)}
                  className="flex w-full items-center gap-1 rounded-[5px] px-2 py-1 text-[11px] font-medium tracking-[0.04em] uppercase hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {settledExpanded ? (
                    <ChevronDown size={12} strokeWidth={1.7} />
                  ) : (
                    <ChevronRight size={12} strokeWidth={1.7} />
                  )}
                  <span className="tabular-nums">Settled ({settledTasks.length})</span>
                </button>
                {settledExpanded && (
                  <div className="mt-0.5 space-y-0.5">
                    {settledTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        selected={task.id === activeTaskId && !commitsActive}
                        onSelect={() => onSelectTask(task.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </nav>

      {/* Footer: N CLIs ready + theme toggle + settings */}
      <div
        className="relative flex h-[40px] shrink-0 items-center justify-between border-t px-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="relative">
          <button
            type="button"
            onClick={() => setCliPopoverOpen((v) => !v)}
            className="stave-press inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span
              className="inline-block h-[6px] w-[6px] rounded-full"
              style={{
                backgroundColor:
                  readyCount > 0 ? 'var(--status-verified)' : 'var(--status-waiting)',
              }}
            />
            <span className="tabular-nums">
              {readyCount} {readyCount === 1 ? 'CLI' : 'CLIs'} ready
            </span>
          </button>

          {cliPopoverOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setCliPopoverOpen(false)} />
              <div
                className="stave-popover-up absolute bottom-full left-0 z-40 mb-1.5 w-72 rounded-[10px] border p-2"
                style={{
                  '--popover-origin': 'bottom left',
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties}
              >
                <div className="mb-1.5 flex items-center justify-between px-1.5">
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    Local coding CLIs
                  </span>
                  <button
                    type="button"
                    disabled={rescanning}
                    onClick={onRescanClis}
                    className="stave-press inline-flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[11.5px] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    style={{ color: 'var(--accent)' }}
                  >
                    <RefreshCw size={11} strokeWidth={1.7} />
                    <span>{rescanning ? 'Scanning…' : 'Rescan'}</span>
                  </button>
                </div>

                <div className="space-y-1">
                  {PROVIDER_ORDER.map((id) => {
                    const cli = clis.find((c) => c.id === id);
                    const installed = Boolean(cli?.installed);
                    return (
                      <div
                        key={id}
                        className="rounded-[6px] px-2 py-1.5"
                        style={{ backgroundColor: 'var(--bg-canvas)' }}
                      >
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="flex items-center gap-1.5 font-medium">
                            <span
                              className="inline-block h-[6px] w-[6px] rounded-full"
                              style={{
                                backgroundColor: installed
                                  ? 'var(--status-verified)'
                                  : 'transparent',
                                border: installed ? 'none' : '1px solid var(--status-idle)',
                              }}
                            />
                            <span
                              style={{
                                color: installed ? 'var(--text-primary)' : 'var(--text-muted)',
                              }}
                            >
                              {PROVIDER_LABELS[id]}
                            </span>
                          </span>
                          <span
                            className="tabular-nums text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {installed ? (cli?.version ?? 'installed') : 'missing'}
                          </span>
                        </div>
                        {cli?.resolvedPath && (
                          <div
                            className="no-ligatures mt-0.5 truncate font-mono text-[10.5px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {cli.resolvedPath}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            aria-label="Toggle theme"
            className="stave-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {theme === 'light' ? (
              <Moon size={14} strokeWidth={1.6} />
            ) : (
              <Sun size={14} strokeWidth={1.6} />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Settings"
            className="stave-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Settings size={14} strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </aside>
  );
}
