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

export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop' | 'openExternal' | 'close';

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

export interface PergelHostApi {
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
