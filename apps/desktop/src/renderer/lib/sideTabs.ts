import { useCallback, useState } from 'react';
import { nameOf, type FileTarget } from './fileLinks';

export type ToolKind = 'browser' | 'terminal' | 'talk' | 'run' | 'file';

export interface ToolTab {
  /** Also names the page or shell in the main process. An agent's page uses the bare task id. */
  id: string;
  kind: ToolKind;
  label: string;
  /** Set for a file. `request` goes up each time the user opens it again. */
  file?: FileTarget & { request: number };
}

export interface SideTabs {
  tools: readonly ToolTab[];
  /** Id of the visible tool. Null is the overview. */
  active: string | null;
}

const EMPTY: SideTabs = { tools: [], active: null };
const LABELS: Record<ToolKind, string> = {
  browser: 'Browser',
  terminal: 'Terminal',
  talk: 'Crew talk',
  run: 'Output',
  file: 'File',
};

function addTool(current: SideTabs, taskId: string, kind: ToolKind): SideTabs {
  let number = 1;
  const idFor = (n: number) => {
    if (kind === 'run') return `${taskId}~run`;
    return kind === 'browser' && n === 1 ? taskId : `${taskId}~${kind}${n}`;
  };
  while (current.tools.some((tool) => tool.id === idFor(number))) number += 1;
  const label = number === 1 ? LABELS[kind] : `${LABELS[kind]} ${number}`;
  const tool: ToolTab = { id: idFor(number), kind, label };
  return { tools: [...current.tools, tool], active: tool.id };
}

function removeTool(current: SideTabs, id: string): SideTabs {
  const index = current.tools.findIndex((tool) => tool.id === id);
  if (index < 0) return current;
  const tools = current.tools.filter((tool) => tool.id !== id);
  const next = tools[Math.min(index, tools.length - 1)]?.id ?? null;
  return { tools, active: current.active === id ? next : current.active };
}

/** Open side panel tabs of every task. The pages and shells themselves live in the main process. */
export function useSideTabs() {
  const [byTask, setByTask] = useState<Record<string, SideTabs>>({});

  const update = useCallback((taskId: string, change: (current: SideTabs) => SideTabs) => {
    setByTask((prev) => ({ ...prev, [taskId]: change(prev[taskId] ?? EMPTY) }));
  }, []);

  const select = useCallback(
    (taskId: string, active: string | null) => update(taskId, (current) => ({ ...current, active })),
    [update],
  );

  const add = useCallback(
    (taskId: string, kind: ToolKind) => update(taskId, (current) => addTool(current, taskId, kind)),
    [update],
  );

  /** Goes to an open tab of this kind, or opens the first one. */
  const show = useCallback(
    (taskId: string, kind: ToolKind) =>
      update(taskId, (current) => {
        const open = current.tools.find((tool) => tool.kind === kind);
        return open ? { ...current, active: open.id } : addTool(current, taskId, kind);
      }),
    [update],
  );

  const openFile = useCallback(
    (taskId: string, target: FileTarget) =>
      update(taskId, (current) => {
        const id = `${taskId}~file:${target.path}`;
        const open = current.tools.find((tool) => tool.id === id);
        const file = { ...target, request: (open?.file?.request ?? 0) + 1 };
        const tab: ToolTab = { id, kind: 'file', label: nameOf(target.path), file };
        return {
          tools: open ? current.tools.map((tool) => (tool === open ? tab : tool)) : [...current.tools, tab],
          active: id,
        };
      }),
    [update],
  );

  const close = useCallback(
    (taskId: string, tool: ToolTab) => {
      if (tool.kind === 'browser') void window.kumpanyaHost?.browser.command(tool.id, 'close');
      else if (tool.kind === 'terminal') void window.kumpanyaHost?.terminal.close(tool.id);
      update(taskId, (current) => removeTool(current, tool.id));
    },
    [update],
  );

  /** An agent opened a page or asked a bot. Show it only if the user has not chosen anything here yet. */
  const showAgentTab = useCallback((taskId: string, kind: 'browser' | 'talk') => {
    setByTask((prev) => {
      const current = prev[taskId];
      const isOpen = (tool: ToolTab) => (kind === 'browser' ? tool.id === taskId : tool.kind === kind);
      if (current?.tools.some(isOpen)) return prev;
      const next = addTool(current ?? EMPTY, taskId, kind);
      return { ...prev, [taskId]: current ? { ...next, active: current.active } : next };
    });
  }, []);

  /** Resolves once the shells are gone, because Windows cannot delete a folder a shell is in. */
  const closeTerminals = useCallback(
    async (taskId: string) => {
      await window.kumpanyaHost?.terminal.closeTask(taskId);
      update(taskId, (current) => {
        const tools = current.tools.filter((tool) => tool.kind !== 'terminal' && tool.kind !== 'run');
        const kept = tools.some((tool) => tool.id === current.active);
        return { tools, active: kept ? current.active : null };
      });
    },
    [update],
  );

  const get = (taskId: string): SideTabs => byTask[taskId] ?? EMPTY;

  return { get, select, add, show, openFile, close, showAgentTab, closeTerminals };
}
