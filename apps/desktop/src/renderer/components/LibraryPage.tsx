import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CircleDot, GitPullRequest, GitPullRequestDraft, LoaderCircle, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { Artifact, Orchestration, Project, ProjectIssue, PullRequest, Task } from '@kumpanya/protocol';
import { nameOf, useFileLinks } from '../lib/fileLinks';
import type { GithubLists, LibraryTab } from '../lib/library';
import { getPullRequestState } from '../lib/pullRequests';
import { formatCompactAge } from '../lib/time';
import { Button, IconButton } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { FileIcon } from './FileIcon';
import { ProviderIcon } from './ProviderIcon';
import { Select } from './Select';
import { PAGE_RE, PICTURE_RE, Preview } from './Versions';

const ALL = 'all';
const CARDS_AT_ONCE = 60;
const HINTS: Record<LibraryTab, string> = {
  pulls: 'Search by title, number or branch',
  issues: 'Search by title, number or label',
  artifacts: 'Search by file or task',
  archive: 'Search by title',
};

interface LibraryPageProps {
  tab: LibraryTab;
  github: GithubLists;
  projects: readonly Project[];
  tasks: readonly Task[];
  orchestrations: readonly Orchestration[];
  onSelectTask: (taskId: string) => void;
  onSelectPlan: (planId: string) => void;
  onFixChecks: (taskId: string) => void;
  /** Resolves once the issue is in the message box, or could not be read. */
  onStartIssue: (projectId: string, number: number) => Promise<void>;
  onOpenArtifact: (taskId: string, path: string) => void;
  onRestore: (taskId: string) => void;
  onDelete: (taskId: string) => Promise<void>;
}

/** Pull requests, issues, artifacts and archived tasks of all projects. The tabs are in the title bar. */
export function LibraryPage(props: LibraryPageProps) {
  const { tab, github, projects } = props;
  const [query, setQuery] = useState('');
  const [projectId, setProjectId] = useState(ALL);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const isWanted = (id: string | null | undefined, text: string) => {
    const lower = text.toLowerCase();
    return (projectId === ALL || id === projectId) && words.every((word) => lower.includes(word));
  };
  const isGithub = tab === 'pulls' || tab === 'issues';
  const list = { ...props, isWanted, isFiltered: words.length > 0 || projectId !== ALL };

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
      <div className="mx-auto w-full max-w-[1168px] px-6 pt-4 pb-12">
        <div className="flex items-center gap-2">
          <label
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[8px] border px-2.5 focus-within:border-[var(--ac)]"
            style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)' }}
          >
            <Search size={14} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--mu)' }} />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search"
              placeholder={HINTS[tab]}
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--fa)]"
              style={{ color: 'var(--ink)' }}
            />
          </label>
          {projects.length > 1 && (
            <Select
              ariaLabel="Project"
              value={projectId}
              onChange={setProjectId}
              minMenuWidth={180}
              className="max-w-[200px] shrink-0"
              options={[{ value: ALL, label: 'All projects' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
            />
          )}
          {isGithub && (
            <IconButton disabled={github.loading} onClick={github.refresh} title="Refresh" aria-label="Refresh">
              <RefreshCw size={14} strokeWidth={1.7} className={github.loading ? 'kumpanya-spin' : ''} />
            </IconButton>
          )}
        </div>
        {tab === 'pulls' && <Pulls {...list} />}
        {tab === 'issues' && <Issues {...list} />}
        {tab === 'artifacts' && <Artifacts {...list} />}
        {tab === 'archive' && <Archived {...list} />}
      </div>
    </div>
  );
}

type ListProps = LibraryPageProps & {
  isWanted: (projectId: string | null | undefined, text: string) => boolean;
  isFiltered: boolean;
};

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-center pt-6">
      <p className="kumpanya-glass px-3 py-2 text-center text-[13px] leading-[1.5]" style={{ color: 'var(--mu)' }}>
        {children}
      </p>
    </div>
  );
}

function Problems({ texts }: { texts: readonly (string | null)[] }) {
  return texts
    .filter((text) => text !== null)
    .map((text) => (
      <p key={text} role="alert" className="px-2.5 pt-3 text-[13px] break-words" style={{ color: 'var(--rd)' }}>
        {text}
      </p>
    ));
}

function Group({ title, children }: { title?: string; children: React.ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section aria-label={title} className="kumpanya-glass kumpanya-glass-list pt-4">
      {title && (
        <h2 className="pb-1.5 text-[12px] font-[550]" style={{ color: 'var(--mu)' }}>
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

function Row({
  icon,
  title,
  detail,
  state,
  color,
  at,
  onOpen,
  openTitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  state?: string;
  color?: string;
  at: string;
  onOpen: () => void;
  openTitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="-mx-2.5 flex min-h-14 items-center gap-3 rounded-[8px] pr-2.5 transition-colors hover:bg-[var(--hv)]">
      <button
        type="button"
        title={openTitle}
        onClick={onOpen}
        className="grid min-w-0 flex-1 grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-x-3 py-2 pl-2.5 text-left text-[13px] @min-[720px]:grid-cols-[16px_minmax(0,1fr)_132px_40px]"
      >
        <span className="grid place-items-center">{icon}</span>
        <span className="min-w-0">
          <span className="block truncate font-medium" style={{ color: 'var(--ink)' }}>
            {title}
          </span>
          <span className="mt-0.5 flex min-w-0 gap-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
            <span className="truncate">{detail}</span>
            {state && (
              <span className="shrink-0 @min-[720px]:hidden" style={{ color }}>
                {state}
              </span>
            )}
          </span>
        </span>
        <span className="hidden truncate text-[12px] @min-[720px]:block" style={{ color }}>
          {state}
        </span>
        <span className="tabular-nums text-right text-[12px]" style={{ color: 'var(--fa)' }}>
          {formatCompactAge(at)}
        </span>
      </button>
      <span className="flex shrink-0 items-center justify-end gap-1 @min-[720px]:w-[132px]">{children}</span>
    </div>
  );
}

const nameIn = (projects: readonly Project[], id: string | null | undefined) =>
  projects.find((p) => p.id === id)?.name ?? 'Chat';
const openPage = (url: string) => window.open(url, '_blank');

/** One that somebody else, or a machine, has to act on first. */
const isWaiting = (pr: PullRequest) => pr.checks !== 'failed' && pr.review !== 'changes' && (pr.draft || pr.checks === 'running');

function Pulls({ github, projects, tasks, orchestrations, isWanted, isFiltered, ...on }: ListProps) {
  const all = github.pulls?.items ?? [];
  const shown = all.filter((pr) => isWanted(pr.projectId, `#${pr.number} ${pr.title} ${pr.branch}`));
  const draw = (pr: PullRequest) => {
    const { label, color } = getPullRequestState(pr);
    const task =
      tasks.find((t) => t.prUrl === pr.url) ??
      tasks.find((t) => t.projectId === pr.projectId && t.branchName === pr.branch);
    const plan = task && orchestrations.find((o) => o.resultTaskId === task.id);
    const Icon = pr.draft ? GitPullRequestDraft : GitPullRequest;
    return (
      <Row
        key={pr.url}
        icon={<Icon size={16} strokeWidth={1.7} style={{ color }} />}
        title={pr.title}
        detail={`${nameIn(projects, pr.projectId)} #${pr.number}${
          plan ? `, from the plan "${plan.title}"` : task ? `, from the task "${task.title}"` : ''
        }`}
        state={label}
        color={color}
        at={pr.updatedAt}
        openTitle={`Open #${pr.number} on GitHub`}
        onOpen={() => openPage(pr.url)}
      >
        {task && pr.checks === 'failed' ? (
          <Button size="sm" title="Puts what the failed checks say into its message box" onClick={() => on.onFixChecks(task.id)}>
            Give to the bot
          </Button>
        ) : plan ? (
          <Button size="sm" onClick={() => on.onSelectPlan(plan.id)}>
            Go to the plan
          </Button>
        ) : task ? (
          <Button size="sm" onClick={() => on.onSelectTask(task.id)}>
            Go to the task
          </Button>
        ) : (
          <Button size="sm" onClick={() => openPage(pr.url)}>
            Open on GitHub
          </Button>
        )}
      </Row>
    );
  };
  return (
    <>
      <Problems texts={[github.errors.pulls, ...(github.pulls?.errors ?? [])]} />
      <Group title="Needs you">{shown.filter((pr) => !isWaiting(pr)).map(draw)}</Group>
      <Group title="Waiting for others">{shown.filter(isWaiting).map(draw)}</Group>
      <GithubNote github={github} kind="pulls" what="pull requests" count={shown.length} isFiltered={isFiltered && all.length > 0} />
    </>
  );
}

function Issues({ github, projects, isWanted, isFiltered, ...on }: ListProps) {
  const [starting, setStarting] = useState<string | null>(null);
  const all = github.issues?.items ?? [];
  const shown = all.filter((i) => isWanted(i.projectId, `#${i.number} ${i.title} ${i.labels.join(' ')}`));
  const draw = (issue: ProjectIssue) => {
    const { taskId, planId } = issue;
    const color = taskId || planId ? 'var(--ac-fg)' : 'var(--gr)';
    return (
      <Row
        key={issue.url}
        icon={<CircleDot size={16} strokeWidth={1.7} style={{ color }} />}
        title={issue.title}
        detail={[`#${issue.number}`, ...issue.labels].join(', ')}
        state={planId ? 'A plan works on it' : taskId ? 'A task works on it' : undefined}
        color={color}
        at={issue.updatedAt}
        openTitle={`Open #${issue.number} on GitHub`}
        onOpen={() => openPage(issue.url)}
      >
        {planId ? (
          <Button size="sm" onClick={() => on.onSelectPlan(planId)}>
            Go to the plan
          </Button>
        ) : taskId ? (
          <Button size="sm" onClick={() => on.onSelectTask(taskId)}>
            Go to the task
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={starting !== null}
            title="Puts the issue into the message box of a new task"
            onClick={() => {
              setStarting(issue.url);
              void on.onStartIssue(issue.projectId, issue.number).finally(() => setStarting(null));
            }}
          >
            {starting === issue.url && <LoaderCircle size={12} strokeWidth={1.7} className="kumpanya-spin" />}
            <span>Start a task</span>
          </Button>
        )}
      </Row>
    );
  };
  return (
    <>
      <Problems texts={[github.errors.issues, ...(github.issues?.errors ?? [])]} />
      {projects.map((project) => (
        <Group key={project.id} title={project.name}>
          {shown.filter((issue) => issue.projectId === project.id).map(draw)}
        </Group>
      ))}
      <GithubNote github={github} kind="issues" what="issues" count={shown.length} isFiltered={isFiltered && all.length > 0} />
    </>
  );
}

function GithubNote({
  github,
  kind,
  what,
  count,
  isFiltered,
}: {
  github: GithubLists;
  kind: 'pulls' | 'issues';
  what: string;
  count: number;
  isFiltered: boolean;
}) {
  const list = github[kind];
  if (count > 0) return null;
  if (isFiltered) return <Note>Nothing matches.</Note>;
  if (!list) return github.loading ? <Note>Asking GitHub…</Note> : null;
  if (list.errors.length > 0) return null;
  return <Note>{list.githubProjects === 0 ? 'None of your projects is on GitHub.' : `No open ${what}.`}</Note>;
}

const KINDS = [
  { id: 'all', label: 'All', fits: () => true },
  { id: 'pages', label: 'Pages', fits: (path: string) => PAGE_RE.test(path) },
  { id: 'pictures', label: 'Pictures', fits: (path: string) => PICTURE_RE.test(path) },
  { id: 'documents', label: 'Documents', fits: (path: string) => !PAGE_RE.test(path) && !PICTURE_RE.test(path) },
] as const;

function Artifacts({ tasks, projects, isWanted, onOpenArtifact }: ListProps) {
  const [kindId, setKindId] = useState<(typeof KINDS)[number]['id']>('all');
  const [limit, setLimit] = useState(CARDS_AT_ONCE);
  const all = useMemo(
    () =>
      tasks
        .flatMap((task) => (task.artifacts ?? []).map((artifact) => ({ task, artifact })))
        .sort((a, b) => b.artifact.at.localeCompare(a.artifact.at)),
    [tasks],
  );
  if (all.length === 0) {
    return <Note>Nothing here yet. Pages, documents and pictures your bots make are collected here.</Note>;
  }
  const kind = KINDS.find((k) => k.id === kindId)!;
  const shown = all.filter(
    ({ task, artifact }) => kind.fits(artifact.path) && isWanted(task.projectId, `${artifact.path} ${task.title}`),
  );
  return (
    <>
      <div role="group" aria-label="Kind" className="flex flex-wrap gap-1 pt-2">
        {KINDS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={kindId === id}
            onClick={() => setKindId(id)}
            className={`h-7 rounded-[8px] px-2.5 text-[12px] font-medium transition-colors ${
              kindId === id ? 'bg-[var(--sl)] text-[var(--ink)]' : 'text-[var(--mu)] hover:bg-[var(--hv)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {shown.length === 0 && <Note>Nothing matches.</Note>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(224px,1fr))] gap-x-4 gap-y-6 pt-4">
        {shown.slice(0, limit).map(({ task, artifact }) => (
          <ArtifactCard
            key={`${task.id}:${artifact.path}`}
            task={task}
            artifact={artifact}
            detail={[task.projectId && nameIn(projects, task.projectId), task.title].filter(Boolean).join(', ')}
            onOpen={() => onOpenArtifact(task.id, artifact.path)}
          />
        ))}
      </div>
      {shown.length > limit && (
        <div className="flex justify-center pt-6">
          <Button onClick={() => setLimit(limit + CARDS_AT_ONCE)}>Show more</Button>
        </div>
      )}
    </>
  );
}

/** Pages run, so only the cards on screen hold one. */
function useOnScreen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [isOnScreen, setIsOnScreen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setIsOnScreen(entry!.isIntersecting), {
      rootMargin: '200px',
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return isOnScreen;
}

function ArtifactCard({
  task,
  artifact: { path, at },
  detail,
  onOpen,
}: {
  task: Task;
  artifact: Artifact;
  detail: string;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const isOnScreen = useOnScreen(ref);
  const getAddress = useFileLinks()?.getAddress;
  const hasPicture = PAGE_RE.test(path) || PICTURE_RE.test(path);
  const [address, setAddress] = useState<string | null>();
  useEffect(() => {
    if (!isOnScreen || !hasPicture) return;
    let active = true;
    getAddress?.(path, task.id).then(
      (url) => active && setAddress(url),
      () => active && setAddress(null),
    );
    return () => {
      active = false;
    };
  }, [isOnScreen, hasPicture, getAddress, path, task.id, task.updatedAt]);

  return (
    <button ref={ref} type="button" title={`Open ${path}`} onClick={onOpen} className="kumpanya-glass group/card min-w-0 text-left in-data-[picture]:p-2">
      <span
        className="grid aspect-[16/10] place-items-center overflow-hidden rounded-[8px] border transition-colors group-hover/card:border-[var(--fa)]"
        style={{ borderColor: 'var(--l2)', backgroundColor: 'var(--pn)', color: 'var(--mu)' }}
      >
        {hasPicture && address ? (
          isOnScreen && (
            <span className="block h-full w-full">
              <Preview path={path} address={address} />
            </span>
          )
        ) : hasPicture && address === undefined ? null : (
          <FileIcon path={path} size={28} />
        )}
      </span>
      <span className="mt-2 flex items-baseline gap-2 text-[13px]">
        <span className="min-w-0 flex-1 truncate font-medium" style={{ color: 'var(--ink)' }}>
          {nameOf(path)}
        </span>
        <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--fa)' }}>
          {formatCompactAge(at)}
        </span>
      </span>
      <span className="mt-0.5 block truncate text-[12px]" style={{ color: 'var(--mu)' }}>
        {address === null ? 'This file is gone' : detail}
      </span>
    </button>
  );
}

function Archived({ tasks, projects, isWanted, onSelectTask, onRestore, onDelete }: ListProps) {
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [busy, setBusy] = useState(false);
  const all = tasks.filter((t) => t.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = all.filter((t) => isWanted(t.projectId, t.title));
  return (
    <>
      {shown.length === 0 && (
        <Note>{all.length > 0 ? 'Nothing matches.' : 'Nothing here yet. Right-click a task to archive it.'}</Note>
      )}
      <Group>
        {shown.map((task) => (
          <Row
            key={task.id}
            icon={<ProviderIcon provider={task.provider} size={16} />}
            title={task.title}
            detail={nameIn(projects, task.projectId)}
            at={task.updatedAt}
            onOpen={() => onSelectTask(task.id)}
          >
            <Button size="sm" title="Move back to the list" onClick={() => onRestore(task.id)}>
              Restore
            </Button>
            <IconButton size="sm" title="Delete" aria-label={`Delete ${task.title}`} onClick={() => setDeleting(task)}>
              <Trash2 size={14} strokeWidth={1.7} />
            </IconButton>
          </Row>
        ))}
      </Group>
      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.kind === 'chat' ? 'Delete chat?' : 'Delete task?'}
        description={`"${deleting?.title}" cannot be brought back.${
          deleting?.useWorktree && deleting.status !== 'settled' ? ' Its worktree and branch are removed too.' : ''
        }`}
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          setBusy(true);
          await onDelete(deleting!.id);
          setBusy(false);
          setDeleting(null);
        }}
      />
    </>
  );
}
