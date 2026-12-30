import { useEffect, useState } from 'react';
import type { DevServerState } from '../env';

export function isRunning(state: DevServerState | undefined): boolean {
  return state?.status === 'starting' || state?.status === 'ready';
}

/** What runs in the folder of each task. The programs themselves live in the main process. */
export function useDevServers(onReady: (taskId: string, url: string) => void | Promise<void>) {
  const [byTask, setByTask] = useState<Record<string, DevServerState>>({});

  useEffect(() => {
    const api = window.kumpanyaHost?.devServer;
    if (!api) return;
    let active = true;
    const unsubscribe = api.onState((state) => {
      setByTask((prev) => ({ ...prev, [state.taskId]: state }));
      if (state.status === 'ready' && state.url) void onReady(state.taskId, state.url);
    });
    // After a reload of the window the programs still run.
    void api.list().then((states) => {
      if (!active) return;
      setByTask((prev) => ({ ...Object.fromEntries(states.map((s) => [s.taskId, s])), ...prev }));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [onReady]);

  return byTask;
}
