import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CircleCheck,
  CircleDashed,
  CircleDot,
  FolderOpen,
  GitCommitHorizontal,
  GitMerge,
  Layers,
  LoaderCircle,
  MessageSquare,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type Bot,
  type DetectedCli,
  type Orchestration,
  type Project,
  type RunRecord,
  type Task,
} from '@pergel/protocol';
import type { PergelPlatform } from '../env';
import {
  getBotStatusInfo,
  getLatestAuthorRun,
  getTaskBucket,
  type TaskBucket,
} from '../lib/taskGrouping';
import { formatCompactAge } from '../lib/time';
import { BotAvatar, getBotAvatarMood } from './BotAvatar';
import { BrandMark } from './BrandMark';
import { Button, IconButton } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { ProviderIcon } from './ProviderIcon';

type SidebarGroupBy = 'status' | 'project';

const GROUP_STORAGE_KEY = 'pergel.sidebarGroupBy';

interface SidebarProps {
  open: boolean;
  platform: PergelPlatform;
  projects: Project[];
  activeProjectId: string | null;
  allTasks: Task[];
  chatTasks: Task[];
  bots: Bot[];
  runsByTask: Record<string, RunRecord[]>;
  orchestrations: Orchestration[];
  activeTaskId: string | null;
  activeOrchestrationId: string | null;
  activeView: 'stream' | 'diff' | 'commits' | 'orchestrate' | 'bot';
  activeBotId: string | 'new' | null;
  recentlyFinishedTaskIds: ReadonlySet<string>;
  clis: DetectedCli[];
  canPickDirectory: boolean;
  onToggleSidebar: () => void;
  onOpenPalette: () => void;
  onSelectProject: (projectId: string) => void;
  onPickDirectory: () => void;
  onOpenProjectPath: (path: string) => void;
  onNewTask: () => void;
  onNewTaskForProject: (projectId: string) => void;
  onOpenCommitsForProject: (projectId: string) => void;
  onOpenOrchestrateForProject: (projectId: string) => void;
  onSelectOrchestration: (orchestrationId: string) => void;
  onNewChat: () => void;
  onNewBot: () => void;
  onEditBot: (bot: Bot) => void;
  onDeleteBot: (botId: string) => Promise<void>;
  onSelectTask: (taskId: string) => void;
  onRenameTask: (taskId: string, title: string) => void;
  onDeleteTask: (taskId: string) => Promise<void>;
  onDeleteOrchestration?: (orchestrationId: string) => Promise<void>;
  onOpenInTerminal?: (cwd: string) => void;
  onRevealFolder?: (targetPath: string) => void;
  onRescanClis: () => void;
  onOpenSettings: () => void;
  rescanning?: boolean;
}

function readStoredGroupBy(): SidebarGroupBy {
  try {
    const val = window.localStorage.getItem(GROUP_STORAGE_KEY);
    if (val === 'project' || val === 'status') return val;
  } catch {
    // ignore storage errors
  }
  return 'status';
}

function BucketIcon({ bucket, size = 15 }: { bucket: TaskBucket; size?: number }) {
  switch (bucket) {
    case 'needs_you':
      return <CircleDot size={size} strokeWidth={1.7} style={{ color: 'var(--am)' }} className="shrink-0" />;
    case 'running':
      return (
        <LoaderCircle
          size={size}
          strokeWidth={1.7}
          className="pergel-spin shrink-0"
          style={{ color: 'var(--ac-fg)' }}
        />
      );
    case 'ready':
      return <CircleCheck size={size} strokeWidth={1.7} style={{ color: 'var(--gr)' }} className="shrink-0" />;
    case 'idle':
      return <CircleDashed size={size} strokeWidth={1.7} style={{ color: 'var(--fa)' }} className="shrink-0" />;
    case 'done':
      return <GitMerge size={size} strokeWidth={1.7} style={{ color: 'var(--fa)' }} className="shrink-0" />;
  }
}

function DiffCounts({ added, removed }: { added: number; removed: number }) {
  if (added === 0 && removed === 0) return null;
  return (
    <span className="mo tabular-nums shrink-0 whitespace-nowrap font-mono text-[11.5px]">
      <span style={{ color: 'var(--gr)' }}>+{added}</span>
      {removed > 0 && (
        <span className="ml-1" style={{ color: 'var(--rd)' }}>
          {'\u2212'}
          {removed}
        </span>
      )}
    </span>
  );
}

const STATUS_GROUP_META: ReadonlyArray<{ id: TaskBucket; label: string }> = [
  { id: 'needs_you', label: 'Needs you' },
  { id: 'running', label: 'Running' },
  { id: 'ready', label: 'Ready to review' },
  { id: 'idle', label: 'Idle' },
  { id: 'done', label: 'Done' },
];

export function Sidebar({
  open,
  platform,
  projects,
  activeProjectId,
  allTasks,
  chatTasks,
  bots,
  runsByTask,
  orchestrations,
  activeTaskId,
  activeOrchestrationId,
  activeView,
  activeBotId,
  recentlyFinishedTaskIds,
  clis,
  canPickDirectory,
  onToggleSidebar,
  onOpenPalette,
  onSelectProject,
  onPickDirectory,
  onOpenProjectPath,
  onNewTask,
  onNewTaskForProject,
  onOpenCommitsForProject,
  onOpenOrchestrateForProject,
  onSelectOrchestration,
  onNewChat,
  onNewBot,
  onEditBot,
  onDeleteBot,
  onSelectTask,
  onRenameTask,
  onDeleteTask,
  onDeleteOrchestration,
  onOpenInTerminal,
  onRevealFolder,
  onRescanClis,
  onOpenSettings,
  rescanning,
}: SidebarProps) {
  const [groupBy, setGroupBy] = useState<SidebarGroupBy>(readStoredGroupBy);
  const [showAllBots, setShowAllBots] = useState(false);
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [cliPopoverOpen, setCliPopoverOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [renamingTaskId, setRenamingTaskId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [cliPos, setCliPos] = useState<{
    left: number;
    bottom: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const cliBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(GROUP_STORAGE_KEY, groupBy);
    } catch {
      // ignore storage errors
    }
  }, [groupBy]);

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

  useLayoutEffect(() => {
    if (!cliPopoverOpen) {
      setCliPos(null);
      return;
    }
    const updatePosition = () => {
      const el = cliBtnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(304, vw - 20);
      const left = Math.max(10, Math.min(rect.left, vw - width - 10));
      const bottom = Math.max(10, vh - rect.top + 6);
      const maxHeight = Math.max(160, Math.min(420, rect.top - 16));
      setCliPos({ left, bottom, width, maxHeight });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [cliPopoverOpen]);

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const taskById = useMemo(() => {
    const map = new Map<string, Task>();
    for (const t of allTasks) map.set(t.id, t);
    return map;
  }, [allTasks]);

  const sortedBots = useMemo(() => {
    return [...bots].sort((a, b) => {
      const ta = taskById.get(a.taskId);
      const tb = taskById.get(b.taskId);
      const aRun = ta?.status === 'running' ? 1 : 0;
      const bRun = tb?.status === 'running' ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      const aTime = Math.max(Date.parse(a.updatedAt) || 0, Date.parse(ta?.updatedAt ?? '') || 0);
      const bTime = Math.max(Date.parse(b.updatedAt) || 0, Date.parse(tb?.updatedAt ?? '') || 0);
      return bTime - aTime;
    });
  }, [bots, taskById]);

  const visibleBots = useMemo(() => {
    if (showAllBots) return sortedBots;
    return sortedBots.filter((bot, idx) => {
      if (idx < 3) return true;
      if (activeView === 'bot' && activeBotId === bot.id) return true;
      if (activeTaskId && bot.taskId === activeTaskId) return true;
      return false;
    });
  }, [sortedBots, showAllBots, activeView, activeBotId, activeTaskId]);

  // Workspace and no-project chat tasks (bots live in the top Bots section).
  const nonBotTasks = useMemo(
    () =>
      allTasks
        .filter((t) => t.kind !== 'bot')
        .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)),
    [allTasks],
  );

  const groupedByStatus = useMemo(() => {
    const buckets: Record<TaskBucket, Task[]> = {
      needs_you: [],
      running: [],
      ready: [],
      idle: [],
      done: [],
    };
    for (const task of nonBotTasks) {
      buckets[getTaskBucket(task)].push(task);
    }
    return buckets;
  }, [nonBotTasks]);

  if (!open) return null;

  const readyCount = clis.filter((c) => c.installed).length;
  const hiddenBotsCount = Math.max(0, sortedBots.length - visibleBots.length);

  const openContextMenu = (e: React.MouseEvent, items: ContextMenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setCliPopoverOpen(false);
    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const commitTaskRename = (task: Task) => {
    const next = renameDraft.trim();
    setRenamingTaskId(null);
    if (next && next !== task.title) {
      onRenameTask(task.id, next);
    }
  };

  const buildTaskMenuItems = (task: Task): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        id: 'open',
        label: task.kind === 'chat' ? 'Open chat' : 'Open task',
        icon: <MessageSquare size={14} strokeWidth={1.6} />,
        onSelect: () => onSelectTask(task.id),
      },
      {
        id: 'rename',
        label: 'Rename',
        icon: <Pencil size={14} strokeWidth={1.6} />,
        onSelect: () => {
          setRenameDraft(task.title);
          setRenamingTaskId(task.id);
        },
      },
    ];

    if (task.kind === 'workspace' && task.worktreePath) {
      if (onOpenInTerminal) {
        items.push({
          id: 'terminal',
          label: 'Open in Terminal',
          icon: <Terminal size={14} strokeWidth={1.6} />,
          onSelect: () => onOpenInTerminal(task.worktreePath),
        });
      }
      if (onRevealFolder) {
        items.push({
          id: 'reveal',
          label: 'Reveal folder',
          icon: <FolderOpen size={14} strokeWidth={1.6} />,
          onSelect: () => onRevealFolder(task.worktreePath),
        });
      }
    }

    items.push(
      { type: 'separator', id: 'sep-del' },
      {
        id: 'delete',
        label: task.kind === 'chat' ? 'Delete chat' : 'Delete task',
        description:
          task.kind === 'workspace' && task.useWorktree && task.status !== 'settled'
            ? 'Removes worktree & branch'
            : undefined,
        icon: <Trash2 size={14} strokeWidth={1.6} />,
        danger: true,
        onSelect: () => {
          const isChat = task.kind === 'chat';
          setPendingDelete({
            title: isChat ? 'Delete chat?' : 'Delete task?',
            description: isChat
              ? `Are you sure you want to delete "${task.title}"? This action cannot be undone.`
              : task.useWorktree && task.status !== 'settled'
                ? `Are you sure you want to delete "${task.title}"? Its worktree and branch will be removed.`
                : `Are you sure you want to delete "${task.title}"? This action cannot be undone.`,
            confirmLabel: isChat ? 'Delete chat' : 'Delete task',
            onConfirm: () => onDeleteTask(task.id),
          });
        },
      },
    );

    return items;
  };

  const buildBotMenuItems = (bot: Bot): ContextMenuItem[] => [
    {
      id: 'open-bot-chat',
      label: 'Open chat',
      icon: <MessageSquare size={14} strokeWidth={1.6} />,
      onSelect: () => onSelectTask(bot.taskId),
    },
    {
      id: 'edit-bot',
      label: 'Edit bot',
      icon: <Settings size={14} strokeWidth={1.6} />,
      onSelect: () => onEditBot(bot),
    },
    { type: 'separator', id: 'sep-bot-del' },
    {
      id: 'delete-bot',
      label: 'Delete bot',
      icon: <Trash2 size={14} strokeWidth={1.6} />,
      danger: true,
      onSelect: () => {
        setPendingDelete({
          title: 'Delete bot?',
          description: `Are you sure you want to delete "${bot.name}"? Its conversation history will also be removed.`,
          confirmLabel: 'Delete bot',
          onConfirm: () => onDeleteBot(bot.id),
        });
      },
    },
  ];

  const renderStatusTaskRow = (task: Task) => {
    const selected =
      task.id === activeTaskId &&
      activeView !== 'commits' &&
      activeView !== 'orchestrate' &&
      activeView !== 'bot';
    const isRunning = task.status === 'running';
    const isRenaming = renamingTaskId === task.id;
    const projectLabel =
      task.kind === 'chat'
        ? 'Chat'
        : (task.projectId ? projectById.get(task.projectId)?.name : undefined) ?? 'Chat';
    const age = formatCompactAge(task.updatedAt);

    return (
      <button
        key={task.id}
        type="button"
        onClick={() => {
          if (!isRenaming) onSelectTask(task.id);
        }}
        onContextMenu={(e) => openContextMenu(e, buildTaskMenuItems(task))}
        className={`grid w-full grid-cols-[18px_1fr_auto] items-center gap-x-[9px] gap-y-[1px] rounded-[7px] p-2 text-left transition-colors ${
          selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
        }`}
      >
        <span className="grid place-items-center">
          <ProviderIcon provider={task.provider} size={15} />
        </span>
        {isRenaming ? (
          <input
            type="text"
            autoFocus
            value={renameDraft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitTaskRename(task)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTaskRename(task);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setRenamingTaskId(null);
              }
            }}
            className="h-5 w-full rounded-[4px] border px-1 text-[13px] font-medium outline-none"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--ac)',
              color: 'var(--ink)',
            }}
          />
        ) : (
          <span
            className="truncate text-[13.5px] font-medium leading-[1.3]"
            style={{ color: task.status === 'settled' ? 'var(--mu)' : 'var(--ink)' }}
          >
            {task.title}
          </span>
        )}
        {isRunning ? (
          <LoaderCircle
            size={13}
            strokeWidth={1.8}
            className="pergel-spin"
            style={{ color: 'var(--ac-fg)' }}
          />
        ) : (
          <span
            className="tabular-nums whitespace-nowrap text-[12px]"
            style={{ color: 'var(--fa)' }}
          >
            {age}
          </span>
        )}
        <span className="col-start-2 col-end-4 flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
          <span className="truncate">{projectLabel}</span>
          {task.status === 'error' && (
            <span className="shrink-0" style={{ color: 'var(--rd)' }}>
              Failed
            </span>
          )}
          <span className="flex-1" />
          <DiffCounts added={task.diffAdded} removed={task.diffRemoved} />
        </span>
      </button>
    );
  };

  const renderProjectTaskRow = (task: Task) => {
    const selected =
      task.id === activeTaskId &&
      activeView !== 'commits' &&
      activeView !== 'orchestrate' &&
      activeView !== 'bot';
    const bucket = getTaskBucket(task);
    const isRenaming = renamingTaskId === task.id;
    const age = formatCompactAge(task.updatedAt);

    return (
      <button
        key={task.id}
        type="button"
        onClick={() => {
          if (!isRenaming) onSelectTask(task.id);
        }}
        onContextMenu={(e) => openContextMenu(e, buildTaskMenuItems(task))}
        className={`grid w-full grid-cols-[18px_1fr_auto] items-center gap-x-[9px] gap-y-[1px] rounded-[7px] p-2 text-left transition-colors ${
          selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
        }`}
      >
        <span className="grid place-items-center">
          <BucketIcon bucket={bucket} size={15} />
        </span>
        {isRenaming ? (
          <input
            type="text"
            autoFocus
            value={renameDraft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitTaskRename(task)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTaskRename(task);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setRenamingTaskId(null);
              }
            }}
            className="h-5 w-full rounded-[4px] border px-1 text-[13px] font-medium outline-none"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--ac)',
              color: 'var(--ink)',
            }}
          />
        ) : (
          <span
            className="truncate text-[13.5px] font-medium leading-[1.3]"
            style={{ color: task.status === 'settled' ? 'var(--mu)' : 'var(--ink)' }}
          >
            {task.title}
          </span>
        )}
        {bucket === 'needs_you' ? (
          <span
            className="whitespace-nowrap text-[12px]"
            style={{ color: task.status === 'error' ? 'var(--rd)' : 'var(--am)' }}
          >
            {task.status === 'error' ? 'Failed' : 'Needs you'}
          </span>
        ) : (
          <span
            className="tabular-nums whitespace-nowrap text-[12px]"
            style={{ color: 'var(--fa)' }}
          >
            {age}
          </span>
        )}
        <span className="col-start-2 col-end-4 flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
          <ProviderIcon provider={task.provider} size={13} decorative />
          <span className="truncate">{PROVIDER_LABELS[task.provider]}</span>
          <span className="flex-1" />
          <DiffCounts added={task.diffAdded} removed={task.diffRemoved} />
        </span>
      </button>
    );
  };

  return (
    <aside
      className="pergel-sidebar relative z-10 flex h-full w-[252px] shrink-0 flex-col border-r lg:w-[288px]"
      style={{
        backgroundColor: 'var(--sd)',
        borderColor: 'var(--ln)',
      }}
    >
      {/* Top header */}
      <div
        className={`app-drag flex h-[48px] shrink-0 items-center gap-1 pr-2.5 ${
          platform === 'darwin' ? 'pl-[76px]' : 'pl-4'
        }`}
      >
        <BrandMark size={18} withWordmark />
        <span className="flex-1" />
        <IconButton
          onClick={onOpenPalette}
          title="Search commands and tasks"
          aria-label="Search"
          className="app-no-drag"
        >
          <Search size={15} strokeWidth={1.7} />
        </IconButton>
        <IconButton
          onClick={onToggleSidebar}
          title="Hide sidebar"
          aria-label="Hide sidebar"
          className="app-no-drag"
        >
          <PanelLeft size={15} strokeWidth={1.7} />
        </IconButton>
      </div>

      {/* Primary action */}
      <div className="shrink-0 px-3 pb-1">
        <Button
          variant="secondary"
          fullWidth
          onClick={() => {
            if (activeProjectId) {
              onNewTask();
            } else {
              onNewChat();
            }
          }}
        >
          <Plus size={15} strokeWidth={1.7} />
          <span>{activeProjectId ? 'New task' : 'New chat'}</span>
        </Button>
      </div>

      {/* Bots section */}
      <div className="max-h-[42%] shrink-0 overflow-x-hidden overflow-y-auto px-2 pb-1.5">
        <div className="mt-2 flex h-[30px] items-center gap-[7px] pr-1 pl-2 text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
          <span>Bots</span>
          {bots.length > 0 && (
            <span className="tabular-nums font-normal" style={{ color: 'var(--fa)' }}>
              {bots.length}
            </span>
          )}
          <span className="flex-1" />
          <IconButton
            size="sm"
            onClick={onNewBot}
            title="New bot"
            aria-label="New bot"
          >
            <Plus size={15} strokeWidth={1.7} />
          </IconButton>
        </div>

        {sortedBots.length === 0 ? (
          <button
            type="button"
            onClick={onNewBot}
            className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
            style={{ color: 'var(--fa)' }}
          >
            <Plus size={13.5} strokeWidth={1.6} />
            <span>Create a bot</span>
          </button>
        ) : (
          <div>
            {visibleBots.map((bot) => {
              const botTask = taskById.get(bot.taskId);
              const selected =
                (activeView === 'bot' && activeBotId === bot.id) ||
                (bot.taskId === activeTaskId &&
                  activeView !== 'commits' &&
                  activeView !== 'orchestrate' &&
                  activeView !== 'bot');
              const mood = getBotAvatarMood(botTask, recentlyFinishedTaskIds.has(bot.taskId));
              const latestAuthorRun = getLatestAuthorRun(runsByTask[bot.taskId]);
              const statusInfo = getBotStatusInfo(botTask, latestAuthorRun);
              const age = botTask ? formatCompactAge(botTask.updatedAt) : '';

              return (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() => onEditBot(bot)}
                  onContextMenu={(e) => openContextMenu(e, buildBotMenuItems(bot))}
                  className={`grid w-full min-w-0 grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-x-[10px] overflow-hidden rounded-[7px] px-2 py-[6px] text-left leading-[1.35] transition-colors ${
                    selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                  }`}
                >
                  <span className="row-span-2">
                    <BotAvatar avatar={bot.avatar} size={34} mood={mood} />
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                    <span
                      title={bot.name}
                      className="min-w-0 truncate text-[13.5px] font-medium"
                      style={{ color: 'var(--ink)' }}
                    >
                      {bot.name}
                    </span>
                    {bot.role && (
                      <span
                        title={bot.role}
                        className="min-w-0 shrink-[2] truncate text-[12.5px]"
                        style={{ color: 'var(--mu)' }}
                      >
                        {bot.role}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-[12px]" style={{ color: 'var(--fa)' }}>
                    {statusInfo.isRunning ? (
                      <LoaderCircle
                        size={13}
                        strokeWidth={1.8}
                        className="pergel-spin"
                        style={{ color: 'var(--ac-fg)' }}
                      />
                    ) : (
                      age
                    )}
                  </span>
                  <span
                    className="col-start-2 col-end-4 truncate text-[12.5px]"
                    style={{
                      color:
                        statusInfo.tone === 'error'
                          ? 'var(--rd)'
                          : statusInfo.tone === 'waiting'
                            ? 'var(--am)'
                            : statusInfo.tone === 'running'
                              ? 'var(--ac-fg)'
                              : statusInfo.tone === 'ok'
                                ? 'var(--gr)'
                                : 'var(--mu)',
                    }}
                  >
                    {statusInfo.label}
                  </span>
                </button>
              );
            })}

            {(hiddenBotsCount > 0 || (showAllBots && sortedBots.length > 3)) && (
              <button
                type="button"
                onClick={() => setShowAllBots((v) => !v)}
                className="w-full rounded-[7px] py-[5px] pr-2 pl-[52px] text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
                style={{ color: 'var(--fa)' }}
              >
                {showAllBots ? 'Show less' : `Show ${hiddenBotsCount} more`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Status / Project switch */}
      <div
        className="mx-3 mt-1.5 flex shrink-0 rounded-[7px] p-[2px]"
        role="group"
        aria-label="Group tasks by"
        style={{ backgroundColor: 'var(--sl)' }}
      >
        {(['status', 'project'] as const).map((mode) => {
          const active = groupBy === mode;
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={active}
              onClick={() => setGroupBy(mode)}
              className={`h-[24px] flex-1 rounded-[5px] text-center text-[13px] transition-colors ${
                active ? 'bg-[var(--bb)]' : 'hover:bg-[var(--hv)] hover:text-[var(--ink)]'
              }`}
              style={{
                color: active ? 'var(--ink)' : 'var(--mu)',
                fontWeight: active ? 500 : 400,
                boxShadow: active ? '0 1px 2px rgba(0, 0, 0, 0.16)' : 'none',
              }}
            >
              {mode === 'status' ? 'Status' : 'Project'}
            </button>
          );
        })}
      </div>

      {/* Grouped tasks list */}
      <nav className="flex-1 overflow-y-auto px-2 pt-1 pb-3">
        {groupBy === 'status' ? (
          <>
            {STATUS_GROUP_META.map(({ id, label }) => {
              const items = groupedByStatus[id];
              if (items.length === 0) return null;
              return (
                <div key={id}>
                  <div
                    className="mt-2.5 flex h-[30px] items-center gap-[7px] pr-1 pl-2 text-[13px] font-[550]"
                    style={{ color: 'var(--ink)' }}
                  >
                    <BucketIcon bucket={id} size={15} />
                    <span>{label}</span>
                    <span className="tabular-nums font-normal" style={{ color: 'var(--fa)' }}>
                      {items.length}
                    </span>
                  </div>
                  <div className="space-y-0.5">{items.map(renderStatusTaskRow)}</div>
                </div>
              );
            })}

            {nonBotTasks.length === 0 && (
              <div className="px-2 py-4 text-[12.5px]" style={{ color: 'var(--fa)' }}>
                No tasks yet. Start a task or open a repository.
              </div>
            )}
          </>
        ) : (
          <>
            {projects.map((project) => {
              const pTasks = nonBotTasks.filter(
                (t) => t.projectId === project.id && t.kind === 'workspace',
              );
              const pOrchs = orchestrations.filter((o) => o.projectId === project.id);
              const isCurrentProject = project.id === activeProjectId;

              return (
                <div key={project.id} className="group/proj">
                  <div className="mt-2.5 flex h-[30px] items-center gap-1 pr-1 pl-2">
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className="-ml-1.5 min-w-0 flex-1 truncate rounded-[6px] px-1.5 py-0.5 text-left text-[13px] font-[550] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
                      style={{ color: isCurrentProject ? 'var(--ink)' : 'var(--mu)' }}
                    >
                      {project.name}
                    </button>
                    <div
                      className={`flex shrink-0 items-center gap-0.5 ${
                        isCurrentProject
                          ? 'opacity-100'
                          : 'opacity-0 focus-within:opacity-100 group-hover/proj:opacity-100'
                      }`}
                    >
                      <IconButton
                        size="sm"
                        onClick={() => onOpenCommitsForProject(project.id)}
                        title={`Review commits in ${project.name}`}
                        aria-label={`Review commits in ${project.name}`}
                        active={activeView === 'commits' && isCurrentProject}
                      >
                        <GitCommitHorizontal size={13} strokeWidth={1.6} />
                      </IconButton>
                      <IconButton
                        size="sm"
                        onClick={() => onOpenOrchestrateForProject(project.id)}
                        title={`Orchestrate in ${project.name}`}
                        aria-label={`Orchestrate in ${project.name}`}
                        active={
                          activeView === 'orchestrate' &&
                          isCurrentProject &&
                          !activeOrchestrationId
                        }
                      >
                        <Layers size={13} strokeWidth={1.6} />
                      </IconButton>
                      <IconButton
                        size="sm"
                        onClick={() => onNewTaskForProject(project.id)}
                        title={`New task in ${project.name}`}
                        aria-label={`New task in ${project.name}`}
                      >
                        <Plus size={14} strokeWidth={1.7} />
                      </IconButton>
                    </div>
                  </div>

                  {pOrchs.map((orc) => {
                    const done = orc.subtasks.filter((s) => s.status === 'done').length;
                    const selected =
                      activeView === 'orchestrate' && activeOrchestrationId === orc.id;
                    return (
                      <button
                        key={orc.id}
                        type="button"
                        onClick={() => onSelectOrchestration(orc.id)}
                        onContextMenu={(e) => {
                          const menuItems: ContextMenuItem[] = [
                            {
                              id: 'open-plan',
                              label: 'Open plan',
                              icon: <Layers size={14} strokeWidth={1.6} />,
                              onSelect: () => onSelectOrchestration(orc.id),
                            },
                          ];
                          if (onDeleteOrchestration) {
                            menuItems.push(
                              { type: 'separator', id: 'sep-orch-del' },
                              {
                                id: 'delete-plan',
                                label: 'Delete plan',
                                icon: <Trash2 size={14} strokeWidth={1.6} />,
                                danger: true,
                                onSelect: () => {
                                  setPendingDelete({
                                    title: 'Delete plan?',
                                    description: `Are you sure you want to delete "${orc.title}"? This action cannot be undone.`,
                                    confirmLabel: 'Delete plan',
                                    onConfirm: () => onDeleteOrchestration(orc.id),
                                  });
                                },
                              },
                            );
                          }
                          openContextMenu(e, menuItems);
                        }}
                        className={`flex h-[34px] w-full items-center gap-2 rounded-[7px] px-2 text-left transition-colors ${
                          selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                        }`}
                      >
                        <Layers
                          size={14}
                          strokeWidth={1.6}
                          className="shrink-0"
                          style={{
                            color:
                              orc.status === 'running' || orc.status === 'planning'
                                ? 'var(--ac-fg)'
                                : orc.status === 'completed'
                                  ? 'var(--gr)'
                                  : 'var(--mu)',
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                          {orc.title}
                        </span>
                        <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--fa)' }}>
                          {orc.status === 'awaiting_approval'
                            ? 'plan'
                            : orc.status === 'planning'
                              ? '…'
                              : `${done}/${orc.subtasks.length}`}
                        </span>
                      </button>
                    );
                  })}

                  <div className="space-y-0.5">{pTasks.map(renderProjectTaskRow)}</div>

                  {pTasks.length === 0 && pOrchs.length === 0 && (
                    <div className="px-2 py-1 text-[12px]" style={{ color: 'var(--fa)' }}>
                      No tasks
                    </div>
                  )}
                </div>
              );
            })}

            {/* No-project chats */}
            <div>
              <div className="mt-2.5 flex h-[30px] items-center gap-1 pr-1 pl-2">
                <span className="text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
                  Chats
                </span>
                <span className="flex-1" />
                <IconButton
                  size="sm"
                  onClick={onNewChat}
                  title="New chat"
                  aria-label="New chat"
                >
                  <Plus size={14} strokeWidth={1.7} />
                </IconButton>
              </div>
              {chatTasks.length === 0 ? (
                <button
                  type="button"
                  onClick={onNewChat}
                  className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
                  style={{ color: 'var(--fa)' }}
                >
                  <span>Start a chat</span>
                </button>
              ) : (
                <div className="space-y-0.5">{chatTasks.map(renderProjectTaskRow)}</div>
              )}
            </div>

            {/* Open repository */}
            <div className="mt-3 px-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (canPickDirectory) onPickDirectory();
                    else setShowManualAdd((v) => !v);
                  }}
                  className="flex h-[32px] min-w-0 flex-1 items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
                  style={{ color: 'var(--mu)' }}
                >
                  <FolderOpen size={14} strokeWidth={1.6} />
                  <span className="truncate">Open repository…</span>
                </button>
                {canPickDirectory && (
                  <button
                    type="button"
                    onClick={() => setShowManualAdd((v) => !v)}
                    className="h-[32px] shrink-0 rounded-[7px] px-2 text-[12px] transition-colors hover:bg-[var(--hv)]"
                    style={{ color: 'var(--fa)' }}
                  >
                    Path
                  </button>
                )}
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
                  className="mt-1.5 flex items-center gap-1 px-1"
                >
                  <input
                    type="text"
                    autoFocus
                    value={manualPath}
                    onChange={(e) => setManualPath(e.target.value)}
                    placeholder="C:\path\to\repo"
                    className="no-ligatures h-7 min-w-0 flex-1 rounded-[6px] border px-2 font-mono text-[11.5px] outline-none focus:border-[var(--ac)]"
                    style={{
                      backgroundColor: 'var(--in)',
                      borderColor: 'var(--l2)',
                      color: 'var(--ink)',
                    }}
                  />
                  <Button type="submit" variant="primary" size="sm" disabled={!manualPath.trim()}>
                    Add
                  </Button>
                </form>
              )}
            </div>
          </>
        )}
      </nav>

      {/* Sidebar footer */}
      <div
        className="relative flex h-[46px] shrink-0 items-center gap-0.5 border-t px-2"
        style={{ borderColor: 'var(--ln)' }}
      >
        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex h-[32px] items-center gap-2 rounded-[7px] px-2 text-[13px] transition-colors hover:bg-[var(--hv)]"
          style={{ color: 'var(--ink)' }}
        >
          <Settings size={15} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
          <span>Settings</span>
        </button>

        <span className="flex-1" />

        <div className="relative">
          <button
            ref={cliBtnRef}
            type="button"
            data-cli-popover-trigger=""
            aria-expanded={cliPopoverOpen}
            onClick={() => setCliPopoverOpen((v) => !v)}
            title={`${readyCount} ${readyCount === 1 ? 'CLI' : 'CLIs'} ready`}
            aria-label={`${readyCount} ${readyCount === 1 ? 'CLI' : 'CLIs'} ready`}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[7px] px-1.5 text-[12px] transition-colors ${
              cliPopoverOpen ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
            }`}
            style={{ color: cliPopoverOpen ? 'var(--ink)' : 'var(--mu)' }}
          >
            <span
              className="inline-block h-[6px] w-[6px] rounded-full"
              style={{
                backgroundColor: readyCount > 0 ? 'var(--gr)' : 'var(--am)',
              }}
            />
            <span className="tabular-nums">{readyCount}</span>
          </button>

          {cliPopoverOpen &&
            cliPos &&
            createPortal(
              <>
                <div className="fixed inset-0 z-[70]" onClick={() => setCliPopoverOpen(false)} />
                <div
                  data-cli-popover=""
                  role="dialog"
                  aria-label="Local coding CLIs"
                  className="pergel-popover-up fixed z-[80] overflow-y-auto rounded-[11px] border p-2"
                  style={
                    {
                      left: `${cliPos.left}px`,
                      bottom: `${cliPos.bottom}px`,
                      width: `${cliPos.width}px`,
                      maxHeight: `${cliPos.maxHeight}px`,
                      '--popover-origin': 'bottom left',
                      backgroundColor: 'var(--in)',
                      borderColor: 'var(--l2)',
                      boxShadow: 'var(--shadow-popover)',
                    } as React.CSSProperties
                  }
                >
                  <div className="mb-1.5 flex items-center justify-between px-1.5">
                    <span className="text-[12.5px] font-[550]" style={{ color: 'var(--ink)' }}>
                      Local coding CLIs
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={rescanning}
                      onClick={onRescanClis}
                    >
                      <RefreshCw size={11.5} strokeWidth={1.7} className={rescanning ? 'pergel-spin' : ''} />
                      <span>{rescanning ? 'Scanning…' : 'Rescan'}</span>
                    </Button>
                  </div>
                  <div className="space-y-1">
                    {PROVIDER_ORDER.map((id) => {
                      const cli = clis.find((c) => c.id === id);
                      const installed = Boolean(cli?.installed);
                      return (
                        <div
                          key={id}
                          className="rounded-[7px] px-2 py-1.5"
                          style={{ backgroundColor: 'var(--pn)' }}
                        >
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="flex items-center gap-1.5 font-medium">
                              <ProviderIcon provider={id} size={13} decorative />
                              <span style={{ color: installed ? 'var(--ink)' : 'var(--fa)' }}>
                                {PROVIDER_LABELS[id]}
                              </span>
                            </span>
                            <span className="tabular-nums text-[11px]" style={{ color: 'var(--fa)' }}>
                              {installed ? (cli?.version ?? 'installed') : 'missing'}
                            </span>
                          </div>
                          {cli?.resolvedPath && (
                            <div
                              className="no-ligatures mt-0.5 truncate font-mono text-[10.5px]"
                              style={{ color: 'var(--fa)' }}
                            >
                              {cli.resolvedPath}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>,
              document.body,
            )}
        </div>

        {activeProjectId && (
          <IconButton
            onClick={() => onOpenOrchestrateForProject(activeProjectId)}
            title="Orchestrate"
            aria-label="Orchestrate"
            active={activeView === 'orchestrate'}
          >
            <Layers size={15} strokeWidth={1.6} />
          </IconButton>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.title ?? ''}
        description={pendingDelete?.description ?? ''}
        confirmLabel={pendingDelete?.confirmLabel ?? 'Delete'}
        danger
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setPendingDelete(null);
        }}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeleteBusy(true);
          try {
            await pendingDelete.onConfirm();
          } finally {
            setDeleteBusy(false);
            setPendingDelete(null);
          }
        }}
      />
    </aside>
  );
}
