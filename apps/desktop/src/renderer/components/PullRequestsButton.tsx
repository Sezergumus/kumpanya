import React, { useState } from 'react';
import { GitPullRequest, GitPullRequestDraft, MessageSquare, RefreshCw } from 'lucide-react';
import type { Project, PullRequest, PullRequestList, Task } from '@kumpanya/protocol';
import { formatCompactAge } from '../lib/time';
import { IconButton } from './Button';
import { FooterPopover } from './FooterPopover';

interface PullRequestsButtonProps {
  projects: Project[];
  tasks: Task[];
  onLoad: () => Promise<PullRequestList>;
  onSelectTask: (taskId: string) => void;
}

/** The one thing worth knowing about a pull request, most urgent first. */
function getState(pr: PullRequest): { label: string; color: string } {
  if (pr.checks === 'failed') return { label: 'Checks failed', color: 'var(--rd)' };
  if (pr.review === 'changes') return { label: 'Changes requested', color: 'var(--am)' };
  if (pr.draft) return { label: 'Draft', color: 'var(--fa)' };
  if (pr.checks === 'running') return { label: 'Checks running', color: 'var(--ac-fg)' };
  if (pr.review === 'approved') return { label: 'Approved', color: 'var(--gr)' };
  if (pr.checks === 'passed') return { label: 'Checks passed', color: 'var(--gr)' };
  return { label: 'Open', color: 'var(--mu)' };
}

/** Open pull requests of every GitHub project. GitHub is asked only when the panel opens. */
export function PullRequestsButton({ projects, tasks, onLoad, onSelectTask }: PullRequestsButtonProps) {
  const [list, setList] = useState<PullRequestList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      setList(await onLoad());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load pull requests');
    } finally {
      setLoading(false);
    }
  };

  const problems = error ? [error] : (list?.errors ?? []);
  const emptyText =
    list && list.items.length === 0 && problems.length === 0
      ? list.githubProjects === 0
        ? 'None of your projects is on GitHub.'
        : 'No open pull requests.'
      : null;

  return (
    <FooterPopover
      icon={<GitPullRequest size={16} strokeWidth={1.7} />}
      label="Pull requests"
      width={392}
      onOpen={() => void load()}
    >
      {(close) => (
        <>
          <div className="flex items-center justify-between pt-0.5">
            <span style={{ color: 'var(--mu)' }}>Open pull requests</span>
            <IconButton
              size="sm"
              disabled={loading}
              onClick={() => void load()}
              title="Refresh pull requests"
              aria-label="Refresh pull requests"
            >
              <RefreshCw size={13} strokeWidth={1.7} className={loading ? 'kumpanya-spin' : ''} />
            </IconButton>
          </div>

          {problems.map((problem) => (
            <p key={problem} role="alert" className="mt-1.5 text-[12.5px] break-words" style={{ color: 'var(--rd)' }}>
              {problem}
            </p>
          ))}
          {(emptyText || (loading && !list)) && (
            <p className="mt-1.5 text-[12.5px]" style={{ color: 'var(--fa)' }}>
              {emptyText ?? 'Asking GitHub…'}
            </p>
          )}

          <div className="-mx-1.5 mt-1 max-h-[min(420px,calc(100vh-130px))] overflow-y-auto">
            {list?.items.map((pr) => {
              const state = getState(pr);
              const Icon = pr.draft ? GitPullRequestDraft : GitPullRequest;
              const task =
                tasks.find((t) => t.prUrl === pr.url) ??
                tasks.find((t) => t.projectId === pr.projectId && t.branchName === pr.branch);
              return (
                <div
                  key={pr.url}
                  className="flex items-center gap-1 rounded-[7px] pr-1 transition-colors hover:bg-[var(--hv)]"
                >
                  <button
                    type="button"
                    title={`Open #${pr.number} on GitHub`}
                    onClick={() => {
                      window.open(pr.url, '_blank');
                      close();
                    }}
                    className="grid min-w-0 flex-1 grid-cols-[18px_1fr_auto] items-center gap-x-2 gap-y-[1px] px-1.5 py-[7px] text-left"
                  >
                    <Icon size={15} strokeWidth={1.7} style={{ color: state.color }} />
                    <span className="truncate font-medium">{pr.title}</span>
                    <span className="tabular-nums text-[12px]" style={{ color: 'var(--fa)' }}>
                      {formatCompactAge(pr.updatedAt)}
                    </span>
                    <span
                      className="col-start-2 col-end-4 flex min-w-0 gap-1.5 text-[12px]"
                      style={{ color: 'var(--mu)' }}
                    >
                      <span className="truncate">
                        {projects.find((p) => p.id === pr.projectId)?.name} #{pr.number}
                      </span>
                      <span className="flex-1" />
                      <span className="shrink-0" style={{ color: state.color }}>
                        {state.label}
                      </span>
                    </span>
                  </button>
                  {task && (
                    <IconButton
                      size="sm"
                      title="Go to its task"
                      aria-label={`Go to the task of #${pr.number}`}
                      onClick={() => {
                        onSelectTask(task.id);
                        close();
                      }}
                    >
                      <MessageSquare size={14} strokeWidth={1.7} />
                    </IconButton>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </FooterPopover>
  );
}
