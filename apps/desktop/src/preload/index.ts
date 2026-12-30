import { contextBridge, ipcRenderer, webUtils } from 'electron';

export interface PergelBootstrap {
  port: number;
  token: string;
  platform: NodeJS.Platform;
}

export interface BrowserState {
  taskId: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
}

export interface BrowserTarget {
  taskId: string;
  bounds: { x: number; y: number; width: number; height: number };
}

export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop' | 'openExternal' | 'close' | 'closeTask';

export interface PergelBrowserApi {
  /** Places the task's page over the given area. Null hides it. */
  show: (target: BrowserTarget | null) => Promise<void>;
  getState: (taskId: string) => Promise<BrowserState>;
  navigate: (taskId: string, address: string) => Promise<{ ok: boolean; error?: string }>;
  command: (taskId: string, action: BrowserAction) => Promise<void>;
  onState: (cb: (state: BrowserState) => void) => () => void;
  /** Called when an agent uses the browser of a task. */
  onUsed: (cb: (taskId: string) => void) => () => void;
}

export interface TerminalOutput {
  taskId: string;
  data: string;
  /** Characters produced so far, this output included. */
  end: number;
}

export interface TerminalSnapshot {
  ok: boolean;
  error?: string;
  /** False when the shell was already running. */
  fresh: boolean;
  buffer: string;
  end: number;
  windowsBuild?: number;
}

export interface PergelTerminalApi {
  /** Starts a shell for the task, or returns the running one with its recent output. */
  open: (taskId: string, cwd: string, cols: number, rows: number) => Promise<TerminalSnapshot>;
  write: (taskId: string, data: string) => Promise<void>;
  resize: (taskId: string, cols: number, rows: number) => Promise<void>;
  close: (id: string) => Promise<void>;
  /** Closes every shell of a task. Resolves once they are gone. */
  closeTask: (taskId: string) => Promise<void>;
  onOutput: (cb: (output: TerminalOutput) => void) => () => void;
  onExit: (cb: (taskId: string) => void) => () => void;
}

export interface PergelHostApi {
  terminal: PergelTerminalApi;
  browser: PergelBrowserApi;
  platform: NodeJS.Platform;
  getBootstrap: () => Promise<PergelBootstrap>;
  setTheme: (theme: 'light' | 'dark') => Promise<{ ok: boolean }>;
  pickDirectory: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  openInEditor: (
    targetPath: string,
    editor?: 'code' | 'cursor'
  ) => Promise<{ ok: boolean; editor?: string; error?: string }>;
  openInTerminal: (cwd: string) => Promise<{ ok: boolean; error?: string }>;
  setAttention: (count: number) => Promise<{ ok: boolean }>;
  /** Shows a desktop notification unless the window is focused. */
  notify: (payload: { title: string; body: string; taskId: string }) => Promise<void>;
  onOpenTask: (cb: (taskId: string) => void) => () => void;
  getPathForFile: (file: File) => string;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const hostApi: PergelHostApi = {
  terminal: {
    open: (taskId, cwd, cols, rows) =>
      ipcRenderer.invoke('pergel:terminalOpen', taskId, cwd, cols, rows) as Promise<TerminalSnapshot>,
    write: async (taskId, data) => {
      await ipcRenderer.invoke('pergel:terminalWrite', taskId, data);
    },
    resize: async (taskId, cols, rows) => {
      await ipcRenderer.invoke('pergel:terminalResize', taskId, cols, rows);
    },
    close: async (taskId) => {
      await ipcRenderer.invoke('pergel:terminalClose', taskId);
    },
    closeTask: async (taskId) => {
      await ipcRenderer.invoke('pergel:terminalCloseTask', taskId);
    },
    onOutput: (cb) => subscribe('pergel:terminalOutput', cb),
    onExit: (cb) => subscribe('pergel:terminalExit', cb),
  },
  browser: {
    show: async (target) => {
      await ipcRenderer.invoke('pergel:browserShow', target);
    },
    getState: (taskId) =>
      ipcRenderer.invoke('pergel:browserState', taskId) as Promise<BrowserState>,
    navigate: (taskId, address) =>
      ipcRenderer.invoke('pergel:browserNavigate', taskId, address) as Promise<{
        ok: boolean;
        error?: string;
      }>,
    command: async (taskId, action) => {
      await ipcRenderer.invoke('pergel:browserCommand', taskId, action);
    },
    onState: (cb) => subscribe('pergel:browserState', cb),
    onUsed: (cb) => subscribe('pergel:browserUsed', cb),
  },
  platform: process.platform,
  getBootstrap: () => ipcRenderer.invoke('pergel:getBootstrap') as Promise<PergelBootstrap>,
  setTheme: (theme) => ipcRenderer.invoke('pergel:setTheme', theme) as Promise<{ ok: boolean }>,
  pickDirectory: () => ipcRenderer.invoke('pergel:pickDirectory') as Promise<string | null>,
  openPath: (targetPath) => ipcRenderer.invoke('pergel:openPath', targetPath) as Promise<string>,
  openInEditor: (targetPath, editor) =>
    ipcRenderer.invoke('pergel:openInEditor', targetPath, editor) as Promise<{
      ok: boolean;
      editor?: string;
      error?: string;
    }>,
  openInTerminal: (cwd) =>
    ipcRenderer.invoke('pergel:openInTerminal', cwd) as Promise<{ ok: boolean; error?: string }>,
  setAttention: (count) =>
    ipcRenderer.invoke('pergel:setAttention', count) as Promise<{ ok: boolean }>,
  notify: async (payload) => {
    await ipcRenderer.invoke('pergel:notify', payload);
  },
  onOpenTask: (cb) => subscribe('pergel:openTask', cb),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  minimizeWindow: async () => {
    await ipcRenderer.invoke('pergel:windowMinimize');
  },
  toggleMaximizeWindow: async () => {
    const res = (await ipcRenderer.invoke('pergel:windowToggleMaximize')) as {
      maximized?: boolean;
    };
    return Boolean(res?.maximized);
  },
  closeWindow: async () => {
    await ipcRenderer.invoke('pergel:windowClose');
  },
  isWindowMaximized: async () => {
    const res = (await ipcRenderer.invoke('pergel:windowIsMaximized')) as {
      maximized?: boolean;
    };
    return Boolean(res?.maximized);
  },
  onWindowMaximizedChange: (cb) =>
    subscribe<{ maximized?: boolean }>('pergel:windowState', (payload) =>
      cb(Boolean(payload?.maximized)),
    ),
};

contextBridge.exposeInMainWorld('pergelHost', hostApi);
