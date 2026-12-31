import { useEffect, useState } from 'react';
import type { Task } from '@kumpanya/protocol';
import type { DaemonClient } from './client';

const KEY = 'kumpanya.noTestOffer';

function readDismissed(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

/** Whether to offer the first tests: the task changed code and its project has none. */
export function useTestOffer(client: DaemonClient | null, task: Task | null) {
  const [dismissed, setDismissed] = useState(readDismissed);
  const [lackingId, setLackingId] = useState<string | null>(null);
  const projectId = task?.projectId;
  const id =
    task &&
    projectId &&
    task.kind === 'workspace' &&
    task.status !== 'running' &&
    task.status !== 'settled' &&
    task.changedFilesCount > 0 &&
    !dismissed.includes(projectId)
      ? task.id
      : null;

  useEffect(() => {
    if (!client || !id) return;
    let active = true;
    client.rpc('task.lacksTests', { taskId: id }).then(
      ({ lacksTests }) => active && setLackingId(lacksTests ? id : null),
      // Without an answer there is no offer.
      () => active && setLackingId(null),
    );
    return () => {
      active = false;
    };
  }, [client, id, task?.updatedAt]);

  return {
    lacksTests: id !== null && lackingId === id,
    dismissTests: () => {
      if (!projectId) return;
      const next = [...dismissed, projectId];
      setDismissed(next);
      window.localStorage.setItem(KEY, JSON.stringify(next));
    },
  };
}
