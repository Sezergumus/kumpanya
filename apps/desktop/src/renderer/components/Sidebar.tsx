import React, { useEffect, useState } from 'react';
import {
  Bot as BotIcon,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  GitCommitHorizontal,
  Layers,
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
  type CliUsageSummary,
  type DetectedCli,
  type Orchestration,
  type Project,
  type Task,
  type TaskStatus,
} from '@pergel/protocol';
import { BrandMark } from './BrandMark';
import { UsagePopover } from './UsagePopover';

interface SidebarProps {
  open: boolean;
  projects: Project[];
  activeProjectId: string | null;
  allTasks: Task[];
  chatTasks: Task[];
  bots: Bot[];
  orchestrations: Orchestration[];
  activeTaskId: string | null;
  activeOrchestrationId: string | null;
  activeView: 'stream' | 'diff' | 'commits' | 'orchestrate';
  clis: DetectedCli[];
  theme: 'light' | 'dark';
  canPickDirectory: boolean;
  onSelectProject: (projectId: string) => void;
  onPickDirectory: () => void;
  onOpenProjectPath: (path: string) => void;
  onNewTaskForProject: (projectId: string) => void;
  onOpenCommitsForProject: (projectId: string) => void;
  onOpenOrchestrateForProject: (projectId: string) => void;
  onSelectOrchestration: (orchestrationId: string) => void;
  onNewChat: () => void;
  onNewBot: () => void;
  onEditBot: (bot: Bot) => void;
  onSelectTask: (taskId: string) => void;
  onRescanClis: () => void;
  cliUsage: CliUsageSummary[];
  usageLoading: boolean;
  onRefreshUsage: () => void;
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
        status === 'running' ? 'pergel-dot-running' : ''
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
      className="pergel-press relative flex h-[44px] w-full items-center gap-2 rounded-[7px] pr-2 pl-5 text-left hover:bg-[var(--bg-hover)]"
      style={{
        backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
      }}
    >
      <StatusDot status={task.status} />
      <div className="min-w-0 flex-1">
        <div
          className="truncate text-[12.5px] font-medium leading-[1.26]"
          style={{
            color: task.status === 'settled' ? 'var(--text-secondary)' : 'var(--text-primary)',
          }}
        >
          {task.title}
        </div>
        <div
          className="tabular-nums mt-0.5 flex items-center gap-1 truncate text-[11.5px] leading-[1.2]"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="shrink-0">{PROVIDER_SHORT_LABELS[task.provider]}</span>
          {task.model && (
            <>
              <span>·</span>
              <span className="no-ligatures truncate font-mono text-[10.5px]">{task.model}</span>
            </>
          )}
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
  activeProjectId,
  allTasks,
  chatTasks,
  bots,
  orchestrations,
  activeTaskId,
  activeOrchestrationId,
  activeView,
  clis,
  theme,
  canPickDirectory,
  onSelectProject,
  onPickDirectory,
  onOpenProjectPath,
  onNewTaskForProject,
  onOpenCommitsForProject,
  onOpenOrchestrateForProject,
  onSelectOrchestration,
  onNewChat,
  onNewBot,
  onEditBot,
  onSelectTask,
  onRescanClis,
  cliUsage,
  usageLoading,
  onRefreshUsage,
  onToggleTheme,
  onOpenSettings,
  rescanning,
}: SidebarProps) {
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const [settledExpandedByProject, setSettledExpandedByProject] = useState<Record<string, boolean>>({});
  const [chatsExpanded, setChatsExpanded] = useState(true);
  const [botsExpanded, setBotsExpanded] = useState(true);
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [cliPopoverOpen, setCliPopoverOpen] = useState(false);

  // Ensure active project expands automatically when selected
  useEffect(() => {
    if (activeProjectId) {
      setExpandedProjects((prev) =>
        prev[activeProjectId] === false ? prev : { ...prev, [activeProjectId]: true },
      );
    }
  }, [activeProjectId]);

  useEffect(() => {
    if (!cliPopoverOpen && !showManualAdd) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCliPopoverOpen(false);
        setShowManualAdd(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cliPopoverOpen, showManualAdd]);

  if (!open) return null;

  const readyCount = clis.filter((c) => c.installed).length;

  const toggleProject = (projectId: string) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [projectId]: !(prev[projectId] ?? projectId === activeProjectId),
    }));
  };

  return (
    <aside
      className="pergel-sidebar relative z-10 flex h-full w-[252px] shrink-0 flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-rail)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Top brand bar */}
      <div className="app-drag flex h-[40px] shrink-0 items-center px-3.5">
        <BrandMark size={18} withWordmark />
      </div>

      {/* Scrollable hierarchy: PROJECTS, CHATS, BOTS */}
      <nav className="flex-1 overflow-y-auto px-2 pt-1 pb-3">
        {/* PROJECTS */}
        <div className="mb-1 flex items-center justify-between px-2">
          <span
            className="text-[11px] font-medium tracking-[0.04em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            Projects
          </span>
          <button
            type="button"
            onClick={() => {
              if (canPickDirectory) {
                onPickDirectory();
              } else {
                setShowManualAdd((v) => !v);
              }
            }}
            title="Open Git repository"
            aria-label="Open Git repository"
            className="pergel-press inline-flex h-5 w-5 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={12.5} strokeWidth={1.8} />
          </button>
        </div>

        {showManualAdd && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = manualPath.trim();
              if (!trimmed) return;
              onOpenProjectPath(trimmed);
              setManualPath('');
              setShowManualAdd(false);
            }}
            className="mb-2 flex items-center gap-1 px-1.5"
          >
            <input
              type="text"
              autoFocus
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="C:\path\to\repo"
              className="no-ligatures h-7 min-w-0 flex-1 rounded-[5px] border px-2 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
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

        {projects.length === 0 ? (
          <button
            type="button"
            onClick={() => {
              if (canPickDirectory) onPickDirectory();
              else setShowManualAdd(true);
            }}
            className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <FolderOpen size={12.5} strokeWidth={1.6} />
            <span>Open a repository…</span>
          </button>
        ) : (
          <div className="space-y-1">
            {projects.map((project) => {
              const isExpanded = expandedProjects[project.id] ?? project.id === activeProjectId;
              const isCurrentProject = project.id === activeProjectId;
              const pTasks = allTasks.filter(
                (t) => t.projectId === project.id && t.kind === 'workspace',
              );
              const activeTasks = pTasks.filter((t) => t.status !== 'settled');
              const settledTasks = pTasks.filter((t) => t.status === 'settled');
              const pOrchs = orchestrations.filter((o) => o.projectId === project.id);
              const settledOpen = Boolean(settledExpandedByProject[project.id]);

              return (
                <div key={project.id}>
                  <div
                    className="group flex h-[32px] items-center gap-1 rounded-[7px] pr-1 pl-1 hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor:
                        isCurrentProject && !activeTaskId && activeView !== 'commits' && activeView !== 'orchestrate'
                          ? 'var(--bg-active)'
                          : 'transparent',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        toggleProject(project.id);
                        onSelectProject(project.id);
                      }}
                      className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[5px] px-1 text-left"
                    >
                      {isExpanded ? (
                        <ChevronDown size={12} strokeWidth={1.7} style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <ChevronRight size={12} strokeWidth={1.7} style={{ color: 'var(--text-muted)' }} />
                      )}
                      <span
                        className="truncate text-[13px] font-semibold"
                        style={{
                          color: isCurrentProject ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {project.name}
                      </span>
                    </button>

                    <div
                      className={`flex shrink-0 items-center gap-0.5 ${
                        isCurrentProject ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenCommitsForProject(project.id)}
                        title={`Review commits in ${project.name}`}
                        aria-label={`Review commits in ${project.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] hover:bg-[var(--bg-subtle)]"
                        style={{
                          color:
                            activeView === 'commits' && isCurrentProject
                              ? 'var(--accent)'
                              : 'var(--text-muted)',
                        }}
                      >
                        <GitCommitHorizontal size={12.5} strokeWidth={1.6} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenOrchestrateForProject(project.id)}
                        title={`Orchestrate parallel workers in ${project.name}`}
                        aria-label={`Orchestrate in ${project.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] hover:bg-[var(--bg-subtle)]"
                        style={{
                          color:
                            activeView === 'orchestrate' && isCurrentProject && !activeOrchestrationId
                              ? 'var(--accent)'
                              : 'var(--text-muted)',
                        }}
                      >
                        <Layers size={12.5} strokeWidth={1.6} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNewTaskForProject(project.id)}
                        title={`New task in ${project.name}`}
                        aria-label={`New task in ${project.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] hover:bg-[var(--bg-subtle)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Plus size={12.5} strokeWidth={1.8} />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-0.5 space-y-0.5">
                      {pOrchs.map((orc) => {
                        const done = orc.subtasks.filter((s) => s.status === 'done').length;
                        const selected =
                          activeView === 'orchestrate' && activeOrchestrationId === orc.id;
                        return (
                          <button
                            key={orc.id}
                            type="button"
                            onClick={() => onSelectOrchestration(orc.id)}
                            className="pergel-press flex h-[34px] w-full items-center gap-2 rounded-[7px] pr-2 pl-5 text-left hover:bg-[var(--bg-hover)]"
                            style={{
                              backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                            }}
                          >
                            <Layers
                              size={12}
                              strokeWidth={1.7}
                              className="shrink-0"
                              style={{
                                color:
                                  orc.status === 'running' || orc.status === 'planning'
                                    ? 'var(--status-running)'
                                    : orc.status === 'completed'
                                      ? 'var(--status-verified)'
                                      : 'var(--accent)',
                              }}
                            />
                            <span
                              className="min-w-0 flex-1 truncate text-[12px] font-medium"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {orc.title}
                            </span>
                            <span
                              className="tabular-nums shrink-0 text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {orc.status === 'awaiting_approval'
                                ? 'plan'
                                : orc.status === 'planning'
                                  ? '…'
                                  : `${done}/${orc.subtasks.length}`}
                            </span>
                          </button>
                        );
                      })}

                      {activeTasks.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          selected={
                            task.id === activeTaskId &&
                            activeView !== 'commits' &&
                            activeView !== 'orchestrate'
                          }
                          onSelect={() => onSelectTask(task.id)}
                        />
                      ))}

                      {activeTasks.length === 0 && pOrchs.length === 0 && (
                        <div
                          className="py-1 pl-5 text-[11.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          No active tasks
                        </div>
                      )}

                      {settledTasks.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setSettledExpandedByProject((prev) => ({
                                ...prev,
                                [project.id]: !settledOpen,
                              }))
                            }
                            className="flex w-full items-center gap-1 rounded-[5px] py-1 pl-5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {settledOpen ? (
                              <ChevronDown size={11} strokeWidth={1.7} />
                            ) : (
                              <ChevronRight size={11} strokeWidth={1.7} />
                            )}
                            <span className="tabular-nums">Settled ({settledTasks.length})</span>
                          </button>
                          {settledOpen && (
                            <div className="space-y-0.5">
                              {settledTasks.map((task) => (
                                <TaskRow
                                  key={task.id}
                                  task={task}
                                  selected={
                                    task.id === activeTaskId &&
                                    activeView !== 'commits' &&
                                    activeView !== 'orchestrate'
                                  }
                                  onSelect={() => onSelectTask(task.id)}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* CHATS (no-project) */}
        <div className="mt-5 mb-1 flex items-center justify-between px-2">
          <button
            type="button"
            onClick={() => setChatsExpanded((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium tracking-[0.04em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            {chatsExpanded ? (
              <ChevronDown size={11} strokeWidth={1.8} />
            ) : (
              <ChevronRight size={11} strokeWidth={1.8} />
            )}
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={onNewChat}
            title="New no-project chat"
            aria-label="New no-project chat"
            className="pergel-press inline-flex h-5 w-5 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={12.5} strokeWidth={1.8} />
          </button>
        </div>

        {chatsExpanded &&
          (chatTasks.length === 0 ? (
            <button
              type="button"
              onClick={onNewChat}
              className="flex h-[30px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12px] hover:bg-[var(--bg-hover)]"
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
                  className="pergel-press flex h-[34px] w-full items-center gap-2 rounded-[7px] px-2 text-left hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor:
                      chat.id === activeTaskId &&
                      activeView !== 'commits' &&
                      activeView !== 'orchestrate'
                        ? 'var(--bg-active)'
                        : 'transparent',
                  }}
                >
                  <StatusDot status={chat.status} />
                  <span
                    className="min-w-0 flex-1 truncate text-[12.5px] font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {chat.title}
                  </span>
                  <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {PROVIDER_SHORT_LABELS[chat.provider]}
                  </span>
                </button>
              ))}
            </div>
          ))}

        {/* BOTS */}
        <div className="mt-4 mb-1 flex items-center justify-between px-2">
          <button
            type="button"
            onClick={() => setBotsExpanded((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium tracking-[0.04em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            {botsExpanded ? (
              <ChevronDown size={11} strokeWidth={1.8} />
            ) : (
              <ChevronRight size={11} strokeWidth={1.8} />
            )}
            <span>Bots</span>
          </button>
          <button
            type="button"
            onClick={onNewBot}
            title="Create local bot"
            aria-label="Create local bot"
            className="pergel-press inline-flex h-5 w-5 items-center justify-center rounded-[5px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={12.5} strokeWidth={1.8} />
          </button>
        </div>

        {botsExpanded &&
          (bots.length === 0 ? (
            <button
              type="button"
              onClick={onNewBot}
              className="flex h-[30px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12px] hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <BotIcon size={12.5} strokeWidth={1.6} />
              <span>Create a bot</span>
            </button>
          ) : (
            <div className="space-y-0.5">
              {bots.map((bot) => {
                const botTask = allTasks.find((t) => t.id === bot.taskId);
                const selected =
                  bot.taskId === activeTaskId &&
                  activeView !== 'commits' &&
                  activeView !== 'orchestrate';
                return (
                  <div
                    key={bot.id}
                    className="group flex h-[40px] w-full items-center gap-1 rounded-[7px] pr-1 hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTask(bot.taskId)}
                      className="pergel-press flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-left"
                    >
                      <StatusDot status={botTask?.status ?? 'idle'} />
                      <div className="min-w-0 flex-1">
                        <div
                          className="truncate text-[12.5px] font-medium leading-[1.2]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {bot.name}
                        </div>
                        <div
                          className="truncate text-[11px] leading-[1.2]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {PROVIDER_SHORT_LABELS[bot.provider]}
                          {bot.model ? ` · ${bot.model}` : ''}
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
          ))}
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
            className="pergel-press inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12px] hover:bg-[var(--bg-hover)]"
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
                className="pergel-popover-up absolute bottom-full left-0 z-40 mb-1.5 w-72 rounded-[10px] border p-2"
                style={
                  {
                    '--popover-origin': 'bottom left',
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                    boxShadow: 'var(--shadow-popover)',
                  } as React.CSSProperties
                }
              >
                <div className="mb-1.5 flex items-center justify-between px-1.5">
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    Local coding CLIs
                  </span>
                  <button
                    type="button"
                    disabled={rescanning}
                    onClick={onRescanClis}
                    className="pergel-press inline-flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[11.5px] hover:bg-[var(--bg-hover)] disabled:opacity-50"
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
          <UsagePopover
            usage={cliUsage}
            loading={usageLoading}
            onRefresh={onRefreshUsage}
          />
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            aria-label="Toggle theme"
            className="pergel-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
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
            className="pergel-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Settings size={14} strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </aside>
  );
}
