import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type { RunPlan } from '@kumpanya/protocol';

export interface KumpanyaBootstrap {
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

export interface KumpanyaBrowserApi {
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
  /** A command that is through. Only its output is left. */
  ended?: boolean;
}

export interface KumpanyaTerminalApi {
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

export interface DevServerState {
  taskId: string;
  /** `failed` and `stopped` keep their output until the next start. */
  status: 'starting' | 'ready' | 'stopped' | 'failed';
  /** Grows with every start. */
  start: number;
  port: number;
  url?: string;
}

export interface KumpanyaDevServerApi {
  list: () => Promise<DevServerState[]>;
  /** Starts the project of a task on its own port. Stops the one that runs. */
  start: (taskId: string, plan: RunPlan) => Promise<{ ok: boolean; error?: string }>;
  stop: (taskId: string) => Promise<void>;
  /** The end of what it wrote, as plain text. */
  output: (taskId: string) => Promise<string>;
  onState: (cb: (state: DevServerState) => void) => () => void;
}

export interface AppInfo {
  version: string;
  system: string;
  dataFolder: string;
  /** Null when this copy does not come from a release. */
  releasesUrl: string | null;
}

export interface UpdateState {
  /** `off`: this copy cannot update itself. */
  status: 'off' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'failed';
  next?: string;
  percent?: number;
}

export interface KumpanyaUpdatesApi {
  getState: () => Promise<UpdateState>;
  check: () => Promise<void>;
  /** Asks first when bots are still working. */
  install: () => Promise<void>;
  onState: (cb: (state: UpdateState) => void) => () => void;
}

export interface KumpanyaHostApi {
  getAppInfo: () => Promise<AppInfo>;
  updates: KumpanyaUpdatesApi;
  devServer: KumpanyaDevServerApi;
  terminal: KumpanyaTerminalApi;
  browser: KumpanyaBrowserApi;
  platform: NodeJS.Platform;
  getBootstrap: () => Promise<KumpanyaBootstrap>;
  setTheme: (theme: 'light' | 'dark') => Promise<{ ok: boolean }>;
  /** Percent of what lies behind the window that shows through it. */
  setTransparency: (percent: number) => Promise<void>;
  /** A shortcut pressed inside an embedded page, where the window does not see it. */
  onShortcut: (cb: (id: string) => void) => () => void;
  /** Size of the whole window. 1 is normal. */
  setZoom: (factor: number) => void;
  pickDirectory: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  showInFolder: (targetPath: string) => Promise<void>;
  /** Gives the address under which pages and pictures in this folder can be shown. */
  shareFolder: (root: string) => Promise<string>;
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

const hostApi: KumpanyaHostApi = {
  getAppInfo: () => ipcRenderer.invoke('kumpanya:appInfo') as Promise<AppInfo>,
  updates: {
    getState: () => ipcRenderer.invoke('kumpanya:updateState') as Promise<UpdateState>,
    check: async () => {
      await ipcRenderer.invoke('kumpanya:updateCheck');
    },
    install: async () => {
      await ipcRenderer.invoke('kumpanya:updateInstall');
    },
    onState: (cb) => subscribe('kumpanya:updateState', cb),
  },
  devServer: {
    list: () => ipcRenderer.invoke('kumpanya:devServerList') as Promise<DevServerState[]>,
    start: (taskId, plan) =>
      ipcRenderer.invoke('kumpanya:devServerStart', taskId, plan) as Promise<{
        ok: boolean;
        error?: string;
      }>,
    stop: async (taskId) => {
      await ipcRenderer.invoke('kumpanya:devServerStop', taskId);
    },
    output: (taskId) => ipcRenderer.invoke('kumpanya:devServerOutput', taskId) as Promise<string>,
    onState: (cb) => subscribe('kumpanya:devServerState', cb),
  },
  terminal: {
    open: (taskId, cwd, cols, rows) =>
      ipcRenderer.invoke('kumpanya:terminalOpen', taskId, cwd, cols, rows) as Promise<TerminalSnapshot>,
    write: async (taskId, data) => {
      await ipcRenderer.invoke('kumpanya:terminalWrite', taskId, data);
    },
    resize: async (taskId, cols, rows) => {
      await ipcRenderer.invoke('kumpanya:terminalResize', taskId, cols, rows);
    },
    close: async (taskId) => {
      await ipcRenderer.invoke('kumpanya:terminalClose', taskId);
    },
    closeTask: async (taskId) => {
      await ipcRenderer.invoke('kumpanya:terminalCloseTask', taskId);
    },
    onOutput: (cb) => subscribe('kumpanya:terminalOutput', cb),
    onExit: (cb) => subscribe('kumpanya:terminalExit', cb),
  },
  browser: {
    show: async (target) => {
      await ipcRenderer.invoke('kumpanya:browserShow', target);
    },
    getState: (taskId) =>
      ipcRenderer.invoke('kumpanya:browserState', taskId) as Promise<BrowserState>,
    navigate: (taskId, address) =>
      ipcRenderer.invoke('kumpanya:browserNavigate', taskId, address) as Promise<{
        ok: boolean;
        error?: string;
      }>,
    command: async (taskId, action) => {
      await ipcRenderer.invoke('kumpanya:browserCommand', taskId, action);
    },
    onState: (cb) => subscribe('kumpanya:browserState', cb),
    onUsed: (cb) => subscribe('kumpanya:browserUsed', cb),
  },
  platform: process.platform,
  getBootstrap: () => ipcRenderer.invoke('kumpanya:getBootstrap') as Promise<KumpanyaBootstrap>,
  setTheme: (theme) => ipcRenderer.invoke('kumpanya:setTheme', theme) as Promise<{ ok: boolean }>,
  setTransparency: async (percent) => {
    await ipcRenderer.invoke('kumpanya:setTransparency', percent);
  },
  onShortcut: (cb) => subscribe('kumpanya:shortcut', cb),
  setZoom: (factor) => webFrame.setZoomFactor(factor),
  pickDirectory: () => ipcRenderer.invoke('kumpanya:pickDirectory') as Promise<string | null>,
  openPath: (targetPath) => ipcRenderer.invoke('kumpanya:openPath', targetPath) as Promise<string>,
  showInFolder: async (targetPath) => {
    await ipcRenderer.invoke('kumpanya:showInFolder', targetPath);
  },
  shareFolder: (root) => ipcRenderer.invoke('kumpanya:shareFolder', root) as Promise<string>,
  openInEditor: (targetPath, editor) =>
    ipcRenderer.invoke('kumpanya:openInEditor', targetPath, editor) as Promise<{
      ok: boolean;
      editor?: string;
      error?: string;
    }>,
  openInTerminal: (cwd) =>
    ipcRenderer.invoke('kumpanya:openInTerminal', cwd) as Promise<{ ok: boolean; error?: string }>,
  setAttention: (count) =>
    ipcRenderer.invoke('kumpanya:setAttention', count) as Promise<{ ok: boolean }>,
  notify: async (payload) => {
    await ipcRenderer.invoke('kumpanya:notify', payload);
  },
  onOpenTask: (cb) => subscribe('kumpanya:openTask', cb),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  minimizeWindow: async () => {
    await ipcRenderer.invoke('kumpanya:windowMinimize');
  },
  toggleMaximizeWindow: async () => {
    const res = (await ipcRenderer.invoke('kumpanya:windowToggleMaximize')) as {
      maximized?: boolean;
    };
    return Boolean(res?.maximized);
  },
  closeWindow: async () => {
    await ipcRenderer.invoke('kumpanya:windowClose');
  },
  isWindowMaximized: async () => {
    const res = (await ipcRenderer.invoke('kumpanya:windowIsMaximized')) as {
      maximized?: boolean;
    };
    return Boolean(res?.maximized);
  },
  onWindowMaximizedChange: (cb) =>
    subscribe<{ maximized?: boolean }>('kumpanya:windowState', (payload) =>
      cb(Boolean(payload?.maximized)),
    ),
};

contextBridge.exposeInMainWorld('kumpanyaHost', hostApi);
