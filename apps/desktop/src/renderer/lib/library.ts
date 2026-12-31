import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, CircleDot, GitPullRequest, Shapes, type LucideIcon } from 'lucide-react';
import type { IssueList, PullRequestList } from '@kumpanya/protocol';
import type { DaemonClient } from './client';

export type LibraryTab = 'pulls' | 'issues' | 'artifacts' | 'archive';
/** Left out while GitHub has not answered. */
export type LibraryCounts = Record<LibraryTab, number | undefined>;

export const LIBRARY_TABS: readonly { id: LibraryTab; label: string; Icon: LucideIcon }[] = [
  { id: 'pulls', label: 'Pull requests', Icon: GitPullRequest },
  { id: 'issues', label: 'Issues', Icon: CircleDot },
  { id: 'artifacts', label: 'Artifacts', Icon: Shapes },
  { id: 'archive', label: 'Archive', Icon: Archive },
];

export interface GithubLists {
  pulls: PullRequestList | null;
  issues: IssueList | null;
  errors: { pulls: string | null; issues: string | null };
  loading: boolean;
  refresh: () => void;
}

const explain = (result: PromiseSettledResult<unknown>) =>
  result.status === 'fulfilled'
    ? null
    : result.reason instanceof Error
      ? result.reason.message
      : 'GitHub did not answer.';

/** Pull requests and issues of every project. GitHub is asked each time the page opens, never before. */
export function useGithubLists(client: DaemonClient | null, isOpen: boolean): GithubLists {
  const [pulls, setPulls] = useState<PullRequestList | null>(null);
  const [issues, setIssues] = useState<IssueList | null>(null);
  const [errors, setErrors] = useState<GithubLists['errors']>({ pulls: null, issues: null });
  const [loading, setLoading] = useState(false);
  const isAsking = useRef(false);

  const refresh = useCallback(async () => {
    if (!client || isAsking.current) return;
    isAsking.current = true;
    setLoading(true);
    const [nextPulls, nextIssues] = await Promise.allSettled([
      client.rpc('pullRequest.list', {}),
      client.rpc('issue.listAll', {}),
    ]);
    // An old list says more than an empty page when GitHub does not answer.
    if (nextPulls.status === 'fulfilled') setPulls(nextPulls.value);
    if (nextIssues.status === 'fulfilled') setIssues(nextIssues.value);
    setErrors({ pulls: explain(nextPulls), issues: explain(nextIssues) });
    setLoading(false);
    isAsking.current = false;
  }, [client]);

  useEffect(() => {
    if (isOpen) void refresh();
  }, [isOpen, refresh]);

  return { pulls, issues, errors, loading, refresh: () => void refresh() };
}
