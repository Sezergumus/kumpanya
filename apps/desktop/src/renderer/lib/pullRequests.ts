import { useEffect, useState } from 'react';
import type { PullRequest } from '@kumpanya/protocol';

const CHECK_AGAIN_MS = 60_000;

/** The one thing worth knowing about a pull request, most urgent first. */
export function getPullRequestState(pr: PullRequest): { label: string; color: string } {
  if (pr.checks === 'failed') return { label: 'Checks failed', color: 'var(--rd)' };
  if (pr.review === 'changes') return { label: 'Changes requested', color: 'var(--am)' };
  if (pr.draft) return { label: 'Draft', color: 'var(--fa)' };
  if (pr.checks === 'running') return { label: 'Checks running', color: 'var(--ac-fg)' };
  if (pr.review === 'approved') return { label: 'Approved', color: 'var(--gr)' };
  if (pr.checks === 'passed') return { label: 'Checks passed', color: 'var(--gr)' };
  return { label: 'Open', color: 'var(--mu)' };
}

/**
 * Asks GitHub about the pull request of the open task, and again every minute until its checks
 * are through. A new `version` starts over, for example after a push.
 */
export function usePullRequest(
  taskId: string | null,
  version: string,
  load: (taskId: string) => Promise<PullRequest | null>,
): PullRequest | null {
  const [pr, setPr] = useState<PullRequest | null>(null);

  useEffect(() => {
    setPr(null);
    if (!taskId) return;
    let active = true;
    let timer = 0;
    const ask = async () => {
      // Without an answer the link still works, so there is nothing to report.
      const next = await load(taskId).catch(() => null);
      if (!active) return;
      setPr(next);
      if (next && next.checks !== 'passed' && next.checks !== 'failed') {
        timer = window.setTimeout(() => void ask(), CHECK_AGAIN_MS);
      }
    };
    void ask();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [taskId, version, load]);

  return pr;
}
